import { getEditionFromIsoCountry } from '../src/utils/countryEditions.js';
import {
  getAllArticleCountryViews,
  recordArticleCountryView,
} from '../src/services/countryViewsServer.js';
import { verifyAdminBearerToken } from '../src/services/supabaseServer.js';

const BOT_UA_REGEX =
  /(googlebot|google-inspectiontool|googleother|storebot-google|apis-google|adsbot-google|mediapartners-google|feedfetcher-google|bingbot|slurp|duckduckbot|baiduspider|yandexbot|facebot|facebookexternalhit|meta-externalagent|twitterbot|linkedinbot|whatsapp|telegram|discord|slack|pinterest|skypeuripreview|viber|snapchat|embedly|applebot|lighthouse|chrome-lighthouse|pagespeed|ptst|headlesschrome|crawler|spider|bot\b)/i;

function readCountryHeader(req: any): string {
  const rawCountry =
    req.query?.geo ||
    req.headers?.['x-vercel-ip-country'] ||
    req.headers?.['cf-ipcountry'] ||
    '';
  return (Array.isArray(rawCountry) ? rawCountry[0] : String(rawCountry)).toUpperCase().trim();
}

function readClientIp(req: any): string {
  const raw = req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'] || '';
  const first = (Array.isArray(raw) ? raw[0] : String(raw)).split(',')[0].trim();
  return first.slice(0, 64);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'POST') {
    const rawUa = req.headers?.['user-agent'] || '';
    const ua = Array.isArray(rawUa) ? rawUa[0] : String(rawUa);
    if (BOT_UA_REGEX.test(ua)) {
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, skipped: 'bot' }));
      return;
    }

    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: 'Invalid JSON body' }));
        return;
      }
    }

    const countryCode = readCountryHeader(req);
    const result = await recordArticleCountryView({
      postId: body?.postId,
      title: body?.title,
      countryCode,
      ipKey: readClientIp(req),
    });

    if (!result.ok) {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: result.error }));
      return;
    }

    res.statusCode = 200;
    res.end(
      JSON.stringify({
        ok: true,
        countryCode: countryCode || 'XX',
        ...(result.skipped ? { skipped: result.skipped } : {}),
      })
    );
    return;
  }

  if (req.method === 'GET' && String(req.query?.action || '') === 'country_views') {
    const auth = await verifyAdminBearerToken(req.headers?.authorization);
    if (!auth.ok) {
      res.statusCode = 401;
      res.end(JSON.stringify({ ok: false, error: auth.error }));
      return;
    }

    const postId = typeof req.query?.postId === 'string' ? req.query.postId.trim() : undefined;
    const byPostId = await getAllArticleCountryViews(postId || undefined);
    res.statusCode = 200;
    res.end(JSON.stringify({ ok: true, byPostId }));
    return;
  }

  const rawUa = req.headers?.['user-agent'] || '';
  const ua = Array.isArray(rawUa) ? rawUa[0] : String(rawUa);
  const isBot = BOT_UA_REGEX.test(ua);

  const countryCode = readCountryHeader(req);
  const edition = getEditionFromIsoCountry(countryCode);

  res.statusCode = 200;
  res.end(JSON.stringify({ countryCode, edition, isBot }));
}
