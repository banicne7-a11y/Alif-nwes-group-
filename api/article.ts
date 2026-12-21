import { getPublicArticleBySlug } from '../src/services/publicFeedServer.js';

export default async function handler(req: any, res: any) {
  const slug = String(req.query?.slug || '').trim();
  if (!slug) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: 'Missing slug parameter' }));
    return;
  }

  try {
    const result = await getPublicArticleBySlug(slug);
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

    if (!result.article) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
      res.end(JSON.stringify({ ok: true, article: null }));
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Cache-Control',
      result.stale
        ? 'public, max-age=180, s-maxage=600, stale-while-revalidate=604800, stale-if-error=604800'
        : 'public, max-age=600, s-maxage=7200, stale-while-revalidate=604800, stale-if-error=604800'
    );
    res.end(JSON.stringify({ ok: true, article: result.article, stale: result.stale }));
  } catch (err: any) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(
      JSON.stringify({
        ok: false,
        quotaBlocked: false,
        error: err?.message || 'Unable to load article',
      })
    );
  }
}
