import {
  fetchSupabaseCollectionList,
  fetchSupabaseDocById,
  isSupabaseConfigured,
  upsertSupabaseDocs,
} from './supabaseServer.js';

export interface ArticleCountryViewRecord {
  postId: string;
  title?: string;
  total: number;
  countries: Record<string, number>;
  updatedAt: string;
}

const POST_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const ISO_COUNTRY_REGEX = /^[A-Z]{2}$/;
const MAX_COUNTRIES_PER_POST = 60;
const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 min dedupe per IP+post per instance
const MAX_RATE_KEYS = 2000;

const localViewsStore: Map<string, ArticleCountryViewRecord> =
  (globalThis as any).__alifCountryViewsStore ||
  ((globalThis as any).__alifCountryViewsStore = new Map<string, ArticleCountryViewRecord>());

const recentViewRateMap: Map<string, number> =
  (globalThis as any).__alifCountryViewsRateMap ||
  ((globalThis as any).__alifCountryViewsRateMap = new Map<string, number>());

function sanitizePostId(raw: unknown): string | null {
  const s = String(raw || '').trim();
  return POST_ID_REGEX.test(s) ? s : null;
}

function sanitizeIsoCountry(raw: unknown): string {
  const s = String(raw || '').toUpperCase().trim();
  if (ISO_COUNTRY_REGEX.test(s)) return s;
  return 'XX';
}

function normalizeRecord(postId: string, raw: Record<string, any> | undefined): ArticleCountryViewRecord {
  const rawCountries =
    raw?.countries && typeof raw.countries === 'object' && !Array.isArray(raw.countries)
      ? raw.countries
      : {};
  const countries: Record<string, number> = {};
  let computedTotal = 0;
  for (const [k, v] of Object.entries(rawCountries)) {
    const code = sanitizeIsoCountry(k);
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) continue;
    countries[code] = (countries[code] || 0) + Math.round(n);
    computedTotal += Math.round(n);
  }
  const declaredTotal = Number(raw?.total);
  return {
    postId,
    title: typeof raw?.title === 'string' ? raw.title.slice(0, 220) : undefined,
    total: Number.isFinite(declaredTotal) && declaredTotal >= computedTotal ? Math.round(declaredTotal) : computedTotal,
    countries,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export async function recordArticleCountryView(options: {
  postId: unknown;
  title?: unknown;
  countryCode: unknown;
  ipKey?: string;
}): Promise<{ ok: true; skipped?: string; record?: ArticleCountryViewRecord } | { ok: false; error: string }> {
  const postId = sanitizePostId(options.postId);
  if (!postId) {
    return { ok: false, error: 'Invalid postId' };
  }

  const countryCode = sanitizeIsoCountry(options.countryCode);
  const now = Date.now();

  if (options.ipKey) {
    const rateKey = `${options.ipKey}|${postId}`;
    const prevTs = recentViewRateMap.get(rateKey) || 0;
    if (now - prevTs < RATE_WINDOW_MS) {
      return { ok: true, skipped: 'recent' };
    }
    if (recentViewRateMap.size >= MAX_RATE_KEYS) {
      const oldestKey = recentViewRateMap.keys().next().value;
      if (oldestKey) recentViewRateMap.delete(oldestKey);
    }
    recentViewRateMap.set(rateKey, now);
  }

  const docId = `cv_${postId}`;
  let existing: ArticleCountryViewRecord = localViewsStore.get(postId) || {
    postId,
    total: 0,
    countries: {},
    updatedAt: new Date(now).toISOString(),
  };

  if (isSupabaseConfigured()) {
    const sbRes = await fetchSupabaseDocById('logs', docId);
    if (sbRes.ok && sbRes.row?.data) {
      existing = normalizeRecord(postId, sbRes.row.data);
    }
  }

  const nextCountries: Record<string, number> = { ...existing.countries };
  const hasCode = Object.prototype.hasOwnProperty.call(nextCountries, countryCode);
  if (!hasCode && Object.keys(nextCountries).length >= MAX_COUNTRIES_PER_POST) {
    nextCountries.OT = (nextCountries.OT || 0) + 1;
  } else {
    nextCountries[countryCode] = (nextCountries[countryCode] || 0) + 1;
  }

  const cleanTitle =
    typeof options.title === 'string' && options.title.trim()
      ? options.title.trim().slice(0, 220)
      : existing.title;

  const updated: ArticleCountryViewRecord = {
    postId,
    ...(cleanTitle ? { title: cleanTitle } : {}),
    total: existing.total + 1,
    countries: nextCountries,
    updatedAt: new Date(now).toISOString(),
  };

  localViewsStore.set(postId, updated);

  if (isSupabaseConfigured()) {
    const upRes = await upsertSupabaseDocs([
      {
        collection: 'logs',
        docId,
        data: {
          id: docId,
          ...updated,
        },
        isDeleted: false,
        pendingFirebaseSync: false,
      },
    ]);
    if (!upRes.ok) {
      return { ok: true, skipped: 'storage_fallback', record: updated };
    }
  }

  return { ok: true, record: updated };
}

export async function getAllArticleCountryViews(
  postIdFilter?: string
): Promise<Record<string, ArticleCountryViewRecord>> {
  const result: Record<string, ArticleCountryViewRecord> = {};

  if (postIdFilter) {
    const cleanId = sanitizePostId(postIdFilter);
    if (!cleanId) return result;

    if (isSupabaseConfigured()) {
      const sbRes = await fetchSupabaseDocById('logs', `cv_${cleanId}`);
      if (sbRes.ok && sbRes.row?.data) {
        const normalized = normalizeRecord(cleanId, sbRes.row.data);
        localViewsStore.set(cleanId, normalized);
        result[cleanId] = normalized;
        return result;
      }
    }

    const mem = localViewsStore.get(cleanId);
    if (mem) result[cleanId] = mem;
    return result;
  }

  // Merge in-memory first (covers local dev or pending transient writes)
  for (const [pid, rec] of localViewsStore.entries()) {
    result[pid] = rec;
  }

  if (isSupabaseConfigured()) {
    const sbList = await fetchSupabaseCollectionList('logs', 'doc_id=like.cv_%25&limit=500');
    if (sbList.ok) {
      for (const row of sbList.rows) {
        const docId = String(row.doc_id || '');
        if (!docId.startsWith('cv_')) continue;
        const postId = sanitizePostId(docId.slice(3));
        if (!postId) continue;
        const normalized = normalizeRecord(postId, row.data);
        result[postId] = normalized;
        localViewsStore.set(postId, normalized);
      }
    }
  }

  return result;
}
