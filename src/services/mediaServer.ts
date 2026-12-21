import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export type ResolvedMediaAsset =
  | { kind: 'binary'; contentType: string; buffer: Buffer }
  | { kind: 'redirect'; location: string }
  | { kind: 'not_found' };

const SAFE_MEDIA_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const NOT_FOUND_TTL_MS = 10 * 60 * 1000;
const QUOTA_BACKOFF_MS = 10 * 60 * 1000;

const missingMediaCache = new Map<string, number>();
let mediaQuotaBlockedUntil = 0;

export async function resolveMediaAsset(rawId: string): Promise<ResolvedMediaAsset> {
  const mediaId = String(rawId || '')
    .trim()
    .replace(/\.(?:jpg|jpeg|png|webp|gif)$/i, '');
  if (!SAFE_MEDIA_ID.test(mediaId)) {
    return { kind: 'not_found' };
  }

  const now = Date.now();
  if (now < mediaQuotaBlockedUntil) {
    return { kind: 'not_found' };
  }
  const missingUntil = missingMediaCache.get(mediaId);
  if (missingUntil && now < missingUntil) {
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
    if (!rawUrl) {
      missingMediaCache.set(mediaId, Date.now() + NOT_FOUND_TTL_MS);
      return { kind: 'not_found' };
    }

    if (rawUrl.startsWith('data:image/')) {
      const match = rawUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
      if (!match) {
        return { kind: 'not_found' };
      }
      const contentType = match[1];
      const base64Body = match[2].replace(/\s+/g, '');
      const buffer = Buffer.from(base64Body, 'base64');
      if (buffer.length === 0) {
        return { kind: 'not_found' };
      }
      return { kind: 'binary', contentType, buffer };
    }

    if (/^https?:\/\//i.test(rawUrl)) {
      return { kind: 'redirect', location: rawUrl };
    }

    return { kind: 'not_found' };
  } catch {
    return { kind: 'not_found' };
  }
}
