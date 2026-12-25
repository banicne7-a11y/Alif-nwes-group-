import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  generateStandardSitemapXml,
  generateNewsSitemapXml,
  generateDynamicRobotsTxt,
  generateAdsTxt,
} from './src/services/sitemapGenerator';
import {
  injectSeoIntoHtml,
  buildIsolatedPortfolioHtml,
  resolveSsrRedirect,
  getEntityRedirectIfAny,
  getCanonicalArticlePathIfMismatched,
  doesPublicEntityExist,
  isRemovedArchivePath,
  resolveLegacyHtmlRedirect,
  buildNotFoundHtml,
  invalidateSsrCache,
} from './src/services/ssrSeoRenderer';
import { resolveMediaAsset } from './src/services/mediaServer';
import {
  getPublicFeedData,
  getPublicArticleBySlug,
  getPublicPostsPage,
  invalidatePublicFeedCache,
} from './src/services/publicFeedServer';
import {
  fetchPendingSupabaseDocs,
  fetchSupabaseAllPostsRaw,
  isSupabaseConfigured,
  markSupabaseDocsSynced,
  sanitizeCollection,
  sanitizeDocId,
  upsertSupabaseDocs,
  verifyAdminBearerToken,
} from './src/services/supabaseServer';
import {
  getAllArticleCountryViews,
  recordArticleCountryView,
} from './src/services/countryViewsServer';
import { fetchGoogleTrendsFeed, runGeminiEditorialAction } from './src/services/trendsAndAiServer';
import { getEditionFromIsoCountry } from './src/utils/countryEditions';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

const BOT_UA_REGEX =
  /(googlebot|google-inspectiontool|googleother|storebot-google|apis-google|adsbot-google|mediapartners-google|bingbot|slurp|duckduckbot|baiduspider|yandexbot|facebookexternalhit|facebot|meta-externalagent|twitterbot|linkedinbot|whatsapp|telegram|discord|slack|pinterest|skypeuripreview|viber|snapchat|embedly|applebot|crawler|spider|bot)/i;

// Body parser with support for large media / backup payloads
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// -------------------------------------------------------------
// Server-Side Gemini 4 Hydrogen AI Endpoints
// -------------------------------------------------------------
app.post('/api/gemini/generate', async (req, res) => {
  try {
    const result = await runGeminiEditorialAction(req.body || {});
    return res.json(result);
  } catch (err: any) {
    const status = Number(err?.status) || 500;
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      success: false,
      error: err?.message || 'Gemini AI service error',
    });
  }
});

// -------------------------------------------------------------
// Live Google Trends RSS Fetcher Endpoint
// -------------------------------------------------------------
app.get('/api/trends', async (req, res) => {
  try {
    const geo = String(req.query?.geo || 'US');
    const data = await fetchGoogleTrendsFeed(geo);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    return res.json({ success: true, ...data });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to load Google Trends',
    });
  }
});

app.post('/api/trends', async (req, res) => {
  try {
    const geo = String(req.body?.geo || 'US');
    const data = await fetchGoogleTrendsFeed(geo);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    return res.json({ success: true, ...data });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to load Google Trends',
    });
  }
});

// -------------------------------------------------------------
// Geo Country Detection Helper (Bot-Safe Auto Edition)
// -------------------------------------------------------------
app.get('/api/geo', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (String(req.query?.action || '') === 'country_views') {
    const auth = await verifyAdminBearerToken(req.headers.authorization);
    if (!auth.ok) {
      return res.status(401).json({ ok: false, error: auth.error });
    }
    const postId = typeof req.query?.postId === 'string' ? req.query.postId.trim() : undefined;
    const byPostId = await getAllArticleCountryViews(postId || undefined);
    return res.json({ ok: true, byPostId });
  }
  const ua = String(req.headers['user-agent'] || '');
  const isBot = BOT_UA_REGEX.test(ua);
  const rawCountry =
    req.query?.geo ||
    req.headers['x-vercel-ip-country'] ||
    req.headers['cf-ipcountry'] ||
    '';
  const countryCode = String(rawCountry).toUpperCase().trim();
  const edition = getEditionFromIsoCountry(countryCode);
  res.json({ countryCode, edition, isBot });
});

app.post('/api/geo', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ua = String(req.headers['user-agent'] || '');
  if (BOT_UA_REGEX.test(ua)) {
    return res.json({ ok: true, skipped: 'bot' });
  }
  const rawCountry =
    req.query?.geo ||
    req.headers['x-vercel-ip-country'] ||
    req.headers['cf-ipcountry'] ||
    '';
  const countryCode = String(rawCountry).toUpperCase().trim();
  const ipKey = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.ip || '')
    .split(',')[0]
    .trim()
    .slice(0, 64);
  const result = await recordArticleCountryView({
    postId: req.body?.postId,
    title: req.body?.title,
    countryCode,
    ipKey,
  });
  if (!result.ok) {
    return res.status(400).json({ ok: false, error: result.error });
  }
  return res.json({
    ok: true,
    countryCode: countryCode || 'XX',
    ...(result.skipped ? { skipped: result.skipped } : {}),
  });
});

// -------------------------------------------------------------
// Edge CDN-Cached Public Feed & Article Hydration Endpoints
// -------------------------------------------------------------
app.get('/api/public-feed', async (_req, res) => {
  try {
    const result = await getPublicFeedData();
    if (!result.ok) {
      res.setHeader('Retry-After', '900');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(503).json({
        ok: false,
        quotaBlocked: result.quotaBlocked,
        error: result.error,
      });
    }
    res.setHeader(
      'Cache-Control',
      result.data.stale
        ? 'public, max-age=0, s-maxage=60, stale-while-revalidate=604800, stale-if-error=604800'
        : result.data.source === 'supabase'
        ? 'public, max-age=0, s-maxage=15, must-revalidate, stale-while-revalidate=60, stale-if-error=604800'
        : 'public, max-age=60, s-maxage=300, stale-while-revalidate=604800, stale-if-error=604800'
    );
    return res.status(200).json({ ok: true, ...result.data });
  } catch (err: any) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({
      ok: false,
      quotaBlocked: false,
      error: err?.message || 'Unable to load public feed',
    });
  }
});

app.get('/api/posts', async (req, res) => {
  try {
    const result = await getPublicPostsPage({
      section: String(req.query?.section || 'latest').trim(),
      category: String(req.query?.category || '').trim(),
      cursor: req.query?.cursor ? String(req.query.cursor).trim() : null,
      excludeId: String(req.query?.excludeId || '').trim(),
      limit: req.query?.limit ? Number(req.query.limit) : undefined,
    });
    if (!result.ok) {
      res.setHeader('Retry-After', '600');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(503).json({
        ok: false,
        quotaBlocked: result.quotaBlocked,
        error: result.error,
      });
    }
    res.setHeader(
      'Cache-Control',
      result.data.stale
        ? 'public, max-age=0, s-maxage=60, stale-while-revalidate=604800, stale-if-error=604800'
        : result.data.source === 'supabase'
        ? 'public, max-age=0, s-maxage=15, must-revalidate, stale-while-revalidate=60, stale-if-error=604800'
        : 'public, max-age=60, s-maxage=300, stale-while-revalidate=604800, stale-if-error=604800'
    );
    return res.status(200).json({ ok: true, ...result.data });
  } catch (err: any) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({
      ok: false,
      quotaBlocked: false,
      error: err?.message || 'Unable to load posts page',
    });
  }
});

app.post('/api/cache-invalidate', (req, res) => {
  const authHeader = String(req.headers?.authorization || '');
  if (!authHeader.startsWith('Bearer ') || authHeader.length < 24) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  invalidatePublicFeedCache();
  invalidateSsrCache();
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: true, clearedAt: new Date().toISOString() });
});

app.all('/api/supabase-sync', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isSupabaseConfigured()) {
    return res.status(200).json({ ok: false, configured: false, error: 'Supabase env vars not configured' });
  }
  const auth = await verifyAdminBearerToken(req.headers?.authorization);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, configured: true, error: auth.error });
  }
  if (req.method === 'GET') {
    const action = String(req.query?.action || 'pending').trim();
    if (action === 'status') {
      const pending = await fetchPendingSupabaseDocs(50);
      return res.status(200).json({
        ok: true,
        configured: true,
        pendingCount: pending.ok ? pending.items.length : 0,
      });
    }
    if (action === 'backup_export') {
      const postsRes = await fetchSupabaseAllPostsRaw(2000);
      if (!postsRes.ok) {
        return res.status(502).json({ ok: false, configured: true, error: postsRes.error });
      }
      const articles = postsRes.rows.map((r) => {
        const data = r.data && typeof r.data === 'object' ? r.data : {};
        return { ...data, id: data.id || r.doc_id || '' };
      });
      return res.status(200).json({
        ok: true,
        configured: true,
        source: 'supabase',
        exportedAt: new Date().toISOString(),
        count: articles.length,
        articles,
      });
    }
    const pending = await fetchPendingSupabaseDocs(40);
    if (!pending.ok) {
      return res.status(502).json({ ok: false, configured: true, error: pending.error });
    }
    return res.status(200).json({ ok: true, configured: true, items: pending.items });
  }
  if (req.method === 'POST') {
    const body = req.body || {};
    const action = String(body.action || 'upsert').trim();
    if (action === 'mark_synced') {
      const items = Array.isArray(body.items) ? body.items : [];
      const result = await markSupabaseDocsSynced(items);
      if (!result.ok) return res.status(502).json({ ok: false, error: result.error });
      return res.status(200).json({ ok: true, marked: result.count });
    }
    if (action === 'upsert' || action === 'delete') {
      const collection = sanitizeCollection(body.collection);
      const docId = sanitizeDocId(body.docId);
      if (!collection || !docId) {
        return res.status(400).json({ ok: false, error: 'Invalid collection or docId' });
      }
      const data =
        action === 'delete'
          ? { id: docId, updatedAt: new Date().toISOString() }
          : body.data && typeof body.data === 'object' && !Array.isArray(body.data)
          ? body.data
          : {};
      const result = await upsertSupabaseDocs([
        {
          collection,
          docId,
          data,
          isDeleted: action === 'delete',
          pendingFirebaseSync: Boolean(body.pendingFirebaseSync),
        },
      ]);
      if (!result.ok) return res.status(502).json({ ok: false, error: result.error });
      invalidatePublicFeedCache();
      invalidateSsrCache();
      return res.status(200).json({ ok: true, configured: true, count: result.count });
    }
    return res.status(400).json({ ok: false, error: 'Unknown action' });
  }
  return res.status(405).json({ ok: false, error: 'Method not allowed' });
});

app.get('/api/article', async (req, res) => {
  const slug = String(req.query?.slug || '').trim();
  if (!slug) {
    return res.status(400).json({ ok: false, error: 'Missing slug parameter' });
  }
  try {
    const result = await getPublicArticleBySlug(slug);
    if (!result.ok) {
      res.setHeader('Retry-After', '900');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(503).json({
        ok: false,
        quotaBlocked: result.quotaBlocked,
        error: result.error,
      });
    }
    if (!result.article) {
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
      return res.status(404).json({ ok: true, article: null });
    }
    res.setHeader(
      'Cache-Control',
      result.stale
        ? 'public, max-age=180, s-maxage=600, stale-while-revalidate=604800'
        : 'public, max-age=600, s-maxage=7200, stale-while-revalidate=604800'
    );
    return res.status(200).json({ ok: true, article: result.article, stale: result.stale });
  } catch (err: any) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({
      ok: false,
      quotaBlocked: false,
      error: err?.message || 'Unable to load article',
    });
  }
});

// -------------------------------------------------------------
// Media Asset Endpoint (serves uploaded gallery images stored in Firestore)
// -------------------------------------------------------------
app.get(['/api/media', '/media/:id'], async (req, res) => {
  const mediaId = String(req.params?.id || req.query?.id || '');
  const resolved = await resolveMediaAsset(mediaId);
  if (resolved.kind === 'binary') {
    res.setHeader('Content-Type', resolved.contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Robots-Tag', 'all');
    return res.status(200).send(resolved.buffer);
  }
  if (resolved.kind === 'redirect') {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.redirect(302, resolved.location);
  }
  return res.status(404).send('Media asset not found');
});

// -------------------------------------------------------------
// RSS Feed Fetcher & Parser
// -------------------------------------------------------------
app.post('/api/rss/fetch', async (req, res) => {
  try {
    const { url } = req.body;
    if (!url) {
      return res.status(400).json({ error: 'Feed URL is required' });
    }

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AlifNews24CMS/1.0',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch RSS: ${response.statusText}`);
    }

    const xml = await response.text();

    // Parse simple RSS items using regex for lightweight zero-dependency reliability
    const items: Array<{
      title: string;
      link: string;
      pubDate: string;
      description: string;
      category: string;
      author: string;
      guid: string;
    }> = [];

    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match;
    while ((match = itemRegex.exec(xml)) !== null && items.length < 25) {
      const itemBlock = match[1];

      const getTag = (tag: string) => {
        const tMatch = itemBlock.match(new RegExp(`<${tag}[^>]*>(<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))<\\/${tag}>`, 'i'));
        if (tMatch) {
          return (tMatch[2] !== undefined ? tMatch[2] : tMatch[3] || '').trim();
        }
        return '';
      };

      const title = getTag('title').replace(/<[^>]+>/g, '');
      const link = getTag('link');
      const pubDate = getTag('pubDate') || new Date().toISOString();
      const description = getTag('description').replace(/<[^>]+>/g, '').slice(0, 300);
      const category = getTag('category') || 'General';
      const author = getTag('dc:creator') || getTag('author') || 'Newsroom Wire';
      const guid = getTag('guid') || link || Math.random().toString();

      if (title) {
        items.push({
          title,
          link,
          pubDate,
          description,
          category,
          author,
          guid,
        });
      }
    }

    return res.json({
      success: true,
      count: items.length,
      items,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err.message || 'Error fetching RSS feed',
    });
  }
});

// -------------------------------------------------------------
// System Health and Backup Endpoints
// -------------------------------------------------------------
app.get('/api/system/health', (req, res) => {
  res.json({
    status: 'healthy',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    aiReady: Boolean(process.env.GEMINI_API_KEY),
    environment: process.env.NODE_ENV || 'development',
  });
});

// -------------------------------------------------------------
// Google Search Console & SEO Endpoints
// -------------------------------------------------------------

// 1. Google HTML File Verification handler (e.g., /google1234567890abcdef.html)
app.get('/google:hash.html', (req, res) => {
  const hash = req.params.hash;
  res.type('html').send(`google-site-verification: google${hash}.html`);
});

// 2. robots.txt endpoint
app.get(['/robots.txt', '/api/robots'], async (req, res) => {
  const host = req.get('x-forwarded-host') || req.get('host') || 'official1.online';
  const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
  const txt = await generateDynamicRobotsTxt(`${protocol}://${host}`);
  res.type('text/plain').send(txt);
});

// 3. Live Firestore-backed sitemap.xml & google-news-sitemap.xml endpoints for Google Search Console
app.get(['/sitemap.xml', '/api/sitemap'], async (req, res) => {
  const host = req.get('x-forwarded-host') || req.get('host') || 'official1.online';
  const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
  const baseUrl = `${protocol}://${host}`;
  try {
    const xml =
      req.query?.type === 'news'
        ? await generateNewsSitemapXml(baseUrl)
        : await generateStandardSitemapXml(baseUrl);
    res.type('application/xml').send(xml);
  } catch (err: any) {
    res.status(500).type('text/plain').send(err?.message || 'Error generating sitemap');
  }
});

app.get('/google-news-sitemap.xml', async (req, res) => {
  const host = req.get('x-forwarded-host') || req.get('host') || 'official1.online';
  const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
  const baseUrl = `${protocol}://${host}`;
  try {
    const xml = await generateNewsSitemapXml(baseUrl);
    res.type('application/xml').send(xml);
  } catch (err: any) {
    res.status(500).type('text/plain').send(err?.message || 'Error generating news sitemap');
  }
});

// 4. Update Google Search Console verification code & index.html
app.post('/api/seo/verification', (req, res) => {
  try {
    const { code } = req.body;
    let cleanCode = (code || '').trim();
    // Normalize if user pasted entire meta tag or prefix
    const metaMatch = cleanCode.match(/content=["']([^"']+)["']/i);
    if (metaMatch && metaMatch[1]) {
      cleanCode = metaMatch[1];
    }
    if (cleanCode.toLowerCase().startsWith('google-site-verification=')) {
      cleanCode = cleanCode.replace(/^google-site-verification=/i, '');
    }
    cleanCode = cleanCode.replace(/[/"'>]/g, '').trim();

    const indexPath = path.resolve(__dirname, 'index.html');
    if (fs.existsSync(indexPath)) {
      let indexHtml = fs.readFileSync(indexPath, 'utf8');
      if (indexHtml.includes('name="google-site-verification"')) {
        indexHtml = indexHtml.replace(
          /<meta\s+name="google-site-verification"\s+content="[^"]*"\s*(?:id="[^"]*")?\s*\/?>/i,
          `<meta name="google-site-verification" content="${cleanCode}" id="google-site-verification" />`
        );
      } else {
        indexHtml = indexHtml.replace(
          /<head>/i,
          `<head>\n    <meta name="google-site-verification" content="${cleanCode}" id="google-site-verification" />`
        );
      }
      fs.writeFileSync(indexPath, indexHtml, 'utf8');
    }

    res.json({ success: true, cleanCode });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 5. Dynamic /ads.txt endpoint for Google AdSense domain verification
app.get(['/ads.txt', '/api/ads-txt'], async (_req, res) => {
  try {
    const txt = await generateAdsTxt();
    res.type('text/plain').send(txt);
  } catch (err: any) {
    res.status(500).type('text/plain').send('# Error generating ads.txt: ' + (err?.message || 'Unknown error'));
  }
});

// 6. Update Google AdSense meta tag & Auto-Ads script in index.html
app.post('/api/adsense/verification', (req, res) => {
  try {
    const raw = String(req.body?.publisherId || '').trim();
    const match = raw.match(/(?:ca-)?(pub-\d{10,})/i);
    const cleanId = match ? `ca-${match[1].toLowerCase()}` : '';

    const indexPath = path.resolve(__dirname, 'index.html');
    if (fs.existsSync(indexPath) && cleanId) {
      let indexHtml = fs.readFileSync(indexPath, 'utf8');

      const metaTag = `<meta name="google-adsense-account" content="${cleanId}" id="google-adsense-account" />`;
      if (indexHtml.includes('name="google-adsense-account"')) {
        indexHtml = indexHtml.replace(
          /<meta\s+name="google-adsense-account"\s+content="[^"]*"\s*(?:id="[^"]*")?\s*\/?>/i,
          metaTag
        );
      } else {
        indexHtml = indexHtml.replace(/<head>/i, `<head>\n    ${metaTag}`);
      }

      const scriptTag = `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${cleanId}" crossorigin="anonymous" data-alif-adsense="true"></script>`;
      if (indexHtml.includes('data-alif-adsense="true"') || indexHtml.includes('pagead2.googlesyndication.com/pagead/js/adsbygoogle.js')) {
        indexHtml = indexHtml.replace(
          /<script[^>]*pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js[^>]*><\/script>/i,
          scriptTag
        );
      } else {
        indexHtml = indexHtml.replace(/<\/head>/i, `    ${scriptTag}\n  </head>`);
      }

      fs.writeFileSync(indexPath, indexHtml, 'utf8');
    }

    res.json({ success: true, cleanId });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to update AdSense tags' });
  }
});

// -------------------------------------------------------------
// Vite Middleware / Static Serving
// -------------------------------------------------------------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  const maybeRedirectHome = (req: express.Request, res: express.Response): boolean => {
    const ua = String(req.headers['user-agent'] || '');
    const isBot = BOT_UA_REGEX.test(ua);
    const cookieHeader = String(req.headers.cookie || '');
    const hasOverride =
      req.query?.noredirect === '1' ||
      req.query?.edition === 'global' ||
      cookieHeader.includes('alif_edition_override=global');
    if (isBot || hasOverride) return false;
    const rawGeo = req.query?.geo || req.headers['x-vercel-ip-country'] || req.headers['cf-ipcountry'] || '';
    const edition = getEditionFromIsoCountry(String(rawGeo));
    if (edition) {
      res.redirect(307, `/${edition}`);
      return true;
    }
    return false;
  };

  const handleGlobalRedirect = async (req: express.Request, res: express.Response): Promise<boolean> => {
    try {
      const match = await resolveSsrRedirect(req.path);
      if (!match) return false;
      if (match.status === 410) {
        res.status(410).type('html').send('<!doctype html><html><head><title>410 Content Removed</title><meta name="robots" content="noindex" /></head><body style="font-family:sans-serif;text-align:center;padding:60px;"><h1>410 - Content Permanently Removed</h1><p><a href="/">Return to Alif News 24</a></p></body></html>');
        return true;
      }
      res.redirect(match.status, match.location || '/');
      return true;
    } catch {
      return false;
    }
  };

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get(['/', '/global'], async (req, res, next) => {
      try {
        if (req.path !== '/global' && maybeRedirectHome(req, res)) return;
        const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
        const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
        const baseUrl = `${protocol}://${host}`;
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const finalHtml = await injectSeoIntoHtml(transformed, {
          type: 'home',
          baseUrl,
          isSearchQuery: Boolean(req.query?.search || req.query?.s),
        });
        res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
      } catch (e) {
        next(e);
      }
    });

    app.get(['/affiliated-products', '/affiliated-products/:slug'], (req, res) => {
      const target = req.params.slug
        ? `/affiliated-produts/${encodeURIComponent(req.params.slug)}`
        : '/affiliated-produts';
      return res.redirect(301, target);
    });

    app.get(['/affiliated-produts', '/affiliated-produts/:slug'], async (req, res, next) => {
      try {
        if (await handleGlobalRedirect(req, res)) return;
        const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
        const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
        const baseUrl = `${protocol}://${host}`;
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const finalHtml = await injectSeoIntoHtml(transformed, {
          type: 'affiliate',
          slug: req.params.slug,
          baseUrl,
        });
        res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
      } catch (e) {
        next(e);
      }
    });

    app.get(['/author', '/author/:slug'], async (req, res, next) => {
      try {
        if (await handleGlobalRedirect(req, res)) return;
        const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
        const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
        const baseUrl = `${protocol}://${host}`;
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const finalHtml = await injectSeoIntoHtml(transformed, {
          type: 'author',
          slug: req.params.slug || 'alif-sheen',
          baseUrl,
        });
        res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
      } catch (e) {
        next(e);
      }
    });

    app.get('/category', async (req, res) => {
      if (await handleGlobalRedirect(req, res)) return;
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      res
        .status(404)
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex, follow',
          'Cache-Control': 'public, max-age=0, s-maxage=300',
        })
        .send(buildNotFoundHtml(req.path, `${protocol}://${host}`));
    });

    app.get('/category/:slug', async (req, res) => {
      if (await handleGlobalRedirect(req, res)) return;
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      res
        .status(404)
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex, follow',
          'Cache-Control': 'public, max-age=0, s-maxage=300',
        })
        .send(buildNotFoundHtml(req.path, `${protocol}://${host}`));
    });

    app.get(
      ['/:country(usa|uk|canada|australia)', '/:country(usa|uk|canada|australia)/:slug', '/news/:slug', '/page/:slug'],
      async (req, res, next) => {
        try {
          if (await handleGlobalRedirect(req, res)) return;
          const country = req.params.country;
          const slug = req.params.slug;
          const type = req.path.startsWith('/page/')
            ? 'page'
            : country && !slug
            ? 'country'
            : 'article';
          if ((type === 'article' || type === 'page') && slug) {
            const entityRedir = await getEntityRedirectIfAny(type, slug);
            if (entityRedir) {
              res.redirect(entityRedir.status, entityRedir.location);
              return;
            }
            const existence = await doesPublicEntityExist(type, slug);
            if (existence === 'missing') {
              const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
              const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
              res
                .status(404)
                .set({
                  'Content-Type': 'text/html; charset=utf-8',
                  'X-Robots-Tag': 'noindex, follow',
                  'Cache-Control': 'public, max-age=0, s-maxage=300',
                })
                .send(buildNotFoundHtml(req.path, `${protocol}://${host}`));
              return;
            }
          }
          if (type === 'article' && slug) {
            const canonicalArticlePath = await getCanonicalArticlePathIfMismatched(req.path, slug);
            if (canonicalArticlePath) {
              res.redirect(301, canonicalArticlePath);
              return;
            }
          }
          const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
          const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
          const baseUrl = `${protocol}://${host}`;
          const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
          const finalHtml = await injectSeoIntoHtml(transformed, {
            type,
            slug,
            country,
            baseUrl,
          });
          res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
        } catch (e) {
          next(e);
        }
      }
    );

    app.get(['/p/:slug', '/p/:slug/demo/:tpl'], async (req, res, next) => {
      try {
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const isolated = buildIsolatedPortfolioHtml(transformed);
        res
          .status(200)
          .set({
            'Content-Type': 'text/html',
            'X-Robots-Tag': 'noindex, nofollow',
            'Cache-Control': 'no-store',
          })
          .end(isolated);
      } catch (e) {
        next(e);
      }
    });

    app.get(/^\/(?:shop|product|product-category|product-tag|tag|category|size|sizes|pa_size|cart|checkout|my-account|account|wishlist|store)(?:\/.*)?$/i, async (req, res) => {
      if (await handleGlobalRedirect(req, res)) return;
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      res
        .status(404)
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex, follow',
          'Cache-Control': 'public, max-age=0, s-maxage=300',
        })
        .send(buildNotFoundHtml(req.path, `${protocol}://${host}`));
    });

    app.get(/^\/(\d{4})\/(\d{2})\/([^/]+)\/?$/, async (req, res) => {
      if (await handleGlobalRedirect(req, res)) return;
      const legacyMatch = await resolveLegacyHtmlRedirect(req.path);
      if (legacyMatch) {
        res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        res.redirect(legacyMatch.status, legacyMatch.location);
        return;
      }
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      const baseUrl = `${protocol}://${host}`;
      res
        .status(404)
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex, follow',
          'Cache-Control': 'public, max-age=0, s-maxage=300',
        })
        .send(buildNotFoundHtml(req.path, baseUrl));
    });

    // Return real 404 for unknown non-Vite routes in dev mode
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const p = req.path || '/';
      if (
        p === '/' ||
        p === '/global' ||
        p === '/admin' ||
        p.startsWith('/admin/') ||
        p.startsWith('/api/') ||
        p.startsWith('/media/') ||
        p.startsWith('/assets/') ||
        p.startsWith('/src/') ||
        p.startsWith('/node_modules/') ||
        p.startsWith('/@') ||
        p.startsWith('/__') ||
        p === '/index.html' ||
        p === '/app-shell.html' ||
        /\.[a-z0-9]{1,10}$/i.test(p)
      ) {
        return next();
      }
      if (isRemovedArchivePath(p) || !/^\/(usa|uk|canada|australia|news|page|author|affiliated-produts|p)(\/|$)/i.test(p)) {
        const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
        const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
        res
          .status(404)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'X-Robots-Tag': 'noindex, follow',
            'Cache-Control': 'public, max-age=0, s-maxage=300',
          })
          .send(buildNotFoundHtml(p, `${protocol}://${host}`));
        return;
      }
      return next();
    });

    app.use(vite.middlewares);
  } else {
    const resolveProdShellPath = () => {
      const shell = path.resolve(__dirname, 'dist', 'app-shell.html');
      return fs.existsSync(shell) ? shell : path.resolve(__dirname, 'dist', 'index.html');
    };
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get(['/', '/global'], async (req, res) => {
      if (req.path !== '/global' && maybeRedirectHome(req, res)) return;
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      const baseUrl = `${protocol}://${host}`;
      const distHtml = fs.readFileSync(resolveProdShellPath(), 'utf8');
      const finalHtml = await injectSeoIntoHtml(distHtml, {
        type: 'home',
        baseUrl,
        isSearchQuery: Boolean(req.query?.search || req.query?.s),
      });
      res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
    });
    app.get(['/affiliated-products', '/affiliated-products/:slug'], (req, res) => {
      const target = req.params.slug
        ? `/affiliated-produts/${encodeURIComponent(req.params.slug)}`
        : '/affiliated-produts';
      return res.redirect(301, target);
    });
    app.get(['/affiliated-produts', '/affiliated-produts/:slug'], async (req, res) => {
      if (await handleGlobalRedirect(req, res)) return;
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      const baseUrl = `${protocol}://${host}`;
      const distHtml = fs.readFileSync(resolveProdShellPath(), 'utf8');
      const finalHtml = await injectSeoIntoHtml(distHtml, {
        type: 'affiliate',
        slug: req.params.slug,
        baseUrl,
      });
      res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
    });
    app.get(['/author', '/author/:slug'], async (req, res) => {
      if (await handleGlobalRedirect(req, res)) return;
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      const baseUrl = `${protocol}://${host}`;
      const distHtml = fs.readFileSync(resolveProdShellPath(), 'utf8');
      const finalHtml = await injectSeoIntoHtml(distHtml, {
        type: 'author',
        slug: req.params.slug || 'alif-sheen',
        baseUrl,
      });
      res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
    });
    app.get(/^\/(?:shop|product|product-category|product-tag|tag|category|size|sizes|pa_size|cart|checkout|my-account|account|wishlist|store)(?:\/.*)?$/i, async (req, res) => {
      if (await handleGlobalRedirect(req, res)) return;
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      res
        .status(404)
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex, follow',
          'Cache-Control': 'public, max-age=0, s-maxage=300',
        })
        .send(buildNotFoundHtml(req.path, `${protocol}://${host}`));
    });
    app.get(
      ['/:country(usa|uk|canada|australia)', '/:country(usa|uk|canada|australia)/:slug', '/news/:slug', '/page/:slug'],
      async (req, res) => {
        if (await handleGlobalRedirect(req, res)) return;
        const country = req.params.country;
        const slug = req.params.slug;
        const type = req.path.startsWith('/page/')
          ? 'page'
          : country && !slug
          ? 'country'
          : 'article';
        if ((type === 'article' || type === 'page') && slug) {
          const entityRedir = await getEntityRedirectIfAny(type, slug);
          if (entityRedir) {
            res.redirect(entityRedir.status, entityRedir.location);
            return;
          }
          const existence = await doesPublicEntityExist(type, slug);
          if (existence === 'missing') {
            const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
            const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
            res
              .status(404)
              .set({
                'Content-Type': 'text/html; charset=utf-8',
                'X-Robots-Tag': 'noindex, follow',
                'Cache-Control': 'public, max-age=0, s-maxage=300',
              })
              .send(buildNotFoundHtml(req.path, `${protocol}://${host}`));
            return;
          }
        }
        if (type === 'article' && slug) {
          const canonicalArticlePath = await getCanonicalArticlePathIfMismatched(req.path, slug);
          if (canonicalArticlePath) {
            res.redirect(301, canonicalArticlePath);
            return;
          }
        }
        const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
        const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
        const baseUrl = `${protocol}://${host}`;
        const distHtml = fs.readFileSync(resolveProdShellPath(), 'utf8');
        const finalHtml = await injectSeoIntoHtml(distHtml, {
          type,
          slug,
          country,
          baseUrl,
        });
        res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
      }
    );
    app.get(['/p/:slug', '/p/:slug/demo/:tpl'], async (_req, res) => {
      const distHtml = fs.readFileSync(resolveProdShellPath(), 'utf8');
      const isolated = buildIsolatedPortfolioHtml(distHtml);
      res
        .status(200)
        .set({
          'Content-Type': 'text/html',
          'X-Robots-Tag': 'noindex, nofollow',
          'Cache-Control': 'no-store',
        })
        .end(isolated);
    });
    app.get(/^\/(\d{4})\/(\d{2})\/([^/]+)\/?$/, async (req, res) => {
      if (await handleGlobalRedirect(req, res)) return;
      const legacyMatch = await resolveLegacyHtmlRedirect(req.path);
      if (legacyMatch) {
        res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        res.redirect(legacyMatch.status, legacyMatch.location);
        return;
      }
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      const baseUrl = `${protocol}://${host}`;
      res
        .status(404)
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex, follow',
          'Cache-Control': 'public, max-age=0, s-maxage=300',
        })
        .send(buildNotFoundHtml(req.path, baseUrl));
    });
    app.get(['/admin', '/admin/*'], (_req, res) => {
      res.sendFile(resolveProdShellPath());
    });
    app.get('*', async (req, res) => {
      if (await handleGlobalRedirect(req, res)) return;
      const host = req.get('x-forwarded-host') || req.get('host') || 'www.official1.online';
      const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
      res
        .status(404)
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex, follow',
          'Cache-Control': 'public, max-age=0, s-maxage=300',
        })
        .send(buildNotFoundHtml(req.path, `${protocol}://${host}`));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Alif News 24 CMS running at http://localhost:${PORT}`);
  });
}

startServer();
