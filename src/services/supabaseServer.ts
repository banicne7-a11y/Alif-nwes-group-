import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export const ALLOWED_COLLECTIONS = new Set([
  'posts',
  'categories',
  'pages',
  'ads',
  'comments',
  'affiliate_products',
  'config',
  'tags',
  'media',
  'users',
  'subscribers',
  'campaigns',
  'logs',
]);

const ADMIN_EMAILS = new Set([
  'alifsheenshopping@gmail.com',
  'banicne7@gmail.com',
]);

const DOC_ID_REGEX = /^[a-zA-Z0-9._-]{1,200}$/;

function getSupabaseConfig(): { url: string; serviceKey: string } | null {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ''
  ).trim();
  if (!url || !serviceKey) return null;
  if (!url.startsWith('https://')) return null;
  return { url, serviceKey };
}

export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseConfig());
}

function getSupabaseHeaders(serviceKey: string, extra?: Record<string, string>): Record<string, string> {
  const isJwt = serviceKey.split('.').length === 3;
  const headers: Record<string, string> = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
    ...extra,
  };
  if (isJwt) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  return headers;
}

export function sanitizeCollection(raw: unknown): string | null {
  const name = String(raw || '').trim();
  return ALLOWED_COLLECTIONS.has(name) ? name : null;
}

export function sanitizeDocId(raw: unknown): string | null {
  const id = String(raw || '').trim();
  return DOC_ID_REGEX.test(id) ? id : null;
}

export async function verifyAdminBearerToken(
  authHeader: string | undefined
): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const header = String(authHeader || '');
  if (!header.startsWith('Bearer ')) {
    return { ok: false, error: 'Missing Authorization token' };
  }
  const idToken = header.slice(7).trim();
  if (idToken.length < 24 || idToken.length > 8192) {
    return { ok: false, error: 'Invalid token format' };
  }

  try {
    const endpoint = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
      firebaseConfig.apiKey
    )}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (!res.ok) {
      return { ok: false, error: 'Token verification failed' };
    }
    const json: any = await res.json();
    const user = Array.isArray(json?.users) ? json.users[0] : null;
    const email = String(user?.email || '').toLowerCase().trim();
    const verified = Boolean(user?.emailVerified);
    if (!email || !verified || !ADMIN_EMAILS.has(email)) {
      return { ok: false, error: 'Forbidden: admin access required' };
    }
    return { ok: true, email };
  } catch {
    return { ok: false, error: 'Unable to verify token' };
  }
}

export interface SupabaseDocWriteItem {
  collection: string;
  docId: string;
  data: Record<string, any>;
  isDeleted?: boolean;
  pendingFirebaseSync: boolean;
}

export async function upsertSupabaseDocs(
  items: SupabaseDocWriteItem[]
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const cfg = getSupabaseConfig();
  if (!cfg) return { ok: false, error: 'Supabase not configured' };

  const nowIso = new Date().toISOString();
  const rows = items
    .map((item) => {
      const collection = sanitizeCollection(item.collection);
      const docId = sanitizeDocId(item.docId);
      if (!collection || !docId) return null;
      const safeData =
        item.data && typeof item.data === 'object' && !Array.isArray(item.data) ? item.data : {};
      const status = typeof safeData.status === 'string' ? safeData.status.slice(0, 64) : null;
      const slug = typeof safeData.slug === 'string' ? safeData.slug.slice(0, 300) : null;
      const updatedAt =
        typeof safeData.updatedAt === 'string' && safeData.updatedAt.trim()
          ? safeData.updatedAt.slice(0, 64)
          : typeof safeData.publishedAt === 'string' && safeData.publishedAt.trim()
          ? safeData.publishedAt.slice(0, 64)
          : nowIso;
      return {
        collection,
        doc_id: docId,
        data: safeData,
        status,
        slug,
        updated_at: updatedAt,
        is_deleted: Boolean(item.isDeleted),
        pending_firebase_sync: Boolean(item.pendingFirebaseSync),
        synced_to_firebase_at: item.pendingFirebaseSync ? null : nowIso,
        server_updated_at: nowIso,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length === 0) {
    return { ok: true, count: 0 };
  }

  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/alif_documents?on_conflict=collection,doc_id`,
      {
        method: 'POST',
        headers: getSupabaseHeaders(cfg.serviceKey, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(rows),
      }
    );
    if (!res.ok) {
      const detail = await formatSupabaseHttpError(res);
      return { ok: false, error: `Supabase upsert HTTP ${res.status}${detail}` };
    }
    return { ok: true, count: rows.length };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Supabase upsert failed' };
  }
}

async function formatSupabaseHttpError(res: Response): Promise<string> {
  try {
    const text = (await res.text()).slice(0, 400);
    if (!text) return '';
    try {
      const json: any = JSON.parse(text);
      const code = typeof json?.code === 'string' ? json.code.trim() : '';
      const msg = typeof json?.message === 'string' ? json.message.replace(/\s+/g, ' ').trim().slice(0, 110) : '';
      const parts = [code, msg].filter(Boolean);
      return parts.length > 0 ? `: ${parts.join(' - ')}` : '';
    } catch {
      return `: ${text.replace(/\s+/g, ' ').trim().slice(0, 110)}`;
    }
  } catch {
    return '';
  }
}

export async function markSupabaseDocsSynced(
  items: Array<{ collection: string; docId: string }>
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const cfg = getSupabaseConfig();
  if (!cfg) return { ok: false, error: 'Supabase not configured' };

  const nowIso = new Date().toISOString();
  let updated = 0;

  for (const item of items.slice(0, 50)) {
    const collection = sanitizeCollection(item.collection);
    const docId = sanitizeDocId(item.docId);
    if (!collection || !docId) continue;

    const query = `collection=eq.${encodeURIComponent(collection)}&doc_id=eq.${encodeURIComponent(docId)}`;
    const res = await fetch(`${cfg.url}/rest/v1/alif_documents?${query}`, {
      method: 'PATCH',
      headers: getSupabaseHeaders(cfg.serviceKey, { Prefer: 'return=minimal' }),
      body: JSON.stringify({
        pending_firebase_sync: false,
        synced_to_firebase_at: nowIso,
      }),
    });
    if (res.ok) updated++;
  }

  return { ok: true, count: updated };
}

export interface PendingSupabaseRecord {
  collection: string;
  docId: string;
  data: Record<string, any>;
  isDeleted: boolean;
  updatedAt: string;
}

export async function fetchPendingSupabaseDocs(
  limitCount = 40
): Promise<{ ok: true; items: PendingSupabaseRecord[] } | { ok: false; error: string }> {
  const cfg = getSupabaseConfig();
  if (!cfg) return { ok: false, error: 'Supabase not configured' };

  const safeLimit = Math.min(50, Math.max(1, limitCount));
  try {
    const url = `${cfg.url}/rest/v1/alif_documents?select=collection,doc_id,data,is_deleted,updated_at&pending_firebase_sync=eq.true&order=server_updated_at.asc&limit=${safeLimit}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: getSupabaseHeaders(cfg.serviceKey),
    });
    if (!res.ok) {
      const detail = await formatSupabaseHttpError(res);
      return { ok: false, error: `Supabase pending query HTTP ${res.status}${detail}` };
    }
    const rows: any[] = await res.json();
    const items = (Array.isArray(rows) ? rows : []).map((r) => ({
      collection: String(r.collection || ''),
      docId: String(r.doc_id || ''),
      data: r.data && typeof r.data === 'object' ? r.data : {},
      isDeleted: Boolean(r.is_deleted),
      updatedAt: String(r.updated_at || ''),
    }));
    return { ok: true, items };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Supabase pending query failed' };
  }
}

export function mirrorDocsToSupabaseInBackground(items: SupabaseDocWriteItem[]): void {
  if (!isSupabaseConfigured() || items.length === 0) return;
  void upsertSupabaseDocs(items).catch(() => {
    // Non-fatal background mirror
  });
}

interface RawSupabaseRow {
  collection?: string;
  doc_id?: string;
  data?: Record<string, any>;
  updated_at?: string;
}

async function querySupabaseCollection(
  collection: string,
  params: string
): Promise<{ ok: true; rows: RawSupabaseRow[] } | { ok: false; error: string }> {
  const cfg = getSupabaseConfig();
  if (!cfg) return { ok: false, error: 'Supabase not configured' };

  try {
    const url = `${cfg.url}/rest/v1/alif_documents?select=doc_id,data,updated_at&collection=eq.${encodeURIComponent(
      collection
    )}&is_deleted=eq.false&${params}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: getSupabaseHeaders(cfg.serviceKey),
    });
    if (!res.ok) {
      return { ok: false, error: `Supabase read HTTP ${res.status}` };
    }
    const rows = await res.json();
    return { ok: true, rows: Array.isArray(rows) ? rows : [] };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Supabase read failed' };
  }
}

export async function fetchSupabasePublicFeedRaw(): Promise<
  | {
      ok: true;
      cfgRows: RawSupabaseRow[];
      postRows: RawSupabaseRow[];
      hasMorePosts: boolean;
      catRows: RawSupabaseRow[];
      pageRows: RawSupabaseRow[];
      adRows: RawSupabaseRow[];
      commentRows: RawSupabaseRow[];
      affRows: RawSupabaseRow[];
    }
  | { ok: false; error: string }
> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };

  const [cfgRes, postsRes, catsRes, pagesRes, adsRes, commentsRes, affRes] = await Promise.all([
    querySupabaseCollection('config', 'limit=5'),
    querySupabaseCollection('posts', 'status=eq.published&order=updated_at.desc,doc_id.desc&limit=11'),
    querySupabaseCollection('categories', 'limit=25'),
    querySupabaseCollection('pages', 'status=eq.published&limit=15'),
    querySupabaseCollection('ads', 'limit=15'),
    querySupabaseCollection('comments', 'status=eq.approved&limit=20'),
    querySupabaseCollection('affiliate_products', 'status=eq.published&limit=20'),
  ]);

  if (!postsRes.ok && !cfgRes.ok) {
    return { ok: false, error: postsRes.ok ? cfgRes.error : postsRes.error };
  }

  const allPosts = postsRes.ok ? postsRes.rows : [];
  const hasMorePosts = allPosts.length > 10;
  return {
    ok: true,
    cfgRows: cfgRes.ok ? cfgRes.rows : [],
    postRows: hasMorePosts ? allPosts.slice(0, 10) : allPosts,
    hasMorePosts,
    catRows: catsRes.ok ? catsRes.rows : [],
    pageRows: pagesRes.ok ? pagesRes.rows : [],
    adRows: adsRes.ok ? adsRes.rows : [],
    commentRows: commentsRes.ok ? commentsRes.rows : [],
    affRows: affRes.ok ? affRes.rows : [],
  };
}

export async function fetchSupabasePostsRaw(options: {
  pageSize: number;
  cursor?: { updatedAt: string; id: string } | null;
  section?: string;
  category?: string;
}): Promise<{ ok: true; rows: RawSupabaseRow[]; hasMore: boolean } | { ok: false; error: string }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };

  const safeLimit = Math.min(10, Math.max(1, options.pageSize));
  const filters: string[] = ['status=eq.published'];

  if (options.section === 'breaking') {
    filters.push('data->>isBreaking=eq.true');
  } else if (options.section === 'trending') {
    filters.push('data->>isTrending=eq.true');
  } else if ((options.section === 'category' || options.section === 'related') && options.category) {
    const safeCat = options.category.slice(0, 100).replace(/[^\p{L}\p{N}\s'-]/gu, '').trim();
    if (safeCat) {
      const encodedCat = encodeURIComponent(safeCat);
      filters.push(`or=(data->>category.ilike.${encodedCat},data->categories.cs.${encodeURIComponent(JSON.stringify([safeCat]))})`);
    }
  }

  if (options.cursor && options.cursor.updatedAt && options.cursor.id) {
    const safeTs = encodeURIComponent(options.cursor.updatedAt);
    const safeDocId = encodeURIComponent(options.cursor.id);
    filters.push(`or=(updated_at.lt.${safeTs},and(updated_at.eq.${safeTs},doc_id.lt.${safeDocId}))`);
  }

  filters.push('order=updated_at.desc,doc_id.desc');
  filters.push(`limit=${safeLimit + 1}`);

  const res = await querySupabaseCollection('posts', filters.join('&'));
  if (!res.ok) return res;

  const hasMore = res.rows.length > safeLimit;
  return {
    ok: true,
    rows: hasMore ? res.rows.slice(0, safeLimit) : res.rows,
    hasMore,
  };
}

export async function fetchSupabaseArticleRaw(
  slug: string
): Promise<{ ok: true; row: RawSupabaseRow | null } | { ok: false; error: string }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };

  const bySlug = await querySupabaseCollection(
    'posts',
    `slug=eq.${encodeURIComponent(slug)}&status=eq.published&limit=1`
  );
  if (!bySlug.ok) return bySlug;
  if (bySlug.rows.length > 0) {
    return { ok: true, row: bySlug.rows[0] };
  }

  const byId = await querySupabaseCollection(
    'posts',
    `doc_id=eq.${encodeURIComponent(slug)}&status=eq.published&limit=1`
  );
  if (!byId.ok) return byId;
  return { ok: true, row: byId.rows[0] || null };
}

export async function fetchSupabaseDocById(
  collection: string,
  docId: string
): Promise<{ ok: true; row: RawSupabaseRow | null } | { ok: false; error: string }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const safeCol = sanitizeCollection(collection);
  const safeId = sanitizeDocId(docId);
  if (!safeCol || !safeId) return { ok: false, error: 'Invalid collection or docId' };

  const res = await querySupabaseCollection(safeCol, `doc_id=eq.${encodeURIComponent(safeId)}&limit=1`);
  if (!res.ok) return res;
  return { ok: true, row: res.rows[0] || null };
}

export async function fetchSupabasePageBySlug(
  slug: string
): Promise<{ ok: true; row: RawSupabaseRow | null } | { ok: false; error: string }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const bySlug = await querySupabaseCollection(
    'pages',
    `slug=eq.${encodeURIComponent(slug)}&status=eq.published&limit=1`
  );
  if (!bySlug.ok) return bySlug;
  if (bySlug.rows.length > 0) return { ok: true, row: bySlug.rows[0] };
  const byId = await querySupabaseCollection(
    'pages',
    `doc_id=eq.${encodeURIComponent(slug)}&status=eq.published&limit=1`
  );
  if (!byId.ok) return byId;
  return { ok: true, row: byId.rows[0] || null };
}

export async function fetchSupabaseCollectionList(
  collection: string,
  params: string
): Promise<{ ok: true; rows: RawSupabaseRow[] } | { ok: false; error: string }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const safeCol = sanitizeCollection(collection);
  if (!safeCol) return { ok: false, error: 'Invalid collection' };
  return querySupabaseCollection(safeCol, params);
}

export async function fetchSupabaseSitemapRaw(): Promise<
  | {
      ok: true;
      postRows: RawSupabaseRow[];
      catRows: RawSupabaseRow[];
      pageRows: RawSupabaseRow[];
      affRows: RawSupabaseRow[];
      settingsRow: RawSupabaseRow | null;
    }
  | { ok: false; error: string }
> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const [postsRes, catsRes, pagesRes, affRes, settingsRes] = await Promise.all([
    querySupabaseCollection('posts', 'status=eq.published&order=updated_at.desc&limit=500'),
    querySupabaseCollection('categories', 'limit=100'),
    querySupabaseCollection('pages', 'status=eq.published&limit=100'),
    querySupabaseCollection('affiliate_products', 'status=eq.published&limit=200'),
    querySupabaseCollection('config', 'doc_id=eq.site_settings&limit=1'),
  ]);

  if (!postsRes.ok && !settingsRes.ok) {
    return { ok: false, error: postsRes.ok ? settingsRes.error : postsRes.error };
  }

  return {
    ok: true,
    postRows: postsRes.ok ? postsRes.rows : [],
    catRows: catsRes.ok ? catsRes.rows : [],
    pageRows: pagesRes.ok ? pagesRes.rows : [],
    affRows: affRes.ok ? affRes.rows : [],
    settingsRow: settingsRes.ok && settingsRes.rows[0] ? settingsRes.rows[0] : null,
  };
}

async function fetchExactCount(queryParams: string): Promise<number | null> {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/rest/v1/alif_documents?select=doc_id&${queryParams}&limit=1`, {
      method: 'HEAD',
      headers: getSupabaseHeaders(cfg.serviceKey, { Prefer: 'count=exact' }),
    });
    if (!res.ok && res.status !== 206) return null;
    const contentRange = res.headers.get('content-range') || '';
    const match = contentRange.match(/\/(\d+)$/);
    return match ? Number(match[1]) : 0;
  } catch {
    return null;
  }
}

export async function fetchSupabaseAllCounts(): Promise<
  { ok: true; counts: Record<string, number> } | { ok: false; error: string }
> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const collections = Array.from(ALLOWED_COLLECTIONS);
  const entries = await Promise.all(
    collections.map(async (col) => {
      const n = await fetchExactCount(`collection=eq.${encodeURIComponent(col)}&is_deleted=eq.false`);
      return [col, n ?? -1] as const;
    })
  );
  const publishedPosts = await fetchExactCount(
    'collection=eq.posts&is_deleted=eq.false&status=eq.published'
  );
  const counts: Record<string, number> = {};
  for (const [k, v] of entries) {
    counts[k] = v;
  }
  if (publishedPosts !== null) {
    counts.posts_published = publishedPosts;
  }
  return { ok: true, counts };
}

export async function fetchSupabaseAllPostsRaw(
  maxTotal = 2000
): Promise<{ ok: true; rows: RawSupabaseRow[] } | { ok: false; error: string }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured' };

  const pageSize = 200;
  const collected: RawSupabaseRow[] = [];
  let offset = 0;

  while (collected.length < maxTotal) {
    const res = await querySupabaseCollection(
      'posts',
      `order=updated_at.desc,doc_id.desc&limit=${pageSize}&offset=${offset}`
    );
    if (!res.ok) {
      if (collected.length > 0) {
        return { ok: true, rows: collected };
      }
      return res;
    }
    collected.push(...res.rows);
    if (res.rows.length < pageSize) break;
    offset += pageSize;
  }

  return { ok: true, rows: collected.slice(0, maxTotal) };
}

export async function fetchSupabasePublishedPostCount(): Promise<number | null> {
  if (!isSupabaseConfigured()) return null;
  return fetchExactCount('collection=eq.posts&is_deleted=eq.false&status=eq.published');
}

export interface SupabaseBackfillMeta {
  lastDocName: string;
  lastCheckAt: string;
  lastErrorAt: string;
  lastError: string;
  completedAt: string;
  lastFirebaseCount: number;
  lastSupabaseCount: number;
  totalSynced: number;
}

const BACKFILL_META_DOC_ID = 'sb_published_backfill_meta';

export async function fetchSupabaseBackfillMeta(): Promise<SupabaseBackfillMeta | null> {
  if (!isSupabaseConfigured()) return null;
  const res = await fetchSupabaseDocById('logs', BACKFILL_META_DOC_ID);
  if (!res.ok || !res.row?.data) return null;
  const d = res.row.data;
  return {
    lastDocName: typeof d.lastDocName === 'string' ? d.lastDocName : '',
    lastCheckAt: typeof d.lastCheckAt === 'string' ? d.lastCheckAt : '',
    lastErrorAt: typeof d.lastErrorAt === 'string' ? d.lastErrorAt : '',
    lastError: typeof d.lastError === 'string' ? d.lastError : '',
    completedAt: typeof d.completedAt === 'string' ? d.completedAt : '',
    lastFirebaseCount: Number.isFinite(Number(d.lastFirebaseCount)) ? Number(d.lastFirebaseCount) : 0,
    lastSupabaseCount: Number.isFinite(Number(d.lastSupabaseCount)) ? Number(d.lastSupabaseCount) : 0,
    totalSynced: Number.isFinite(Number(d.totalSynced)) ? Number(d.totalSynced) : 0,
  };
}

export async function saveSupabaseBackfillMeta(meta: SupabaseBackfillMeta): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await upsertSupabaseDocs([
    {
      collection: 'logs',
      docId: BACKFILL_META_DOC_ID,
      data: {
        ...meta,
        id: BACKFILL_META_DOC_ID,
        updatedAt: new Date().toISOString(),
      },
      isDeleted: false,
      pendingFirebaseSync: false,
    },
  ]);
}

