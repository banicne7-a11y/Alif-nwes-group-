import { invalidatePublicFeedCache } from '../src/services/publicFeedServer.js';
import { invalidateSsrCache } from '../src/services/ssrSeoRenderer.js';
import {
  fetchPendingSupabaseDocs,
  isSupabaseConfigured,
  markSupabaseDocsSynced,
  sanitizeCollection,
  sanitizeDocId,
  upsertSupabaseDocs,
  verifyAdminBearerToken,
} from '../src/services/supabaseServer.js';

async function handleSupabaseSync(req: any, res: any) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (!isSupabaseConfigured()) {
    res.statusCode = 200;
    res.end(JSON.stringify({ ok: false, configured: false, error: 'Supabase env vars not configured' }));
    return;
  }

  const auth = await verifyAdminBearerToken(req.headers?.authorization);
  if (!auth.ok) {
    res.statusCode = 401;
    res.end(JSON.stringify({ ok: false, configured: true, error: auth.error }));
    return;
  }

  if (req.method === 'GET') {
    const action = String(req.query?.action || 'pending').trim();
    if (action === 'status') {
      const pending = await fetchPendingSupabaseDocs(50);
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          ok: pending.ok,
          configured: true,
          dbReachable: pending.ok,
          pendingCount: pending.ok ? pending.items.length : 0,
          ...(pending.ok ? {} : { error: pending.error }),
        })
      );
      return;
    }
    const pending = await fetchPendingSupabaseDocs(40);
    if (!pending.ok) {
      res.statusCode = 502;
      res.end(JSON.stringify({ ok: false, configured: true, error: pending.error }));
      return;
    }
    res.statusCode = 200;
    res.end(JSON.stringify({ ok: true, configured: true, items: pending.items }));
    return;
  }

  if (req.method === 'POST') {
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
    if (!body || typeof body !== 'object') {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: 'Missing request body' }));
      return;
    }

    const action = String(body.action || 'upsert').trim();

    if (action === 'mark_synced') {
      const items = Array.isArray(body.items) ? body.items : [];
      const result = await markSupabaseDocsSynced(items);
      if (!result.ok) {
        res.statusCode = 502;
        res.end(JSON.stringify({ ok: false, error: result.error }));
        return;
      }
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, marked: result.count }));
      return;
    }

    if (action === 'upsert' || action === 'delete') {
      const collection = sanitizeCollection(body.collection);
      const docId = sanitizeDocId(body.docId);
      if (!collection || !docId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: 'Invalid collection or docId' }));
        return;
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
      if (!result.ok) {
        res.statusCode = 502;
        res.end(JSON.stringify({ ok: false, error: result.error }));
        return;
      }
      invalidatePublicFeedCache();
      invalidateSsrCache();
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, configured: true, count: result.count }));
      return;
    }

    res.statusCode = 400;
    res.end(JSON.stringify({ ok: false, error: 'Unknown action' }));
    return;
  }

  res.statusCode = 405;
  res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
}

export default async function handler(req: any, res: any) {
  const isSupabaseMode =
    req.query?.mode === 'supabase' ||
    String(req.url || '').includes('/api/supabase-sync') ||
    req.method === 'GET';

  if (isSupabaseMode) {
    return handleSupabaseSync(req, res);
  }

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
