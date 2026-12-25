import { auth } from './firebase';

export interface ArticleCountryViewRecord {
  postId: string;
  title?: string;
  total: number;
  countries: Record<string, number>;
  updatedAt: string;
}

export interface CountryStatEntry {
  code: string;
  name: string;
  flag: string;
  count: number;
  percent: number;
}

const GEO_VIEWED_STORAGE_KEY = 'alif_geo_viewed_posts_v1';

const FALLBACK_COUNTRY_NAMES: Record<string, string> = {
  US: 'United States',
  GB: 'United Kingdom',
  CA: 'Canada',
  AU: 'Australia',
  BD: 'Bangladesh',
  IN: 'India',
  PK: 'Pakistan',
  DE: 'Germany',
  FR: 'France',
  AE: 'United Arab Emirates',
  SA: 'Saudi Arabia',
  SG: 'Singapore',
  MY: 'Malaysia',
  NZ: 'New Zealand',
  IE: 'Ireland',
  XX: 'Unknown / Direct',
  OT: 'Other Countries',
};

let cachedRegionDisplayNames: Intl.DisplayNames | null = null;

function getRegionDisplayNames(): Intl.DisplayNames | null {
  if (cachedRegionDisplayNames) return cachedRegionDisplayNames;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      cachedRegionDisplayNames = new Intl.DisplayNames(['en'], { type: 'region' });
      return cachedRegionDisplayNames;
    }
  } catch {
    // Fallback map handles environments without Intl.DisplayNames
  }
  return null;
}

export function getCountryFlag(isoCode: string): string {
  const code = String(isoCode || '').toUpperCase().trim();
  if (code === 'XX' || code === 'OT' || !/^[A-Z]{2}$/.test(code)) return '🌍';
  const base = 0x1f1e6;
  return String.fromCodePoint(base + code.charCodeAt(0) - 65, base + code.charCodeAt(1) - 65);
}

export function getCountryName(isoCode: string): string {
  const code = String(isoCode || '').toUpperCase().trim();
  if (FALLBACK_COUNTRY_NAMES[code]) return FALLBACK_COUNTRY_NAMES[code];
  if (/^[A-Z]{2}$/.test(code)) {
    try {
      const resolved = getRegionDisplayNames()?.of(code);
      if (resolved && resolved !== code) return resolved;
    } catch {
      // ignore
    }
  }
  return code || 'Unknown';
}

export function sortCountryEntries(countries: Record<string, number> | undefined): CountryStatEntry[] {
  if (!countries) return [];
  const entries = Object.entries(countries)
    .map(([code, count]) => ({ code: code.toUpperCase(), count: Math.max(0, Number(count) || 0) }))
    .filter((e) => e.count > 0)
    .sort((a, b) => b.count - a.count);

  const total = entries.reduce((sum, e) => sum + e.count, 0);
  if (total <= 0) return [];

  return entries.map((e) => ({
    code: e.code,
    name: getCountryName(e.code),
    flag: getCountryFlag(e.code),
    count: e.count,
    percent: Math.round((e.count / total) * 100),
  }));
}

export function aggregateAllCountryEntries(
  byPostId: Record<string, ArticleCountryViewRecord>
): CountryStatEntry[] {
  const merged: Record<string, number> = {};
  for (const rec of Object.values(byPostId)) {
    if (!rec?.countries) continue;
    for (const [code, count] of Object.entries(rec.countries)) {
      const n = Number(count) || 0;
      if (n <= 0) continue;
      merged[code.toUpperCase()] = (merged[code.toUpperCase()] || 0) + n;
    }
  }
  return sortCountryEntries(merged);
}

function hasGeoViewedPost(postId: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(GEO_VIEWED_STORAGE_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw);
    return Array.isArray(list) && list.includes(postId);
  } catch {
    return false;
  }
}

function markGeoViewedPost(postId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(GEO_VIEWED_STORAGE_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(list) ? [...list.slice(-499), postId] : [postId];
    window.localStorage.setItem(GEO_VIEWED_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Records one real, bot-filtered visitor country view for a specific article.
 * Uses server-side IP geo headers (x-vercel-ip-country / cf-ipcountry) — zero Firestore writes.
 */
export async function trackArticleCountryView(postId: string, title?: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const cleanId = String(postId || '').trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) return;
  if (hasGeoViewedPost(cleanId)) return;

  markGeoViewedPost(cleanId);
  try {
    await fetch('/api/geo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        postId: cleanId,
        ...(title ? { title: title.slice(0, 220) } : {}),
      }),
    });
  } catch {
    // Non-fatal analytics beacon
  }
}

export async function fetchArticleCountryViews(
  postId?: string
): Promise<Record<string, ArticleCountryViewRecord>> {
  try {
    const user = auth.currentUser;
    const token = user ? await user.getIdToken().catch(() => '') : '';
    const params = new URLSearchParams({ action: 'country_views' });
    if (postId) params.set('postId', postId);

    const res = await fetch(`/api/geo?${params.toString()}`, {
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: 'no-store',
    });
    if (!res.ok) return {};
    const json: any = await res.json().catch(() => null);
    if (!json?.ok || !json.byPostId || typeof json.byPostId !== 'object') return {};
    return json.byPostId as Record<string, ArticleCountryViewRecord>;
  } catch {
    return {};
  }
}
