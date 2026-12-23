import {
  collection,
  documentId,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
} from 'firebase/firestore';
import { auth, firestoreDb } from './firebase';

const MIGRATION_CURSORS_KEY = 'alif_sb_migration_cursors_v1';

// Core site collections migrated in safe order (config + content first, heavy media last)
export const MIGRATION_COLLECTIONS = [
  'config',
  'categories',
  'pages',
  'ads',
  'affiliate_products',
  'posts',
  'comments',
  'tags',
  'users',
  'subscribers',
  'campaigns',
  'logs',
  'media',
] as const;

export type MigrationCollectionName = (typeof MIGRATION_COLLECTIONS)[number];

export interface CollectionCountRow {
  collection: string;
  firebaseCount: number | null;
  supabaseCount: number | null;
  match: boolean | null;
}

export interface MigrationProgress {
  running: boolean;
  currentCollection: string;
  copiedTotal: number;
  statusText: string;
  quotaHit: boolean;
  error?: string;
}

type CursorMap = Record<string, string | '__DONE__'>;

function loadCursors(): CursorMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MIGRATION_CURSORS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveCursors(map: CursorMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MIGRATION_CURSORS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetMigrationProgress(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MIGRATION_CURSORS_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function getAdminToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in as admin first.');
  const token = await user.getIdToken();
  if (!token) throw new Error('Missing admin authentication token.');
  return token;
}

function isQuotaError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return code.includes('resource-exhausted') || msg.includes('quota') || msg.includes('429');
}

function sanitizeJsonForTransport(data: Record<string, any>): Record<string, any> {
  try {
    return JSON.parse(JSON.stringify(data || {}));
  } catch {
    return data || {};
  }
}

/**
 * Fetches exact counts from Firebase (getCountFromServer = ~1 read unit per 1,000 docs)
 * and exact counts from Supabase (HEAD with Prefer: count=exact).
 * Never modifies or deletes any data.
 */
export async function verifyFirebaseAndSupabaseCounts(): Promise<{
  ok: boolean;
  rows: CollectionCountRow[];
  quotaHit?: boolean;
  error?: string;
}> {
  const token = await getAdminToken();

  const sbRes = await fetch('/api/supabase-sync?action=counts', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    cache: 'no-store',
  });
  const sbJson: any = await sbRes.json().catch(() => null);
  if (!sbRes.ok || !sbJson?.ok) {
    return {
      ok: false,
      rows: [],
      error: sbJson?.error || `Supabase counts HTTP ${sbRes.status}`,
    };
  }

  const sbCounts: Record<string, number> = sbJson.counts || {};
  let quotaHit = false;
  const rows: CollectionCountRow[] = [];

  for (const col of MIGRATION_COLLECTIONS) {
    let fbCount: number | null = null;
    if (!quotaHit) {
      try {
        const snap = await getCountFromServer(collection(firestoreDb, col));
        fbCount = snap.data().count;
      } catch (err) {
        if (isQuotaError(err)) {
          quotaHit = true;
        }
        fbCount = null;
      }
    }
    const rawSb = typeof sbCounts[col] === 'number' && sbCounts[col] >= 0 ? sbCounts[col] : null;
    rows.push({
      collection: col,
      firebaseCount: fbCount,
      supabaseCount: rawSb,
      match: fbCount !== null && rawSb !== null ? fbCount === rawSb : null,
    });
  }

  return { ok: true, rows, quotaHit };
}

/**
 * Safely copies all existing documents from Firebase to Supabase preserving every field and URL verbatim.
 * - Strictly READ-ONLY on Firebase (never deletes or modifies Firebase data).
 * - Resumable via per-collection documentId cursors stored in localStorage.
 * - Uses small batches (10 docs; 2 docs for base64 media) and pauses immediately on HTTP 429.
 */
export async function copyAllFirebaseToSupabase(
  onProgress: (progress: MigrationProgress) => void,
  options: { includeMedia?: boolean; startFresh?: boolean } = {}
): Promise<{
  ok: boolean;
  copiedTotal: number;
  quotaHit: boolean;
  completedCollections: string[];
  error?: string;
}> {
  const token = await getAdminToken();
  if (options.startFresh) {
    resetMigrationProgress();
  }
  const cursors = loadCursors();
  const targetCollections = options.includeMedia
    ? MIGRATION_COLLECTIONS
    : MIGRATION_COLLECTIONS.filter((c) => c !== 'media');

  let copiedTotal = 0;
  let quotaHit = false;
  const completedCollections: string[] = [];

  for (const col of targetCollections) {
    if (cursors[col] === '__DONE__') {
      completedCollections.push(col);
      continue;
    }

    const batchSize = col === 'media' ? 2 : 10;
    let lastId: string | null = cursors[col] || null;

    while (true) {
      onProgress({
        running: true,
        currentCollection: col,
        copiedTotal,
        statusText: `Copying ${col}${lastId ? ' (resuming)' : ''}...`,
        quotaHit: false,
      });

      let snap;
      try {
        const q = lastId
          ? query(
              collection(firestoreDb, col),
              orderBy(documentId()),
              startAfter(lastId),
              limit(batchSize)
            )
          : query(collection(firestoreDb, col), orderBy(documentId()), limit(batchSize));
        snap = await getDocs(q);
      } catch (err: any) {
        if (isQuotaError(err)) {
          quotaHit = true;
          onProgress({
            running: false,
            currentCollection: col,
            copiedTotal,
            statusText: `Paused at ${col}: Firebase daily read limit reached (429). Progress saved — resume after reset.`,
            quotaHit: true,
            error: 'Firebase quota exceeded (429)',
          });
          return {
            ok: false,
            copiedTotal,
            quotaHit: true,
            completedCollections,
            error: 'Firebase daily read limit reached (429). Progress saved; click Copy again after reset to resume.',
          };
        }
        const msg = err?.message || `Failed reading ${col} from Firebase`;
        onProgress({
          running: false,
          currentCollection: col,
          copiedTotal,
          statusText: msg,
          quotaHit: false,
          error: msg,
        });
        return { ok: false, copiedTotal, quotaHit: false, completedCollections, error: msg };
      }

      if (snap.empty) {
        cursors[col] = '__DONE__';
        saveCursors(cursors);
        completedCollections.push(col);
        break;
      }

      const items = snap.docs.map((d) => {
        const rawData = sanitizeJsonForTransport(d.data() as Record<string, any>);
        return {
          collection: col,
          docId: d.id,
          data: {
            ...rawData,
            id: rawData.id || d.id,
          },
        };
      });

      const res = await fetch('/api/supabase-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'batch_upsert',
          items,
        }),
      });

      const json: any = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        const msg = json?.error || `Supabase batch_upsert HTTP ${res.status}`;
        onProgress({
          running: false,
          currentCollection: col,
          copiedTotal,
          statusText: msg,
          quotaHit: false,
          error: msg,
        });
        return { ok: false, copiedTotal, quotaHit: false, completedCollections, error: msg };
      }

      copiedTotal += Number(json.count) || items.length;
      lastId = snap.docs[snap.docs.length - 1].id;
      cursors[col] = lastId;
      saveCursors(cursors);

      if (snap.docs.length < batchSize) {
        cursors[col] = '__DONE__';
        saveCursors(cursors);
        completedCollections.push(col);
        break;
      }

      // Brief yield to avoid bursting read/write limits
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('app:supabase-sync-updated'));
  }

  onProgress({
    running: false,
    currentCollection: '',
    copiedTotal,
    statusText: `Completed! Copied ${copiedTotal} documents safely to Supabase. Firebase data untouched.`,
    quotaHit: false,
  });

  return { ok: true, copiedTotal, quotaHit: false, completedCollections };
}
