const AMAZON_HOST_REGEX = /(^|\.)amazon\.(com|co\.uk|ca|com\.au|de|fr|it|es|in|co\.jp|com\.br|com\.mx|nl|sg|ae|sa|se|pl|com\.tr)$/i;
const AMAZON_SHORT_HOST_REGEX = /(^|\.)(amzn\.to|amzn\.eu|amzn\.asia|a\.co)$/i;

export function normalizeAffiliateTag(tag?: string): string {
  return String(tag || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '')
    .slice(0, 64);
}

export function extractAmazonAsin(rawUrl: string): string {
  const input = String(rawUrl || '').trim();
  if (!input) return '';
  const match = input.match(/(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/|\/ASIN\/)([A-Z0-9]{10})/i);
  return match && match[1] ? match[1].toUpperCase() : '';
}

export function isValidExternalUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Formats an Amazon affiliate URL safely:
 * - Preserves short links (amzn.to, a.co, amzn.eu) untouched because the tracking tag is already baked in.
 * - Preserves an existing `tag=` parameter on full Amazon URLs.
 * - Appends `?tag=<storeTag>` automatically on raw Amazon product URLs when a global store tag is set.
 */
export function buildAmazonAffiliateUrl(rawUrl: string, storeTag?: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '#';

  const cleanTag = normalizeAffiliateTag(storeTag);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '#';
    }
    if (AMAZON_SHORT_HOST_REGEX.test(parsed.hostname)) {
      return parsed.toString();
    }
    if (AMAZON_HOST_REGEX.test(parsed.hostname) && cleanTag && !parsed.searchParams.has('tag')) {
      parsed.searchParams.set('tag', cleanTag);
    }
    return parsed.toString();
  } catch {
    return '#';
  }
}

export function slugifyAffiliateTitle(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

export function getAffiliateProductSlug(product: { id: string; title: string }): string {
  const titleSlug = slugifyAffiliateTitle(product.title);
  const cleanId = String(product.id || '').trim();
  if (!titleSlug) return encodeURIComponent(cleanId);
  return `${titleSlug}--${encodeURIComponent(cleanId)}`;
}

export function getAffiliateProductPath(product: { id: string; title: string }): string {
  return `/affiliated-produts/${getAffiliateProductSlug(product)}`;
}

export function findAffiliateProductByParam<
  T extends { id: string; title: string; asin?: string }
>(products: T[], rawParam?: string | null): T | undefined {
  const clean = decodeURIComponent(String(rawParam || '').trim());
  if (!clean) return undefined;
  const lower = clean.toLowerCase();

  // 1. Exact ID match or trailing "--<id>" match
  const separatorIdx = clean.lastIndexOf('--');
  const candidateId = separatorIdx !== -1 ? clean.slice(separatorIdx + 2) : clean;
  const byId = products.find(
    (p) => p.id === clean || p.id === candidateId || p.id.toLowerCase() === lower
  );
  if (byId) return byId;

  // 2. ASIN match
  const byAsin = products.find((p) => p.asin && p.asin.toLowerCase() === lower);
  if (byAsin) return byAsin;

  // 3. Title slug match
  return products.find((p) => slugifyAffiliateTitle(p.title) === lower);
}

export function calculateSavingsPercent(price?: string, originalPrice?: string): number | null {
  const parseNum = (val?: string) => {
    const cleaned = String(val || '').replace(/[^0-9.]/g, '');
    const num = Number.parseFloat(cleaned);
    return Number.isFinite(num) && num > 0 ? num : null;
  };
  const curr = parseNum(price);
  const orig = parseNum(originalPrice);
  if (!curr || !orig || orig <= curr) return null;
  const pct = Math.round(((orig - curr) / orig) * 100);
  return pct >= 2 && pct <= 95 ? pct : null;
}

