import { Response, Router } from 'express';
import { AuthRequest, authMiddleware, getHotelId, superadminOnly } from '../middleware/auth';
import { db } from '../db';
import {
  OFFICIAL_CHANNEL_PROVIDERS,
  getAllProviderReadiness,
  getChannelInventory,
  getChannelStatus,
  getProviderReadiness,
  isOfficialChannelProvider,
} from '../services/channel-connections';

const router = Router();
router.use(authMiddleware);

function requestedTenantId(req: AuthRequest, res: Response): number | null {
  const rawQuery = req.query.hotel_id;
  const rawBody = req.body && typeof req.body === 'object' ? req.body.hotel_id : undefined;
  const queryValue = Array.isArray(rawQuery) ? rawQuery[0] : rawQuery;
  if (queryValue !== undefined && rawBody !== undefined && String(queryValue) !== String(rawBody)) {
    res.status(400).json({ success: false, code: 'TENANT_CONTEXT_CONFLICT' });
    return null;
  }

  const requested = queryValue ?? rawBody;
  const ownHotelId = getHotelId(req);
  const hotelId = requested === undefined || requested === '' ? ownHotelId : Number(requested);
  if (!Number.isSafeInteger(hotelId) || hotelId <= 0) {
    res.status(400).json({ success: false, code: 'INVALID_TENANT' });
    return null;
  }
  if (req.user?.role !== 'superadmin' && hotelId !== ownHotelId) {
    res.status(403).json({ success: false, code: 'TENANT_ACCESS_DENIED' });
    return null;
  }

  const hotel = db.prepare(`SELECT id FROM mkt_hotels WHERE id = ? LIMIT 1`).get(hotelId);
  if (!hotel) {
    res.status(404).json({ success: false, code: 'TENANT_NOT_FOUND' });
    return null;
  }
  return hotelId;
}

function providerFromParam(req: AuthRequest, res: Response) {
  const provider = String(req.params.provider || '').trim().toLowerCase();
  if (!isOfficialChannelProvider(provider)) {
    res.status(400).json({
      success: false,
      code: 'UNSUPPORTED_PROVIDER',
      allowed_providers: OFFICIAL_CHANNEL_PROVIDERS,
    });
    return null;
  }
  return provider;
}

/** Tenant-safe connection inventory. Owners cannot select another hotel. */
router.get('/connections', (req: AuthRequest, res) => {
  const hotelId = requestedTenantId(req, res);
  if (hotelId === null) return;
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ success: true, hotel_id: hotelId, items: getChannelInventory(hotelId) });
});

/** Status and external-account inventory for one allowlisted provider. */
router.get('/connections/:provider/status', (req: AuthRequest, res) => {
  const provider = providerFromParam(req, res);
  if (!provider) return;
  const hotelId = requestedTenantId(req, res);
  if (hotelId === null) return;
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ success: true, hotel_id: hotelId, item: getChannelStatus(hotelId, provider) });
});

/**
 * Global credential/configuration readiness is operational information and is
 * therefore visible only to superadmin. Values are never returned, only a
 * boolean and neutral names for missing configuration classes.
 */
router.get('/providers/readiness', superadminOnly, (_req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ success: true, items: getAllProviderReadiness() });
});

function channelManagerOnly(req: AuthRequest, res: Response, next: () => void) {
  if (req.user?.role !== 'owner' && req.user?.role !== 'superadmin') {
    return res.status(403).json({ success: false, code: 'CHANNEL_MANAGEMENT_FORBIDDEN' });
  }
  next();
}

/**
 * Reserved entrypoint for a future official provider OAuth flow. It never
 * fabricates a connection, never accepts caller-supplied credentials, and
 * creates no database row until an authenticated provider callback exists.
 */
router.post('/connections/:provider/connect-init', channelManagerOnly, (req: AuthRequest, res) => {
  const provider = providerFromParam(req, res);
  if (!provider) return;
  const hotelId = requestedTenantId(req, res);
  if (hotelId === null) return;

  const readiness = getProviderReadiness(provider);
  if (!readiness.configured) {
    return res.status(501).json({
      success: false,
      provider,
      hotel_id: hotelId,
      status: 'not_configured',
      code: 'PROVIDER_NOT_CONFIGURED',
    });
  }

  return res.status(501).json({
    success: false,
    provider,
    hotel_id: hotelId,
    status: 'not_connected',
    code: 'OFFICIAL_OAUTH_FLOW_NOT_IMPLEMENTED',
  });
});

export default router;
