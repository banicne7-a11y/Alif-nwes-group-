import {
  collection,
  documentId,
  DocumentData,
  getDocs,
  limit,
  orderBy,
  Query,
  query,
  QuerySnapshot,
  startAfter,
} from 'firebase/firestore';
import { auth, firestoreDb } from './firebase';
import { db } from './db';

const BACKUP_META_KEY = 'alif_daily_article_backup_meta_v1';
const IDB_NAME = 'alif_news_24_backups_db';
const IDB_STORE = 'article_snapshots';
const MAX_LOCAL_SNAPSHOTS = 14;

export interface DailyArticleBackupMeta {
  id: string;
  fileName: string;
  backupDate: string; // YYYY-MM-DD
  createdAt: string; // ISO string
  articleCount: number;
  sizeBytes: number;
  sizeLabel: string;
  trigger: 'auto' | 'manual';
  sourceSummary: string;
  firebaseQuotaHit?: boolean;
}

export interface StoredDailyBackup extends DailyArticleBackupMeta {
  jsonContent: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function getTodayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

function isQuotaError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return code.includes('resource-exhausted') || msg.includes('quota') || msg.includes('429');
}

function openBackupDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE)) {
          database.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveSnapshotToIdb(snapshot: StoredDailyBackup): Promise<void> {
  const idb = await openBackupDb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(snapshot);

      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const items = (Array.isArray(getAllReq.result) ? getAllReq.result : []) as StoredDailyBackup[];
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        if (items.length > MAX_LOCAL_SNAPSHOTS) {
          for (const old of items.slice(MAX_LOCAL_SNAPSHOTS)) {
            store.delete(old.id);
          }
        }
      };
      tx.oncomplete = () => {
        idb.close();
        resolve();
      };
      tx.onerror = () => {
        idb.close();
        resolve();
      };
    } catch {
      idb.close();
      resolve();
    }
  });
}

export async function listDailyArticleBackups(): Promise<DailyArticleBackupMeta[]> {
  const idb = await openBackupDb();
  if (!idb) {
    const latest = getLastDailyBackupMeta();
    return latest ? [latest] : [];
  }
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => {
        const items = (Array.isArray(req.result) ? req.result : []) as StoredDailyBackup[];
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        idb.close();
        resolve(
          items.map(({ jsonContent: _omit, ...meta }) => meta)
        );
      };
      req.onerror = () => {
        idb.close();
        const latest = getLastDailyBackupMeta();
        resolve(latest ? [latest] : []);
      };
    } catch {
      idb.close();
      resolve([]);
    }
  });
}

export async function getDailyArticleBackupContent(id: string): Promise<StoredDailyBackup | null> {
  const idb = await openBackupDb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => {
        idb.close();
        resolve((req.result as StoredDailyBackup) || null);
      };
      req.onerror = () => {
        idb.close();
        resolve(null);
      };
    } catch {
      idb.close();
      resolve(null);
    }
  });
}

export function getLastDailyBackupMeta(): DailyArticleBackupMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BACKUP_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.backupDate) return null;
    return parsed as DailyArticleBackupMeta;
  } catch {
    return null;
  }
}

function saveLastDailyBackupMeta(meta: DailyArticleBackupMeta): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BACKUP_META_KEY, JSON.stringify(meta));
    window.dispatchEvent(new CustomEvent('app:daily-backup-updated', { detail: meta }));
  } catch {
    // Ignore storage quota issues
  }
}

export function triggerJsonDownload(fileName: string, jsonContent: string): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Creates a real, strictly read-only backup of all articles from Supabase, local CMS cache,
 * and optionally Firebase Firestore (never modifies or deletes Firebase data).
 */
export async function runDailyArticlesBackup(options: {
  trigger: 'auto' | 'manual';
  includeFirebase?: boolean;
  autoDownload?: boolean;
}): Promise<{ ok: true; meta: DailyArticleBackupMeta; jsonContent: string } | { ok: false; error: string }> {
  const mergedMap = new Map<string, Record<string, any>>();
  const sources: string[] = [];
  let firebaseQuotaHit = false;

  const addArticle = (raw: Record<string, any>) => {
    if (!raw || typeof raw !== 'object') return;
    const key = String(raw.slug || raw.id || '').trim().toLowerCase();
    if (!key) return;
    const existing = mergedMap.get(key);
    if (!existing) {
      mergedMap.set(key, raw);
      return;
    }
    const existingTs = String(existing.updatedAt || existing.publishedAt || '');
    const nextTs = String(raw.updatedAt || raw.publishedAt || '');
    if (nextTs >= existingTs) {
      mergedMap.set(key, { ...existing, ...raw });
    }
  };

  // 1) Seed from Supabase export endpoint when authenticated (0 Firebase read cost)
  let token = '';
  try {
    token = (await auth.currentUser?.getIdToken()) || '';
  } catch {
    token = '';
  }

  if (token) {
    try {
      const res = await fetch('/api/supabase-sync?action=backup_export', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
      });
      const json: any = await res.json().catch(() => null);
      if (res.ok && json?.ok && Array.isArray(json.articles)) {
        for (const a of json.articles) addArticle(a);
        if (json.articles.length > 0) sources.push('Supabase');
      }
    } catch {
      // Non-fatal; continue to other sources
    }
  }

  // 2) Optionally pull from Firebase Firestore (STRICTLY READ-ONLY, small batches, stops cleanly on 429)
  if (options.includeFirebase && auth.currentUser) {
    let lastId: string | null = null;
    let fbCount = 0;
    const maxDocs = 500;
    while (fbCount < maxDocs) {
      try {
        const q: Query<DocumentData> = lastId
          ? query(collection(firestoreDb, 'posts'), orderBy(documentId()), startAfter(lastId), limit(10))
          : query(collection(firestoreDb, 'posts'), orderBy(documentId()), limit(10));
        const snap: QuerySnapshot<DocumentData> = await getDocs(q);
        if (snap.empty) break;
        for (const d of snap.docs) {
          const data = JSON.parse(JSON.stringify(d.data() || {}));
          addArticle({ ...data, id: data.id || d.id });
          fbCount++;
        }
        lastId = snap.docs[snap.docs.length - 1].id;
        if (snap.docs.length < 10) break;
      } catch (err) {
        if (isQuotaError(err)) {
          firebaseQuotaHit = true;
        }
        break;
      }
    }
    if (fbCount > 0) {
      sources.push('Firebase');
    }
  }

  // 3) Include any cached/loaded articles in the local CMS store so zero articles are ever missed
  const localPosts = db.getPosts();
  if (Array.isArray(localPosts) && localPosts.length > 0) {
    const beforeSize = mergedMap.size;
    for (const p of localPosts) {
      addArticle(JSON.parse(JSON.stringify(p)));
    }
    if (mergedMap.size > beforeSize || sources.length === 0) {
      sources.push('CMS Cache');
    }
  }

  const articles = Array.from(mergedMap.values()).sort((a, b) =>
    String(b.updatedAt || b.publishedAt || b.createdAt || '').localeCompare(
      String(a.updatedAt || a.publishedAt || a.createdAt || '')
    )
  );

  if (articles.length === 0) {
    return { ok: false, error: 'No articles found to back up right now.' };
  }

  const now = new Date();
  const backupDate = now.toISOString().slice(0, 10);
  const createdAt = now.toISOString();
  const fileName = `alif-news-24-articles-backup-${backupDate}.json`;
  const sourceSummary = sources.length > 0 ? sources.join(' + ') : 'Local CMS';

  const payload = {
    site: 'https://www.official1.online',
    publication: 'Alif News 24',
    backupType: options.trigger,
    backupDate,
    createdAt,
    articleCount: articles.length,
    sources: sourceSummary,
    firebaseReadOnly: true,
    articles,
  };

  const jsonContent = JSON.stringify(payload, null, 2);
  const sizeBytes = new Blob([jsonContent]).size;

  const meta: DailyArticleBackupMeta = {
    id: `art-bk-${backupDate}-${now.getTime()}`,
    fileName,
    backupDate,
    createdAt,
    articleCount: articles.length,
    sizeBytes,
    sizeLabel: formatBytes(sizeBytes),
    trigger: options.trigger,
    sourceSummary,
    firebaseQuotaHit,
  };

  await saveSnapshotToIdb({ ...meta, jsonContent });
  saveLastDailyBackupMeta(meta);

  // Sync lightweight lastBackupAt metadata in local settings without hammering Firestore writes
  db.recordDailyArticleBackupMeta(meta.backupDate, meta.articleCount, meta.fileName);

  if (options.autoDownload) {
    triggerJsonDownload(fileName, jsonContent);
  }

  return { ok: true, meta, jsonContent };
}

let autoBackupInFlight = false;

/**
 * Automatically creates today's downloadable article backup once per day when the Admin Panel opens.
 * Strictly read-only on Firebase (uses Supabase export + CMS cache first so it does not consume Firebase quota).
 */
export async function maybeRunAutoDailyBackup(): Promise<DailyArticleBackupMeta | null> {
  if (autoBackupInFlight) return null;
  const settings = db.getSettings();
  if (!settings.backupDaily) return null;

  const today = getTodayDateString();
  const lastMeta = getLastDailyBackupMeta();
  if (lastMeta && lastMeta.backupDate === today && lastMeta.articleCount > 0) {
    return null;
  }

  autoBackupInFlight = true;
  try {
    const res = await runDailyArticlesBackup({
      trigger: 'auto',
      includeFirebase: false,
      autoDownload: false,
    });
    return res.ok ? res.meta : null;
  } finally {
    autoBackupInFlight = false;
  }
}

export async function downloadLatestOrSpecificBackup(id?: string): Promise<boolean> {
  if (id) {
    const stored = await getDailyArticleBackupContent(id);
    if (stored?.jsonContent) {
      triggerJsonDownload(stored.fileName, stored.jsonContent);
      return true;
    }
  }
  const latestMeta = getLastDailyBackupMeta();
  if (latestMeta) {
    const stored = await getDailyArticleBackupContent(latestMeta.id);
    if (stored?.jsonContent) {
      triggerJsonDownload(stored.fileName, stored.jsonContent);
      return true;
    }
  }
  const fresh = await runDailyArticlesBackup({
    trigger: 'manual',
    includeFirebase: false,
    autoDownload: true,
  });
  return fresh.ok;
}
