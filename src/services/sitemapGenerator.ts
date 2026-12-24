import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { getAffiliateProductPath } from '../utils/affiliateUrl.js';
import {
  fetchSupabaseDocById,
  fetchSupabaseSitemapRaw,
  isSupabaseConfigured,
} from './supabaseServer.js';
import { ensureSupabasePublishedPostsSynced } from './publicFeedServer.js';

function jsValToFs(val: any): Record<string, any> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map((x) => jsValToFs(x)) } };
  if (typeof val === 'object') return { mapValue: { fields: objToFsFields(val) } };
  return { stringValue: String(val) };
}

function objToFsFields(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) out[k] = jsValToFs(v);
  }
  return out;
}

interface SitemapUrlItem {
  loc: string;
  lastmod: string;
  changefreq: string;
  priority: string;
  title?: string;
  publishedAt?: string;
  imageUrl?: string;
  imageCaption?: string;
}

function toPublicMediaUrl(rawImage: string, cleanBase: string): string {
  const trimmed = String(rawImage || '').trim();
  if (!trimmed || trimmed.startsWith('data:')) return '';
  const apiMatch = trimmed.match(/^(?:https?:\/\/[^/]+)?\/api\/media\?id=([a-zA-Z0-9_-]+)/i);
  if (apiMatch?.[1]) {
    return `${cleanBase}/media/${encodeURIComponent(apiMatch[1])}.jpg`;
  }
  return trimmed.startsWith('/') ? `${cleanBase}${trimmed}` : trimmed;
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toIsoDate(raw?: string): string {
  if (!raw) return new Date().toISOString().slice(0, 10);
  const d = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T'));
  if (!Number.isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10);
  }
  const match = raw.match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : new Date().toISOString().slice(0, 10);
}

function toIsoDateTime(raw?: string): string {
  if (!raw) return new Date().toISOString();
  const d = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T'));
  if (!Number.isNaN(d.getTime())) {
    return d.toISOString();
  }
  return new Date().toISOString();
}

function readStringField(fields: Record<string, any> | undefined, key: string): string {
  return fields?.[key]?.stringValue ? String(fields[key].stringValue) : '';
}

function readBoolField(fields: Record<string, any> | undefined, key: string, fallback: boolean): boolean {
  if (fields?.[key] && typeof fields[key].booleanValue === 'boolean') {
    return fields[key].booleanValue;
  }
  return fallback;
}

async function runFirestoreQuery(structuredQuery: Record<string, any>): Promise<Array<Record<string, any>>> {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const apiKey = firebaseConfig.apiKey;
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:runQuery?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    if (res.status === 429) {
      sitemapQuotaBlockedUntil = Date.now() + SITEMAP_QUOTA_BACKOFF_MS;
    }
    throw new Error(`Firestore REST query failed (${res.status})`);
  }

  const rows: any[] = await res.json();
  return rows
    .filter((r) => r && r.document && r.document.fields)
    .map((r) => r.document.fields as Record<string, any>);
}

async function fetchPublicSiteSettingsFields(): Promise<Record<string, any> | undefined> {
  if (isSupabaseConfigured()) {
    const sb = await fetchSupabaseDocById('config', 'site_settings');
    if (sb.ok && sb.row?.data) {
      return objToFsFields(sb.row.data);
    }
  }
  if (Date.now() < sitemapQuotaBlockedUntil) {
    return undefined;
  }
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const apiKey = firebaseConfig.apiKey;
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/config/site_settings?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint);
  if (res.status === 429) {
    sitemapQuotaBlockedUntil = Date.now() + SITEMAP_QUOTA_BACKOFF_MS;
    return undefined;
  }
  if (!res.ok) return undefined;
  const docData: any = await res.json();
  return docData?.fields;
}

type SitemapDataPayload = {
  posts: SitemapUrlItem[];
  countryEditions: SitemapUrlItem[];
  categories: SitemapUrlItem[];
  pages: SitemapUrlItem[];
  affiliateProducts: SitemapUrlItem[];
  enableImageSitemap: boolean;
  siteName: string;
};

const SITEMAP_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SITEMAP_QUOTA_BACKOFF_MS = 15 * 60 * 1000;
let sitemapQuotaBlockedUntil = 0;
const cachedSitemapByBase = new Map<string, { expiresAt: number; data: SitemapDataPayload }>();

function normalizeCanonicalBaseUrl(baseUrl: string): string {
  return baseUrl
    .replace(/\/+$/, '')
    .replace(/^https?:\/\/official1\.online$/i, 'https://www.official1.online');
}

async function fetchLiveSitemapData(baseUrl: string): Promise<SitemapDataPayload> {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const now = Date.now();
  const cached = cachedSitemapByBase.get(cleanBase);
  if (cached && now < cached.expiresAt) {
    return cached.data;
  }
  if (now < sitemapQuotaBlockedUntil) {
    if (cached) return cached.data;
    throw new Error('Sitemap quota backoff active (429)');
  }

  const today = new Date().toISOString().slice(0, 10);

  let postFields: Array<Record<string, any>> = [];
  let catFields: Array<Record<string, any>> = [];
  let pageFields: Array<Record<string, any>> = [];
  let affiliateFields: Array<Record<string, any>> = [];
  let settingsFields: Record<string, any> | undefined;
  let loadedFromSupabase = false;
  let supabaseStillIncomplete = false;

  if (isSupabaseConfigured()) {
    const syncRes = await ensureSupabasePublishedPostsSynced({ maxBatches: 3, batchSize: 20 }).catch(
      () => null
    );
    const sb = await fetchSupabaseSitemapRaw();
    if (sb.ok && (sb.postRows.length > 0 || sb.pageRows.length > 0 || sb.affRows.length > 0)) {
      postFields = sb.postRows.map((r) => objToFsFields(r.data || {}));
      catFields = sb.catRows.map((r) => objToFsFields(r.data || {}));
      pageFields = sb.pageRows.map((r) => objToFsFields(r.data || {}));
      affiliateFields = sb.affRows.map((r) => objToFsFields(r.data || {}));
      settingsFields = sb.settingsRow?.data ? objToFsFields(sb.settingsRow.data) : undefined;
      loadedFromSupabase = true;

      if (syncRes && syncRes.firebaseCount && sb.postRows.length < syncRes.firebaseCount) {
        supabaseStillIncomplete = true;
        // Merge lightweight projected post summaries from Firestore so sitemap lists all 116+ immediately
        try {
          const fbPosts = await runFirestoreQuery({
            from: [{ collectionId: 'posts' }],
            select: {
              fields: [
                { fieldPath: 'id' },
                { fieldPath: 'slug' },
                { fieldPath: 'title' },
                { fieldPath: 'category' },
                { fieldPath: 'categories' },
                { fieldPath: 'targetCountry' },
                { fieldPath: 'featuredImage' },
                { fieldPath: 'publishedAt' },
                { fieldPath: 'createdAt' },
                { fieldPath: 'updatedAt' },
                { fieldPath: 'seo' },
              ],
            },
            where: {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: 'published' },
              },
            },
            limit: 250,
          });
          const seenKeys = new Set<string>();
          for (const pf of postFields) {
            const k = (readStringField(pf, 'slug') || readStringField(pf, 'id')).toLowerCase().trim();
            if (k) seenKeys.add(k);
          }
          for (const fbPf of fbPosts) {
            const k = (readStringField(fbPf, 'slug') || readStringField(fbPf, 'id')).toLowerCase().trim();
            if (k && !seenKeys.has(k)) {
              seenKeys.add(k);
              postFields.push(fbPf);
            }
          }
        } catch {
          // Non-fatal: keep Supabase rows already loaded
        }
      }
    }
  }

  if (!loadedFromSupabase) {
    try {
      [postFields, catFields, pageFields, affiliateFields, settingsFields] = await Promise.all([
        runFirestoreQuery({
        from: [{ collectionId: 'posts' }],
        select: {
          fields: [
            { fieldPath: 'id' },
            { fieldPath: 'slug' },
            { fieldPath: 'title' },
            { fieldPath: 'category' },
            { fieldPath: 'categories' },
            { fieldPath: 'targetCountry' },
            { fieldPath: 'featuredImage' },
            { fieldPath: 'publishedAt' },
            { fieldPath: 'createdAt' },
            { fieldPath: 'updatedAt' },
            { fieldPath: 'seo' },
          ],
        },
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'published' },
          },
        },
        limit: 250,
      }),
      runFirestoreQuery({
        from: [{ collectionId: 'categories' }],
        limit: 25,
      }).catch(() => []),
      runFirestoreQuery({
        from: [{ collectionId: 'pages' }],
        select: {
          fields: [{ fieldPath: 'id' }, { fieldPath: 'slug' }, { fieldPath: 'updatedAt' }],
        },
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'published' },
          },
        },
        limit: 25,
      }).catch(() => []),
      runFirestoreQuery({
        from: [{ collectionId: 'affiliate_products' }],
        select: {
          fields: [
            { fieldPath: 'id' },
            { fieldPath: 'title' },
            { fieldPath: 'imageUrl' },
            { fieldPath: 'updatedAt' },
            { fieldPath: 'createdAt' },
          ],
        },
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'published' },
          },
        },
        limit: 25,
      }).catch(() => []),
        fetchPublicSiteSettingsFields().catch(() => undefined),
      ]);
    } catch (err: any) {
      if (String(err?.message || '').includes('429')) {
        sitemapQuotaBlockedUntil = now + SITEMAP_QUOTA_BACKOFF_MS;
      }
      if (cached) {
        cached.expiresAt = now + SITEMAP_QUOTA_BACKOFF_MS;
        return cached.data;
      }
      throw err;
    }
  }

  const rankSeoFields = settingsFields?.rankSeo?.mapValue?.fields;
  const enableImageSitemap = readBoolField(rankSeoFields, 'enableImageSitemap', true);
  const siteName = readStringField(settingsFields, 'siteName') || 'Alif News 24';

  const posts: SitemapUrlItem[] = postFields
    .map<SitemapUrlItem | null>((f) => {
      const seoFields = f?.seo?.mapValue?.fields;
      const metaRobots = readStringField(seoFields, 'metaRobots').toLowerCase();
      const redirectUrl = readStringField(seoFields, 'redirectUrl').trim();
      // Exclude noindex or redirected posts from XML sitemaps cleanly (Rank SEO rule)
      if (metaRobots.includes('noindex') || redirectUrl) return null;

      const slug = readStringField(f, 'slug') || readStringField(f, 'id');
      if (!slug) return null;
      const targetCountry = readStringField(f, 'targetCountry').toLowerCase().trim();
      const postPath =
        targetCountry === 'usa' ||
        targetCountry === 'uk' ||
        targetCountry === 'canada' ||
        targetCountry === 'australia'
          ? `/${targetCountry}/${encodeURIComponent(slug)}`
          : `/news/${encodeURIComponent(slug)}`;
      const updated = readStringField(f, 'updatedAt') || readStringField(f, 'publishedAt');
      const published = readStringField(f, 'publishedAt') || readStringField(f, 'createdAt') || updated;
      const rawImage = readStringField(f, 'featuredImage').trim();
      const imageUrl = toPublicMediaUrl(rawImage, cleanBase);
      const imageCaption = readStringField(seoFields, 'featuredImageAlt') || readStringField(f, 'title') || slug;

      return {
        loc: `${cleanBase}${postPath}`,
        lastmod: toIsoDate(updated),
        changefreq: 'hourly',
        priority: readStringField(seoFields, 'isPillarContent') ? '1.0' : '0.9',
        title: readStringField(f, 'title') || slug,
        publishedAt: toIsoDateTime(published),
        imageUrl,
        imageCaption,
      };
    })
    .filter((item): item is SitemapUrlItem => item !== null)
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));

  const countryEditions: SitemapUrlItem[] = ['usa', 'uk', 'canada', 'australia'].map((code) => ({
    loc: `${cleanBase}/${code}`,
    lastmod: posts[0]?.lastmod || today,
    changefreq: 'hourly',
    priority: '0.9',
  }));

  const usedCategoryKeys = new Set<string>();
  const derivedCatSlugs: string[] = [];
  for (const f of postFields) {
    const primaryCat = readStringField(f, 'category');
    const arrCats = Array.isArray(f?.categories?.arrayValue?.values)
      ? f.categories.arrayValue.values.map((v: any) => String(v?.stringValue || '').trim()).filter(Boolean)
      : [];
    for (const rawCat of [primaryCat, ...arrCats]) {
      const norm = String(rawCat || '').toLowerCase().trim();
      if (!norm) continue;
      const slug = norm.replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      usedCategoryKeys.add(norm);
      if (slug && !usedCategoryKeys.has(slug)) {
        usedCategoryKeys.add(slug);
        derivedCatSlugs.push(slug);
      }
    }
  }

  const matchedFirestoreSlugs = catFields
    .map((f) => ({
      name: readStringField(f, 'name').toLowerCase().trim(),
      slug: readStringField(f, 'slug').toLowerCase().trim().replace(/(^-|-$)/g, ''),
    }))
    .filter((c) => c.slug && (usedCategoryKeys.has(c.name) || usedCategoryKeys.has(c.slug)))
    .map((c) => c.slug);

  const uniqueCatSlugs = Array.from(
    new Set(matchedFirestoreSlugs.length > 0 ? matchedFirestoreSlugs : derivedCatSlugs)
  );

  const categories: SitemapUrlItem[] = uniqueCatSlugs.map((slug) => ({
    loc: `${cleanBase}/category/${encodeURIComponent(slug)}`,
    lastmod: today,
    changefreq: 'daily',
    priority: '0.7',
  }));

  const SITEMAP_ALLOWED_PAGE_SLUGS = new Set([
    'about',
    'about-us',
    'contact',
    'contact-us',
    'privacy',
    'privacy-policy',
    'editorial-policy',
    'corrections-policy',
    'terms',
    'terms-of-service',
    'disclaimer',
  ]);

  const seenPageSlugs = new Set<string>();
  const pages: SitemapUrlItem[] = [];
  for (const f of pageFields) {
    const slug = readStringField(f, 'slug').trim();
    const normSlug = slug.toLowerCase();
    if (!slug || seenPageSlugs.has(normSlug)) continue;
    if (!SITEMAP_ALLOWED_PAGE_SLUGS.has(normSlug)) continue;
    seenPageSlugs.add(normSlug);
    const pageSeoFields = f?.seo?.mapValue?.fields;
    const pageRobots = readStringField(pageSeoFields, 'metaRobots').toLowerCase();
    if (pageRobots.includes('noindex')) continue;
    pages.push({
      loc: `${cleanBase}/page/${encodeURIComponent(slug)}`,
      lastmod: toIsoDate(readStringField(f, 'updatedAt') || readStringField(f, 'createdAt')),
      changefreq: 'weekly',
      priority: '0.6',
    });
  }

  const affiliateProducts: SitemapUrlItem[] = affiliateFields
    .map<SitemapUrlItem | null>((f) => {
      const id = readStringField(f, 'id');
      const title = readStringField(f, 'title');
      if (!id || !title) return null;
      const productPath = getAffiliateProductPath({ id, title });
      const updated = readStringField(f, 'updatedAt') || readStringField(f, 'createdAt');
      const rawImage = readStringField(f, 'imageUrl').trim();
      const imageUrl = toPublicMediaUrl(rawImage, cleanBase);
      return {
        loc: `${cleanBase}${productPath}`,
        lastmod: toIsoDate(updated),
        changefreq: 'weekly',
        priority: '0.7',
        title,
        imageUrl,
        imageCaption: title,
      };
    })
    .filter((item): item is SitemapUrlItem => item !== null);

  const payload: SitemapDataPayload = {
    posts,
    countryEditions,
    categories,
    pages,
    affiliateProducts,
    enableImageSitemap,
    siteName,
  };
  cachedSitemapByBase.set(cleanBase, {
    expiresAt: now + (supabaseStillIncomplete ? 60 * 1000 : SITEMAP_CACHE_TTL_MS),
    data: payload,
  });
  return payload;
}

export async function generateStandardSitemapXml(baseUrl: string): Promise<string> {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const today = new Date().toISOString().slice(0, 10);
  const { posts, pages, enableImageSitemap } = await fetchLiveSitemapData(cleanBase);

  const rawUrls: SitemapUrlItem[] = [
    {
      loc: `${cleanBase}/`,
      lastmod: posts[0]?.lastmod || today,
      changefreq: 'always',
      priority: '1.0',
    },
    {
      loc: `${cleanBase}/author/alif-sheen`,
      lastmod: posts[0]?.lastmod || today,
      changefreq: 'weekly',
      priority: '0.6',
    },
    {
      loc: `${cleanBase}/page/editorial-policy`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.6',
    },
    {
      loc: `${cleanBase}/page/corrections-policy`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.6',
    },
    ...pages,
    ...posts,
  ];

  const seenLocs = new Set<string>();
  const urls = rawUrls.filter((u) => {
    if (!u.loc || seenLocs.has(u.loc)) return false;
    seenLocs.add(u.loc);
    return true;
  });

  const imageNs = enableImageSitemap ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${imageNs}>
${urls
  .map((u) => {
    const imgXml =
      enableImageSitemap && u.imageUrl
        ? `\n    <image:image>\n      <image:loc>${escapeXml(u.imageUrl)}</image:loc>\n      <image:title>${escapeXml(
            u.imageCaption || u.title || 'News Image'
          )}</image:title>\n    </image:image>`
        : '';
    return `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${escapeXml(u.lastmod)}</lastmod>
    <changefreq>${escapeXml(u.changefreq)}</changefreq>
    <priority>${escapeXml(u.priority)}</priority>${imgXml}
  </url>`;
  })
  .join('\n')}
</urlset>`;
}

export async function generateNewsSitemapXml(baseUrl: string): Promise<string> {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const { posts, siteName } = await fetchLiveSitemapData(cleanBase);

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${posts
  .slice(0, 100)
  .map(
    (p) => `  <url>
    <loc>${escapeXml(p.loc)}</loc>
    <news:news>
      <news:publication>
        <news:name>${escapeXml(siteName)}</news:name>
        <news:language>en</news:language>
      </news:publication>
      <news:publication_date>${escapeXml(p.publishedAt || new Date().toISOString())}</news:publication_date>
      <news:title>${escapeXml(p.title || 'Breaking News')}</news:title>
    </news:news>
  </url>`
  )
  .join('\n')}
</urlset>`;
}

export function generateRobotsTxt(baseUrl: string): string {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  return `User-agent: *
Allow: /
Allow: /api/media
Allow: /media/
Disallow: /admin/
Disallow: /api/
Disallow: /p/

Sitemap: ${cleanBase}/sitemap.xml
Sitemap: ${cleanBase}/google-news-sitemap.xml
`;
}

function normalizeRobotsTxt(raw: string, cleanBase: string): string {
  let out = String(raw || '').replace(/\r\n/g, '\n').trim();
  if (!out) return generateRobotsTxt(cleanBase);

  // Repair split "Dis\nallow:" artifacts and glued directives lacking newlines
  out = out.replace(/(?:^|\n)Dis\s*\n+\s*allow:/gi, '\nDisallow:');
  out = out.replace(
    /(^|[^\nA-Za-z-])((?:User-agent|Disallow|Allow|Sitemap|Crawl-delay):)/gi,
    (_, prev, dir) => (prev ? `${prev}\n${dir}` : dir)
  );
  // Replace stale placeholder domain
  out = out.replace(/https?:\/\/(?:www\.)?alifnews24\.com/gi, cleanBase);

  const lines = out
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const hasAllowApiMedia = lines.some((l) => /^Allow:\s*\/api\/media/i.test(l));
  const hasAllowMedia = lines.some((l) => /^Allow:\s*\/media\/?/i.test(l));
  const hasDisallowP = lines.some((l) => /^Disallow:\s*\/p\/?/i.test(l));
  const normalizedLines: string[] = [];
  for (const line of lines) {
    if (/^Disallow:\s*\/api\//i.test(line)) {
      if (!hasAllowApiMedia) normalizedLines.push('Allow: /api/media');
      if (!hasAllowMedia) normalizedLines.push('Allow: /media/');
    }
    normalizedLines.push(line);
  }
  if (!hasDisallowP) {
    const firstSitemapIdx = normalizedLines.findIndex((l) => /^Sitemap:/i.test(l));
    if (firstSitemapIdx >= 0) {
      normalizedLines.splice(firstSitemapIdx, 0, 'Disallow: /p/');
    } else {
      normalizedLines.push('Disallow: /p/');
    }
  }

  let result = normalizedLines.join('\n');
  if (!/sitemap:/i.test(result)) {
    result += `\n\nSitemap: ${cleanBase}/sitemap.xml\nSitemap: ${cleanBase}/google-news-sitemap.xml`;
  }
  return `${result}\n`;
}

let cachedRobotsTxt: { expiresAt: number; value: string } | null = null;

export async function generateDynamicRobotsTxt(baseUrl: string): Promise<string> {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const now = Date.now();
  if (cachedRobotsTxt && now < cachedRobotsTxt.expiresAt) {
    return cachedRobotsTxt.value;
  }

  try {
    const fields = await fetchPublicSiteSettingsFields();
    const customRobots = readStringField(fields, 'robotsTxt').trim();
    if (customRobots) {
      const normalized = normalizeRobotsTxt(customRobots, cleanBase);
      cachedRobotsTxt = { expiresAt: now + 5 * 60 * 1000, value: normalized };
      return normalized;
    }
  } catch {
    if (cachedRobotsTxt) return cachedRobotsTxt.value;
  }

  return generateRobotsTxt(cleanBase);
}

let cachedAdsTxt: { expiresAt: number; value: string } | null = null;

const DEFAULT_ADS_TXT_LINE = 'google.com, pub-5838132584781260, DIRECT, f08c47fec0942fa0\n';

export async function generateAdsTxt(): Promise<string> {
  const now = Date.now();
  if (cachedAdsTxt && now < cachedAdsTxt.expiresAt) {
    return cachedAdsTxt.value;
  }

  let clientId = '';
  try {
    const sbFields = await fetchPublicSiteSettingsFields();
    if (sbFields) {
      clientId = readStringField(sbFields, 'adsenseClientId').trim();
    }
  } catch {
    if (cachedAdsTxt) return cachedAdsTxt.value;
  }

  const pubMatch = clientId.match(/(?:ca-)?(pub-\d{10,})/i);
  const pubId = pubMatch ? pubMatch[1].toLowerCase() : '';
  const isPlaceholder = pubId === 'pub-9386736849071234';

  const result =
    !pubId || isPlaceholder
      ? DEFAULT_ADS_TXT_LINE
      : `google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`;

  cachedAdsTxt = { expiresAt: now + 60 * 60 * 1000, value: result };
  return result;
}
