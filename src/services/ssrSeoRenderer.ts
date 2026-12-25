import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import {
  findAffiliateProductByParam,
  getAffiliateProductPath,
} from '../utils/affiliateUrl.js';
import { buildSafeAmazonOneLinkHeadHtml } from '../utils/amazonOneLink.js';
import {
  fetchSupabaseArticleRaw,
  fetchSupabaseCollectionList,
  fetchSupabaseDocById,
  fetchSupabasePageBySlug,
  fetchSupabaseSitemapRaw,
  isSupabaseConfigured,
} from './supabaseServer.js';
import {
  ALIF_SHEEN_AUTHOR,
  BUILTIN_POLICY_PAGES_BY_SLUG,
  isAlifSheenAuthor,
} from '../data/editorialContent.js';

function jsValueToFsField(val: any): Record<string, any> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => jsValueToFsField(item)) } };
  }
  if (typeof val === 'object') {
    return { mapValue: { fields: objectToFsFields(val) } };
  }
  return { stringValue: String(val) };
}

function objectToFsFields(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) {
      out[k] = jsValueToFsField(v);
    }
  }
  return out;
}

interface SeoEntity {
  title: string;
  seoTitle?: string;
  subtitle?: string;
  description: string;
  slug: string;
  category?: string;
  tags?: string[];
  image?: string;
  imageAlt?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  twitterCardType?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  canonicalUrl?: string;
  metaRobots?: string;
  schemaType?: string;
  breadcrumbTitle?: string;
  faqItems?: Array<{ question: string; answer: string }>;
  howToSteps?: Array<{ title: string; description: string }>;
  redirectUrl?: string;
  redirectType?: '301' | '302';
  authorName?: string;
  publishedAt?: string;
  updatedAt?: string;
  contentHtml?: string;
  targetCountry?: string;
  kind: 'article' | 'page';
  hydrateRecord?: Record<string, any>;
}

interface RedirectEntry {
  sourcePath: string;
  targetUrl: string;
  type: '301' | '302' | '410';
  active: boolean;
}

interface SiteSeoConfig {
  adsenseClientId: string;
  searchConsoleCode: string;
  googleAnalyticsId: string;
  amazonOneLinkScript: string;
  siteName: string;
  titleSeparator: string;
  homeSeoTitle: string;
  homeSeoDescription: string;
  defaultOgTitle: string;
  defaultOgDescription: string;
  defaultOgImage: string;
  twitterHandle: string;
  bingVerificationCode: string;
  yandexVerificationCode: string;
  publisherName: string;
  publisherLogo: string;
  defaultArticleSchema: string;
  defaultRobots: string;
  enableBreadcrumbs: boolean;
  enableOrganizationSchema: boolean;
  noindexSearchResults: boolean;
  seoRedirects: RedirectEntry[];
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function serializeSafeJsonForHtml(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function stripMarkdownForMeta(raw: string, maxLen = 160): string {
  const plain = String(raw || '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]\n]+)\]\([^)]+\)/g, '$1')
    .replace(/^\|(?:\s*:?-{2,}:?\s*\|)+\s*$/gm, ' ')
    .replace(/\|/g, ' ')
    .replace(/#{1,6}\s*/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain || plain.length <= maxLen) return plain;
  const sliced = plain.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

function renderSafeInlineHtml(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped
    .replace(
      /\[([^\]\n]+)\]\((https?:\/\/[^\s)&]+(?:&amp;[^\s)]+)*)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    )
    .replace(
      /\[([^\]\n]+)\]\((\/[^\s)]+)\)/g,
      '<a href="$2">$1</a>'
    )
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}

function readStr(fields: Record<string, any> | undefined, key: string): string {
  return fields?.[key]?.stringValue ? String(fields[key].stringValue) : '';
}

function readBool(fields: Record<string, any> | undefined, key: string, fallback: boolean): boolean {
  if (fields?.[key] && typeof fields[key].booleanValue === 'boolean') {
    return fields[key].booleanValue;
  }
  return fallback;
}

function readNum(fields: Record<string, any> | undefined, key: string): number {
  const val = fields?.[key];
  if (!val) return 0;
  if (val.doubleValue !== undefined) return Number(val.doubleValue) || 0;
  if (val.integerValue !== undefined) return Number(val.integerValue) || 0;
  return 0;
}

function firestoreValueToJs(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if (val.stringValue !== undefined) return String(val.stringValue);
  if (val.integerValue !== undefined) return Number(val.integerValue);
  if (val.doubleValue !== undefined) return Number(val.doubleValue);
  if (val.booleanValue !== undefined) return Boolean(val.booleanValue);
  if (val.nullValue !== undefined) return null;
  if (val.arrayValue) {
    const values = val.arrayValue.values;
    return Array.isArray(values) ? values.map((v: any) => firestoreValueToJs(v)) : [];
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

function buildHydratedPostRecord(f: Record<string, any>, fallbackSlug?: string): Record<string, any> {
  const plain = firestoreFieldsToObject(f);
  const slug = String(plain.slug || fallbackSlug || plain.id || '');
  const id = String(plain.id || slug);
  const title = String(plain.title || 'Untitled');
  const category = String(plain.category || 'News');
  const categories =
    Array.isArray(plain.categories) && plain.categories.length > 0 ? plain.categories : [category];
  return {
    id,
    title,
    subtitle: String(plain.subtitle || ''),
    slug,
    content: String(plain.content || ''),
    blocks: Array.isArray(plain.blocks) ? plain.blocks : [],
    excerpt: String(plain.excerpt || plain.subtitle || title),
    category,
    categories,
    tags: Array.isArray(plain.tags) ? plain.tags : [],
    author: {
      id: String(plain.authorId || 'u-1'),
      name: String(plain.authorName || 'Alif News 24 Editorial Desk'),
      email: 'editorial@official1.online',
      role: 'editor',
      avatar: String(plain.authorAvatar || ''),
      status: 'active',
    },
    status: String(plain.status || 'published'),
    featuredImage: String(plain.featuredImage || ''),
    seo: plain.seo && typeof plain.seo === 'object' ? plain.seo : { title, description: '', focusKeyword: '', score: 0 },
    targetCountry: String(plain.targetCountry || 'usa').toLowerCase(),
    isBreaking: Boolean(plain.isBreaking),
    isTrending: Boolean(plain.isTrending),
    isHomepageSlider: Boolean(plain.isHomepageSlider),
    isEditorPick: Boolean(plain.isEditorPick),
    views: Number(plain.views) || 0,
    createdAt: String(plain.createdAt || plain.publishedAt || ''),
    publishedAt: String(plain.publishedAt || plain.createdAt || ''),
    updatedAt: String(plain.updatedAt || plain.publishedAt || ''),
    readTime: String(plain.readTime || '3 min read'),
  };
}

function cleanStrayLeadingHash(raw: string): string {
  return String(raw || '').replace(/^#{1,4}(?=[A-Z\u0980-\u09FF][a-zA-Z\u0980-\u09FF\s,.'’-]{15,})/gm, '');
}

const SSR_CAMEL_CASE_WHITELIST = new Set([
  'youtube', 'linkedin', 'paypal', 'github', 'tiktok', 'wordpress', 'javascript',
  'typescript', 'macbook', 'whatsapp', 'playstation', 'powerpoint', 'sharepoint',
  'onedrive', 'cloudflare', 'openai', 'deepmind', 'chatgpt', 'spacex', 'quickbooks',
  'godaddy', 'fedex', 'mastercard', 'blackberry', 'dreamworks', 'soundcloud',
  'jetblue', 'airbnb', 'ebay', 'iphone', 'ipad', 'ios', 'macos', 'tvos', 'watchos',
]);

function splitGluedHeadingLineSsr(line: string): string {
  const m = line.match(/^(#{1,4})\s+(.+)$/);
  if (!m) return line;
  const hashes = m[1];
  const rest = m[2].trim();

  const qMatch = rest.match(/^([^?\n!]{3,115}[?!])([A-Z0-9"“'(\u0980-\u09FF].{12,})$/);
  if (qMatch) {
    return `${hashes} ${qMatch[1].trim()}\n\n${qMatch[2].trim()}`;
  }

  const dupMatch = rest.match(/^(.*?\b([A-Z][a-z]{2,}))(\2\b.{10,})$/);
  if (dupMatch && dupMatch[1].length <= 115) {
    return `${hashes} ${dupMatch[1].trim()}\n\n${dupMatch[3].trim()}`;
  }

  const digitBound = rest.match(/^(.{4,110}?\d)([A-Z][a-z]{1,}\s+.{15,})$/);
  if (digitBound) {
    return `${hashes} ${digitBound[1].trim()}\n\n${digitBound[2].trim()}`;
  }

  const camelRegex = /([a-z]{2,})([A-Z][a-z]{1,}\s+|(?:A|I)\s+[a-z])/g;
  let cm: RegExpExecArray | null;
  while ((cm = camelRegex.exec(rest)) !== null) {
    const splitPos = cm.index + cm[1].length;
    if (splitPos < 4 || splitPos > 120) continue;
    const before = rest.slice(0, splitPos);
    const after = rest.slice(splitPos);
    if (after.length < 20) continue;
    const prevWordMatch = before.match(/([A-Za-z]+)$/);
    const nextWordMatch = after.match(/^([A-Za-z]+)/);
    const combined = `${prevWordMatch?.[1] || ''}${nextWordMatch?.[1] || ''}`.toLowerCase();
    if (SSR_CAMEL_CASE_WHITELIST.has(combined)) continue;
    return `${hashes} ${before.trim()}\n\n${after.trim()}`;
  }

  return line;
}

function expandCollapsedMarkdownSsr(rawText: string): string {
  let text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';

  text = text.replace(/([.!?:)"”])(\|\s*[^|\n]+\|\s*[^|\n]*\|)/g, '$1\n\n$2');
  text = text.replace(/\|\s*\|(?=(?:[-:]{2,}|[^|\n]+\|))/g, '|\n|');

  text = text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('|')) {
        const lastPipe = trimmed.lastIndexOf('|');
        if (lastPipe > 0 && lastPipe < trimmed.length - 1) {
          const tablePart = trimmed.slice(0, lastPipe + 1).trim();
          const trailing = trimmed.slice(lastPipe + 1).trim();
          if (trailing) {
            return `${tablePart}\n\n${trailing}`;
          }
        }
      }
      return line;
    })
    .join('\n');

  text = text.replace(/([^\n#])(#{1,4}\s+)/g, '$1\n\n$2');
  text = text.replace(/([.!?:)"”])(-\s+(?=[A-Z0-9\u0980-\u09FF]))/g, '$1\n\n$2');
  text = text.replace(
    /([a-z0-9)"”])\.(?!\d)(?<!\b(?:Mr|Mrs|Ms|Dr|St|Mt|Prof|Sr|Jr|vs|etc|Fig|No|Vol))(\*?(?:[A-Z][a-z]{1,}|A|I)\s+[a-zA-Z0-9])/g,
    '$1.\n\n$2'
  );

  text = text
    .split('\n')
    .map((line) => splitGluedHeadingLineSsr(line.trim()))
    .join('\n');

  return text;
}

function renderSsrTable(rows: string[][]): string {
  if (!rows || rows.length === 0) return '';
  const [header, ...body] = rows;
  const thead = `<thead><tr>${header.map((c) => `<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #cbd5e1;background:#f8fafc;">${escapeHtml(c)}</th>`).join('')}</tr></thead>`;
  const tbody =
    body.length > 0
      ? `<tbody>${body
          .map(
            (r) =>
              `<tr>${r
                .map((c) => `<td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${renderSafeInlineHtml(c)}</td>`)
                .join('')}</tr>`
          )
          .join('')}</tbody>`
      : '';
  return `<table style="width:100%;border-collapse:collapse;margin:20px 0;font-size:15px;">${thead}${tbody}</table>`;
}

function isSsrTableLine(line: string): boolean {
  const t = line.trim();
  return t.startsWith('|') && t.endsWith('|') && t.indexOf('|', 1) !== -1;
}

function isSsrTableSep(line: string): boolean {
  return /^\|(?:\s*:?-{2,}:?\s*\|)+\s*$/.test(line.trim());
}

function parseSsrTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.replace(/\*\*/g, '').trim());
}

function formatPlainTextHtml(raw: string, articleTitle?: string): string {
  const normTitle = (articleTitle || '').toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, ' ').trim();
  const expanded = expandCollapsedMarkdownSsr(cleanStrayLeadingHash(raw));
  if (!expanded) return '';

  const chunks = /\n\s*\n/.test(expanded) ? expanded.split(/\n\s*\n+/) : expanded.split(/\n+/);
  const outHtml: string[] = [];

  for (let idx = 0; idx < chunks.length && outHtml.length < 80; idx++) {
    const lines = chunks[idx]
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    if (lines.length >= 2 && lines.every(isSsrTableLine)) {
      const rows = lines.filter((l) => !isSsrTableSep(l)).map(parseSsrTableRow).filter((r) => r.length > 0);
      if (rows.length > 0) outHtml.push(renderSsrTable(rows));
      continue;
    }

    if (lines.every((l) => /^([-*•]\s+|\d+[.)]\s+)/.test(l))) {
      const ordered = /^\d+[.)]\s+/.test(lines[0]);
      const tag = ordered ? 'ol' : 'ul';
      const itemsHtml = lines
        .map((l) => `<li>${renderSafeInlineHtml(l.replace(/^([-*•]\s+|\d+[.)]\s+)/, '').trim())}</li>`)
        .join('');
      outHtml.push(`<${tag}>${itemsHtml}</${tag}>`);
      continue;
    }

    const joined = lines.join(' ').trim();
    const hd = joined.match(/^(#{1,4})\s+(.+)$/);
    if (hd) {
      const headingText = hd[2].replace(/\*\*/g, '').trim();
      const normH = headingText.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, ' ').trim();
      if (outHtml.length === 0 && normTitle && (normH === normTitle || normTitle.startsWith(normH) || normH.startsWith(normTitle))) {
        continue;
      }
      const lvl = Math.min(4, Math.max(2, hd[1].length));
      outHtml.push(`<h${lvl}>${escapeHtml(headingText)}</h${lvl}>`);
      continue;
    }

    if (joined.startsWith('> ')) {
      outHtml.push(`<blockquote>${renderSafeInlineHtml(joined.slice(2).trim())}</blockquote>`);
      continue;
    }

    outHtml.push(`<p>${renderSafeInlineHtml(joined)}</p>`);
  }

  return outHtml.join('\n');
}

function readBlocksText(fields: Record<string, any> | undefined, articleTitle?: string): string {
  const arr = fields?.blocks?.arrayValue?.values;
  if (!Array.isArray(arr) || arr.length === 0) return '';
  const normTitle = (articleTitle || '').toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, ' ').trim();
  const parts: string[] = [];
  for (const item of arr) {
    const mapFields = item?.mapValue?.fields;
    if (!mapFields) continue;
    const type = readStr(mapFields, 'type');

    if (type === 'table') {
      const rowValues = mapFields?.content?.arrayValue?.values;
      if (Array.isArray(rowValues)) {
        const rows: string[][] = rowValues
          .map((rv: any) => {
            const cells = rv?.arrayValue?.values;
            return Array.isArray(cells) ? cells.map((c: any) => String(c?.stringValue || '')) : [];
          })
          .filter((r: string[]) => r.length > 0);
        if (rows.length > 0) parts.push(renderSsrTable(rows));
      }
      continue;
    }

    const content = cleanStrayLeadingHash(readStr(mapFields, 'content'));
    if (!content) continue;
    if (type === 'heading') {
      const cleanHeading = content.replace(/\*\*/g, '').trim();
      const normH = cleanHeading.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, ' ').trim();
      if (parts.length === 0 && normTitle && (normH === normTitle || normTitle.startsWith(normH) || normH.startsWith(normTitle))) continue;
      const levelNum = Number(mapFields?.level?.integerValue || 2);
      const tag = levelNum === 4 ? 'h4' : levelNum === 3 ? 'h3' : 'h2';
      parts.push(`<${tag}>${escapeHtml(cleanHeading)}</${tag}>`);
    } else if (type === 'quote') {
      parts.push(`<blockquote>${renderSafeInlineHtml(content)}</blockquote>`);
    } else if (type === 'paragraph') {
      const formatted = formatPlainTextHtml(content, parts.length === 0 ? articleTitle : undefined);
      if (formatted) parts.push(formatted);
    } else if (type === 'callout') {
      parts.push(`<p>${renderSafeInlineHtml(content)}</p>`);
    }
  }
  return parts.join('\n');
}

const DEFAULT_SOCIAL_IMAGE =
  'https://images.unsplash.com/photo-1504711434969-e33886168f5c?w=1200&h=630&fit=crop&q=85&fm=jpg';

const DEFAULT_SITE_CONFIG: SiteSeoConfig = {
  adsenseClientId: '',
  searchConsoleCode: '',
  googleAnalyticsId: '',
  amazonOneLinkScript: '',
  siteName: 'Alif News 24',
  titleSeparator: '|',
  homeSeoTitle: '',
  homeSeoDescription:
    'Around-the-clock independent investigative journalism, US politics, business, tech, sports, and world news.',
  defaultOgTitle: '',
  defaultOgDescription: '',
  defaultOgImage: DEFAULT_SOCIAL_IMAGE,
  twitterHandle: '@AlifNews24',
  bingVerificationCode: '',
  yandexVerificationCode: '',
  publisherName: 'Alif News 24',
  publisherLogo: 'https://images.unsplash.com/photo-1585829365295-ab7cd400c167?w=300&auto=format&fit=crop&q=80',
  defaultArticleSchema: 'NewsArticle',
  defaultRobots: 'index, follow, max-image-preview:large',
  enableBreadcrumbs: true,
  enableOrganizationSchema: true,
  noindexSearchResults: true,
  seoRedirects: [],
};
let cachedSiteConfig: { expiresAt: number; value: SiteSeoConfig } | null = null;
let ssrQuotaBlockedUntil = 0;
let ssrPostsIndexMissing = false;
const SSR_CACHE_TTL_MS = 10 * 60 * 1000;
const SUPABASE_SSR_CACHE_TTL_MS = 30 * 1000;
const SSR_QUOTA_BACKOFF_MS = 5 * 60 * 1000;

const entityCache = new Map<string, { expiresAt: number; entity: SeoEntity | null }>();
type CountryPostSummary = {
  title: string;
  slug: string;
  excerpt: string;
  targetCountry: string;
  featuredImage: string;
  hydrateRecord: Record<string, any>;
};
const countryPostsCache = new Map<string, { expiresAt: number; items: CountryPostSummary[] }>();
const categoryPostsCache = new Map<
  string,
  {
    expiresAt: number;
    data: {
      name: string;
      slug: string;
      metaTitle: string;
      metaDescription: string;
      posts: CountryPostSummary[];
    };
  }
>();
let cachedAffiliates: { expiresAt: number; items: any[] } | null = null;

async function queryFirestore(structuredQuery: Record<string, any>): Promise<Array<Record<string, any>>> {
  if (Date.now() < ssrQuotaBlockedUntil) {
    throw new Error('Firestore quota backoff active');
  }
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const apiKey = firebaseConfig.apiKey;
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:runQuery?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
  });

  if (res.status === 429) {
    ssrQuotaBlockedUntil = Date.now() + SSR_QUOTA_BACKOFF_MS;
    throw new Error('Firestore runQuery quota exceeded (429)');
  }
  if (!res.ok) {
    throw new Error(`Firestore runQuery failed (${res.status})`);
  }
  const rows: any[] = await res.json();
  return rows
    .filter((r) => r && r.document && r.document.fields)
    .map((r) => r.document.fields as Record<string, any>);
}

async function fetchSiteConfig(): Promise<SiteSeoConfig> {
  const now = Date.now();
  if (cachedSiteConfig && now < cachedSiteConfig.expiresAt) {
    return cachedSiteConfig.value;
  }
  if (now < ssrQuotaBlockedUntil && !isSupabaseConfigured()) {
    return cachedSiteConfig?.value || DEFAULT_SITE_CONFIG;
  }

  let fields: Record<string, any> | undefined;

  if (isSupabaseConfigured()) {
    const sbCfg = await fetchSupabaseDocById('config', 'site_settings');
    if (sbCfg.ok && sbCfg.row?.data) {
      fields = objectToFsFields(sbCfg.row.data);
    }
  }

  if (!fields) {
    if (now < ssrQuotaBlockedUntil) {
      return cachedSiteConfig?.value || DEFAULT_SITE_CONFIG;
    }
    const projectId = firebaseConfig.projectId;
    const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
    const apiKey = firebaseConfig.apiKey;
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/config/site_settings?key=${encodeURIComponent(apiKey)}`;

    try {
      const res = await fetch(endpoint);
      if (res.status === 429) {
        ssrQuotaBlockedUntil = now + SSR_QUOTA_BACKOFF_MS;
        return cachedSiteConfig?.value || DEFAULT_SITE_CONFIG;
      }
      if (!res.ok) {
        cachedSiteConfig = {
          expiresAt: now + SSR_QUOTA_BACKOFF_MS,
          value: cachedSiteConfig?.value || DEFAULT_SITE_CONFIG,
        };
        return cachedSiteConfig.value;
      }
      const docData: any = await res.json();
      fields = docData?.fields;
    } catch {
      return cachedSiteConfig?.value || DEFAULT_SITE_CONFIG;
    }
  }

  try {
    const rankFields = fields?.rankSeo?.mapValue?.fields;
    const rawRedirects = Array.isArray(fields?.seoRedirects?.arrayValue?.values)
      ? fields.seoRedirects.arrayValue.values
          .map((rv: any) => {
            const rf = rv?.mapValue?.fields;
            if (!rf) return null;
            return {
              sourcePath: readStr(rf, 'sourcePath'),
              targetUrl: readStr(rf, 'targetUrl'),
              type: (readStr(rf, 'type') || '301') as '301' | '302' | '410',
              active: readBool(rf, 'active', true),
            };
          })
          .filter((x: RedirectEntry | null): x is RedirectEntry => Boolean(x && x.sourcePath))
      : [];

    const cfg: SiteSeoConfig = {
      adsenseClientId: readStr(fields, 'adsenseClientId').trim(),
      searchConsoleCode: readStr(fields, 'searchConsoleCode').trim(),
      googleAnalyticsId: readStr(fields, 'googleAnalyticsId').trim(),
      amazonOneLinkScript: readStr(fields, 'amazonOneLinkScript').trim(),
      siteName: readStr(fields, 'siteName').trim() || 'Alif News 24',
      titleSeparator: readStr(rankFields, 'titleSeparator').trim() || '|',
      homeSeoTitle: readStr(rankFields, 'homeSeoTitle').trim(),
      homeSeoDescription: readStr(rankFields, 'homeSeoDescription').trim() || DEFAULT_SITE_CONFIG.homeSeoDescription,
      defaultOgTitle: readStr(rankFields, 'defaultOgTitle').trim(),
      defaultOgDescription: readStr(rankFields, 'defaultOgDescription').trim(),
      defaultOgImage: readStr(rankFields, 'defaultOgImage').trim() || DEFAULT_SOCIAL_IMAGE,
      twitterHandle: readStr(rankFields, 'twitterHandle').trim() || '@AlifNews24',
      bingVerificationCode: readStr(rankFields, 'bingVerificationCode').trim(),
      yandexVerificationCode: readStr(rankFields, 'yandexVerificationCode').trim(),
      publisherName: readStr(rankFields, 'publisherName').trim() || readStr(fields, 'siteName').trim() || 'Alif News 24',
      publisherLogo: readStr(rankFields, 'publisherLogo').trim() || DEFAULT_SITE_CONFIG.publisherLogo,
      defaultArticleSchema: readStr(rankFields, 'defaultArticleSchema').trim() || 'NewsArticle',
      defaultRobots: readStr(rankFields, 'defaultRobots').trim() || 'index, follow, max-image-preview:large',
      enableBreadcrumbs: readBool(rankFields, 'enableBreadcrumbs', true),
      enableOrganizationSchema: readBool(rankFields, 'enableOrganizationSchema', true),
      noindexSearchResults: readBool(rankFields, 'noindexSearchResults', true),
      seoRedirects: rawRedirects,
    };
    cachedSiteConfig = { expiresAt: now + SSR_CACHE_TTL_MS, value: cfg };
    return cfg;
  } catch {
    return cachedSiteConfig?.value || DEFAULT_SITE_CONFIG;
  }
}

export async function resolveSsrRedirect(
  requestPath: string
): Promise<{ status: 301 | 302 | 410; location?: string } | null> {
  const cfg = await fetchSiteConfig();
  const cleanPath = (requestPath || '/').split('?')[0].replace(/\/+$/, '') || '/';
  for (const rule of cfg.seoRedirects) {
    if (!rule.active || !rule.sourcePath) continue;
    const src = rule.sourcePath.trim().replace(/\/+$/, '') || '/';
    const matched = src.endsWith('*')
      ? cleanPath.startsWith(src.slice(0, -1))
      : cleanPath.toLowerCase() === src.toLowerCase();
    if (matched) {
      if (rule.type === '410') {
        return { status: 410 };
      }
      return {
        status: rule.type === '302' ? 302 : 301,
        location: rule.targetUrl || '/',
      };
    }
  }
  return null;
}

async function fetchEntityBySlug(kind: 'article' | 'page', slug: string): Promise<SeoEntity | null> {
  const cacheKey = `${kind}:${slug}`;
  const now = Date.now();
  const cached = entityCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.entity;
  }

  const collectionId = kind === 'article' ? 'posts' : 'pages';
  let docs: Array<Record<string, any>> = [];

  if (isSupabaseConfigured()) {
    const sbRes =
      kind === 'article'
        ? await fetchSupabaseArticleRaw(slug)
        : await fetchSupabasePageBySlug(slug);
    if (sbRes.ok && sbRes.row?.data) {
      docs = [objectToFsFields(sbRes.row.data)];
    }
  }

  const getBuiltinPolicyEntity = (): SeoEntity | null => {
    if (kind !== 'page') return null;
    const builtinPage = BUILTIN_POLICY_PAGES_BY_SLUG[slug.toLowerCase().trim()];
    if (!builtinPage) return null;
    return {
      kind: 'page',
      title: builtinPage.title,
      seoTitle: builtinPage.seoTitle || builtinPage.title,
      description: builtinPage.seoDescription || builtinPage.title,
      slug: builtinPage.slug,
      contentHtml: formatPlainTextHtml(builtinPage.content, builtinPage.title),
      updatedAt: builtinPage.updatedAt,
      hydrateRecord: { ...builtinPage },
    };
  };

  if (docs.length === 0) {
    try {
      docs = await queryFirestore({
        from: [{ collectionId }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              {
                fieldFilter: {
                  field: { fieldPath: 'status' },
                  op: 'EQUAL',
                  value: { stringValue: 'published' },
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: 'slug' },
                  op: 'EQUAL',
                  value: { stringValue: slug },
                },
              },
            ],
          },
        },
        limit: 1,
      });
    } catch {
      return cached?.entity || getBuiltinPolicyEntity() || null;
    }
  }

  if (!docs || docs.length === 0) {
    const builtin = getBuiltinPolicyEntity();
    if (builtin) return builtin;
    // Cache missing/404 slugs for 10 min so crawler scans never repeat Firestore queries
    if (entityCache.size > 300) {
      const oldestKey = entityCache.keys().next().value;
      if (oldestKey) entityCache.delete(oldestKey);
    }
    entityCache.set(cacheKey, { expiresAt: now + SSR_CACHE_TTL_MS, entity: null });
    return null;
  }
  const f = docs[0];
  const title = readStr(f, 'title');
  if (!title) return null;

  const seoFields = f?.seo?.mapValue?.fields;
  const rawContent = readStr(f, 'content');
  const blocksHtml = readBlocksText(f, title);
  const contentHtml = blocksHtml || (rawContent ? formatPlainTextHtml(rawContent, title) : '');
  const description =
    readStr(seoFields, 'description') ||
    readStr(f, 'seoDescription') ||
    readStr(f, 'excerpt') ||
    readStr(f, 'subtitle') ||
    title;

  const tags = Array.isArray(f?.tags?.arrayValue?.values)
    ? f.tags.arrayValue.values.map((t: any) => String(t?.stringValue || '').trim()).filter(Boolean)
    : [];

  const faqItems = Array.isArray(seoFields?.faqItems?.arrayValue?.values)
    ? seoFields.faqItems.arrayValue.values
        .map((fv: any) => {
          const ff = fv?.mapValue?.fields;
          if (!ff) return null;
          const q = readStr(ff, 'question').trim();
          const a = readStr(ff, 'answer').trim();
          return q && a ? { question: q, answer: a } : null;
        })
        .filter((x: any): x is { question: string; answer: string } => Boolean(x))
    : [];

  const howToSteps = Array.isArray(seoFields?.howToSteps?.arrayValue?.values)
    ? seoFields.howToSteps.arrayValue.values
        .map((sv: any) => {
          const sf = sv?.mapValue?.fields;
          if (!sf) return null;
          const t = readStr(sf, 'title').trim();
          const d = readStr(sf, 'description').trim();
          return t ? { title: t, description: d || t } : null;
        })
        .filter((x: any): x is { title: string; description: string } => Boolean(x))
    : [];

  const entity: SeoEntity = {
    kind,
    title,
    seoTitle: readStr(seoFields, 'title') || readStr(f, 'seoTitle'),
    subtitle: readStr(f, 'subtitle'),
    description: description.slice(0, 300),
    slug: readStr(f, 'slug') || slug,
    category: readStr(f, 'category'),
    tags,
    image: readStr(f, 'featuredImage'),
    imageAlt: readStr(seoFields, 'featuredImageAlt') || title,
    ogTitle: readStr(seoFields, 'ogTitle'),
    ogDescription: readStr(seoFields, 'ogDescription'),
    ogImage: readStr(seoFields, 'ogImage'),
    twitterCardType: readStr(seoFields, 'twitterCardType') || 'summary_large_image',
    twitterTitle: readStr(seoFields, 'twitterTitle'),
    twitterDescription: readStr(seoFields, 'twitterDescription'),
    canonicalUrl: readStr(seoFields, 'canonicalUrl'),
    metaRobots: readStr(seoFields, 'metaRobots'),
    schemaType: readStr(seoFields, 'schemaType'),
    breadcrumbTitle: readStr(seoFields, 'breadcrumbTitle'),
    faqItems,
    howToSteps,
    redirectUrl: readStr(seoFields, 'redirectUrl'),
    redirectType: (readStr(seoFields, 'redirectType') || '301') as '301' | '302',
    authorName: readStr(f, 'authorName') || 'Alif News 24 Editorial Desk',
    publishedAt: readStr(f, 'publishedAt') || readStr(f, 'createdAt'),
    updatedAt: readStr(f, 'updatedAt'),
    contentHtml,
    targetCountry: readStr(f, 'targetCountry').toLowerCase().trim(),
    hydrateRecord:
      kind === 'article'
        ? buildHydratedPostRecord(f, slug)
        : {
            ...firestoreFieldsToObject(f),
            slug: readStr(f, 'slug') || slug,
            status: 'published',
          },
  };

  if (entityCache.size > 150) {
    const oldestKey = entityCache.keys().next().value;
    if (oldestKey) entityCache.delete(oldestKey);
  }
  entityCache.set(cacheKey, { expiresAt: now + SSR_CACHE_TTL_MS, entity });
  return entity;
}

export async function getEntityRedirectIfAny(
  type: 'article' | 'page',
  slug: string
): Promise<{ status: 301 | 302; location: string } | null> {
  const entity = await fetchEntityBySlug(type, slug);
  if (entity?.redirectUrl?.trim()) {
    return {
      status: entity.redirectType === '302' ? 302 : 301,
      location: entity.redirectUrl.trim(),
    };
  }
  return null;
}

export async function getCanonicalArticlePathIfMismatched(
  requestPath: string,
  slug: string
): Promise<string | null> {
  if (!slug) return null;
  const entity = await fetchEntityBySlug('article', slug);
  if (!entity) return null;
  if (entity.redirectUrl?.trim()) return null;
  const effectiveCountry =
    entity.targetCountry === 'usa' ||
    entity.targetCountry === 'uk' ||
    entity.targetCountry === 'canada' ||
    entity.targetCountry === 'australia'
      ? entity.targetCountry
      : '';
  const canonicalPath = effectiveCountry
    ? `/${effectiveCountry}/${encodeURIComponent(entity.slug)}`
    : `/news/${encodeURIComponent(entity.slug)}`;
  const cleanIncoming = (requestPath || '/').split('?')[0].replace(/\/+$/, '') || '/';
  if (cleanIncoming.toLowerCase() !== canonicalPath.toLowerCase()) {
    return canonicalPath;
  }
  return null;
}

export async function doesPublicEntityExist(
  kind: 'article' | 'page',
  slug: string
): Promise<'found' | 'missing' | 'unknown'> {
  const cleanSlug = String(slug || '').trim();
  if (!cleanSlug) return 'missing';
  const entity = await fetchEntityBySlug(kind, cleanSlug);
  if (entity) return 'found';
  const cacheEntry = entityCache.get(`${kind}:${cleanSlug}`);
  if (cacheEntry && cacheEntry.entity === null) return 'missing';
  return 'unknown';
}

const EXPLICIT_LEGACY_REDIRECTS: Record<string, string> = {
  '/2026/12/christmas-eve-supermoon-december-24-moon.html': '/australia/christmas-eve-supermoon',
  '/2026/12/manchester-united-crisis-old-trafford-chaos.html': '/uk/manchester-united-crisis-fans-protest-2026',
};

const LEGACY_ARCHIVE_PATH_REGEX = /^\/(\d{4})\/(\d{2})\/([a-zA-Z0-9._-]+?)(?:\.html?)?\/?$/i;

const LEGACY_STOPWORDS = new Set([
  'the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'of', 'and', 'or', 'is', 'are', 'was', 'were',
  'by', 'with', 'from', 'as', 'be', 'it', 'its', 'this', 'that', 'about', 'after', 'before',
  'guide', 'update', 'updates', 'news', 'live', 'today', 'latest', 'report', 'essential',
  'complete', 'explained', 'new', 'how', 'what', 'why', 'when', 'who', 'where', 'here', 'all',
  'you', 'your', 'full', 'time', 'now', 'day', 'out', 'over', 'into', 'more', 'vs',
  '2024', '2025', '2026', '2027',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
]);

interface LegacyArticleIndexItem {
  id: string;
  slug: string;
  title: string;
  targetCountry: string;
  canonicalPath: string;
  redirectUrl: string;
  tokens: Set<string>;
}

let legacyArticleIndexCache: { expiresAt: number; items: LegacyArticleIndexItem[] } | null = null;
const legacyResolutionCache = new Map<
  string,
  { expiresAt: number; result: { status: 301 | 302; location: string } | null }
>();

const LEGACY_INDEX_TTL_MS = 15 * 60 * 1000;
const LEGACY_FOUND_TTL_MS = 15 * 60 * 1000;
const LEGACY_MISS_TTL_MS = 10 * 60 * 1000;

export function isLegacyArchivePath(requestPath: string): boolean {
  const clean = (requestPath || '/').split('?')[0];
  return LEGACY_ARCHIVE_PATH_REGEX.test(clean);
}

const REMOVED_ARCHIVE_PATH_REGEX =
  /^\/(?:shop|product|product-category|product-tag|tag|category|size|sizes|pa_size|cart|checkout|my-account|account|wishlist|store)(?:\/.*)?$/i;

export function isRemovedArchivePath(requestPath: string): boolean {
  const clean = (requestPath || '/').split('?')[0];
  return REMOVED_ARCHIVE_PATH_REGEX.test(clean);
}

function toLegacyCanonicalPath(slug: string, targetCountry: string): string {
  const c = String(targetCountry || '').toLowerCase().trim();
  const safeSlug = encodeURIComponent(slug);
  if (c === 'usa' || c === 'uk' || c === 'canada' || c === 'australia') {
    return `/${c}/${safeSlug}`;
  }
  return `/news/${safeSlug}`;
}

function tokenizeLegacySlug(raw: string): Set<string> {
  const parts = String(raw || '')
    .toLowerCase()
    .replace(/\.html?$/i, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const out = new Set<string>();
  for (const p of parts) {
    if (LEGACY_STOPWORDS.has(p)) continue;
    if (p.length < 3 && p !== 'uk' && p !== 'us' && p !== 'ai' && p !== 'm1' && p !== 'ea') continue;
    out.add(p);
  }
  return out;
}

function buildLegacyIndexItem(raw: {
  id?: string;
  slug?: string;
  title?: string;
  targetCountry?: string;
  redirectUrl?: string;
}): LegacyArticleIndexItem | null {
  const slug = String(raw.slug || raw.id || '').toLowerCase().trim();
  if (!slug) return null;
  const targetCountry = String(raw.targetCountry || '').toLowerCase().trim();
  const title = String(raw.title || '').trim();
  return {
    id: String(raw.id || slug).toLowerCase().trim(),
    slug,
    title,
    targetCountry,
    canonicalPath: toLegacyCanonicalPath(slug, targetCountry),
    redirectUrl: String(raw.redirectUrl || '').trim(),
    tokens: tokenizeLegacySlug(slug),
  };
}

async function loadLegacyArticleIndex(): Promise<LegacyArticleIndexItem[]> {
  const now = Date.now();
  if (legacyArticleIndexCache && now < legacyArticleIndexCache.expiresAt) {
    return legacyArticleIndexCache.items;
  }

  const bySlug = new Map<string, LegacyArticleIndexItem>();

  if (isSupabaseConfigured()) {
    try {
      const sb = await fetchSupabaseSitemapRaw();
      if (sb.ok) {
        for (const row of sb.postRows) {
          const d = row.data || {};
          const item = buildLegacyIndexItem({
            id: String(d.id || row.doc_id || ''),
            slug: String(d.slug || ''),
            title: String(d.title || ''),
            targetCountry: String(d.targetCountry || ''),
            redirectUrl: String(d?.seo?.redirectUrl || ''),
          });
          if (item && !bySlug.has(item.slug)) {
            bySlug.set(item.slug, item);
          }
        }
      }
    } catch {
      // Non-fatal: fall through to Firestore merge
    }
  }

  // Merge Firestore projected summaries if Supabase is not configured or still behind
  if (bySlug.size < 50) {
    try {
      const docs = await queryFirestore({
        from: [{ collectionId: 'posts' }],
        select: {
          fields: [
            { fieldPath: 'id' },
            { fieldPath: 'slug' },
            { fieldPath: 'title' },
            { fieldPath: 'targetCountry' },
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
      for (const f of docs) {
        const seoFields = f?.seo?.mapValue?.fields;
        const item = buildLegacyIndexItem({
          id: readStr(f, 'id'),
          slug: readStr(f, 'slug'),
          title: readStr(f, 'title'),
          targetCountry: readStr(f, 'targetCountry'),
          redirectUrl: readStr(seoFields, 'redirectUrl'),
        });
        if (item && !bySlug.has(item.slug)) {
          bySlug.set(item.slug, item);
        }
      }
    } catch {
      if (legacyArticleIndexCache?.items?.length) {
        return legacyArticleIndexCache.items;
      }
    }
  }

  const items = Array.from(bySlug.values());
  if (items.length > 0) {
    legacyArticleIndexCache = { expiresAt: now + LEGACY_INDEX_TTL_MS, items };
  }
  return items;
}

export async function resolveLegacyHtmlRedirect(
  requestPath: string
): Promise<{ status: 301 | 302; location: string } | null> {
  const cleanPath = (requestPath || '/').split('?')[0];
  const lowerClean = cleanPath.toLowerCase().replace(/\/+$/, '') || '/';

  // Pass 0: Explicit known Search Console legacy URL -> current canonical article URL
  if (EXPLICIT_LEGACY_REDIRECTS[lowerClean]) {
    return { status: 301, location: EXPLICIT_LEGACY_REDIRECTS[lowerClean] };
  }

  const match = cleanPath.match(LEGACY_ARCHIVE_PATH_REGEX);
  if (!match) return null;

  const rawLegacySlug = String(match[3] || '').toLowerCase().trim().replace(/\.html?$/i, '');
  if (!rawLegacySlug) return null;

  const cacheKey = cleanPath.toLowerCase();
  const now = Date.now();
  const cached = legacyResolutionCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.result;
  }

  const items = await loadLegacyArticleIndex();
  const stripDupSuffix = rawLegacySlug.replace(/-\d+$/, '');
  let matched: LegacyArticleIndexItem | null = null;

  // Pass 1: Exact slug or document ID match
  for (const item of items) {
    if (item.slug === rawLegacySlug || item.id === rawLegacySlug || item.slug === stripDupSuffix) {
      matched = item;
      break;
    }
  }

  // Pass 2: Article slug is a multi-word prefix of legacy Blogger slug
  // (e.g. "christmas-eve-supermoon" matches "christmas-eve-supermoon-december-24-moon")
  if (!matched) {
    const prefixCandidates = items.filter((item) => {
      const hasMultiWordOrLong = item.slug.length >= 8 && item.slug.includes('-');
      return hasMultiWordOrLong && rawLegacySlug.startsWith(`${item.slug}-`);
    });
    if (prefixCandidates.length > 0) {
      prefixCandidates.sort((a, b) => b.slug.length - a.slug.length);
      matched = prefixCandidates[0];
    }
  }

  // Pass 3: Legacy slug is a strong prefix of current article slug
  if (!matched && rawLegacySlug.length >= 10) {
    const reverseCandidates = items.filter(
      (item) => item.slug.startsWith(`${rawLegacySlug}-`) || (stripDupSuffix.length >= 10 && item.slug.startsWith(`${stripDupSuffix}-`))
    );
    if (reverseCandidates.length > 0) {
      reverseCandidates.sort((a, b) => a.slug.length - b.slug.length);
      matched = reverseCandidates[0];
    }
  }

  // Pass 4: High-confidence meaningful token overlap OR leading 3+ meaningful token prefix match
  // (e.g. "manchester-united-crisis-old-trafford-chaos" -> "manchester-united-crisis-fans-protest-2026")
  if (!matched) {
    const legacyTokens = tokenizeLegacySlug(rawLegacySlug);
    const legacyArr = Array.from(legacyTokens);
    if (legacyTokens.size >= 2) {
      let bestItem: LegacyArticleIndexItem | null = null;
      let bestScore = 0;
      let secondScore = 0;

      for (const item of items) {
        if (item.tokens.size < 2) continue;
        let overlap = 0;
        for (const t of item.tokens) {
          if (legacyTokens.has(t)) overlap++;
        }
        if (overlap < 2) continue;

        const slugArr = Array.from(item.tokens);
        let leadingPrefixMatches = 0;
        const maxLead = Math.min(legacyArr.length, slugArr.length);
        while (leadingPrefixMatches < maxLead && legacyArr[leadingPrefixMatches] === slugArr[leadingPrefixMatches]) {
          leadingPrefixMatches++;
        }

        const slugCoverage = overlap / item.tokens.size;
        const legacyCoverage = overlap / legacyTokens.size;
        const allSlugTokensMatch = overlap === item.tokens.size && item.tokens.size >= 2;
        const strongOverlap =
          overlap >= 3 && Math.max(slugCoverage, legacyCoverage) >= 0.75 && Math.min(slugCoverage, legacyCoverage) >= 0.4;
        const strongLeadingPrefix = leadingPrefixMatches >= 3 && overlap >= 3;

        if (!allSlugTokensMatch && !strongOverlap && !strongLeadingPrefix) continue;

        const score = overlap * 10 + leadingPrefixMatches * 8 + slugCoverage * 5 + legacyCoverage * 3;
        if (score > bestScore) {
          secondScore = bestScore;
          bestScore = score;
          bestItem = item;
        } else if (score > secondScore) {
          secondScore = score;
        }
      }

      if (bestItem && bestScore > secondScore) {
        matched = bestItem;
      }
    }
  }

  const result = matched
    ? {
        status: 301 as const,
        location: matched.redirectUrl || matched.canonicalPath,
      }
    : null;

  if (legacyResolutionCache.size >= 500) {
    const oldestKey = legacyResolutionCache.keys().next().value;
    if (oldestKey) legacyResolutionCache.delete(oldestKey);
  }
  legacyResolutionCache.set(cacheKey, {
    expiresAt: now + (result ? LEGACY_FOUND_TTL_MS : LEGACY_MISS_TTL_MS),
    result,
  });

  return result;
}

export function buildNotFoundHtml(requestPath: string, baseUrl: string): string {
  const cleanBase = String(baseUrl || 'https://www.official1.online').replace(/\/+$/, '');
  const safePath = escapeHtml(String(requestPath || '/').split('?')[0]);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>404 - Page Not Found | Alif News 24</title>
  <meta name="description" content="The requested article could not be found on Alif News 24." />
  <meta name="robots" content="noindex, follow" />
</head>
<body style="margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box;">
  <main style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:40px 32px;text-align:center;box-shadow:0 4px 24px rgba(15,23,42,0.06);">
    <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#dc2626;">Error 404</p>
    <h1 style="margin:0 0 12px;font-size:28px;font-weight:800;line-height:1.2;">Page Not Found</h1>
    <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#475569;">We could not find a matching article for <code style="background:#f1f5f9;padding:2px 6px;border-radius:6px;font-size:13px;word-break:break-all;">${safePath}</code>. It may have been moved or removed.</p>
    <a href="${escapeHtml(cleanBase)}/" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 24px;border-radius:10px;">Go to Homepage</a>
    <nav aria-label="Editions" style="margin-top:24px;padding-top:20px;border-top:1px solid #e2e8f0;display:flex;flex-wrap:wrap;gap:16px;justify-content:center;font-size:13px;font-weight:600;">
      <a href="${escapeHtml(cleanBase)}/usa" style="color:#2563eb;text-decoration:none;">USA</a>
      <a href="${escapeHtml(cleanBase)}/uk" style="color:#2563eb;text-decoration:none;">UK</a>
      <a href="${escapeHtml(cleanBase)}/canada" style="color:#2563eb;text-decoration:none;">Canada</a>
      <a href="${escapeHtml(cleanBase)}/australia" style="color:#2563eb;text-decoration:none;">Australia</a>
    </nav>
  </main>
</body>
</html>`;
}

const COUNTRY_META: Record<string, { label: string; title: string; desc: string }> = {
  usa: {
    label: 'United States Edition',
    title: 'USA Breaking News, Trends & Analysis',
    desc: 'Latest trending American news, economy, politics, tech, and verified headlines on Alif News 24 USA Edition.',
  },
  uk: {
    label: 'United Kingdom Edition',
    title: 'UK Breaking News, Trends & Analysis',
    desc: 'Latest trending United Kingdom news, business, politics, and verified stories on Alif News 24 UK Edition.',
  },
  canada: {
    label: 'Canada Edition',
    title: 'Canada Breaking News, Trends & Analysis',
    desc: 'Latest trending Canadian news, finance, tech, and national updates on Alif News 24 Canada Edition.',
  },
  australia: {
    label: 'Australia Edition',
    title: 'Australia Breaking News, Trends & Analysis',
    desc: 'Latest trending Australian news, economy, lifestyle, and national coverage on Alif News 24 Australia Edition.',
  },
};

function normalizeCanonicalUrl(
  rawCanonical: string | undefined,
  cleanBase: string,
  fallbackCanonical: string,
  enforceExactPath = false
): string {
  const cleanFallback = fallbackCanonical.split('#')[0].split('?')[0].replace(/\/+$/, '') || `${cleanBase}/`;
  const raw = String(rawCanonical || '').trim();
  if (!raw) return cleanFallback;

  let candidate = raw
    .replace(/^https?:\/\/(?:www\.)?alifnews24\.com/i, cleanBase)
    .replace(/^http:\/\/(?:www\.)?official1\.online/i, 'https://www.official1.online')
    .replace(/^https:\/\/official1\.online(?=\/|$)/i, 'https://www.official1.online');

  if (candidate.startsWith('/')) {
    candidate = `${cleanBase}${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return cleanFallback;
    }
    parsed.search = '';
    parsed.hash = '';
    const cleanedPath = parsed.pathname.replace(/\/+$/, '') || '/';
    const isInternalHost =
      parsed.hostname.toLowerCase() === 'www.official1.online' ||
      parsed.hostname.toLowerCase() === 'official1.online' ||
      parsed.hostname.toLowerCase() === new URL(cleanBase).hostname.toLowerCase();

    if (isInternalHost) {
      if (cleanedPath === '/' && cleanFallback !== `${cleanBase}/`) {
        return cleanFallback;
      }
      if (enforceExactPath) {
        return cleanFallback;
      }
      return `${cleanBase}${cleanedPath}`;
    }
    return `${parsed.origin}${cleanedPath}`;
  } catch {
    return cleanFallback;
  }
}

function resolveAbsoluteSocialImage(rawImg: string, cleanBase: string, fallbackImg?: string): string {
  const trimmed = String(rawImg || '').trim();
  const apiMatch = trimmed.match(/^(?:https?:\/\/[^/]+)?\/api\/media\?id=([a-zA-Z0-9_-]+)/i);
  if (apiMatch?.[1]) {
    return `${cleanBase}/media/${encodeURIComponent(apiMatch[1])}.jpg`;
  }
  const abs = trimmed.startsWith('/') ? `${cleanBase}${trimmed}` : trimmed;
  if (abs && !abs.startsWith('data:')) {
    return abs;
  }
  return fallbackImg || DEFAULT_SOCIAL_IMAGE;
}

function injectSocialMetaTags(
  inputHtml: string,
  params: {
    title: string;
    description: string;
    canonicalUrl: string;
    ogTitle?: string;
    ogDescription?: string;
    ogImage: string;
    ogImageAlt?: string;
    ogType: 'website' | 'article' | 'product';
    robots: string;
    twitterCard?: string;
    twitterTitle?: string;
    twitterDescription?: string;
    twitterHandle?: string;
  }
): string {
  let out = inputHtml;
  out = out.replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta\s+name=["']robots["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta\s+property=["']og:(?:url|title|description|type|image|image:width|image:height|image:alt)["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta\s+name=["']twitter:(?:card|site|title|description|image)["'][^>]*>\s*/gi, '');

  const ogTitle = params.ogTitle || params.title;
  const ogDesc = params.ogDescription || params.description;
  const twTitle = params.twitterTitle || ogTitle;
  const twDesc = params.twitterDescription || ogDesc;

  const tags = [
    `<link rel="canonical" href="${escapeHtml(params.canonicalUrl)}" />`,
    `<meta name="robots" content="${escapeHtml(params.robots)}" />`,
    `<meta property="og:url" content="${escapeHtml(params.canonicalUrl)}" />`,
    `<meta property="og:title" content="${escapeHtml(ogTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(ogDesc)}" />`,
    `<meta property="og:type" content="${params.ogType}" />`,
    `<meta property="og:image" content="${escapeHtml(params.ogImage)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escapeHtml(params.ogImageAlt || ogTitle)}" />`,
    `<meta name="twitter:card" content="${escapeHtml(params.twitterCard || 'summary_large_image')}" />`,
    ...(params.twitterHandle ? [`<meta name="twitter:site" content="${escapeHtml(params.twitterHandle)}" />`] : []),
    `<meta name="twitter:title" content="${escapeHtml(twTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(twDesc)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(params.ogImage)}" />`,
  ].join('\n    ');

  return out.replace(/<\/head>/i, `    ${tags}\n  </head>`);
}

const POST_CARD_SELECT_FIELDS = [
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
  'seo',
  'targetCountry',
  'isBreaking',
  'isTrending',
  'isHomepageSlider',
  'isEditorPick',
  'views',
  'createdAt',
  'publishedAt',
  'updatedAt',
  'readTime',
].map((fieldPath) => ({ fieldPath }));

let cachedPublishedPostDocs: { expiresAt: number; docs: Array<Record<string, any>>; source: 'supabase' | 'firebase' } | null = null;
let cachedCategoriesDocs: { expiresAt: number; docs: Array<Record<string, any>>; source: 'supabase' | 'firebase' } | null = null;

export function invalidateSsrCache(): void {
  cachedPublishedPostDocs = null;
  cachedCategoriesDocs = null;
  countryPostsCache.clear();
  categoryPostsCache.clear();
  entityCache.clear();
  legacyArticleIndexCache = null;
  legacyResolutionCache.clear();
}

async function fetchSharedPublishedPostSummaries(): Promise<Array<Record<string, any>>> {
  const now = Date.now();
  if (cachedPublishedPostDocs && now < cachedPublishedPostDocs.expiresAt) {
    return cachedPublishedPostDocs.docs;
  }

  if (isSupabaseConfigured()) {
    const sbPosts = await fetchSupabaseCollectionList(
      'posts',
      'status=eq.published&order=updated_at.desc,doc_id.desc&limit=10'
    );
    if (sbPosts.ok && sbPosts.rows.length > 0) {
      const docs = sbPosts.rows.map((r) => objectToFsFields(r.data || {}));
      cachedPublishedPostDocs = { expiresAt: now + SUPABASE_SSR_CACHE_TTL_MS, docs, source: 'supabase' };
      return docs;
    }
  }

  try {
    let docs: Array<Record<string, any>>;
    if (ssrPostsIndexMissing) {
      docs = await queryFirestore({
        from: [{ collectionId: 'posts' }],
        select: { fields: POST_CARD_SELECT_FIELDS },
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'published' },
          },
        },
        limit: 10,
      });
    } else {
      try {
        docs = await queryFirestore({
          from: [{ collectionId: 'posts' }],
          select: { fields: POST_CARD_SELECT_FIELDS },
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          orderBy: [
            { field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' },
            { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
          ],
          limit: 10,
        });
      } catch (err: any) {
        if (!String(err?.message || '').includes('429')) {
          ssrPostsIndexMissing = true;
        }
        docs = await queryFirestore({
          from: [{ collectionId: 'posts' }],
          select: { fields: POST_CARD_SELECT_FIELDS },
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          limit: 10,
        });
      }
    }
    cachedPublishedPostDocs = { expiresAt: now + SSR_CACHE_TTL_MS, docs, source: 'firebase' };
    return docs;
  } catch {
    return cachedPublishedPostDocs?.docs || [];
  }
}

async function fetchSharedCategoriesDocs(): Promise<Array<Record<string, any>>> {
  const now = Date.now();
  if (cachedCategoriesDocs && now < cachedCategoriesDocs.expiresAt) {
    return cachedCategoriesDocs.docs;
  }

  if (isSupabaseConfigured()) {
    const sbCats = await fetchSupabaseCollectionList('categories', 'limit=25');
    if (sbCats.ok && sbCats.rows.length > 0) {
      const docs = sbCats.rows.map((r) => objectToFsFields(r.data || {}));
      cachedCategoriesDocs = { expiresAt: now + SUPABASE_SSR_CACHE_TTL_MS, docs, source: 'supabase' };
      return docs;
    }
  }

  try {
    const docs = await queryFirestore({
      from: [{ collectionId: 'categories' }],
      limit: 25,
    });
    cachedCategoriesDocs = { expiresAt: now + SSR_CACHE_TTL_MS, docs, source: 'firebase' };
    return docs;
  } catch {
    return cachedCategoriesDocs?.docs || [];
  }
}

async function fetchCountryPosts(country: string): Promise<CountryPostSummary[]> {
  const now = Date.now();
  const cached = countryPostsCache.get(country);
  if (cached && now < cached.expiresAt) {
    return cached.items;
  }

  const docs = await fetchSharedPublishedPostSummaries();
  if (docs.length === 0 && cached?.items?.length) {
    return cached.items;
  }

  const items = docs
    .map((f) => {
      const slug = readStr(f, 'slug') || readStr(f, 'id');
      return {
        title: readStr(f, 'title'),
        slug,
        excerpt: readStr(f, 'excerpt') || readStr(f, 'subtitle'),
        targetCountry: readStr(f, 'targetCountry').toLowerCase().trim(),
        featuredImage: readStr(f, 'featuredImage'),
        publishedAt: readStr(f, 'publishedAt') || readStr(f, 'createdAt'),
        hydrateRecord: buildHydratedPostRecord(f, slug),
      };
    })
    .filter((p) => {
      if (!p.title || !p.slug) return false;
      if (country === 'global') return true;
      if (country === 'usa') return p.targetCountry === 'usa' || !p.targetCountry;
      return p.targetCountry === country;
    })
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, 30)
    .map(({ title, slug, excerpt, targetCountry, featuredImage, hydrateRecord }) => ({
      title,
      slug,
      excerpt,
      targetCountry,
      featuredImage,
      hydrateRecord,
    }));

  const countryTtl = cachedPublishedPostDocs?.source === 'supabase' ? SUPABASE_SSR_CACHE_TTL_MS : SSR_CACHE_TTL_MS;
  countryPostsCache.set(country, { expiresAt: now + countryTtl, items });
  return items;
}

function slugifyCategoryToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

async function fetchCategoryPostsAndMeta(categorySlug: string): Promise<{
  name: string;
  slug: string;
  metaTitle: string;
  metaDescription: string;
  posts: CountryPostSummary[];
}> {
  const cleanSlug = slugifyCategoryToken(categorySlug) || 'news';
  const now = Date.now();
  const cachedCat = categoryPostsCache.get(cleanSlug);
  if (cachedCat && now < cachedCat.expiresAt) {
    return cachedCat.data;
  }

  let catName = cleanSlug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  let metaTitle = '';
  let metaDescription = '';

  try {
    const [catDocs, postDocs] = await Promise.all([
      fetchSharedCategoriesDocs(),
      fetchSharedPublishedPostSummaries(),
    ]);

    for (const cf of catDocs) {
      const cName = readStr(cf, 'name').trim();
      const cSlug = slugifyCategoryToken(readStr(cf, 'slug') || cName);
      if (cSlug === cleanSlug || cName.toLowerCase() === categorySlug.toLowerCase().trim()) {
        if (cName) catName = cName;
        metaTitle = readStr(cf, 'metaTitle').trim();
        metaDescription = readStr(cf, 'metaDescription').trim();
        break;
      }
    }

    const posts = postDocs
      .map((f) => {
        const slug = readStr(f, 'slug') || readStr(f, 'id');
        const primaryCat = readStr(f, 'category');
        const arrCats = Array.isArray(f?.categories?.arrayValue?.values)
          ? f.categories.arrayValue.values.map((v: any) => String(v?.stringValue || '').trim()).filter(Boolean)
          : [];
        const allCats = [primaryCat, ...arrCats].filter(Boolean);
        return {
          title: readStr(f, 'title'),
          slug,
          excerpt: readStr(f, 'excerpt') || readStr(f, 'subtitle'),
          targetCountry: readStr(f, 'targetCountry').toLowerCase().trim(),
          featuredImage: readStr(f, 'featuredImage'),
          publishedAt: readStr(f, 'publishedAt') || readStr(f, 'createdAt'),
          allCats,
          hydrateRecord: buildHydratedPostRecord(f, slug),
        };
      })
      .filter((p) => {
        if (!p.title || !p.slug) return false;
        return p.allCats.some(
          (c) => slugifyCategoryToken(c) === cleanSlug || c.toLowerCase().trim() === catName.toLowerCase()
        );
      })
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .slice(0, 30)
      .map(({ title, slug, excerpt, targetCountry, featuredImage, hydrateRecord }) => ({
        title,
        slug,
        excerpt,
        targetCountry,
        featuredImage,
        hydrateRecord,
      }));

    const result = {
      name: catName,
      slug: cleanSlug,
      metaTitle,
      metaDescription,
      posts,
    };
    if (categoryPostsCache.size > 50) {
      const oldest = categoryPostsCache.keys().next().value;
      if (oldest) categoryPostsCache.delete(oldest);
    }
    const catTtl =
      cachedPublishedPostDocs?.source === 'supabase' || cachedCategoriesDocs?.source === 'supabase'
        ? SUPABASE_SSR_CACHE_TTL_MS
        : SSR_CACHE_TTL_MS;
    categoryPostsCache.set(cleanSlug, {
      expiresAt: now + catTtl,
      data: result,
    });
    return result;
  } catch {
    return (
      cachedCat?.data || {
        name: catName,
        slug: cleanSlug,
        metaTitle,
        metaDescription,
        posts: [],
      }
    );
  }
}

async function fetchPublishedAffiliateProducts(): Promise<
  Array<{
    id: string;
    title: string;
    description: string;
    amazonUrl: string;
    imageUrl: string;
    price: string;
    originalPrice: string;
    badgeText: string;
    category: string;
    brand: string;
    asin: string;
    rating?: number;
    reviewCount?: number;
    isFeatured: boolean;
    status: 'published';
    clicks: number;
    sortOrder: number;
    createdAt: string;
    updatedAt: string;
  }>
> {
  const now = Date.now();
  if (cachedAffiliates && now < cachedAffiliates.expiresAt) {
    return cachedAffiliates.items;
  }
  try {
    let docs: Array<Record<string, any>> = [];
    if (isSupabaseConfigured()) {
      const sbAff = await fetchSupabaseCollectionList(
        'affiliate_products',
        'status=eq.published&limit=20'
      );
      if (sbAff.ok && sbAff.rows.length > 0) {
        docs = sbAff.rows.map((r) => objectToFsFields(r.data || {}));
      }
    }
    if (docs.length === 0) {
      docs = await queryFirestore({
        from: [{ collectionId: 'affiliate_products' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'published' },
          },
        },
        limit: 20,
      });
    }
    const items = docs
      .map((f) => {
        const ratingVal = readNum(f, 'rating');
        const reviewVal = readNum(f, 'reviewCount');
        return {
          id: readStr(f, 'id'),
          title: readStr(f, 'title'),
          description: readStr(f, 'description'),
          amazonUrl: readStr(f, 'amazonUrl'),
          imageUrl: readStr(f, 'imageUrl'),
          price: readStr(f, 'price'),
          originalPrice: readStr(f, 'originalPrice'),
          badgeText: readStr(f, 'badgeText'),
          category: readStr(f, 'category') || 'Recommended Gear',
          brand: readStr(f, 'brand'),
          asin: readStr(f, 'asin'),
          rating: ratingVal > 0 ? Math.min(5, ratingVal) : undefined,
          reviewCount: reviewVal > 0 ? Math.round(reviewVal) : undefined,
          isFeatured: readBool(f, 'isFeatured', false),
          status: 'published' as const,
          clicks: Math.max(0, Math.round(readNum(f, 'clicks'))),
          sortOrder: readNum(f, 'sortOrder'),
          createdAt: readStr(f, 'createdAt'),
          updatedAt: readStr(f, 'updatedAt'),
        };
      })
      .filter((x) => Boolean(x.title && x.amazonUrl));
    cachedAffiliates = { expiresAt: now + SSR_CACHE_TTL_MS, items };
    return items;
  } catch {
    return cachedAffiliates?.items || [];
  }
}

export async function injectSeoIntoHtml(
  templateHtml: string,
  options: {
    type: 'article' | 'page' | 'country' | 'home' | 'affiliate' | 'category' | 'author';
    slug?: string;
    country?: string;
    baseUrl: string;
    isSearchQuery?: boolean;
  }
): Promise<string> {
  const cleanBase = options.baseUrl
    .replace(/\/+$/, '')
    .replace(/^http:\/\/(?:www\.)?official1\.online$/i, 'https://www.official1.online')
    .replace(/^https?:\/\/official1\.online$/i, 'https://www.official1.online');
  const countryKey = (options.country || '').toLowerCase().trim();
  const [entity, siteCfg, countryPosts, affiliateItems, categoryData] = await Promise.all([
    options.type === 'article' || options.type === 'page'
      ? fetchEntityBySlug(options.type, options.slug || '')
      : Promise.resolve(null),
    fetchSiteConfig(),
    options.type === 'country' && countryKey
      ? fetchCountryPosts(countryKey)
      : options.type === 'home' || options.type === 'author'
      ? fetchCountryPosts('global')
      : Promise.resolve([]),
    options.type === 'affiliate' ? fetchPublishedAffiliateProducts() : Promise.resolve([]),
    options.type === 'category' && options.slug
      ? fetchCategoryPostsAndMeta(options.slug)
      : Promise.resolve(null),
  ]);

  let html = templateHtml;

  // Inject Google, Bing, Yandex verification tags
  const pubMatch = siteCfg.adsenseClientId.match(/(?:ca-)?(pub-\d{10,})/i);
  const adsenseId = pubMatch ? `ca-${pubMatch[1].toLowerCase()}` : '';
  const isRealAdSense = Boolean(adsenseId && adsenseId !== 'ca-pub-9386736849071234');

  if (siteCfg.searchConsoleCode) {
    html = html.replace(
      /<meta\s+name="google-site-verification"[^>]*>/i,
      `<meta name="google-site-verification" content="${escapeHtml(siteCfg.searchConsoleCode)}" id="google-site-verification" />`
    );
  }
  if (siteCfg.bingVerificationCode) {
    html = html.replace(
      /<\/head>/i,
      `    <meta name="msvalidate.01" content="${escapeHtml(siteCfg.bingVerificationCode)}" />\n  </head>`
    );
  }
  if (siteCfg.yandexVerificationCode) {
    html = html.replace(
      /<\/head>/i,
      `    <meta name="yandex-verification" content="${escapeHtml(siteCfg.yandexVerificationCode)}" />\n  </head>`
    );
  }

  if (isRealAdSense) {
    const metaAdSense = `<meta name="google-adsense-account" content="${escapeHtml(adsenseId)}" id="google-adsense-account" />`;
    const scriptAdSense = `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsenseId)}" crossorigin="anonymous" data-alif-adsense="true"></script>`;
    if (html.includes('name="google-adsense-account"')) {
      html = html.replace(/<meta\s+name="google-adsense-account"[^>]*>/i, metaAdSense);
      if (html.includes('data-alif-adsense="true"')) {
        html = html.replace(
          /<script async src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=[^"]+"[^>]*data-alif-adsense="true"><\/script>/i,
          scriptAdSense
        );
      } else {
        html = html.replace(/<\/head>/i, `    ${scriptAdSense}\n  </head>`);
      }
    } else {
      html = html.replace(/<\/head>/i, `    ${metaAdSense}\n    ${scriptAdSense}\n  </head>`);
    }
  }

  const gaMatch = siteCfg.googleAnalyticsId.match(/\b(G-[A-Z0-9]{6,})\b/i);
  const gaId = gaMatch ? gaMatch[1].toUpperCase() : '';
  const isRealGa = Boolean(gaId && gaId !== 'G-AN24820921');
  if (isRealGa) {
    if (html.includes('data-alif-ga="true"')) {
      html = html.replace(
        /<script async src="https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=[^"]+" data-alif-ga="true"><\/script>/i,
        `<script async src="https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}" data-alif-ga="true"></script>`
      );
      html = html.replace(
        /<script data-alif-ga-init="true">[\s\S]*?<\/script>/i,
        `<script data-alif-ga-init="true">window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments);}window.gtag=window.gtag||gtag;gtag('js',new Date());if(!window.location.pathname.startsWith('/admin')){gtag('config','${escapeHtml(gaId)}');}</script>`
      );
    } else {
      const gaTag = `<script async src="https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}" data-alif-ga="true"></script>\n    <script data-alif-ga-init="true">window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments);}window.gtag=window.gtag||gtag;gtag('js',new Date());if(!window.location.pathname.startsWith('/admin')){gtag('config','${escapeHtml(gaId)}');}</script>`;
      html = html.replace(/<\/head>/i, `    ${gaTag}\n  </head>`);
    }
  }

  const oneLinkHeadHtml = buildSafeAmazonOneLinkHeadHtml(siteCfg.amazonOneLinkScript);
  if (oneLinkHeadHtml) {
    html = html.replace(/<script\b[^>]*data-alif-onelink="true"[^>]*>[\s\S]*?<\/script>\s*/gi, '');
    html = html.replace(/<\/head>/i, `    ${oneLinkHeadHtml}\n  </head>`);
  }

  const defaultRobots =
    options.isSearchQuery && siteCfg.noindexSearchResults
      ? 'noindex, follow'
      : siteCfg.defaultRobots || 'index, follow, max-image-preview:large';

  if (options.type === 'home') {
    const homeTitle = siteCfg.homeSeoTitle || `${siteCfg.siteName} - America's 24/7 Live News Portal`;
    const homeDesc = siteCfg.homeSeoDescription;
    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(homeTitle)}</title>`);
    html = html.replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${escapeHtml(homeDesc)}" />`
    );
    html = injectSocialMetaTags(html, {
      title: homeTitle,
      description: homeDesc,
      canonicalUrl: `${cleanBase}/`,
      ogTitle: siteCfg.defaultOgTitle || homeTitle,
      ogDescription: siteCfg.defaultOgDescription || homeDesc,
      ogImage: siteCfg.defaultOgImage,
      ogType: 'website',
      robots: defaultRobots,
      twitterHandle: siteCfg.twitterHandle,
    });

    if (countryPosts.length > 0) {
      const homeSsrScript = `<script id="alif-ssr-state" type="application/json">${serializeSafeJsonForHtml({
        posts: countryPosts.map((p) => p.hydrateRecord),
      })}</script>`;
      html = html.replace(/<\/head>/i, `    ${homeSsrScript}\n  </head>`);
    }

    const listMarkup = countryPosts
      .map((p) => {
        const href =
          p.targetCountry === 'usa' || p.targetCountry === 'uk' || p.targetCountry === 'canada' || p.targetCountry === 'australia'
            ? `/${p.targetCountry}/${encodeURIComponent(p.slug)}`
            : `/news/${encodeURIComponent(p.slug)}`;
        return `<li style="margin-bottom:16px;"><a href="${escapeHtml(href)}" style="font-size:20px;font-weight:700;color:#0f172a;text-decoration:none;">${escapeHtml(p.title)}</a><p style="margin:4px 0 0;color:#475569;font-size:14px;">${escapeHtml(p.excerpt)}</p></li>`;
      })
      .join('\n');

    const homeBody = `
    <div id="root">
      <main style="max-width:860px;margin:40px auto;padding:0 20px;font-family:Georgia,serif;color:#0f172a;line-height:1.6;">
        <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#dc2626;font-weight:700;">${escapeHtml(siteCfg.siteName)} · Alif Sheen Group</p>
        <h1 style="font-size:32px;line-height:1.25;margin:8px 0 12px;">${escapeHtml(siteCfg.siteName)} — 24/7 International News</h1>
        <nav style="margin-bottom:24px;display:flex;gap:12px;flex-wrap:wrap;font-size:14px;">
          <a href="/usa">USA Edition</a>
          <a href="/uk">UK Edition</a>
          <a href="/canada">Canada Edition</a>
          <a href="/australia">Australia Edition</a>
          <a href="/affiliated-produts">Amazon Products</a>
          <a href="/author/alif-sheen">Alif Sheen</a>
          <a href="/page/about-us">About Us</a>
          <a href="/page/editorial-policy">Editorial Policy</a>
          <a href="/page/corrections-policy">Corrections Policy</a>
          <a href="/page/contact">Contact</a>
          <a href="/page/privacy-policy">Privacy Policy</a>
        </nav>
        <ul style="list-style:none;padding:0;margin:0;">${listMarkup}</ul>
      </main>
    </div>`;

    html = html.replace(/<div\s+id="root"\s*><\/div>/i, homeBody);
    return html;
  }

  if (options.type === 'country' && COUNTRY_META[countryKey]) {
    const meta = COUNTRY_META[countryKey];
    const canonicalUrl = `${cleanBase}/${countryKey}`;
    const fullTitle = `${meta.title} ${siteCfg.titleSeparator} ${siteCfg.siteName}`;
    const leadPostImage = countryPosts.find((p) => p.featuredImage && !p.featuredImage.startsWith('data:'))?.featuredImage || '';
    const countryOgImage = resolveAbsoluteSocialImage(leadPostImage, cleanBase, siteCfg.defaultOgImage);

    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(fullTitle)}</title>`);
    html = html.replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${escapeHtml(meta.desc)}" />`
    );
    html = injectSocialMetaTags(html, {
      title: fullTitle,
      description: meta.desc,
      canonicalUrl,
      ogImage: countryOgImage,
      ogType: 'website',
      robots: defaultRobots,
      twitterHandle: siteCfg.twitterHandle,
    });

    if (countryPosts.length > 0) {
      const countrySsrScript = `<script id="alif-ssr-state" type="application/json">${serializeSafeJsonForHtml({
        posts: countryPosts.map((p) => p.hydrateRecord),
      })}</script>`;
      html = html.replace(/<\/head>/i, `    ${countrySsrScript}\n  </head>`);
    }

    const listMarkup = countryPosts
      .map((p) => {
        const href =
          p.targetCountry === 'usa' || p.targetCountry === 'uk' || p.targetCountry === 'canada' || p.targetCountry === 'australia'
            ? `/${p.targetCountry}/${encodeURIComponent(p.slug)}`
            : `/news/${encodeURIComponent(p.slug)}`;
        return `<li style="margin-bottom:16px;"><a href="${escapeHtml(href)}" style="font-size:20px;font-weight:700;color:#0f172a;text-decoration:none;">${escapeHtml(p.title)}</a><p style="margin:4px 0 0;color:#475569;font-size:14px;">${escapeHtml(p.excerpt)}</p></li>`;
      })
      .join('\n');

    const countryBody = `
    <div id="root">
      <main style="max-width:860px;margin:40px auto;padding:0 20px;font-family:Georgia,serif;color:#0f172a;line-height:1.6;">
        <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#dc2626;font-weight:700;">${escapeHtml(siteCfg.siteName)} · ${escapeHtml(meta.label)}</p>
        <h1 style="font-size:32px;line-height:1.25;margin:8px 0 12px;">${escapeHtml(meta.title)}</h1>
        <p style="color:#475569;margin-bottom:24px;">${escapeHtml(meta.desc)}</p>
        <ul style="list-style:none;padding:0;margin:0;">${listMarkup}</ul>
      </main>
    </div>`;

    html = html.replace(/<div\s+id="root"\s*><\/div>/i, countryBody);
    return html;
  }

  if (options.type === 'category' && categoryData) {
    const canonicalUrl = `${cleanBase}/category/${encodeURIComponent(categoryData.slug)}`;
    const catTitle = categoryData.metaTitle || `${categoryData.name} News & Analysis`;
    const fullTitle = `${catTitle} ${siteCfg.titleSeparator} ${siteCfg.siteName}`;
    const catDesc =
      categoryData.metaDescription ||
      `Latest verified ${categoryData.name} news, reports, and in-depth analysis on ${siteCfg.siteName}.`;
    const leadPostImage =
      categoryData.posts.find((p) => p.featuredImage && !p.featuredImage.startsWith('data:'))?.featuredImage || '';
    const catOgImage = resolveAbsoluteSocialImage(leadPostImage, cleanBase, siteCfg.defaultOgImage);
    const catRobots = categoryData.posts.length > 0 ? defaultRobots : 'noindex, follow';

    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(fullTitle)}</title>`);
    html = html.replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${escapeHtml(catDesc)}" />`
    );
    html = injectSocialMetaTags(html, {
      title: catTitle,
      description: catDesc,
      canonicalUrl,
      ogImage: catOgImage,
      ogType: 'website',
      robots: catRobots,
      twitterHandle: siteCfg.twitterHandle,
    });

    if (categoryData.posts.length > 0) {
      const catSsrScript = `<script id="alif-ssr-state" type="application/json">${serializeSafeJsonForHtml({
        posts: categoryData.posts.map((p) => p.hydrateRecord),
      })}</script>`;
      html = html.replace(/<\/head>/i, `    ${catSsrScript}\n  </head>`);
    }

    const listMarkup = categoryData.posts
      .map((p) => {
        const href =
          p.targetCountry === 'usa' || p.targetCountry === 'uk' || p.targetCountry === 'canada' || p.targetCountry === 'australia'
            ? `/${p.targetCountry}/${encodeURIComponent(p.slug)}`
            : `/news/${encodeURIComponent(p.slug)}`;
        return `<li style="margin-bottom:16px;"><a href="${escapeHtml(href)}" style="font-size:20px;font-weight:700;color:#0f172a;text-decoration:none;">${escapeHtml(p.title)}</a><p style="margin:4px 0 0;color:#475569;font-size:14px;">${escapeHtml(p.excerpt)}</p></li>`;
      })
      .join('\n');

    const catBody = `
    <div id="root">
      <main style="max-width:860px;margin:40px auto;padding:0 20px;font-family:Georgia,serif;color:#0f172a;line-height:1.6;">
        <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#dc2626;font-weight:700;">${escapeHtml(siteCfg.siteName)} · Category</p>
        <h1 style="font-size:32px;line-height:1.25;margin:8px 0 12px;">${escapeHtml(categoryData.name)} News</h1>
        <p style="color:#475569;margin-bottom:24px;">${escapeHtml(catDesc)}</p>
        <ul style="list-style:none;padding:0;margin:0;">${listMarkup}</ul>
      </main>
    </div>`;

    html = html.replace(/<div\s+id="root"\s*><\/div>/i, catBody);
    return html;
  }

  if (options.type === 'affiliate') {
    const matchedProduct = options.slug
      ? findAffiliateProductByParam(affiliateItems, options.slug)
      : undefined;

    if (affiliateItems.length > 0) {
      const ssrStateScript = `<script id="alif-ssr-state" type="application/json">${serializeSafeJsonForHtml({
        affiliateProducts: affiliateItems,
      })}</script>`;
      html = html.replace(/<\/head>/i, `    ${ssrStateScript}\n  </head>`);
    }

    if (matchedProduct) {
      const productPath = getAffiliateProductPath(matchedProduct);
      const canonicalUrl = `${cleanBase}${productPath}`;
      const prodTitle = `${matchedProduct.title}${matchedProduct.price ? ` (${matchedProduct.price})` : ''} ${siteCfg.titleSeparator} ${siteCfg.siteName}`;
      const prodMetaDesc =
        stripMarkdownForMeta(matchedProduct.description, 160) ||
        `Recommended ${matchedProduct.category} product on ${siteCfg.siteName}. View full details and verified Amazon listing.`;
      const prodOgImage = resolveAbsoluteSocialImage(
        matchedProduct.imageUrl,
        cleanBase,
        siteCfg.defaultOgImage
      );

      html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(prodTitle)}</title>`);
      html = html.replace(
        /<meta\s+name="description"[^>]*>/i,
        `<meta name="description" content="${escapeHtml(prodMetaDesc)}" />`
      );
      html = injectSocialMetaTags(html, {
        title: matchedProduct.title,
        description: prodMetaDesc,
        canonicalUrl,
        ogImage: prodOgImage,
        ogType: 'product',
        robots: defaultRobots,
        twitterHandle: siteCfg.twitterHandle,
      });

      const numericPrice = (matchedProduct.price || '').replace(/[^0-9.]/g, '');
      const ratingNum = Number(matchedProduct.rating || 0);
      const reviewNum = Math.round(Number(matchedProduct.reviewCount || 0));
      const rawSchemaName = String(matchedProduct.title || '').replace(/\s+/g, ' ').trim();
      const schemaProductName =
        rawSchemaName.length > 150
          ? `${rawSchemaName.slice(0, rawSchemaName.lastIndexOf(' ', 149) > 90 ? rawSchemaName.lastIndexOf(' ', 149) : 149).trim()}`
          : rawSchemaName;
      const priceValidUntil = `${new Date().getFullYear() + 1}-12-31`;
      const productJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: schemaProductName,
        description: prodMetaDesc,
        image: prodOgImage,
        sku: matchedProduct.asin || matchedProduct.id,
        brand: matchedProduct.brand
          ? { '@type': 'Brand', name: matchedProduct.brand }
          : undefined,
        category: matchedProduct.category,
        url: canonicalUrl,
        offers: numericPrice
          ? {
              '@type': 'Offer',
              price: numericPrice,
              priceCurrency: 'USD',
              priceValidUntil,
              itemCondition: 'https://schema.org/NewCondition',
              availability: 'https://schema.org/InStock',
              url: matchedProduct.amazonUrl,
              shippingDetails: {
                '@type': 'OfferShippingDetails',
                shippingRate: {
                  '@type': 'MonetaryAmount',
                  value: 0,
                  currency: 'USD',
                },
                shippingDestination: {
                  '@type': 'DefinedRegion',
                  addressCountry: 'US',
                },
                deliveryTime: {
                  '@type': 'ShippingDeliveryTime',
                  handlingTime: {
                    '@type': 'QuantitativeValue',
                    minValue: 0,
                    maxValue: 2,
                    unitCode: 'DAY',
                  },
                  transitTime: {
                    '@type': 'QuantitativeValue',
                    minValue: 1,
                    maxValue: 5,
                    unitCode: 'DAY',
                  },
                },
              },
              hasMerchantReturnPolicy: {
                '@type': 'MerchantReturnPolicy',
                applicableCountry: 'US',
                returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
                merchantReturnDays: 30,
                returnMethod: 'https://schema.org/ReturnByMail',
                returnFees: 'https://schema.org/FreeReturn',
              },
            }
          : undefined,
        aggregateRating:
          ratingNum > 0 && reviewNum > 0
            ? {
                '@type': 'AggregateRating',
                ratingValue: ratingNum.toFixed(1),
                reviewCount: reviewNum,
                bestRating: '5',
                worstRating: '1',
              }
            : undefined,
      };
      html = html.replace(
        /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
        `<script type="application/ld+json">\n    ${JSON.stringify(productJsonLd)}\n    </script>`
      );

      const formattedProdHtml =
        formatPlainTextHtml(matchedProduct.description, matchedProduct.title) ||
        `<p>${escapeHtml(prodMetaDesc)}</p>`;
      const ratingLine =
        ratingNum > 0 || reviewNum > 0
          ? `<p style="font-size:14px;font-weight:700;color:#b45309;margin:8px 0;">${
              ratingNum > 0 ? `★ ${ratingNum.toFixed(1)} / 5` : 'Customer Reviews'
            }${reviewNum > 0 ? ` (${reviewNum.toLocaleString()} reviews)` : ''}</p>`
          : '';
      const prodImgSrc =
        matchedProduct.imageUrl && !matchedProduct.imageUrl.startsWith('data:')
          ? prodOgImage
          : '';
      const prodImgTag = prodImgSrc
        ? `<img src="${escapeHtml(prodImgSrc)}" alt="${escapeHtml(
            matchedProduct.title
          )}" style="max-width:420px;width:100%;height:auto;border-radius:12px;margin:16px 0;" />`
        : '';

      const prodBody = `
      <div id="root">
        <main style="max-width:860px;margin:40px auto;padding:0 20px;font-family:Georgia,serif;color:#0f172a;line-height:1.65;">
          <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#b45309;font-weight:700;">${escapeHtml(
            matchedProduct.category
          )}${matchedProduct.brand ? ` · ${escapeHtml(matchedProduct.brand)}` : ''}</p>
          <h1 style="font-size:32px;line-height:1.25;margin:8px 0 12px;">${escapeHtml(
            matchedProduct.title
          )}</h1>
          ${ratingLine}
          ${
            matchedProduct.price
              ? `<p style="font-size:22px;font-weight:800;color:#0f172a;margin:8px 0;">${escapeHtml(
                  matchedProduct.price
                )}${
                  matchedProduct.originalPrice
                    ? ` <span style="font-size:14px;color:#64748b;text-decoration:line-through;">${escapeHtml(
                        matchedProduct.originalPrice
                      )}</span>`
                    : ''
                }</p>`
              : ''
          }
          ${prodImgTag}
          <div style="color:#334155;margin:20px 0;">${formattedProdHtml}</div>
          <p style="margin:24px 0;"><a href="${escapeHtml(
            matchedProduct.amazonUrl
          )}" rel="nofollow sponsored noopener noreferrer" style="display:inline-block;padding:12px 22px;background:#f59e0b;color:#0f172a;font-weight:800;border-radius:10px;text-decoration:none;">Buy / View on Amazon</a></p>
          <p style="font-size:12px;color:#64748b;">Affiliate Disclosure: As an Amazon Associate, ${escapeHtml(
            siteCfg.siteName
          )} earns from qualifying purchases.</p>
        </main>
      </div>`;

      html = html.replace(/<div\s+id="root"\s*><\/div>/i, prodBody);
      return html;
    }

    const canonicalUrl = `${cleanBase}/affiliated-produts`;
    const affTitle = `Curated Amazon Products & Gear ${siteCfg.titleSeparator} ${siteCfg.siteName}`;
    const affDesc =
      'Recommended electronics, workspace gear, books, and everyday essentials curated by Alif News 24. Amazon Associate picks.';
    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(affTitle)}</title>`);
    html = html.replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${escapeHtml(affDesc)}" />`
    );
    html = injectSocialMetaTags(html, {
      title: `Curated Amazon Products & Gear`,
      description: affDesc,
      canonicalUrl,
      ogImage: siteCfg.defaultOgImage,
      ogType: 'website',
      robots: defaultRobots,
      twitterHandle: siteCfg.twitterHandle,
    });

    const itemListJsonLd = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Curated Amazon Products & Gear',
      description: affDesc,
      url: canonicalUrl,
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: affiliateItems.slice(0, 30).map((item, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: item.title,
          url: `${cleanBase}${getAffiliateProductPath(item)}`,
        })),
      },
    };
    html = html.replace(
      /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
      `<script type="application/ld+json">\n    ${JSON.stringify(itemListJsonLd)}\n    </script>`
    );

    const listHtml = affiliateItems
      .map(
        (item) =>
          `<li style="margin-bottom:18px;"><a href="${escapeHtml(
            getAffiliateProductPath(item)
          )}" style="font-weight:700;color:#0f172a;text-decoration:none;">${escapeHtml(item.title)}</a>${
            item.price ? ` — <span>${escapeHtml(item.price)}</span>` : ''
          }<p style="margin:4px 0;color:#475569;font-size:14px;">${escapeHtml(
            stripMarkdownForMeta(item.description, 200)
          )}</p><a href="${escapeHtml(
            item.amazonUrl
          )}" rel="nofollow sponsored noopener noreferrer">View on Amazon</a></li>`
      )
      .join('\n');

    const affBody = `
    <div id="root">
      <main style="max-width:860px;margin:40px auto;padding:0 20px;font-family:Georgia,serif;color:#0f172a;line-height:1.6;">
        <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#b45309;font-weight:700;">${escapeHtml(
          siteCfg.siteName
        )} · Affiliate Storefront</p>
        <h1 style="font-size:32px;line-height:1.25;margin:8px 0 12px;">Curated Amazon Products & Gear</h1>
        <p style="color:#475569;margin-bottom:24px;">Affiliate Disclosure: As an Amazon Associate, ${escapeHtml(
          siteCfg.siteName
        )} earns from qualifying purchases.</p>
        <ul style="list-style:none;padding:0;margin:0;">${listHtml}</ul>
      </main>
    </div>`;

    html = html.replace(/<div\s+id="root"\s*><\/div>/i, affBody);
    return html;
  }

  if (options.type === 'author') {
    const authorSlug = (options.slug || ALIF_SHEEN_AUTHOR.slug).toLowerCase().trim() || ALIF_SHEEN_AUTHOR.slug;
    const isAlif = authorSlug === ALIF_SHEEN_AUTHOR.slug || authorSlug.includes('alif');
    const authorName = isAlif ? ALIF_SHEEN_AUTHOR.name : authorSlug.replace(/-/g, ' ');
    const authorCanonical = `${cleanBase}/author/${encodeURIComponent(isAlif ? ALIF_SHEEN_AUTHOR.slug : authorSlug)}`;
    const authorTitle = `${authorName} — ${isAlif ? ALIF_SHEEN_AUTHOR.role : 'Contributor'} | ${siteCfg.siteName}`;
    const authorDesc = isAlif ? ALIF_SHEEN_AUTHOR.bio : `Articles published by ${authorName} on ${siteCfg.siteName}.`;
    const authorPosts = countryPosts.filter((p) => {
      const aName = String(p.hydrateRecord?.author?.name || '');
      return isAlif ? isAlifSheenAuthor(aName) : aName.toLowerCase().includes(authorName.toLowerCase());
    });

    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(authorTitle)}</title>`);
    html = html.replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${escapeHtml(authorDesc.slice(0, 160))}" />`
    );
    html = injectSocialMetaTags(html, {
      title: authorName,
      description: authorDesc.slice(0, 160),
      canonicalUrl: authorCanonical,
      ogImage: siteCfg.defaultOgImage,
      ogType: 'website',
      robots: defaultRobots,
      twitterHandle: siteCfg.twitterHandle,
    });

    const personJsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Person',
      name: authorName,
      jobTitle: isAlif ? ALIF_SHEEN_AUTHOR.role : 'Contributor',
      description: authorDesc,
      url: authorCanonical,
      worksFor: {
        '@type': 'NewsMediaOrganization',
        name: siteCfg.siteName,
        url: cleanBase,
      },
    };
    html = html.replace(
      /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
      `<script type="application/ld+json">\n    ${JSON.stringify(personJsonLd)}\n    </script>`
    );

    if (authorPosts.length > 0) {
      const ssrScript = `<script id="alif-ssr-state" type="application/json">${serializeSafeJsonForHtml({
        posts: authorPosts.map((p) => p.hydrateRecord),
      })}</script>`;
      html = html.replace(/<\/head>/i, `    ${ssrScript}\n  </head>`);
    }

    const authorListHtml = authorPosts
      .map((p) => {
        const href =
          p.targetCountry === 'usa' || p.targetCountry === 'uk' || p.targetCountry === 'canada' || p.targetCountry === 'australia'
            ? `/${p.targetCountry}/${encodeURIComponent(p.slug)}`
            : `/news/${encodeURIComponent(p.slug)}`;
        return `<li style="margin-bottom:16px;"><a href="${escapeHtml(href)}" style="font-size:18px;font-weight:700;color:#0f172a;text-decoration:none;">${escapeHtml(p.title)}</a><p style="margin:4px 0 0;color:#475569;font-size:14px;">${escapeHtml(p.excerpt)}</p></li>`;
      })
      .join('\n');

    const authorBody = `
    <div id="root">
      <main style="max-width:820px;margin:40px auto;padding:0 20px;font-family:Georgia,serif;color:#0f172a;line-height:1.6;">
        <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#dc2626;font-weight:700;">Author Profile · ${escapeHtml(siteCfg.siteName)}</p>
        <h1 style="font-size:32px;line-height:1.25;margin:8px 0 6px;">${escapeHtml(authorName)}</h1>
        <p style="font-size:14px;color:#64748b;margin:0 0 16px;">${escapeHtml(isAlif ? ALIF_SHEEN_AUTHOR.role : 'Contributor')} · Alif Sheen Group</p>
        <p style="font-size:16px;color:#334155;margin-bottom:28px;">${escapeHtml(authorDesc)}</p>
        <h2 style="font-size:20px;margin-bottom:14px;">Articles by ${escapeHtml(authorName)}</h2>
        <ul style="list-style:none;padding:0;margin:0;">${authorListHtml}</ul>
      </main>
    </div>`;
    html = html.replace(/<div\s+id="root"\s*><\/div>/i, authorBody);
    return html;
  }

  if (!entity) {
    // Always output an exact self-referencing canonical URL even if a DB outage/429 prevents loading full article data
    const safeSlug = (options.slug || '').trim();
    if (safeSlug) {
      const fallbackPath =
        options.type === 'page'
          ? `/page/${encodeURIComponent(safeSlug)}`
          : countryKey === 'usa' || countryKey === 'uk' || countryKey === 'canada' || countryKey === 'australia'
          ? `/${countryKey}/${encodeURIComponent(safeSlug)}`
          : `/news/${encodeURIComponent(safeSlug)}`;
      const fallbackCanonical = `${cleanBase}${fallbackPath}`;
      html = injectSocialMetaTags(html, {
        title: siteCfg.siteName,
        description: siteCfg.homeSeoDescription,
        canonicalUrl: fallbackCanonical,
        ogImage: siteCfg.defaultOgImage,
        ogType: options.type === 'article' ? 'article' : 'website',
        robots: defaultRobots,
        twitterHandle: siteCfg.twitterHandle,
      });
    }
    return html;
  }

  const effectiveCountry =
    entity.targetCountry === 'usa' ||
    entity.targetCountry === 'uk' ||
    entity.targetCountry === 'canada' ||
    entity.targetCountry === 'australia'
      ? entity.targetCountry
      : countryKey === 'usa' || countryKey === 'uk' || countryKey === 'canada' || countryKey === 'australia'
      ? countryKey
      : '';

  const defaultCanonical =
    entity.kind === 'article'
      ? effectiveCountry
        ? `${cleanBase}/${effectiveCountry}/${encodeURIComponent(entity.slug)}`
        : `${cleanBase}/news/${encodeURIComponent(entity.slug)}`
      : `${cleanBase}/page/${encodeURIComponent(entity.slug)}`;

  const canonicalUrl = normalizeCanonicalUrl(
    entity.canonicalUrl,
    cleanBase,
    defaultCanonical,
    entity.kind === 'article'
  );
  const pageTitleCore = entity.seoTitle?.trim() || entity.title;
  const fullTitle = `${pageTitleCore} ${siteCfg.titleSeparator} ${siteCfg.siteName}`;
  const ogImage = resolveAbsoluteSocialImage(entity.ogImage || entity.image || '', cleanBase, siteCfg.defaultOgImage);
  const robots = entity.metaRobots?.trim() || defaultRobots;

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(fullTitle)}</title>`);
  html = html.replace(
    /<meta\s+name="description"[^>]*>/i,
    `<meta name="description" content="${escapeHtml(entity.description)}" />`
  );

  html = injectSocialMetaTags(html, {
    title: pageTitleCore,
    description: entity.description,
    canonicalUrl,
    ogTitle: entity.ogTitle || pageTitleCore,
    ogDescription: entity.ogDescription || entity.description,
    ogImage,
    ogImageAlt: entity.imageAlt || entity.title,
    ogType: entity.kind === 'article' ? 'article' : 'website',
    robots,
    twitterCard: entity.twitterCardType || 'summary_large_image',
    twitterTitle: entity.twitterTitle || entity.ogTitle || pageTitleCore,
    twitterDescription: entity.twitterDescription || entity.ogDescription || entity.description,
    twitterHandle: siteCfg.twitterHandle,
  });

  // Build Rank SEO @graph JSON-LD Schema.org payload
  let jsonLd: Record<string, any>;
  if (entity.kind === 'article') {
    const graph: Array<Record<string, any>> = [];
    if (siteCfg.enableOrganizationSchema) {
      graph.push({
        '@type': 'NewsMediaOrganization',
        '@id': `${cleanBase}/#organization`,
        name: siteCfg.publisherName || siteCfg.siteName,
        url: cleanBase,
        logo: {
          '@type': 'ImageObject',
          url: siteCfg.publisherLogo,
        },
      });
    }

    const schemaType = entity.schemaType || siteCfg.defaultArticleSchema || 'NewsArticle';
    if (schemaType === 'HowTo' && entity.howToSteps && entity.howToSteps.length > 0) {
      graph.push({
        '@type': 'HowTo',
        name: pageTitleCore,
        description: entity.description,
        image: [ogImage],
        step: entity.howToSteps.map((s, idx) => ({
          '@type': 'HowToStep',
          position: idx + 1,
          name: s.title,
          text: s.description,
        })),
      });
    } else {
      graph.push({
        '@type': schemaType === 'FAQPage' || schemaType === 'HowTo' ? 'NewsArticle' : schemaType,
        headline: pageTitleCore,
        description: entity.description,
        image: [ogImage],
        datePublished: entity.publishedAt || undefined,
        dateModified: entity.updatedAt || entity.publishedAt || undefined,
        mainEntityOfPage: {
          '@type': 'WebPage',
          '@id': canonicalUrl,
        },
        articleSection: entity.category || 'News',
        keywords: (entity.tags || []).join(', ') || undefined,
        author: [
          {
            '@type': 'Person',
            name: entity.authorName || ALIF_SHEEN_AUTHOR.name,
            ...(isAlifSheenAuthor(entity.authorName) ? { url: `${cleanBase}/author/alif-sheen` } : {}),
          },
        ],
        publisher: {
          '@id': `${cleanBase}/#organization`,
        },
      });
    }

    if (siteCfg.enableBreadcrumbs) {
      graph.push({
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Home',
            item: `${cleanBase}/`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: effectiveCountry ? effectiveCountry.toUpperCase() : 'News',
            item: effectiveCountry ? `${cleanBase}/${effectiveCountry}` : `${cleanBase}/`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: entity.breadcrumbTitle || entity.category || entity.title,
            item: canonicalUrl,
          },
        ],
      });
    }

    if (entity.faqItems && entity.faqItems.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: entity.faqItems.map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: f.answer,
          },
        })),
      });
    }

    jsonLd = {
      '@context': 'https://schema.org',
      '@graph': graph,
    };
  } else {
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: pageTitleCore,
      description: entity.description,
      url: canonicalUrl,
    };
  }

  html = html.replace(
    /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json">\n    ${JSON.stringify(jsonLd)}\n    </script>`
  );

  const faqHtml =
    entity.faqItems && entity.faqItems.length > 0
      ? `<section style="margin-top:32px;padding-top:20px;border-top:1px solid #e2e8f0;"><h2 style="font-size:20px;margin-bottom:12px;">Frequently Asked Questions</h2>${entity.faqItems
          .map(
            (f) =>
              `<details style="margin-bottom:10px;"><summary style="font-weight:700;">${escapeHtml(
                f.question
              )}</summary><p style="margin-top:6px;color:#334155;">${escapeHtml(f.answer)}</p></details>`
          )
          .join('')}</section>`
      : '';

  const preRenderedBody = `
    <div id="root">
      <main style="max-width:760px;margin:40px auto;padding:0 20px;font-family:Georgia,serif;color:#0f172a;line-height:1.7;">
        <article>
          <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#dc2626;font-weight:700;">${escapeHtml(siteCfg.siteName)}</p>
          <h1 style="font-size:32px;line-height:1.25;margin:10px 0 14px;">${escapeHtml(entity.title)}</h1>
          ${entity.kind === 'article' ? `<p style="font-size:14px;color:#475569;margin:0 0 16px;">By <a href="/author/alif-sheen" style="color:#0f172a;font-weight:700;text-decoration:underline;">${escapeHtml(entity.authorName || ALIF_SHEEN_AUTHOR.name)}</a></p>` : ''}
          ${entity.subtitle ? `<p style="font-size:18px;color:#475569;margin-bottom:20px;">${escapeHtml(entity.subtitle)}</p>` : ''}
          ${entity.image ? `<img src="${escapeHtml(entity.image)}" alt="${escapeHtml(entity.imageAlt || entity.title)}" style="max-width:100%;height:auto;border-radius:12px;margin-bottom:24px;" />` : ''}
          <div>${entity.contentHtml || `<p>${escapeHtml(entity.description)}</p>`}</div>
          ${faqHtml}
        </article>
      </main>
    </div>`;

  if (entity.hydrateRecord) {
    const entitySsrScript = `<script id="alif-ssr-state" type="application/json">${serializeSafeJsonForHtml(
      entity.kind === 'article' ? { posts: [entity.hydrateRecord] } : { pages: [entity.hydrateRecord] }
    )}</script>`;
    html = html.replace(/<\/head>/i, `    ${entitySsrScript}\n  </head>`);
  }

  html = html.replace(/<div\s+id="root"\s*><\/div>/i, preRenderedBody);

  return html;
}

/**
 * Produces a strictly isolated HTML shell for private /p/:slug demo portfolio routes:
 * strips all news metadata, canonical links, NewsMediaOrganization JSON-LD, GA, and AdSense tags,
 * and enforces <meta name="robots" content="noindex, nofollow" />.
 */
export function buildIsolatedPortfolioHtml(templateHtml: string): string {
  let out = String(templateHtml || '');

  out = out.replace(/<title>[\s\S]*?<\/title>/i, '<title>Client Project Showcase</title>');
  out = out.replace(/<meta\s+name=["']description["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta\s+name=["']robots["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta\s+name=["']google-site-verification["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta\s+name=["']google-adsense-account["'][^>]*>\s*/gi, '');
  out = out.replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta\s+property=["']og:[^"']*["'][^>]*>\s*/gi, '');
  out = out.replace(/<meta\s+name=["']twitter:[^"']*["'][^>]*>\s*/gi, '');
  out = out.replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, '');
  out = out.replace(/<script[^>]*pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js[^>]*><\/script>\s*/gi, '');
  out = out.replace(/<script[^>]*googletagmanager\.com\/gtag\/js[^>]*><\/script>\s*/gi, '');
  out = out.replace(/<script[^>]*data-alif-ga-init=["']true["'][^>]*>[\s\S]*?<\/script>\s*/gi, '');

  out = out.replace(
    /<\/head>/i,
    '    <meta name="robots" content="noindex, nofollow" />\n  </head>'
  );

  return out;
}

