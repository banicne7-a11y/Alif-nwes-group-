import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  updateDoc,
  increment,
} from 'firebase/firestore';
import {
  firestoreDb,
  firebaseConfig,
  handleFirestoreError,
  OperationType,
  auth,
  waitForAuthReady,
} from './firebase';
import { firestoreSync, isFirebaseAdminUser } from './firestoreSync';
import { db } from './db';
import { PortfolioConfig, PortfolioProject, PortfolioTemplateKey } from '../types';

import demoEcommerceImg from '../assets/images/demo_ecommerce_store_1796913546030.jpg';
import demoAgencyImg from '../assets/images/demo_agency_landing_1796913547090.jpg';
import demoSaasImg from '../assets/images/demo_saas_dashboard_1796913546423.jpg';
import demoEditorialImg from '../assets/images/demo_news_editorial_1796913547352.jpg';

export const TEMPLATE_PREVIEW_IMAGES: Record<Exclude<PortfolioTemplateKey, ''>, string> = {
  ecommerce: demoEcommerceImg,
  agency: demoAgencyImg,
  saas: demoSaasImg,
  editorial: demoEditorialImg,
};

function cleanUndefined<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => cleanUndefined(item)) as unknown as T;
  }
  if (obj !== null && typeof obj === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = cleanUndefined(v);
      }
    }
    return out as T;
  }
  return obj;
}

function trunc(val: any, max: number): string {
  return String(val ?? '').slice(0, max);
}

export function extractSlugFromInput(raw: string): string {
  let str = String(raw || '').trim();
  const pMatch = str.match(/\/p\/([^/?#]+)/i);
  if (pMatch && pMatch[1]) {
    str = pMatch[1];
  } else if (/^https?:\/\//i.test(str)) {
    try {
      const parsed = new URL(str);
      const parts = parsed.pathname.split('/').filter(Boolean);
      str = parts[parts.length - 1] || str;
    } catch {
      // Keep raw input if URL constructor fails
    }
  }
  return str
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/(^-+|-+$)/g, '')
    .slice(0, 64);
}

export function sanitizeSecretSlug(raw: string): string {
  const cleaned = extractSlugFromInput(raw);
  return cleaned.length >= 4 ? cleaned : generateSecretSlug();
}

export function generateSecretSlug(prefix = 'studio'): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let token = '';
  for (let i = 0; i < 8; i++) {
    token += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `${prefix}-${token}`;
}

export async function hashAccessPin(pin: string): Promise<string> {
  const clean = String(pin || '').trim();
  if (!clean) return '';
  try {
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(`alif-showcase::${clean}`);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  // Simple deterministic fallback hash if subtle crypto unavailable in non-HTTPS test env
  let h = 2166136261;
  const s = `alif-showcase::${clean}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}

export function createDefaultPortfolioConfig(slug?: string): PortfolioConfig {
  const cleanSlug = slug ? sanitizeSecretSlug(slug) : generateSecretSlug();
  return {
    id: cleanSlug,
    brandName: 'Alif Web Studio',
    brandSubtitle: 'Custom Websites, Storefronts & Web Applications',
    heroTitle: 'Selected Live Website Demos & Client Work',
    heroDescription:
      'Explore live interactive website demos engineered for speed, mobile responsiveness, and modern conversion architecture. Open any preview to inspect desktop and mobile responsiveness.',
    secretSlug: cleanSlug,
    isActive: true,
    requirePin: false,
    pinHash: '',
    fiverrUrl: '',
    ctaLabel: 'Order on Fiverr',
    contactEmail: '',
    contactUrl: '',
    footerText: 'Private Client Showcase · Prepared exclusively for prospective Fiverr clients.',
    updatedAt: new Date().toISOString(),
  };
}

export function getStarterSampleProjects(): Omit<PortfolioProject, 'id' | 'clicks' | 'createdAt' | 'updatedAt'>[] {
  return [
    {
      title: 'Essentials — Luxury E-Commerce Storefront',
      category: 'E-Commerce',
      tagline: 'Minimalist high-converting retail storefront with instant cart & variant filtering.',
      description:
        'A fast, editorial-grade online store layout featuring category filtering, product quick-view cards, live cart drawer state, and mobile-first checkout clarity.',
      liveUrl: 'template://ecommerce',
      builtInTemplate: 'ecommerce',
      imageUrl: demoEcommerceImg,
      techStack: 'React · Tailwind CSS · Cart State',
      deliveryTime: '4 Days',
      highlights: [
        'Instant category filtering & search',
        'Slide-over interactive shopping bag',
        'Mobile-optimized product photography cards',
        'Clean typography and conversion-ready CTAs',
      ],
      isFeatured: true,
      status: 'published',
      sortOrder: 1,
    },
    {
      title: 'Studio Flow — Digital Agency Landing Page',
      category: 'Agency & Business',
      tagline: 'Architectural split-hero corporate site built for B2B lead generation.',
      description:
        'A sharp corporate agency landing experience with split typographic hero, case study showcase, structured service breakdown, and instant quote request flow.',
      liveUrl: 'template://agency',
      builtInTemplate: 'agency',
      imageUrl: demoAgencyImg,
      techStack: 'React · TypeScript · Responsive Grid',
      deliveryTime: '3 Days',
      highlights: [
        'High-contrast split-screen architectural hero',
        'Case study metrics & verifiable proof strip',
        'Interactive service selector & inquiry form',
        '99+ Lighthouse performance layout',
      ],
      isFeatured: true,
      status: 'published',
      sortOrder: 2,
    },
    {
      title: 'FinaMetric — Financial SaaS Web Dashboard',
      category: 'SaaS & Web App',
      tagline: 'Executive revenue analytics console with tabular metrics & period switching.',
      description:
        'Interactive SaaS web application interface displaying KPI comparisons, revenue trend breakdowns, and structured financial ledgers with zero visual clutter.',
      liveUrl: 'template://saas',
      builtInTemplate: 'saas',
      imageUrl: demoSaasImg,
      techStack: 'React · Tabular UI · SVG Charts',
      deliveryTime: '5 Days',
      highlights: [
        'Quarterly & monthly data period switching',
        'Tabular numerals for exact financial alignment',
        'Responsive sidebar & clean data breakdown',
        'Export-ready report table structure',
      ],
      isFeatured: false,
      status: 'published',
      sortOrder: 3,
    },
    {
      title: 'The Urbanist — Modern Digital News Publication',
      category: 'News & Editorial',
      tagline: '24/7 digital magazine & multi-column editorial CMS portal.',
      description:
        'High-readability international news and editorial platform featuring breaking dispatches, serif headline hierarchy, and clean multi-column article layouts.',
      liveUrl: 'template://editorial',
      builtInTemplate: 'editorial',
      imageUrl: demoEditorialImg,
      techStack: 'React · Editorial CMS · SEO Schema',
      deliveryTime: '4 Days',
      highlights: [
        'Editorial serif + geometric sans pairing',
        'Interactive section tabs & article reader view',
        'SEO structured headlines & fast load speed',
        'Clean mobile reading typography',
      ],
      isFeatured: false,
      status: 'published',
      sortOrder: 4,
    },
  ];
}

export function sanitizePortfolioConfig(cfg: PortfolioConfig): Record<string, any> {
  const cleanId = sanitizeSecretSlug(cfg.secretSlug || cfg.id);
  const safeBrand = String(cfg.brandName || '').trim() || 'Alif Web Studio';
  return cleanUndefined({
    id: cleanId,
    brandName: trunc(safeBrand, 120),
    brandSubtitle: trunc(cfg.brandSubtitle || '', 200),
    heroTitle: trunc(cfg.heroTitle || 'Selected Live Website Demos', 220),
    heroDescription: trunc(cfg.heroDescription || '', 800),
    secretSlug: cleanId,
    isActive: cfg.isActive !== false,
    requirePin: !!cfg.requirePin,
    pinHash: trunc(cfg.pinHash || '', 128),
    fiverrUrl: trunc(cfg.fiverrUrl || '', 600),
    ctaLabel: trunc(cfg.ctaLabel || 'Order on Fiverr', 60),
    contactEmail: trunc(cfg.contactEmail || '', 160),
    contactUrl: trunc(cfg.contactUrl || '', 600),
    footerText: trunc(cfg.footerText || '', 300),
    updatedAt: trunc(cfg.updatedAt || new Date().toISOString(), 64),
  });
}

export function sanitizePortfolioProject(p: PortfolioProject): Record<string, any> {
  const cleanId = String(p.id || `proj-${Date.now()}`)
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 128);
  const templateKey: PortfolioTemplateKey =
    p.builtInTemplate && ['ecommerce', 'agency', 'saas', 'editorial'].includes(p.builtInTemplate)
      ? p.builtInTemplate
      : '';
  const highlights = Array.isArray(p.highlights)
    ? p.highlights
        .map((h) => trunc(String(h || '').trim(), 120))
        .filter(Boolean)
        .slice(0, 8)
    : [];

  return cleanUndefined({
    id: cleanId,
    title: trunc(p.title || 'Website Demo', 200),
    category: trunc(p.category || 'Website', 80),
    tagline: trunc(p.tagline || '', 300),
    description: trunc(p.description || '', 2500),
    liveUrl: trunc(p.liveUrl || (templateKey ? `template://${templateKey}` : 'https://www.official1.online'), 2000),
    builtInTemplate: templateKey,
    imageUrl: trunc(p.imageUrl || '', 450000),
    techStack: trunc(p.techStack || '', 200),
    deliveryTime: trunc(p.deliveryTime || '', 40),
    highlights,
    isFeatured: !!p.isFeatured,
    status: p.status === 'draft' ? 'draft' : 'published',
    clicks: Math.max(0, Number(p.clicks) || 0),
    sortOrder: Number(p.sortOrder) || 0,
    createdAt: trunc(p.createdAt || new Date().toISOString(), 64),
    updatedAt: trunc(p.updatedAt || new Date().toISOString(), 64),
  });
}

function parseFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if (val.stringValue !== undefined) return String(val.stringValue);
  if (val.integerValue !== undefined) return Number(val.integerValue);
  if (val.doubleValue !== undefined) return Number(val.doubleValue);
  if (val.booleanValue !== undefined) return Boolean(val.booleanValue);
  if (val.nullValue !== undefined) return null;
  if (val.arrayValue) {
    return Array.isArray(val.arrayValue.values)
      ? val.arrayValue.values.map((v: any) => parseFirestoreValue(v))
      : [];
  }
  if (val.mapValue) {
    return parseFirestoreFields(val.mapValue.fields);
  }
  return undefined;
}

function parseFirestoreFields(fields: Record<string, any> | undefined): Record<string, any> {
  const out: Record<string, any> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    const parsed = parseFirestoreValue(v);
    if (parsed !== undefined) out[k] = parsed;
  }
  return out;
}

function mapRawConfig(raw: Record<string, any>, fallbackId: string): PortfolioConfig {
  return {
    id: String(raw.id || fallbackId),
    brandName: String(raw.brandName || 'Alif Web Studio'),
    brandSubtitle: String(raw.brandSubtitle || ''),
    heroTitle: String(raw.heroTitle || 'Selected Live Website Demos'),
    heroDescription: String(raw.heroDescription || ''),
    secretSlug: String(raw.secretSlug || raw.id || fallbackId),
    isActive: raw.isActive !== false,
    requirePin: Boolean(raw.requirePin),
    pinHash: String(raw.pinHash || ''),
    fiverrUrl: String(raw.fiverrUrl || ''),
    ctaLabel: String(raw.ctaLabel || 'Order on Fiverr'),
    contactEmail: String(raw.contactEmail || ''),
    contactUrl: String(raw.contactUrl || ''),
    footerText: String(raw.footerText || ''),
    updatedAt: String(raw.updatedAt || ''),
  };
}

function mapRawProject(raw: Record<string, any>, fallbackId: string): PortfolioProject {
  const tpl = String(raw.builtInTemplate || '') as PortfolioTemplateKey;
  return {
    id: String(raw.id || fallbackId),
    title: String(raw.title || 'Website Demo'),
    category: String(raw.category || 'Website'),
    tagline: String(raw.tagline || ''),
    description: String(raw.description || ''),
    liveUrl: String(raw.liveUrl || ''),
    builtInTemplate: ['ecommerce', 'agency', 'saas', 'editorial'].includes(tpl) ? tpl : '',
    imageUrl: String(raw.imageUrl || ''),
    techStack: String(raw.techStack || ''),
    deliveryTime: String(raw.deliveryTime || ''),
    highlights: Array.isArray(raw.highlights) ? raw.highlights.map(String) : [],
    isFeatured: Boolean(raw.isFeatured),
    status: raw.status === 'draft' ? 'draft' : 'published',
    clicks: Math.max(0, Number(raw.clicks) || 0),
    sortOrder: Number(raw.sortOrder) || 0,
    createdAt: String(raw.createdAt || ''),
    updatedAt: String(raw.updatedAt || ''),
  };
}

export function resolvePortfolioImage(project: Pick<PortfolioProject, 'imageUrl' | 'builtInTemplate'>): string {
  const raw = String(project.imageUrl || '').trim();
  if (raw) return raw;
  if (project.builtInTemplate && TEMPLATE_PREVIEW_IMAGES[project.builtInTemplate]) {
    return TEMPLATE_PREVIEW_IMAGES[project.builtInTemplate];
  }
  return '';
}

const PUBLIC_PORTFOLIO_CACHE_TTL_MS = 5 * 60 * 1000;

function readSessionCache<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage?.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.ts === 'number' && Date.now() - parsed.ts < PUBLIC_PORTFOLIO_CACHE_TTL_MS) {
      return parsed.data as T;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeSessionCache<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Ignore storage quota errors
  }
}

function isClientQuotaBackoffActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const until = Number(window.localStorage?.getItem('alif_fb_quota_backoff_until') || 0);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

function setClientQuotaBackoff(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem('alif_fb_quota_backoff_until', String(Date.now() + 10 * 60 * 1000));
  } catch {
    // Ignore storage write errors
  }
  window.dispatchEvent(new CustomEvent('app:firebase-quota-exceeded'));
}

/**
 * Public lookup strictly by exact secretSlug document ID.
 * If the slug doesn't exist or is inactive, returns null (no enumeration possible).
 */
export async function fetchShowcaseConfigBySlug(secretSlug: string): Promise<PortfolioConfig | null> {
  const cleanSlug = String(secretSlug || '').toLowerCase().trim();
  if (!cleanSlug || !/^[a-z0-9_-]{4,128}$/.test(cleanSlug)) {
    return null;
  }

  const cacheKey = `alif_pf_cfg_${cleanSlug}`;
  const cached = readSessionCache<PortfolioConfig | null>(cacheKey);
  if (cached !== null) {
    return cached;
  }
  if (isClientQuotaBackoffActive()) {
    return null;
  }

  // Prefer live server REST lookup first so paused/rotated slugs return 404 immediately without stale IndexedDB cache
  try {
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId || '(default)'
    )}/documents/portfolio_config/${encodeURIComponent(cleanSlug)}?key=${encodeURIComponent(
      firebaseConfig.apiKey
    )}`;
    const res = await fetch(endpoint, { cache: 'no-store' });
    if (res.status === 429) {
      setClientQuotaBackoff();
      return null;
    }
    if (res.status === 404) return null;
    if (res.ok) {
      const json: any = await res.json();
      if (json?.fields) {
        const cfg = mapRawConfig(parseFirestoreFields(json.fields), cleanSlug);
        const result = cfg.isActive ? cfg : null;
        if (result) writeSessionCache(cacheKey, result);
        return result;
      }
      return null;
    }
  } catch {
    // Fall back to Firestore SDK below if offline/network error
  }

  if (isClientQuotaBackoffActive()) return null;

  try {
    const snap = await getDoc(doc(firestoreDb, 'portfolio_config', cleanSlug));
    if (snap.exists()) {
      const cfg = mapRawConfig(snap.data() as Record<string, any>, snap.id);
      const result = cfg.isActive ? cfg : null;
      if (result) writeSessionCache(cacheKey, result);
      return result;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `portfolio_config/${cleanSlug}`);
    return null;
  }
}

export async function fetchPublishedPortfolioProjects(): Promise<PortfolioProject[]> {
  const cacheKey = 'alif_pf_projects_pub';
  const cached = readSessionCache<PortfolioProject[]>(cacheKey);
  if (cached !== null) {
    return cached;
  }
  if (isClientQuotaBackoffActive()) {
    return [];
  }

  try {
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId || '(default)'
    )}/documents:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'portfolio_projects' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          limit: 60,
        },
      }),
    });
    if (res.status === 429) {
      setClientQuotaBackoff();
      return [];
    }
    if (res.ok) {
      const rows: any[] = await res.json();
      const items = rows
        .filter((r) => r?.document?.fields)
        .map((r) => {
          const parts = String(r.document.name || '').split('/');
          const docId = parts[parts.length - 1] || '';
          return mapRawProject(parseFirestoreFields(r.document.fields), docId);
        });
      items.sort((a, b) => {
        if (Boolean(b.isFeatured) !== Boolean(a.isFeatured)) return b.isFeatured ? 1 : -1;
        return (a.sortOrder || 999) - (b.sortOrder || 999);
      });
      writeSessionCache(cacheKey, items);
      return items;
    }
  } catch {
    // Fall back to Firestore SDK below
  }

  if (isClientQuotaBackoffActive()) return [];

  try {
    const q = query(
      collection(firestoreDb, 'portfolio_projects'),
      where('status', '==', 'published'),
      limit(60)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapRawProject(d.data() as Record<string, any>, d.id));
    items.sort((a, b) => {
      if (Boolean(b.isFeatured) !== Boolean(a.isFeatured)) return b.isFeatured ? 1 : -1;
      return (a.sortOrder || 999) - (b.sortOrder || 999);
    });
    writeSessionCache(cacheKey, items);
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'portfolio_projects');
    return [];
  }
}

async function getAdminAuthHeaders(forceRefresh = false): Promise<Record<string, string> | null> {
  if (!auth.currentUser) return null;
  try {
    const token = await auth.currentUser.getIdToken(forceRefresh);
    return token ? { Authorization: `Bearer ${token}` } : null;
  } catch {
    return null;
  }
}

type RestCollectionResult =
  | { ok: true; docs: Array<{ id: string; fields: Record<string, any> }> }
  | { ok: false; quotaExceeded: boolean; error?: string };

type RestDocResult =
  | { ok: true; fields: Record<string, any> | null }
  | { ok: false; quotaExceeded: boolean; error?: string };

async function fetchCollectionViaAdminRest(
  collectionName: string,
  pageSize = 50
): Promise<RestCollectionResult> {
  let headers = await getAdminAuthHeaders(false);
  if (!headers) return { ok: false, quotaExceeded: false };
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(
    firebaseConfig.firestoreDatabaseId || '(default)'
  )}/documents/${encodeURIComponent(collectionName)}?pageSize=${pageSize}&key=${encodeURIComponent(
    firebaseConfig.apiKey
  )}`;
  try {
    let res = await fetch(endpoint, { headers, cache: 'no-store' });
    if (res.status === 401) {
      const refreshed = await getAdminAuthHeaders(true);
      if (refreshed) {
        headers = refreshed;
        res = await fetch(endpoint, { headers, cache: 'no-store' });
      }
    }
    if (!res.ok) {
      const errJson: any = await res.json().catch(() => ({}));
      const msg = String(errJson?.error?.message || res.statusText || '');
      const quota = res.status === 429 || /quota|resource_exhausted/i.test(msg);
      return { ok: false, quotaExceeded: quota, error: msg };
    }
    const json: any = await res.json();
    const docs = Array.isArray(json?.documents) ? json.documents : [];
    return {
      ok: true,
      docs: docs.map((d: any) => {
        const parts = String(d.name || '').split('/');
        const docId = parts[parts.length - 1] || '';
        return {
          id: docId,
          fields: parseFirestoreFields(d.fields),
        };
      }),
    };
  } catch {
    return { ok: false, quotaExceeded: false };
  }
}

async function fetchDocViaAdminRest(
  collectionName: string,
  docId: string
): Promise<RestDocResult> {
  let headers = await getAdminAuthHeaders(false);
  if (!headers) return { ok: false, quotaExceeded: false };
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(
    firebaseConfig.firestoreDatabaseId || '(default)'
  )}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(
    docId
  )}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  try {
    let res = await fetch(endpoint, { headers, cache: 'no-store' });
    if (res.status === 401) {
      const refreshed = await getAdminAuthHeaders(true);
      if (refreshed) {
        headers = refreshed;
        res = await fetch(endpoint, { headers, cache: 'no-store' });
      }
    }
    if (res.status === 404) {
      return { ok: true, fields: null };
    }
    if (!res.ok) {
      const errJson: any = await res.json().catch(() => ({}));
      const msg = String(errJson?.error?.message || res.statusText || '');
      const quota = res.status === 429 || /quota|resource_exhausted/i.test(msg);
      return { ok: false, quotaExceeded: quota, error: msg };
    }
    const json: any = await res.json();
    return { ok: true, fields: json?.fields ? parseFirestoreFields(json.fields) : null };
  } catch {
    return { ok: false, quotaExceeded: false };
  }
}

const QUOTA_EXCEEDED_BN_MSG =
  'Firebase Firestore-এর আজকের ফ্রি ডেইলি রিড লিমিট (50,000 read units/day) শেষ হয়ে গেছে। প্রতিদিন দুপুর ২টার পর (Midnight Pacific) লিমিট রিসেট হয়—অথবা Firebase Console থেকে প্ল্যান আপগ্রেড করতে হবে।';

export async function fetchAdminPortfolioState(): Promise<{
  config: PortfolioConfig | null;
  accessPin: string;
  projects: PortfolioProject[];
  authMissing: boolean;
  error?: string;
}> {
  if (!auth.currentUser) {
    await waitForAuthReady(4000);
  }
  if (!auth.currentUser || !isFirebaseAdminUser()) {
    return {
      config: null,
      accessPin: '',
      projects: [],
      authMissing: true,
    };
  }

  let config: PortfolioConfig | null = null;
  let accessPin = '';
  let projects: PortfolioProject[] = [];
  let loadError: string | undefined;

  // Prefer live server state via authenticated REST first so IndexedDB localCache never returns stale old slugs
  const restConfigs = await fetchCollectionViaAdminRest('portfolio_config', 20);
  if (restConfigs.ok) {
    if (restConfigs.docs.length > 0) {
      const mapped = restConfigs.docs.map((d) => mapRawConfig(d.fields, d.id));
      mapped.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      config = mapped[0];
    }
  } else if (restConfigs.quotaExceeded) {
    setClientQuotaBackoff();
    return {
      config: null,
      accessPin: '',
      projects: [],
      authMissing: false,
      error: QUOTA_EXCEEDED_BN_MSG,
    };
  } else {
    try {
      const cfgSnap = await getDocs(query(collection(firestoreDb, 'portfolio_config'), limit(20)));
      if (!cfgSnap.empty) {
        const docs = cfgSnap.docs.map((d) => mapRawConfig(d.data() as Record<string, any>, d.id));
        docs.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        config = docs[0];
      }
    } catch (err: any) {
      console.warn('Portfolio config read skipped:', err);
      const msg = err?.message || '';
      loadError = /quota|resource-exhausted/i.test(msg)
        ? QUOTA_EXCEEDED_BN_MSG
        : msg || 'ক্লাউড থেকে পোর্টফোলিও সেটিংস পড়া যায়নি।';
    }
  }

  const restSecret = await fetchDocViaAdminRest('portfolio_secrets', 'showcase');
  if (restSecret.ok) {
    if (restSecret.fields) {
      accessPin = String(restSecret.fields.accessPin || '');
    }
  } else if (restSecret.quotaExceeded) {
    setClientQuotaBackoff();
    return {
      config,
      accessPin: '',
      projects: [],
      authMissing: false,
      error: QUOTA_EXCEEDED_BN_MSG,
    };
  } else {
    try {
      const secSnap = await getDoc(doc(firestoreDb, 'portfolio_secrets', 'showcase'));
      if (secSnap.exists()) {
        accessPin = String((secSnap.data() as any)?.accessPin || '');
      }
    } catch (err) {
      console.warn('Portfolio secret read skipped:', err);
    }
  }

  const restProjects = await fetchCollectionViaAdminRest('portfolio_projects', 100);
  if (restProjects.ok) {
    projects = restProjects.docs.map((d) => mapRawProject(d.fields, d.id));
  } else if (restProjects.quotaExceeded) {
    setClientQuotaBackoff();
    return {
      config,
      accessPin,
      projects: [],
      authMissing: false,
      error: QUOTA_EXCEEDED_BN_MSG,
    };
  } else {
    try {
      const projSnap = await getDocs(query(collection(firestoreDb, 'portfolio_projects'), limit(100)));
      projects = projSnap.docs.map((d) => mapRawProject(d.data() as Record<string, any>, d.id));
    } catch (err: any) {
      handleFirestoreError(err, OperationType.LIST, 'portfolio_projects');
      if (!loadError) {
        const msg = err?.message || '';
        loadError = /quota|resource-exhausted/i.test(msg)
          ? QUOTA_EXCEEDED_BN_MSG
          : msg || 'ক্লাউড থেকে ডেমো প্রজেক্ট তালিকা পড়া যায়নি।';
      }
    }
  }

  projects.sort((a, b) => {
    if (Boolean(b.isFeatured) !== Boolean(a.isFeatured)) return b.isFeatured ? 1 : -1;
    if ((a.sortOrder || 0) !== (b.sortOrder || 0)) return (a.sortOrder || 0) - (b.sortOrder || 0);
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  return { config, accessPin, projects, authMissing: false, error: loadError };
}

export async function savePortfolioConfigAsync(
  config: PortfolioConfig,
  previousSlug?: string,
  plainAccessPin?: string
): Promise<{ ok: boolean; config: PortfolioConfig; message?: string }> {
  const cleanSlug = sanitizeSecretSlug(config.secretSlug || config.id);
  const now = new Date().toISOString();
  let pinHash = config.pinHash || '';
  if (config.requirePin && plainAccessPin !== undefined && plainAccessPin.trim()) {
    pinHash = await hashAccessPin(plainAccessPin.trim());
  } else if (!config.requirePin) {
    pinHash = '';
  }

  const normalized: PortfolioConfig = {
    ...config,
    id: cleanSlug,
    secretSlug: cleanSlug,
    brandName: String(config.brandName || '').trim() || 'Alif Web Studio',
    pinHash,
    updatedAt: now,
  };

  const payload = sanitizePortfolioConfig(normalized);
  const res = await firestoreSync.writeDocDetailed('portfolio_config', cleanSlug, payload);
  if (!res.ok) {
    return { ok: false, config: normalized, message: res.message };
  }

  // Save plaintext admin PIN strictly inside admin-only portfolio_secrets collection
  if (plainAccessPin !== undefined) {
    await firestoreSync.writeDocDetailed('portfolio_secrets', 'showcase', {
      id: 'showcase',
      accessPin: trunc(plainAccessPin.trim(), 32),
      updatedAt: now,
    });
  }

  // Only delete previousSlug / stale docs if the slug actually changed or this is a first save
  const idsToDelete = new Set<string>();
  if (previousSlug && previousSlug !== cleanSlug) {
    idsToDelete.add(previousSlug);
  }
  if (!previousSlug || previousSlug !== cleanSlug) {
    const liveConfigs = await fetchCollectionViaAdminRest('portfolio_config', 20);
    if (liveConfigs.ok) {
      for (const item of liveConfigs.docs) {
        if (item.id && item.id !== cleanSlug) {
          idsToDelete.add(item.id);
        }
      }
    }
  }

  for (const oldId of idsToDelete) {
    await firestoreSync.deleteRemoteDocDetailed('portfolio_config', oldId).catch(() => {});
  }

  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.removeItem(`alif_pf_cfg_${cleanSlug}`);
      if (previousSlug) window.sessionStorage?.removeItem(`alif_pf_cfg_${previousSlug}`);
    } catch {
      // Ignore storage errors
    }
  }

  return { ok: true, config: normalized };
}

export async function savePortfolioProjectAsync(
  projectInput: Partial<PortfolioProject> & { title: string; category: string }
): Promise<{ ok: boolean; project: PortfolioProject; message?: string }> {
  const now = new Date().toISOString();
  const id =
    projectInput.id ||
    `demo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  let resolvedImageUrl = String(projectInput.imageUrl || '').trim();
  if (resolvedImageUrl.startsWith('data:image/')) {
    const uploaded = await db.addMediaItemAsync({
      name: `${id}.jpg`,
      url: resolvedImageUrl,
      type: 'image',
      size: `${Math.max(1, Math.round((resolvedImageUrl.length * 3) / 4 / 1024))} KB (JPG)`,
      dimensions: '',
      format: 'image/jpeg',
      altText: projectInput.title,
    });
    if (uploaded.synced) {
      resolvedImageUrl = `/api/media?id=${encodeURIComponent(uploaded.item.id)}`;
    } else if (
      uploaded.reason === 'auth_required' ||
      uploaded.reason === 'permission_denied' ||
      uploaded.reason === 'quota_exceeded'
    ) {
      const draftProj: PortfolioProject = {
        id,
        title: projectInput.title.trim(),
        category: projectInput.category.trim(),
        tagline: (projectInput.tagline || '').trim(),
        description: (projectInput.description || '').trim(),
        liveUrl: (projectInput.liveUrl || '').trim(),
        builtInTemplate: projectInput.builtInTemplate || '',
        imageUrl: resolvedImageUrl,
        techStack: (projectInput.techStack || '').trim(),
        deliveryTime: (projectInput.deliveryTime || '').trim(),
        highlights: projectInput.highlights || [],
        isFeatured: !!projectInput.isFeatured,
        status: projectInput.status === 'draft' ? 'draft' : 'published',
        clicks: Number(projectInput.clicks) || 0,
        sortOrder: Number(projectInput.sortOrder) || 0,
        createdAt: projectInput.createdAt || now,
        updatedAt: now,
      };
      return { ok: false, project: draftProj, message: uploaded.errorMessage };
    }
  }

  const project: PortfolioProject = {
    id,
    title: projectInput.title.trim(),
    category: projectInput.category.trim(),
    tagline: (projectInput.tagline || '').trim(),
    description: (projectInput.description || '').trim(),
    liveUrl:
      (projectInput.liveUrl || '').trim() ||
      (projectInput.builtInTemplate ? `template://${projectInput.builtInTemplate}` : 'https://www.official1.online'),
    builtInTemplate: projectInput.builtInTemplate || '',
    imageUrl: resolvedImageUrl,
    techStack: (projectInput.techStack || '').trim(),
    deliveryTime: (projectInput.deliveryTime || '').trim(),
    highlights: Array.isArray(projectInput.highlights) ? projectInput.highlights : [],
    isFeatured: !!projectInput.isFeatured,
    status: projectInput.status === 'draft' ? 'draft' : 'published',
    clicks: Math.max(0, Number(projectInput.clicks) || 0),
    sortOrder: Number(projectInput.sortOrder) || 0,
    createdAt: projectInput.createdAt || now,
    updatedAt: now,
  };

  const payload = sanitizePortfolioProject(project);
  const res = await firestoreSync.writeDocDetailed('portfolio_projects', id, payload);
  return {
    ok: res.ok,
    project,
    message: res.message,
  };
}

export async function deletePortfolioProjectAsync(
  projectId: string
): Promise<{ ok: boolean; message?: string }> {
  const res = await firestoreSync.deleteRemoteDocDetailed('portfolio_projects', projectId);
  return { ok: res.ok, message: res.message };
}

export async function incrementPortfolioClickRemote(projectId: string): Promise<void> {
  const cleanId = String(projectId || '').replace(/[^a-zA-Z0-9_-]/g, '-');
  if (!cleanId) return;
  try {
    await updateDoc(doc(firestoreDb, 'portfolio_projects', cleanId), {
      clicks: increment(1),
    });
  } catch {
    // Non-fatal analytics increment
  }
}
