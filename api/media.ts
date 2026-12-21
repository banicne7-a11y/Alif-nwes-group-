import { resolveMediaAsset } from '../src/services/mediaServer.js';

export default async function handler(req: any, res: any) {
  const rawQueryId = req.query?.id;
  let mediaId = Array.isArray(rawQueryId) ? rawQueryId[0] : String(rawQueryId || '');
  if (!mediaId && typeof req.url === 'string') {
    const pathMatch = req.url.split('?')[0].match(/\/media\/([^/]+)$/i);
    if (pathMatch?.[1]) mediaId = decodeURIComponent(pathMatch[1]);
  }
  const resolved = await resolveMediaAsset(mediaId);

  if (resolved.kind === 'binary') {
    res.setHeader('Content-Type', resolved.contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    res.setHeader('X-Robots-Tag', 'all');
    res.statusCode = 200;
    res.end(resolved.buffer);
    return;
  }

  if (resolved.kind === 'redirect') {
    res.statusCode = 302;
    res.setHeader('Location', resolved.location);
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    res.end();
    return;
  }

  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=3600');
  res.end('Media asset not found');
}
