import crypto from 'node:crypto';
import { Request, Response, Router } from 'express';
import { AuthRequest, authMiddleware, getHotelId } from '../middleware/auth';
import { db } from '../db';
import { config } from '../config';
import {
  MetaActor,
  MetaProvider,
  beginMetaOAuth,
  completeMetaOAuth,
  denyMetaOAuth,
  disconnectMetaConnection,
  getPendingMetaSelection,
  metaProviderForState,
  persistMetaWebhook,
  selectMetaAsset,
  verifyMetaWebhookSignature,
} from '../services/meta-channel-oauth';

const router = Router();
const SELECTION_COOKIE = 'meta_oauth_selection';
const callbackCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: config.nodeEnv === 'production',
  path: '/api/channels',
  maxAge: 10 * 60_000,
};

function provider(value: unknown): MetaProvider | null {
  return value === 'facebook' || value === 'instagram' ? value : null;
}

function safeOutcomeUrl(outcome: 'connected' | 'selection' | 'error' | 'denied', selected: MetaProvider, code?: string) {
  const url = new URL('/', config.publicUrl);
  url.searchParams.set('channel_oauth', outcome);
  url.searchParams.set('provider', selected);
  if (code && /^[A-Z0-9_]{1,80}$/u.test(code)) url.searchParams.set('code', code);
  return url.toString();
}

// Meta returns through a top-level GET, so the SameSite=Lax Sonder auth cookie
// is present. State alone is not sufficient: binding the callback to the same
// live app actor prevents login-CSRF/asset injection across tenants.
router.get('/oauth/meta/callback', authMiddleware, async (req: AuthRequest, res: Response) => {
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const stateProvider = metaProviderForState(state);
  if (typeof req.query.error === 'string') {
    const deniedProvider = denyMetaOAuth(state, actor(req));
    return res.redirect(303, safeOutcomeUrl('denied', deniedProvider || stateProvider || 'facebook'));
  }
  try {
    const result = await completeMetaOAuth(state, code, actor(req));
    if (result.outcome === 'selection') {
      res.cookie(SELECTION_COOKIE, result.selectionToken, callbackCookieOptions);
      return res.redirect(303, safeOutcomeUrl('selection', result.provider));
    }
    return res.redirect(303, safeOutcomeUrl('connected', result.provider));
  } catch (error) {
    const stableCode = error instanceof Error && /^[A-Z0-9_]{1,80}$/u.test(error.message)
      ? error.message
      : 'META_OAUTH_FAILED';
    return res.redirect(303, safeOutcomeUrl('error', stateProvider || 'facebook', stableCode));
  }
});

router.use(authMiddleware);

function actor(req: AuthRequest): MetaActor {
  const user = req.user!;
  return {
    hotelId: getHotelId(req),
    actorKey: user.role === 'superadmin' ? 'superadmin' : `user:${user.userId}`,
  };
}

function managerOnly(req: AuthRequest, res: Response): boolean {
  if (req.user?.role !== 'owner' && req.user?.role !== 'superadmin') {
    res.status(403).json({ success: false, code: 'CHANNEL_MANAGEMENT_FORBIDDEN' });
    return false;
  }
  return true;
}

function ownTenant(req: AuthRequest, res: Response): boolean {
  const requested = req.body && typeof req.body === 'object' ? req.body.hotel_id : undefined;
  const own = getHotelId(req);
  if (requested !== undefined && Number(requested) !== own) {
    res.status(403).json({ success: false, code: 'TENANT_ACCESS_DENIED' });
    return false;
  }
  const live = db.prepare(`SELECT id FROM mkt_hotels WHERE id = ? AND status = 'active'`).get(own);
  if (!live) {
    res.status(403).json({ success: false, code: 'TENANT_INACTIVE' });
    return false;
  }
  return true;
}

router.post('/connections/:provider/connect-init', (req: AuthRequest, res) => {
  if (!managerOnly(req, res) || !ownTenant(req, res)) return;
  const selected = provider(String(req.params.provider || '').toLowerCase());
  if (!selected) return res.status(404).json({ success: false, code: 'META_PROVIDER_NOT_SUPPORTED' });
  try {
    return res.json({ success: true, provider: selected, ...beginMetaOAuth(selected, actor(req)) });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'META_OAUTH_INIT_FAILED';
    const status = code === 'META_NOT_CONFIGURED' ? 503 : 400;
    return res.status(status).json({ success: false, code });
  }
});

router.get('/meta-selection', (req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const token = String(req.cookies?.[SELECTION_COOKIE] || '');
  try {
    return res.json({ success: true, ...getPendingMetaSelection(token, actor(req)) });
  } catch {
    res.clearCookie(SELECTION_COOKIE, callbackCookieOptions);
    return res.status(404).json({ success: false, code: 'META_SELECTION_NOT_FOUND' });
  }
});

router.post('/meta-selection', async (req: AuthRequest, res) => {
  if (!managerOnly(req, res) || !ownTenant(req, res)) return;
  const token = String(req.cookies?.[SELECTION_COOKIE] || '');
  const externalAccountId = typeof req.body?.external_account_id === 'string'
    ? req.body.external_account_id.trim()
    : '';
  try {
    const account = await selectMetaAsset(token, actor(req), externalAccountId);
    res.clearCookie(SELECTION_COOKIE, callbackCookieOptions);
    return res.json({ success: true, account });
  } catch (error) {
    res.clearCookie(SELECTION_COOKIE, callbackCookieOptions);
    const code = error instanceof Error ? error.message : 'META_SELECTION_FAILED';
    return res.status(400).json({ success: false, code });
  }
});

router.delete('/connections/:provider/:connectionId', async (req: AuthRequest, res) => {
  if (!managerOnly(req, res) || !ownTenant(req, res)) return;
  const selected = provider(String(req.params.provider || '').toLowerCase());
  const connectionId = Number(req.params.connectionId);
  if (!selected || !Number.isSafeInteger(connectionId) || connectionId <= 0) {
    return res.status(400).json({ success: false, code: 'INVALID_CONNECTION' });
  }
  const owned = db.prepare(`
    SELECT id FROM channel_connections WHERE id = ? AND hotel_id = ? AND provider = ?
  `).get(connectionId, getHotelId(req), selected);
  if (!owned) return res.status(404).json({ success: false, code: 'CONNECTION_NOT_FOUND' });
  try {
    return res.json({ success: true, ...(await disconnectMetaConnection(connectionId, getHotelId(req))) });
  } catch (error) {
    const code = error instanceof Error && /^[A-Z0-9_]{1,80}$/u.test(error.message)
      ? error.message
      : 'META_DISCONNECT_FAILED';
    return res.status(code === 'META_REMOTE_UNSUBSCRIBE_FAILED' ? 502 : 500)
      .json({ success: false, code });
  }
});

export const metaChannelsRouter = router;

export const metaWebhookRouter = Router();
metaWebhookRouter.get('/', (req, res) => {
  const mode = String(req.query['hub.mode'] || '');
  const token = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');
  const configured = String(process.env.META_WEBHOOK_VERIFY_TOKEN || '');
  if (mode !== 'subscribe' || !configured || token.length !== configured.length
      || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(configured))) {
    return res.status(403).send('Forbidden');
  }
  return res.type('text/plain').send(challenge);
});

metaWebhookRouter.post('/', (req: Request & { rawBody?: Buffer }, res) => {
  const rawBody = req.rawBody;
  const signature = String(req.headers['x-hub-signature-256'] || '');
  if (!rawBody || !verifyMetaWebhookSignature(rawBody, signature)) {
    return res.status(401).json({ success: false, code: 'INVALID_META_SIGNATURE' });
  }
  try {
    const result = persistMetaWebhook(rawBody, req.body);
    // Every customer message is durably projected before ACK. No automatic
    // reply is sent from this endpoint.
    return res.status(200).json({ success: true, ...result });
  } catch {
    // Meta will retry. Never acknowledge a signed message that was not stored.
    return res.status(503).json({ success: false, code: 'META_WEBHOOK_PERSIST_FAILED' });
  }
});

export default metaChannelsRouter;
