import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { fetchSupabaseDocById, isSupabaseConfigured } from './supabaseServer.js';

export type ResolvedMediaAsset =
  | { kind: 'binary'; contentType: string; buffer: Buffer }
  | { kind: 'redirect'; location: string }
  | { kind: 'not_found' };

const SAFE_MEDIA_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const NOT_FOUND_TTL_MS = 10 * 60 * 1000;
const QUOTA_BACKOFF_MS = 10 * 60 * 1000;

const missingMediaCache = new Map<string, number>();
let mediaQuotaBlockedUntil = 0;

function decodeMediaUrl(rawUrl: string): ResolvedMediaAsset | null {
  const clean = String(rawUrl || '').trim();
  if (!clean) return null;
  if (clean.startsWith('data:image/')) {
    const match = clean.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match) return null;
    const contentType = match[1];
    const base64Body = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Body, 'base64');
    if (buffer.length === 0) return null;
    return { kind: 'binary', contentType, buffer };
  }
  if (/^https?:\/\//i.test(clean)) {
    return { kind: 'redirect', location: clean };
  }
  return null;
}

export async function resolveMediaAsset(rawId: string): Promise<ResolvedMediaAsset> {
  const mediaId = String(rawId || '')
    .trim()
    .replace(/\.(?:jpg|jpeg|png|webp|gif)$/i, '');
  if (!SAFE_MEDIA_ID.test(mediaId)) {
    return { kind: 'not_found' };
  }

  const now = Date.now();
  const missingUntil = missingMediaCache.get(mediaId);
  if (missingUntil && now < missingUntil) {
    return { kind: 'not_found' };
  }

  // 1. Supabase first — zero Firestore read units for large base64 images
  if (isSupabaseConfigured()) {
    const sb = await fetchSupabaseDocById('media', mediaId);
    if (sb.ok && sb.row?.data) {
      const decoded = decodeMediaUrl(String(sb.row.data.url || ''));
      if (decoded) return decoded;
    }
  }

  if (now < mediaQuotaBlockedUntil) {
    return { kind: 'not_found' };
  }

  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const apiKey = firebaseConfig.apiKey;
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/media/${encodeURIComponent(
    mediaId
  )}?key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(endpoint);
    if (res.status === 429) {
      mediaQuotaBlockedUntil = Date.now() + QUOTA_BACKOFF_MS;
      return { kind: 'not_found' };
    }
    if (!res.ok) {
      if (res.status === 404) {
        if (missingMediaCache.size > 500) missingMediaCache.clear();
        missingMediaCache.set(mediaId, Date.now() + NOT_FOUND_TTL_MS);
      }
      return { kind: 'not_found' };
    }
    const docData: any = await res.json();
    const rawUrl = String(docData?.fields?.url?.stringValue || '').trim();
    const decoded = decodeMediaUrl(rawUrl);
    if (!decoded) {
      missingMediaCache.set(mediaId, Date.now() + NOT_FOUND_TTL_MS);
      return { kind: 'not_found' };
    }
    return decoded;
  } catch {
    return { kind: 'not_found' };
  }
}
