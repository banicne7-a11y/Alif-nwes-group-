import fs from 'fs';
import path from 'path';
import {
  injectSeoIntoHtml,
  buildIsolatedPortfolioHtml,
  resolveSsrRedirect,
  getEntityRedirectIfAny,
  getCanonicalArticlePathIfMismatched,
  isLegacyArchivePath,
  isRemovedArchivePath,
  doesPublicEntityExist,
  resolveLegacyHtmlRedirect,
  buildNotFoundHtml,
} from '../src/services/ssrSeoRenderer.js';
import { getEditionFromIsoCountry } from '../src/utils/countryEditions.js';

const BOT_UA_REGEX =
  /(googlebot|google-inspectiontool|googleother|storebot-google|apis-google|adsbot-google|mediapartners-google|bingbot|slurp|duckduckbot|baiduspider|yandexbot|facebookexternalhit|facebot|meta-externalagent|twitterbot|linkedinbot|whatsapp|telegram|discord|slack|pinterest|skypeuripreview|viber|snapchat|embedly|applebot|crawler|spider|bot)/i;

export default async function handler(req: any, res: any) {
  try {
    const rawHost = req.headers?.['x-forwarded-host'] || req.headers?.host || 'www.official1.online';
    const host = Array.isArray(rawHost) ? rawHost[0] : rawHost;
    const rawProto = req.headers?.['x-forwarded-proto'] || 'https';
    const proto = Array.isArray(rawProto) ? rawProto[0] : rawProto;
    const baseUrl = `${proto}://${host}`;

    const rawUrl = String(req.url || '/');
    const requestPath = rawUrl.split('?')[0];

    // Canonicalize /affiliated-products alias to /affiliated-produts with 301
    if (requestPath === '/affiliated-products' || requestPath.startsWith('/affiliated-products/')) {
      const suffix = requestPath.slice('/affiliated-products'.length);
      res.statusCode = 301;
      res.setHeader('Location', `/affiliated-produts${suffix}`);
      res.setHeader('Cache-Control', 'public, s-maxage=3600');
      res.end();
      return;
    }

    // Check Rank SEO global redirects (301/302/410) first
    const matchedRedirect = await resolveSsrRedirect(requestPath);
    if (matchedRedirect) {
      if (matchedRedirect.status === 410) {
        res.statusCode = 410;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Robots-Tag', 'noindex');
        res.end('<!doctype html><html><head><title>410 Content Removed</title><meta name="robots" content="noindex" /></head><body style="font-family:sans-serif;text-align:center;padding:60px;"><h1>410 - Content Permanently Removed</h1><p>This archived page is no longer available. <a href="/">Return to Alif News 24</a></p></body></html>');
        return;
      }
      res.statusCode = matchedRedirect.status;
      res.setHeader('Location', matchedRedirect.location || '/');
      res.setHeader('Cache-Control', 'public, s-maxage=300');
      res.end();
      return;
    }

    const rawType = String(req.query?.type || 'article').toLowerCase();
    const legacyQueryPath = String(req.query?.legacyPath || '').trim();
    const effectiveLegacyPath = (
      legacyQueryPath && legacyQueryPath.startsWith('/') ? legacyQueryPath : requestPath
    ).split('?')[0];

    // Handle legacy Blogger/WP archive URLs (/YYYY/MM/*.html): 301 to matched article or real 404 page
    if (rawType === 'legacy' || isLegacyArchivePath(effectiveLegacyPath)) {
      const legacyGlobalRedir = await resolveSsrRedirect(effectiveLegacyPath);
      if (legacyGlobalRedir) {
        if (legacyGlobalRedir.status === 410) {
          res.statusCode = 410;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('X-Robots-Tag', 'noindex');
          res.end(buildNotFoundHtml(effectiveLegacyPath, baseUrl));
          return;
        }
        res.statusCode = legacyGlobalRedir.status;
        res.setHeader('Location', legacyGlobalRedir.location || '/');
        res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        res.end();
        return;
      }

      const legacyMatch = await resolveLegacyHtmlRedirect(effectiveLegacyPath);
      if (legacyMatch) {
        res.statusCode = legacyMatch.status;
        res.setHeader('Location', legacyMatch.location);
        res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        res.end();
        return;
      }

      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Robots-Tag', 'noindex, follow');
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
      res.end(buildNotFoundHtml(effectiveLegacyPath, baseUrl));
      return;
    }

    // Old/removed shop, product, tag, category, size, cart, my-account URLs must return a real 404
    if (rawType === 'gone404' || rawType === 'redirect' || isRemovedArchivePath(effectiveLegacyPath)) {
      const removedGlobalRedir = await resolveSsrRedirect(effectiveLegacyPath);
      if (removedGlobalRedir) {
        if (removedGlobalRedir.status === 410) {
          res.statusCode = 410;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('X-Robots-Tag', 'noindex');
          res.end(buildNotFoundHtml(effectiveLegacyPath, baseUrl));
          return;
        }
        res.statusCode = removedGlobalRedir.status;
        res.setHeader('Location', removedGlobalRedir.location || '/');
        res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        res.end();
        return;
      }
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Robots-Tag', 'noindex, follow');
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
      res.end(buildNotFoundHtml(effectiveLegacyPath, baseUrl));
      return;
    }

    const isPortfolio = rawType === 'portfolio' || requestPath.startsWith('/p/');
    const type: 'article' | 'page' | 'country' | 'home' | 'affiliate' | 'category' | 'author' =
      rawType === 'affiliate'
        ? 'affiliate'
        : rawType === 'author'
        ? 'author'
        : rawType === 'category'
        ? 'category'
        : rawType === 'page'
        ? 'page'
        : rawType === 'country'
        ? 'country'
        : rawType === 'home'
        ? 'home'
        : 'article';
    const slug = String(req.query?.slug || '').trim();
    const country = String(req.query?.country || '').trim().toLowerCase();

    // Return real 404 for unknown author pages
    if (type === 'author') {
      const normalizedAuthorSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '');
      if (normalizedAuthorSlug && normalizedAuthorSlug !== 'alif-sheen' && normalizedAuthorSlug !== 'alif') {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Robots-Tag', 'noindex, follow');
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
        res.end(buildNotFoundHtml(requestPath, baseUrl));
        return;
      }
    }

    // Check per-article redirect if configured in editor
    if ((type === 'article' || type === 'page') && slug) {
      const entityRedirect = await getEntityRedirectIfAny(type, slug);
      if (entityRedirect) {
        res.statusCode = entityRedirect.status;
        res.setHeader('Location', entityRedirect.location);
        res.setHeader('Cache-Control', 'public, s-maxage=300');
        res.end();
        return;
      }

      // If the article/page is confirmed missing in Supabase/Firebase (not a 429 outage), return real HTTP 404
      const existence = await doesPublicEntityExist(type, slug);
      if (existence === 'missing') {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Robots-Tag', 'noindex, follow');
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
        res.end(buildNotFoundHtml(requestPath, baseUrl));
        return;
      }
    }

    // Redirect mismatched article URLs (e.g. /news/{slug} when post belongs to /usa/{slug}) with 301
    if (type === 'article' && slug && !requestPath.startsWith('/api/')) {
      const canonicalArticlePath = await getCanonicalArticlePathIfMismatched(requestPath, slug);
      if (canonicalArticlePath) {
        res.statusCode = 301;
        res.setHeader('Location', canonicalArticlePath);
        res.setHeader('Cache-Control', 'public, s-maxage=600');
        res.end();
        return;
      }
    }

    // Auto Geo-Redirect ONLY on root '/' for human visitors from Tier-1 editions (never redirect bots/crawlers!)
    if (type === 'home') {
      const uaHeader = req.headers?.['user-agent'] || '';
      const ua = Array.isArray(uaHeader) ? uaHeader[0] : String(uaHeader);
      const isBot = BOT_UA_REGEX.test(ua);
      const cookieHeader = String(req.headers?.cookie || '');
      const hasOverride =
        requestPath === '/global' ||
        req.query?.noredirect === '1' ||
        req.query?.edition === 'global' ||
        cookieHeader.includes('alif_edition_override=global');

      if (!isBot && !hasOverride) {
        const rawGeo =
          req.query?.geo ||
          req.headers?.['x-vercel-ip-country'] ||
          req.headers?.['cf-ipcountry'] ||
          '';
        const geoCode = (Array.isArray(rawGeo) ? rawGeo[0] : String(rawGeo)).toUpperCase().trim();
        const edition = getEditionFromIsoCountry(geoCode);
        if (edition) {
          res.statusCode = 307;
          res.setHeader('Location', `/${edition}`);
          res.setHeader('Vary', 'x-vercel-ip-country');
          res.setHeader('Cache-Control', 'no-store');
          res.end();
          return;
        }
      }
    }

    let templateHtml = '';
    const appShellPath = path.join(process.cwd(), 'dist', 'app-shell.html');
    const distHtmlPath = path.join(process.cwd(), 'dist', 'index.html');
    if (fs.existsSync(appShellPath)) {
      templateHtml = fs.readFileSync(appShellPath, 'utf8');
    } else if (fs.existsSync(distHtmlPath)) {
      templateHtml = fs.readFileSync(distHtmlPath, 'utf8');
    } else {
      const originRes = await fetch(`${baseUrl}/app-shell.html`, {
        headers: { 'x-alif-internal': '1' },
      });
      if (originRes.ok) {
        templateHtml = await originRes.text();
      } else {
        const fallbackRes = await fetch(`${baseUrl}/index.html`, {
          headers: { 'x-alif-internal': '1' },
        });
        if (!fallbackRes.ok) {
          throw new Error(`Unable to load base HTML (${fallbackRes.status})`);
        }
        templateHtml = await fallbackRes.text();
      }
    }

    if (isPortfolio) {
      const portfolioHtml = buildIsolatedPortfolioHtml(templateHtml);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Cache-Control', 'no-store');
      res.statusCode = 200;
      res.end(portfolioHtml);
      return;
    }

    const isSearchQuery = Boolean(req.query?.search || req.query?.s);
    const rendered = await injectSeoIntoHtml(templateHtml, {
      type,
      slug,
      country,
      baseUrl,
      isSearchQuery,
    });

    const hasSsrState = rendered.includes('id="alif-ssr-state"');
    const isListRoute = type === 'home' || type === 'country' || type === 'category';
    const routeCacheKey = `${type}|${country || ''}|${slug || ''}`;
    const lastGoodMap: Map<string, string> =
      (globalThis as any).__alifLastGoodSsrHtml || ((globalThis as any).__alifLastGoodSsrHtml = new Map<string, string>());

    let outputHtml = rendered;
    let servingBackup = false;
    if (hasSsrState) {
      if (lastGoodMap.size >= 40) {
        const oldestKey = lastGoodMap.keys().next().value;
        if (oldestKey) lastGoodMap.delete(oldestKey);
      }
      lastGoodMap.set(routeCacheKey, rendered);
    } else if (isListRoute && lastGoodMap.has(routeCacheKey)) {
      outputHtml = lastGoodMap.get(routeCacheKey)!;
      servingBackup = true;
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (isListRoute && !hasSsrState && !servingBackup) {
      // Do not overwrite Vercel Edge cache for 30-60 minutes with an empty fallback shell during Firestore 429 outages
      res.setHeader('Cache-Control', 'no-store');
    } else if (type === 'home') {
      res.setHeader(
        'Cache-Control',
        servingBackup
          ? 'public, max-age=0, s-maxage=60, stale-while-revalidate=604800, stale-if-error=604800'
          : 'public, max-age=0, s-maxage=30, stale-while-revalidate=300, stale-if-error=604800'
      );
      res.setHeader('Vary', 'x-vercel-ip-country');
    } else {
      res.setHeader(
        'Cache-Control',
        servingBackup
          ? 'public, max-age=0, s-maxage=60, stale-while-revalidate=604800, stale-if-error=604800'
          : 'public, max-age=0, s-maxage=60, stale-while-revalidate=600, stale-if-error=604800'
      );
    }
    res.statusCode = 200;
    res.end(outputHtml);
  } catch (err: any) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Error rendering page: ' + (err?.message || 'Unknown error'));
  }
}
