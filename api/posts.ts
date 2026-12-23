import { getPublicPostsPage } from '../src/services/publicFeedServer.js';

export default async function handler(req: any, res: any) {
  try {
    const section = String(req.query?.section || 'latest').trim();
    const category = String(req.query?.category || '').trim();
    const cursor = req.query?.cursor ? String(req.query.cursor).trim() : null;
    const excludeId = String(req.query?.excludeId || '').trim();
    const limitNum = req.query?.limit ? Number(req.query.limit) : undefined;

    const result = await getPublicPostsPage({
      section,
      category,
      cursor,
      limit: limitNum,
      excludeId,
    });

    if (!result.ok) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Retry-After', '600');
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
        error: err?.message || 'Unable to load posts page',
      })
    );
  }
}
