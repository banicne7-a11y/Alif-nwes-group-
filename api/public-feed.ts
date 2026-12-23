import { getPublicFeedData } from '../src/services/publicFeedServer.js';

export default async function handler(_req: any, res: any) {
  try {
    const result = await getPublicFeedData();
    if (!result.ok) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Retry-After', '900');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        JSON.stringify({
          ok: false,
          quotaBlocked: result.quotaBlocked,
          error: result.error,
        })
      );
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Cache-Control',
      result.data.stale
        ? 'public, max-age=0, s-maxage=60, stale-while-revalidate=604800, stale-if-error=604800'
        : result.data.source === 'supabase'
        ? 'public, max-age=0, s-maxage=15, must-revalidate, stale-while-revalidate=60, stale-if-error=604800'
        : 'public, max-age=60, s-maxage=300, stale-while-revalidate=604800, stale-if-error=604800'
    );
    res.end(JSON.stringify({ ok: true, ...result.data }));
  } catch (err: any) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(
      JSON.stringify({
        ok: false,
        quotaBlocked: false,
        error: err?.message || 'Unable to load public feed',
      })
    );
  }
}
