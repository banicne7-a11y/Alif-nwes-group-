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
