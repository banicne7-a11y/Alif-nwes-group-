import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import {
  fetchSupabaseArticleRaw,
  fetchSupabaseBackfillMeta,
  fetchSupabasePostsRaw,
  fetchSupabasePublicFeedRaw,
  fetchSupabasePublishedPostCount,
  isSupabaseConfigured,
  mirrorDocsToSupabaseInBackground,
  saveSupabaseBackfillMeta,
  upsertSupabaseDocs,
  type SupabaseBackfillMeta,
  type SupabaseDocWriteItem,
} from './supabaseServer.js';

const FEED_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes fresh when backed by Firestore (protects quota)
const SUPABASE_FEED_CACHE_TTL_MS = 15 * 1000; // 15 seconds fresh when backed by Supabase (instant refresh, 0 Firestore reads)
const ARTICLE_CACHE_TTL_MS = 60 * 1000; // 1 minute fresh per slug
const SECTION_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes fresh when backed by Firestore
const SUPABASE_SECTION_CACHE_TTL_MS = 15 * 1000; // 15 seconds fresh when backed by Supabase
const QUOTA_BACKOFF_MS = 15 * 60 * 1000; // 15 min circuit-breaker on 429
const MAX_ARTICLE_CACHE_ENTRIES = 120;
const MAX_SECTION_CACHE_ENTRIES = 80;

const POST_SUMMARY_SELECT_FIELDS = [
  'id',
  'title',
  'subtitle',
  'slug',
  'excerpt',
  'category',
  'categories',
  'tags',
  'authorId',
  'authorName',
  'authorAvatar',
  'status',
  'featuredImage',
  'imageCaption',
  'seo',
  'targetCountry',
  'isBreaking',
  'isTrending',
  'isHomepageSlider',
  'isEditorPick',
  'isFeatured',
  'isAiGenerated',
  'aiApprovalStatus',
  'views',
  'commentsCount',
  'sharesCount',
  'readTime',
  'readTimeMinutes',
  'createdAt',
  'publishedAt',
  'updatedAt',
];

function firestoreValueToJs(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if (val.stringValue !== undefined) return String(val.stringValue);
  if (val.integerValue !== undefined) return Number(val.integerValue);
  if (val.doubleValue !== undefined) return Number(val.doubleValue);
  if (val.booleanValue !== undefined) return Boolean(val.booleanValue);
  if (val.nullValue !== undefined) return null;
  if (val.arrayValue) {
    return Array.isArray(val.arrayValue.values)
      ? val.arrayValue.values.map((v: any) => firestoreValueToJs(v))
      : [];
  }
  if (val.mapValue) {
    return firestoreFieldsToObject(val.mapValue.fields);
  }
  return undefined;
}

function firestoreFieldsToObject(fields: Record<string, any> | undefined): Record<string, any> {
  const out: Record<string, any> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    const parsed = firestoreValueToJs(v);
    if (parsed !== undefined) out[k] = parsed;
  }
  return out;
}

function getFirestoreBaseUrl(): string {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents`;
}

function getDocIdFromName(name: string | undefined): string {
  const parts = String(name || '').split('/');
  return parts[parts.length - 1] || '';
}

export interface PublicFeedPayload {
  settings: Record<string, any> | null;
  footerConfig: Record<string, any> | null;
  posts: Array<Record<string, any>>;
  categories: Array<Record<string, any>>;
  pages: Array<Record<string, any>>;
  ads: Array<Record<string, any>>;
  comments: Array<Record<string, any>>;
  affiliateProducts: Array<Record<string, any>>;
  generatedAt: string;
  postsNextCursor?: string | null;
  postsHasMore?: boolean;
  stale?: boolean;
  quotaBlocked?: boolean;
  source?: 'firebase' | 'supabase' | 'cache';
}

export interface PostsPageCursor {
  updatedAt: string;
  id: string;
}

export interface PublicPostsPageResult {
  posts: Array<Record<string, any>>;
  nextCursor: string | null;
  hasMore: boolean;
  stale?: boolean;
  quotaBlocked?: boolean;
  source?: 'firebase' | 'supabase' | 'cache';
}

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

let feedCache: CacheEntry<PublicFeedPayload> | null = null;
let inFlightFeedPromise: Promise<{ ok: true; data: PublicFeedPayload } | { ok: false; quotaBlocked: boolean; error: string }> | null = null;
let quotaBlockedUntil = 0;

const articleCache = new Map<string, CacheEntry<Record<string, any> | null>>();
const postsPageCache = new Map<string, CacheEntry<PublicPostsPageResult>>();
const inFlightArticlePromises = new Map<
  string,
  Promise<{ ok: true; article: Record<string, any> | null; stale?: boolean } | { ok: false; quotaBlocked: boolean; error: string }>
>();

export function invalidatePublicFeedCache(): void {
  feedCache = null;
  articleCache.clear();
  postsPageCache.clear();
}

export interface BackfillResult {
  ran: boolean;
  done: boolean;
  synced: number;
  firebaseCount: number | null;
  supabaseCount: number | null;
  error?: string;
}

const BACKFILL_COMPLETE_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours once Supabase matches Firebase
const BACKFILL_ERROR_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes on non-quota error
const BACKFILL_STEP_COOLDOWN_MS = 2500; // brief pause between multi-call sweeps

let inFlightBackfillPromise: Promise<BackfillResult> | null = null;
let lastMemoryBackfillCheckAt = 0;
let lastMemoryBackfillDone = false;

export async function countFirestorePublishedPosts(): Promise<
  { ok: true; count: number } | { ok: false; quotaBlocked: boolean; error: string }
> {
  const url = `${getFirestoreBaseUrl()}:runAggregationQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredAggregationQuery: {
        structuredQuery: {
          from: [{ collectionId: 'posts' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
        },
        aggregations: [{ alias: 'total', count: {} }],
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const quota = isQuotaError(res.status, errText);
    if (quota) tripQuotaBackoff();
    return { ok: false, quotaBlocked: quota, error: `Firestore count HTTP ${res.status}` };
  }
  const rows: any[] = await res.json().catch(() => []);
  const rawTotal = rows?.[0]?.result?.aggregateFields?.total?.integerValue;
  const count = Number(rawTotal);
  return { ok: true, count: Number.isFinite(count) ? count : 0 };
}

/**
 * Automatically copies missing published articles from Firebase Firestore -> Supabase in small,
 * resumable read-only batches (strictly NEVER modifies or deletes Firebase data).
 * Costs only 1 aggregation read unit once caught up.
 */
export async function ensureSupabasePublishedPostsSynced(options: {
  maxBatches?: number;
  batchSize?: number;
  forceCheck?: boolean;
} = {}): Promise<BackfillResult> {
  if (!isSupabaseConfigured()) {
    return { ran: false, done: false, synced: 0, firebaseCount: null, supabaseCount: null };
  }
  const now = Date.now();
  if (now < quotaBlockedUntil) {
    return {
      ran: false,
      done: false,
      synced: 0,
      firebaseCount: null,
      supabaseCount: null,
      error: 'Firestore quota backoff active',
    };
  }
  if (!options.forceCheck && lastMemoryBackfillDone && now - lastMemoryBackfillCheckAt < BACKFILL_COMPLETE_COOLDOWN_MS) {
    return { ran: false, done: true, synced: 0, firebaseCount: null, supabaseCount: null };
  }
  if (!options.forceCheck && !lastMemoryBackfillDone && now - lastMemoryBackfillCheckAt < BACKFILL_STEP_COOLDOWN_MS) {
    return { ran: false, done: false, synced: 0, firebaseCount: null, supabaseCount: null };
  }
  if (inFlightBackfillPromise) {
    return inFlightBackfillPromise;
  }

  const maxBatches = Math.min(4, Math.max(1, options.maxBatches || 2));
  const batchSize = Math.min(25, Math.max(5, options.batchSize || 20));

  inFlightBackfillPromise = (async (): Promise<BackfillResult> => {
    try {
      const [supabaseCount, prevMeta] = await Promise.all([
        fetchSupabasePublishedPostCount(),
        fetchSupabaseBackfillMeta(),
      ]);

      const checkNow = Date.now();
      if (supabaseCount === null) {
        return {
          ran: false,
          done: false,
          synced: 0,
          firebaseCount: null,
          supabaseCount: null,
          error: 'Supabase count unavailable',
        };
      }

      if (!options.forceCheck && prevMeta) {
        const lastErrMs = prevMeta.lastErrorAt ? Date.parse(prevMeta.lastErrorAt) : 0;
        if (lastErrMs && checkNow - lastErrMs < BACKFILL_ERROR_COOLDOWN_MS && !prevMeta.lastDocName) {
          lastMemoryBackfillCheckAt = checkNow;
          return {
            ran: false,
            done: false,
            synced: 0,
            firebaseCount: prevMeta.lastFirebaseCount || null,
            supabaseCount,
          };
        }
        const completedMs = prevMeta.completedAt ? Date.parse(prevMeta.completedAt) : 0;
        if (
          completedMs &&
          checkNow - completedMs < BACKFILL_COMPLETE_COOLDOWN_MS &&
          prevMeta.lastFirebaseCount > 0 &&
          supabaseCount >= prevMeta.lastFirebaseCount
        ) {
          lastMemoryBackfillCheckAt = checkNow;
          lastMemoryBackfillDone = true;
          return {
            ran: false,
            done: true,
            synced: 0,
            firebaseCount: prevMeta.lastFirebaseCount,
            supabaseCount,
          };
        }
      }

      const fbCountRes = await countFirestorePublishedPosts();
      if (!fbCountRes.ok) {
        lastMemoryBackfillCheckAt = Date.now();
        await saveSupabaseBackfillMeta({
          lastDocName: prevMeta?.lastDocName || '',
          lastCheckAt: new Date().toISOString(),
          lastErrorAt: new Date().toISOString(),
          lastError: fbCountRes.error,
          completedAt: '',
          lastFirebaseCount: prevMeta?.lastFirebaseCount || 0,
          lastSupabaseCount: supabaseCount,
          totalSynced: prevMeta?.totalSynced || 0,
        }).catch(() => {});
        return {
          ran: true,
          done: false,
          synced: 0,
          firebaseCount: null,
          supabaseCount,
          error: fbCountRes.error,
        };
      }

      const firebaseCount = fbCountRes.count;
      if (supabaseCount >= firebaseCount) {
        lastMemoryBackfillCheckAt = Date.now();
        lastMemoryBackfillDone = true;
        await saveSupabaseBackfillMeta({
          lastDocName: '',
          lastCheckAt: new Date().toISOString(),
          lastErrorAt: '',
          lastError: '',
          completedAt: new Date().toISOString(),
          lastFirebaseCount: firebaseCount,
          lastSupabaseCount: supabaseCount,
          totalSynced: prevMeta?.totalSynced || 0,
        }).catch(() => {});
        return { ran: true, done: true, synced: 0, firebaseCount, supabaseCount };
      }

      // If previous sweep marked done yet Supabase still has fewer rows, restart cleanly from beginning
      let lastDocName = prevMeta?.completedAt ? '' : prevMeta?.lastDocName || '';
      let synced = 0;
      let done = false;

      for (let batchIdx = 0; batchIdx < maxBatches; batchIdx++) {
        const structuredQuery: Record<string, any> = {
          from: [{ collectionId: 'posts' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
          limit: batchSize,
        };
        if (lastDocName) {
          structuredQuery.startAt = {
            before: false,
            values: [{ referenceValue: lastDocName }],
          };
        }

        const qUrl = `${getFirestoreBaseUrl()}:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
        const qRes = await fetch(qUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ structuredQuery }),
        });
        if (!qRes.ok) {
          const errText = await qRes.text().catch(() => '');
          if (isQuotaError(qRes.status, errText)) tripQuotaBackoff();
          const errMsg = `Firestore backfill query HTTP ${qRes.status}`;
          lastMemoryBackfillCheckAt = Date.now();
          await saveSupabaseBackfillMeta({
            lastDocName,
            lastCheckAt: new Date().toISOString(),
            lastErrorAt: new Date().toISOString(),
            lastError: errMsg,
            completedAt: '',
            lastFirebaseCount: firebaseCount,
            lastSupabaseCount: supabaseCount + synced,
            totalSynced: (prevMeta?.totalSynced || 0) + synced,
          }).catch(() => {});
          if (synced > 0) invalidatePublicFeedCache();
          return { ran: true, done: false, synced, firebaseCount, supabaseCount, error: errMsg };
        }

        const rows: any[] = await qRes.json().catch(() => []);
        const validDocs = (Array.isArray(rows) ? rows : []).filter((r) => r?.document?.fields && r?.document?.name);

        if (validDocs.length === 0) {
          done = true;
          lastDocName = '';
          break;
        }

        const writeItems: SupabaseDocWriteItem[] = validDocs.map((r) => {
          const docName = String(r.document.name);
          const docId = getDocIdFromName(docName);
          const data = firestoreFieldsToObject(r.document.fields);
          return {
            collection: 'posts',
            docId,
            data: { ...data, id: data.id || docId },
            isDeleted: false,
            pendingFirebaseSync: false,
          };
        });

        // Upsert in small chunks of 10 to keep HTTP payloads well under limits
        for (let i = 0; i < writeItems.length; i += 10) {
          const chunk = writeItems.slice(i, i + 10);
          const upRes = await upsertSupabaseDocs(chunk);
          if (!upRes.ok) {
            lastMemoryBackfillCheckAt = Date.now();
            await saveSupabaseBackfillMeta({
              lastDocName,
              lastCheckAt: new Date().toISOString(),
              lastErrorAt: new Date().toISOString(),
              lastError: upRes.error,
              completedAt: '',
              lastFirebaseCount: firebaseCount,
              lastSupabaseCount: supabaseCount + synced,
              totalSynced: (prevMeta?.totalSynced || 0) + synced,
            }).catch(() => {});
            if (synced > 0) invalidatePublicFeedCache();
            return { ran: true, done: false, synced, firebaseCount, supabaseCount, error: upRes.error };
          }
          synced += upRes.count;
        }

        lastDocName = String(validDocs[validDocs.length - 1].document.name);
        if (validDocs.length < batchSize) {
          done = true;
          lastDocName = '';
          break;
        }
      }

      if (synced > 0) {
        invalidatePublicFeedCache();
      }

      const nextMeta: SupabaseBackfillMeta = {
        lastDocName,
        lastCheckAt: new Date().toISOString(),
        lastErrorAt: '',
        lastError: '',
        completedAt: done ? new Date().toISOString() : '',
        lastFirebaseCount: firebaseCount,
        lastSupabaseCount: Math.max(supabaseCount, supabaseCount + synced),
        totalSynced: (prevMeta?.totalSynced || 0) + synced,
      };
      await saveSupabaseBackfillMeta(nextMeta).catch(() => {});

      lastMemoryBackfillCheckAt = Date.now();
      lastMemoryBackfillDone = done;
      return { ran: true, done, synced, firebaseCount, supabaseCount: nextMeta.lastSupabaseCount };
    } catch (err: any) {
      lastMemoryBackfillCheckAt = Date.now();
      return {
        ran: true,
        done: false,
        synced: 0,
        firebaseCount: null,
        supabaseCount: null,
        error: err?.message || 'Backfill failed',
      };
    } finally {
      inFlightBackfillPromise = null;
    }
  })();

  return inFlightBackfillPromise;
}

function encodeCursor(cursor: PostsPageCursor): string {
  try {
    return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
  } catch {
    return '';
  }
}

function decodeCursor(raw: string | undefined | null): PostsPageCursor | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (parsed && typeof parsed.updatedAt === 'string' && typeof parsed.id === 'string') {
      return { updatedAt: parsed.updatedAt, id: parsed.id };
    }
  } catch {
    return null;
  }
  return null;
}

function buildPostDocumentRef(docId: string): string {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `projects/${projectId}/databases/${databaseId}/documents/posts/${docId}`;
}

function isQuotaError(status: number, bodyText: string): boolean {
  return status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(bodyText);
}

function tripQuotaBackoff(): void {
  quotaBlockedUntil = Date.now() + QUOTA_BACKOFF_MS;
}

async function runStructuredQuery(
  structuredQuery: Record<string, any>
): Promise<{ ok: true; docs: Array<{ id: string; data: Record<string, any> }> } | { ok: false; quotaBlocked: boolean; indexMissing?: boolean; error: string }> {
  const url = `${getFirestoreBaseUrl()}:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const quota = isQuotaError(res.status, errText);
    const indexMissing = res.status === 400 && /FAILED_PRECONDITION|requires an index|index/i.test(errText);
    if (quota) tripQuotaBackoff();
    return {
      ok: false,
      quotaBlocked: quota,
      indexMissing,
      error: `Firestore query HTTP ${res.status}`,
    };
  }

  const rows: any[] = await res.json();
  const docs = (Array.isArray(rows) ? rows : [])
    .filter((r) => r?.document?.fields)
    .map((r) => ({
      id: getDocIdFromName(r.document.name),
      data: firestoreFieldsToObject(r.document.fields),
    }));

  return { ok: true, docs };
}

async function runBoundedPublishedPostsQuery(options: {
  pageSize: number;
  cursor?: PostsPageCursor | null;
  extraFilter?: Record<string, any>;
}): Promise<
  | { ok: true; docs: Array<{ id: string; data: Record<string, any> }>; hasMore: boolean; nextCursor: string | null }
  | { ok: false; quotaBlocked: boolean; error: string }
> {
  const safeLimit = Math.min(10, Math.max(1, options.pageSize));
  const fetchLimit = safeLimit + 1;
  const statusFilter = {
    fieldFilter: {
      field: { fieldPath: 'status' },
      op: 'EQUAL',
      value: { stringValue: 'published' },
    },
  };
  const where = options.extraFilter
    ? {
        compositeFilter: {
          op: 'AND',
          filters: [statusFilter, options.extraFilter],
        },
      }
    : statusFilter;

  const primaryQuery: Record<string, any> = {
    select: {
      fields: POST_SUMMARY_SELECT_FIELDS.map((fieldPath) => ({ fieldPath })),
    },
    from: [{ collectionId: 'posts' }],
    where,
    orderBy: [
      { field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' },
      { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
    ],
    limit: fetchLimit,
  };

  if (options.cursor) {
    primaryQuery.startAt = {
      before: false,
      values: [
        { stringValue: options.cursor.updatedAt },
        { referenceValue: buildPostDocumentRef(options.cursor.id) },
      ],
    };
  }

  let res = await runStructuredQuery(primaryQuery);
  if (!res.ok && res.indexMissing && !options.cursor) {
    // Fallback without composite orderBy if index is not yet created — still strictly bounded by limit()
    res = await runStructuredQuery({
      select: {
        fields: POST_SUMMARY_SELECT_FIELDS.map((fieldPath) => ({ fieldPath })),
      },
      from: [{ collectionId: 'posts' }],
      where,
      limit: fetchLimit,
    });
  }

  if (!res.ok) {
    return { ok: false, quotaBlocked: res.quotaBlocked, error: res.error };
  }

  const hasMore = res.docs.length > safeLimit;
  const slice = hasMore ? res.docs.slice(0, safeLimit) : res.docs;
  const last = slice.length > 0 ? slice[slice.length - 1] : null;
  const nextCursor =
    hasMore && last
      ? encodeCursor({
          updatedAt: String(last.data.updatedAt || last.data.publishedAt || ''),
          id: last.id,
        })
      : null;

  return { ok: true, docs: slice, hasMore, nextCursor };
}

async function listCollectionDocs(
  collectionId: string,
  pageSize: number
): Promise<{ ok: true; docs: Array<{ id: string; data: Record<string, any> }> } | { ok: false; quotaBlocked: boolean; error: string }> {
  const url = `${getFirestoreBaseUrl()}/${encodeURIComponent(collectionId)}?pageSize=${pageSize}&key=${encodeURIComponent(
    firebaseConfig.apiKey
  )}`;
  const res = await fetch(url);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const quota = isQuotaError(res.status, errText);
    if (quota) tripQuotaBackoff();
    return {
      ok: false,
      quotaBlocked: quota,
      error: `Firestore list ${collectionId} HTTP ${res.status}`,
    };
  }
  const json: any = await res.json();
  const rawDocs = Array.isArray(json?.documents) ? json.documents : [];
  const docs = rawDocs
    .filter((d: any) => d?.fields)
    .map((d: any) => ({
      id: getDocIdFromName(d.name),
      data: firestoreFieldsToObject(d.fields),
    }));
  return { ok: true, docs };
}

function mapPostObject(raw: Record<string, any>, fallbackId: string, includeBody: boolean): Record<string, any> {
  const id = String(raw.id || fallbackId);
  const category = String(
    raw.category || (Array.isArray(raw.categories) && raw.categories[0]) || 'General'
  );
  const categories =
    Array.isArray(raw.categories) && raw.categories.length > 0 ? raw.categories : [category];

  const base: Record<string, any> = {
    ...raw,
    id,
    slug: String(raw.slug || id),
    title: String(raw.title || 'Untitled'),
    subtitle: String(raw.subtitle || ''),
    excerpt: String(raw.excerpt || raw.subtitle || raw.title || ''),
    category,
    categories,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    author: raw.author || {
      id: String(raw.authorId || 'u-1'),
      name: String(raw.authorName || 'Editorial Desk'),
      avatar:
        String(raw.authorAvatar || '') ||
        'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=100&auto=format&fit=crop&q=80',
      role: 'Administrator',
    },
    isFeatured: Boolean(raw.isFeatured),
    isBreaking: Boolean(raw.isBreaking),
    isTrending: Boolean(raw.isTrending),
    isHomepageSlider: Boolean(raw.isHomepageSlider),
    isEditorPick: Boolean(raw.isEditorPick),
    sharesCount: Number(raw.sharesCount) || 0,
    views: Number(raw.views) || 0,
    commentsCount: Number(raw.commentsCount) || 0,
    aiApprovalStatus: raw.aiApprovalStatus || 'approved',
    targetCountry: raw.targetCountry || undefined,
    publishedAt: String(raw.publishedAt || raw.createdAt || raw.updatedAt || ''),
    updatedAt: String(raw.updatedAt || raw.publishedAt || ''),
  };

  if (includeBody) {
    base.content = String(raw.content || '');
    base.blocks = Array.isArray(raw.blocks) ? raw.blocks : [];
  } else {
    base.content = '';
    base.blocks = [];
  }

  return base;
}

function mapAffiliateObject(raw: Record<string, any>, fallbackId: string): Record<string, any> {
  return {
    id: String(raw.id || fallbackId),
    title: String(raw.title || 'Amazon Product'),
    description: String(raw.description || ''),
    amazonUrl: String(raw.amazonUrl || ''),
    imageUrl: String(raw.imageUrl || ''),
    category: String(raw.category || 'Recommended Gear'),
    brand: String(raw.brand || ''),
    price: String(raw.price || ''),
    originalPrice: String(raw.originalPrice || ''),
    badgeText: String(raw.badgeText || ''),
    asin: String(raw.asin || ''),
    rating:
      raw.rating !== undefined && Number.isFinite(Number(raw.rating))
        ? Math.min(5, Math.max(0, Number(raw.rating)))
        : undefined,
    reviewCount:
      raw.reviewCount !== undefined && Number.isFinite(Number(raw.reviewCount))
        ? Math.max(0, Math.round(Number(raw.reviewCount)))
        : undefined,
    isFeatured: Boolean(raw.isFeatured),
    status: raw.status === 'draft' ? 'draft' : 'published',
    clicks: Number(raw.clicks) || 0,
    sortOrder: Number(raw.sortOrder) || 0,
    createdAt: String(raw.createdAt || ''),
    updatedAt: String(raw.updatedAt || ''),
  };
}

export async function getPublicFeedData(): Promise<
  { ok: true; data: PublicFeedPayload } | { ok: false; quotaBlocked: boolean; error: string }
> {
  const now = Date.now();
  if (feedCache) {
    const ttl = feedCache.data.source === 'supabase' ? SUPABASE_FEED_CACHE_TTL_MS : FEED_CACHE_TTL_MS;
    if (now - feedCache.fetchedAt < ttl) {
      return { ok: true, data: feedCache.data };
    }
  }

  if (isSupabaseConfigured()) {
    // Auto-sync missing published articles from Firebase -> Supabase in safe small batches (read-only on Firebase)
    try {
      await Promise.race([
        ensureSupabasePublishedPostsSynced({ maxBatches: 2, batchSize: 20 }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
    } catch {
      // Non-fatal: still serve existing Supabase feed immediately
    }
    const sbFeed = await tryBuildSupabaseFeed();
    if (sbFeed) {
      feedCache = { data: sbFeed, fetchedAt: Date.now() };
      return { ok: true, data: sbFeed };
    }
  }

  if (now < quotaBlockedUntil) {
    if (feedCache) {
      return { ok: true, data: { ...feedCache.data, stale: true, quotaBlocked: true, source: 'cache' } };
    }
    return { ok: false, quotaBlocked: true, error: 'Firestore quota temporarily exhausted' };
  }

  if (inFlightFeedPromise) {
    return inFlightFeedPromise;
  }

  inFlightFeedPromise = (async () => {
    try {
      const [cfgRes, postsRes, catsRes, pagesRes, adsRes, commentsRes, affRes] = await Promise.all([
        listCollectionDocs('config', 5),
        runBoundedPublishedPostsQuery({ pageSize: 10 }),
        listCollectionDocs('categories', 25),
        runStructuredQuery({
          from: [{ collectionId: 'pages' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          limit: 15,
        }),
        listCollectionDocs('ads', 15),
        runStructuredQuery({
          from: [{ collectionId: 'comments' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'approved' },
            },
          },
          limit: 20,
        }),
        runStructuredQuery({
          from: [{ collectionId: 'affiliate_products' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          limit: 20,
        }),
      ]);

      const anyQuota =
        (!cfgRes.ok && cfgRes.quotaBlocked) ||
        (!postsRes.ok && postsRes.quotaBlocked) ||
        (!catsRes.ok && catsRes.quotaBlocked) ||
        (!pagesRes.ok && pagesRes.quotaBlocked) ||
        (!adsRes.ok && adsRes.quotaBlocked) ||
        (!commentsRes.ok && commentsRes.quotaBlocked) ||
        (!affRes.ok && affRes.quotaBlocked);

      const allFailed =
        !cfgRes.ok && !postsRes.ok && !catsRes.ok && !pagesRes.ok && !adsRes.ok && !commentsRes.ok && !affRes.ok;

      if (allFailed || (anyQuota && !postsRes.ok)) {
        if (isSupabaseConfigured()) {
          const sbFeed = await tryBuildSupabaseFeed();
          if (sbFeed) {
            feedCache = { data: sbFeed, fetchedAt: Date.now() };
            return { ok: true as const, data: sbFeed };
          }
        }
        if (feedCache) {
          return { ok: true as const, data: { ...feedCache.data, stale: true, source: 'cache' as const } };
        }
        return {
          ok: false as const,
          quotaBlocked: anyQuota,
          error: anyQuota ? 'Firestore quota temporarily exhausted' : 'Failed to load public feed',
        };
      }

      let settings: Record<string, any> | null = feedCache?.data.settings ?? null;
      let footerConfig: Record<string, any> | null = feedCache?.data.footerConfig ?? null;
      if (cfgRes.ok) {
        for (const d of cfgRes.docs) {
          if (d.id === 'site_settings') {
            settings = d.data;
          } else if (d.id === 'footer_config') {
            footerConfig = {
              aboutText: d.data.aboutText || '',
              publisherText: d.data.publisherText || '',
              copyrightText: d.data.copyrightText || '',
              columns: Array.isArray(d.data.columns) ? d.data.columns : [],
            };
          }
        }
      }

      const posts = postsRes.ok
        ? postsRes.docs
            .map((d) => mapPostObject(d.data, d.id, false))
            .sort((a, b) =>
              String(b.updatedAt || b.publishedAt || '').localeCompare(String(a.updatedAt || a.publishedAt || ''))
            )
        : feedCache?.data.posts ?? [];

      const categories = catsRes.ok
        ? catsRes.docs.map((d) => ({ ...d.data, id: d.data.id || d.id }))
        : feedCache?.data.categories ?? [];

      const pages = pagesRes.ok
        ? pagesRes.docs.map((d) => ({ ...d.data, id: d.data.id || d.id }))
        : feedCache?.data.pages ?? [];

      const ads = adsRes.ok
        ? adsRes.docs.map((d) => ({ ...d.data, id: d.data.id || d.id }))
        : feedCache?.data.ads ?? [];

      const comments = commentsRes.ok
        ? commentsRes.docs.map((d) => {
            const safe: Record<string, any> = { ...d.data, id: d.data.id || d.id };
            delete safe.authorEmail;
            return safe;
          })
        : feedCache?.data.comments ?? [];

      const affiliateProducts = affRes.ok
        ? affRes.docs
            .map((d) => mapAffiliateObject(d.data, d.id))
            .sort((a, b) => {
              if (Boolean(b.isFeatured) !== Boolean(a.isFeatured)) return b.isFeatured ? 1 : -1;
              return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
            })
        : feedCache?.data.affiliateProducts ?? [];

      const payload: PublicFeedPayload = {
        settings,
        footerConfig,
        posts,
        categories,
        pages,
        ads,
        comments,
        affiliateProducts,
        generatedAt: new Date().toISOString(),
        postsNextCursor: postsRes.ok ? postsRes.nextCursor : feedCache?.data.postsNextCursor ?? null,
        postsHasMore: postsRes.ok ? postsRes.hasMore : feedCache?.data.postsHasMore ?? false,
        stale: anyQuota ? true : undefined,
        quotaBlocked: anyQuota ? true : undefined,
        source: 'firebase',
      };

      // Silently keep Supabase warm with non-body collections (full posts are mirrored on write/article read)
      if (isSupabaseConfigured()) {
        const mirrorBatch: SupabaseDocWriteItem[] = [];
        if (cfgRes.ok) {
          for (const d of cfgRes.docs) {
            mirrorBatch.push({ collection: 'config', docId: d.id, data: d.data, pendingFirebaseSync: false });
          }
        }
        if (catsRes.ok) {
          for (const d of catsRes.docs) {
            mirrorBatch.push({ collection: 'categories', docId: d.id, data: d.data, pendingFirebaseSync: false });
          }
        }
        if (pagesRes.ok) {
          for (const d of pagesRes.docs) {
            mirrorBatch.push({ collection: 'pages', docId: d.id, data: d.data, pendingFirebaseSync: false });
          }
        }
        if (adsRes.ok) {
          for (const d of adsRes.docs) {
            mirrorBatch.push({ collection: 'ads', docId: d.id, data: d.data, pendingFirebaseSync: false });
          }
        }
        if (affRes.ok) {
          for (const d of affRes.docs) {
            mirrorBatch.push({ collection: 'affiliate_products', docId: d.id, data: d.data, pendingFirebaseSync: false });
          }
        }
        if (mirrorBatch.length > 0) {
          mirrorDocsToSupabaseInBackground(mirrorBatch);
        }
      }

      feedCache = { data: payload, fetchedAt: Date.now() };
      return { ok: true as const, data: payload };
    } catch (err: any) {
      if (isSupabaseConfigured()) {
        const sbFeed = await tryBuildSupabaseFeed();
        if (sbFeed) {
          feedCache = { data: sbFeed, fetchedAt: Date.now() };
          return { ok: true as const, data: sbFeed };
        }
      }
      if (feedCache) {
        return { ok: true as const, data: { ...feedCache.data, stale: true, source: 'cache' as const } };
      }
      return {
        ok: false as const,
        quotaBlocked: false,
        error: err?.message || 'Unknown public feed error',
      };
    } finally {
      inFlightFeedPromise = null;
    }
  })();

  return inFlightFeedPromise;
}

export async function getPublicArticleBySlug(rawSlug: string): Promise<
  | { ok: true; article: Record<string, any> | null; stale?: boolean }
  | { ok: false; quotaBlocked: boolean; error: string }
> {
  const slug = String(rawSlug || '').trim().slice(0, 300);
  if (!slug || !/^[a-zA-Z0-9._-]+$/.test(slug)) {
    return { ok: true, article: null };
  }

  const now = Date.now();
  const cached = articleCache.get(slug);
  if (cached && now - cached.fetchedAt < ARTICLE_CACHE_TTL_MS) {
    return { ok: true, article: cached.data };
  }

  if (isSupabaseConfigured()) {
    const sbArticle = await fetchSupabaseArticleRaw(slug);
    if (sbArticle.ok && sbArticle.row?.data) {
      const mapped = mapPostObject(sbArticle.row.data, String(sbArticle.row.doc_id || slug), true);
      if (articleCache.size >= MAX_ARTICLE_CACHE_ENTRIES) {
        const oldestKey = articleCache.keys().next().value;
        if (oldestKey) articleCache.delete(oldestKey);
      }
      articleCache.set(slug, { data: mapped, fetchedAt: Date.now() });
      return { ok: true, article: mapped };
    }
  }

  if (now < quotaBlockedUntil) {
    if (cached) {
      return { ok: true, article: cached.data, stale: true };
    }
    return { ok: false, quotaBlocked: true, error: 'Firestore quota temporarily exhausted' };
  }

  const existingPromise = inFlightArticlePromises.get(slug);
  if (existingPromise) {
    return existingPromise;
  }

  const fetchPromise = (async () => {
    try {
      const bySlug = await runStructuredQuery({
        from: [{ collectionId: 'posts' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'slug' },
            op: 'EQUAL',
            value: { stringValue: slug },
          },
        },
        limit: 1,
      });

      if (!bySlug.ok) {
        if (isSupabaseConfigured()) {
          const sbArticle = await fetchSupabaseArticleRaw(slug);
          if (sbArticle.ok && sbArticle.row?.data) {
            const mapped = mapPostObject(sbArticle.row.data, String(sbArticle.row.doc_id || slug), true);
            articleCache.set(slug, { data: mapped, fetchedAt: Date.now() });
            return { ok: true as const, article: mapped };
          }
        }
        if (cached) {
          return { ok: true as const, article: cached.data, stale: true };
        }
        return { ok: false as const, quotaBlocked: bySlug.quotaBlocked, error: bySlug.error };
      }

      let foundDoc = bySlug.docs[0] || null;
      if (!foundDoc) {
        const directRes = await fetch(
          `${getFirestoreBaseUrl()}/posts/${encodeURIComponent(slug)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`
        );
        if (directRes.ok) {
          const json: any = await directRes.json();
          if (json?.fields) {
            foundDoc = {
              id: getDocIdFromName(json.name) || slug,
              data: firestoreFieldsToObject(json.fields),
            };
          }
        } else if (directRes.status !== 404) {
          const errText = await directRes.text().catch(() => '');
          if (isQuotaError(directRes.status, errText)) {
            tripQuotaBackoff();
            if (isSupabaseConfigured()) {
              const sbArticle = await fetchSupabaseArticleRaw(slug);
              if (sbArticle.ok && sbArticle.row?.data) {
                const mapped = mapPostObject(sbArticle.row.data, String(sbArticle.row.doc_id || slug), true);
                articleCache.set(slug, { data: mapped, fetchedAt: Date.now() });
                return { ok: true as const, article: mapped };
              }
            }
            if (cached) return { ok: true as const, article: cached.data, stale: true };
            return { ok: false as const, quotaBlocked: true, error: 'Firestore quota temporarily exhausted' };
          }
        }
      }

      const mapped =
        foundDoc && foundDoc.data.status === 'published'
          ? mapPostObject(foundDoc.data, foundDoc.id, true)
          : null;

      if (foundDoc && mapped && isSupabaseConfigured()) {
        mirrorDocsToSupabaseInBackground([
          { collection: 'posts', docId: foundDoc.id, data: foundDoc.data, pendingFirebaseSync: false },
        ]);
      }

      if (articleCache.size >= MAX_ARTICLE_CACHE_ENTRIES) {
        const oldestKey = articleCache.keys().next().value;
        if (oldestKey) articleCache.delete(oldestKey);
      }
      articleCache.set(slug, { data: mapped, fetchedAt: Date.now() });

      return { ok: true as const, article: mapped };
    } catch (err: any) {
      if (isSupabaseConfigured()) {
        const sbArticle = await fetchSupabaseArticleRaw(slug);
        if (sbArticle.ok && sbArticle.row?.data) {
          const mapped = mapPostObject(sbArticle.row.data, String(sbArticle.row.doc_id || slug), true);
          articleCache.set(slug, { data: mapped, fetchedAt: Date.now() });
          return { ok: true as const, article: mapped };
        }
      }
      if (cached) {
        return { ok: true as const, article: cached.data, stale: true };
      }
      return { ok: false as const, quotaBlocked: false, error: err?.message || 'Article fetch failed' };
    } finally {
      inFlightArticlePromises.delete(slug);
    }
  })();

  inFlightArticlePromises.set(slug, fetchPromise);
  return fetchPromise;
}

export async function getPublicPostsPage(options: {
  section?: string;
  category?: string;
  cursor?: string | null;
  limit?: number;
  excludeId?: string;
}): Promise<
  | { ok: true; data: PublicPostsPageResult }
  | { ok: false; quotaBlocked: boolean; error: string }
> {
  const section = String(options.section || 'latest').toLowerCase();
  const category = String(options.category || '').trim();
  const excludeId = String(options.excludeId || '').trim();
  const decodedCursor = decodeCursor(options.cursor);

  const requestedLimit = Number(options.limit) || (section === 'breaking' ? 5 : section === 'trending' ? 6 : section === 'related' ? 6 : 10);
  const maxAllowed =
    section === 'breaking' ? 5 : section === 'trending' ? 6 : section === 'related' ? 6 : 10;
  const pageSize = Math.min(maxAllowed, Math.max(1, requestedLimit));

  const cacheKey = `${section}|${category.toLowerCase()}|${options.cursor || ''}|${pageSize}|${excludeId}`;
  const now = Date.now();
  const cached = postsPageCache.get(cacheKey);
  if (cached) {
    const ttl = cached.data.source === 'supabase' ? SUPABASE_SECTION_CACHE_TTL_MS : SECTION_CACHE_TTL_MS;
    if (now - cached.fetchedAt < ttl) {
      return { ok: true, data: cached.data };
    }
  }

  if (isSupabaseConfigured()) {
    const sbPage = await tryBuildSupabasePostsPage({ pageSize, cursor: decodedCursor, section, category, excludeId });
    if (sbPage && (sbPage.posts.length > 0 || Boolean(decodedCursor))) {
      if (postsPageCache.size >= MAX_SECTION_CACHE_ENTRIES) {
        const oldestKey = postsPageCache.keys().next().value;
        if (oldestKey) postsPageCache.delete(oldestKey);
      }
      postsPageCache.set(cacheKey, { data: sbPage, fetchedAt: Date.now() });
      return { ok: true, data: sbPage };
    }
  }

  if (now < quotaBlockedUntil) {
    if (cached) {
      return { ok: true, data: { ...cached.data, stale: true, quotaBlocked: true, source: 'cache' } };
    }
    return { ok: false, quotaBlocked: true, error: 'Firestore quota temporarily exhausted' };
  }

  let extraFilter: Record<string, any> | undefined;
  if (section === 'breaking') {
    extraFilter = {
      fieldFilter: {
        field: { fieldPath: 'isBreaking' },
        op: 'EQUAL',
        value: { booleanValue: true },
      },
    };
  } else if (section === 'trending') {
    extraFilter = {
      fieldFilter: {
        field: { fieldPath: 'isTrending' },
        op: 'EQUAL',
        value: { booleanValue: true },
      },
    };
  } else if ((section === 'category' || section === 'related') && category) {
    extraFilter = {
      fieldFilter: {
        field: { fieldPath: 'categories' },
        op: 'ARRAY_CONTAINS',
        value: { stringValue: category },
      },
    };
  }

  const res = await runBoundedPublishedPostsQuery({
    pageSize,
    cursor: decodedCursor,
    extraFilter,
  });

  if (!res.ok) {
    if (isSupabaseConfigured()) {
      const sbPage = await tryBuildSupabasePostsPage({ pageSize, cursor: decodedCursor, section, category, excludeId });
      if (sbPage) {
        postsPageCache.set(cacheKey, { data: sbPage, fetchedAt: Date.now() });
        return { ok: true, data: sbPage };
      }
    }
    if (cached) {
      return { ok: true, data: { ...cached.data, stale: true, quotaBlocked: res.quotaBlocked, source: 'cache' } };
    }
    return { ok: false, quotaBlocked: res.quotaBlocked, error: res.error };
  }

  const posts = res.docs
    .map((d) => mapPostObject(d.data, d.id, false))
    .filter((p) => !excludeId || p.id !== excludeId)
    .slice(0, pageSize);

  const result: PublicPostsPageResult = {
    posts,
    nextCursor: res.nextCursor,
    hasMore: res.hasMore,
    source: 'firebase',
  };

  if (postsPageCache.size >= MAX_SECTION_CACHE_ENTRIES) {
    const oldestKey = postsPageCache.keys().next().value;
    if (oldestKey) postsPageCache.delete(oldestKey);
  }
  postsPageCache.set(cacheKey, { data: result, fetchedAt: Date.now() });

  return { ok: true, data: result };
}

async function tryBuildSupabaseFeed(): Promise<PublicFeedPayload | null> {
  const sb = await fetchSupabasePublicFeedRaw();
  if (!sb.ok) return null;
  if (
    sb.postRows.length === 0 &&
    sb.cfgRows.length === 0 &&
    sb.catRows.length === 0 &&
    sb.pageRows.length === 0 &&
    sb.affRows.length === 0
  ) {
    return null;
  }

  let settings: Record<string, any> | null = null;
  let footerConfig: Record<string, any> | null = null;
  for (const r of sb.cfgRows) {
    const data = r.data || {};
    if (r.doc_id === 'site_settings') {
      settings = data;
    } else if (r.doc_id === 'footer_config') {
      footerConfig = {
        aboutText: data.aboutText || '',
        publisherText: data.publisherText || '',
        copyrightText: data.copyrightText || '',
        columns: Array.isArray(data.columns) ? data.columns : [],
      };
    }
  }

  const posts = sb.postRows
    .map((r) => mapPostObject(r.data || {}, String(r.doc_id || ''), false))
    .sort((a, b) =>
      String(b.updatedAt || b.publishedAt || '').localeCompare(String(a.updatedAt || a.publishedAt || ''))
    );

  const lastPost = sb.postRows.length > 0 ? sb.postRows[sb.postRows.length - 1] : null;
  const postsNextCursor =
    sb.hasMorePosts && lastPost
      ? encodeCursor({
          updatedAt: String(lastPost.updated_at || lastPost.data?.updatedAt || lastPost.data?.publishedAt || ''),
          id: String(lastPost.doc_id || ''),
        })
      : null;

  return {
    settings,
    footerConfig,
    posts,
    categories: sb.catRows.map((r) => ({ ...(r.data || {}), id: r.data?.id || r.doc_id })),
    pages: sb.pageRows.map((r) => ({ ...(r.data || {}), id: r.data?.id || r.doc_id })),
    ads: sb.adRows.map((r) => ({ ...(r.data || {}), id: r.data?.id || r.doc_id })),
    comments: sb.commentRows.map((r) => {
      const safe: Record<string, any> = { ...(r.data || {}), id: r.data?.id || r.doc_id };
      delete safe.authorEmail;
      return safe;
    }),
    affiliateProducts: sb.affRows
      .map((r) => mapAffiliateObject(r.data || {}, String(r.doc_id || '')))
      .sort((a, b) => {
        if (Boolean(b.isFeatured) !== Boolean(a.isFeatured)) return b.isFeatured ? 1 : -1;
        return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
      }),
    generatedAt: new Date().toISOString(),
    postsNextCursor,
    postsHasMore: sb.hasMorePosts,
    source: 'supabase',
  };
}

async function tryBuildSupabasePostsPage(options: {
  pageSize: number;
  cursor: PostsPageCursor | null;
  section: string;
  category: string;
  excludeId: string;
}): Promise<PublicPostsPageResult | null> {
  const sb = await fetchSupabasePostsRaw({
    pageSize: options.pageSize,
    cursor: options.cursor,
    section: options.section,
    category: options.category,
  });
  if (!sb.ok) return null;

  const posts = sb.rows
    .map((r) => mapPostObject(r.data || {}, String(r.doc_id || ''), false))
    .filter((p) => !options.excludeId || p.id !== options.excludeId)
    .slice(0, options.pageSize);

  const lastRow = sb.rows.length > 0 ? sb.rows[sb.rows.length - 1] : null;
  const nextCursor =
    sb.hasMore && lastRow
      ? encodeCursor({
          updatedAt: String(lastRow.updated_at || lastRow.data?.updatedAt || lastRow.data?.publishedAt || ''),
          id: String(lastRow.doc_id || ''),
        })
      : null;

  return {
    posts,
    nextCursor,
    hasMore: sb.hasMore,
    source: 'supabase',
  };
}

