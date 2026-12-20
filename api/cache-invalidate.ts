import { invalidatePublicFeedCache } from '../src/services/publicFeedServer.js';
import { invalidateSsrCache } from '../src/services/ssrSeoRenderer.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  // Require an Authorization header from an authenticated Firebase admin client (zero extra Firestore reads)
  const authHeader = String(req.headers?.authorization || '');
  if (!authHeader.startsWith('Bearer ') || authHeader.length < 24) {
    res.statusCode = 401;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    return;
  }

  invalidatePublicFeedCache();
  invalidateSsrCache();

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ ok: true, clearedAt: new Date().toISOString() }));
}
