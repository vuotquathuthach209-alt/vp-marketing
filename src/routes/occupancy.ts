import { Router } from 'express';
import { AuthRequest, authMiddleware, getHotelId, superadminOnly } from '../middleware/auth';
import {
  CaptureLeadInput,
  deliverSalesOutbox,
  getSalesOutboxStats,
  isSalesBridgeConfigured,
  queueLeadCapture,
} from '../services/sonder-sales-bridge';
import { db } from '../db';

const router = Router();
router.use(authMiddleware);

/**
 * Channel-neutral pilot ingestion. The authenticated tenant always owns the
 * lead; a caller-provided hotel id is deliberately ignored.
 */
router.post('/leads', (req: AuthRequest, res) => {
  try {
    const body = req.body || {};
    if (!isSalesBridgeConfigured()) {
      return res.status(503).json({
        success: false,
        code: 'SALES_BRIDGE_NOT_CONFIGURED',
        error: 'Kênh chuyển lead sang PMS chưa được cấu hình',
      });
    }
    const tenantId = getHotelId(req);
    const mapping = db.prepare(
      `SELECT ota_hotel_id FROM mkt_hotels WHERE id = ? AND status = 'active' LIMIT 1`,
    ).get(tenantId) as { ota_hotel_id?: number | string | null } | undefined;
    const propertyId = Number(mapping?.ota_hotel_id);
    if (!Number.isSafeInteger(propertyId) || propertyId <= 0) {
      return res.status(409).json({
        success: false,
        code: 'PROPERTY_MAPPING_REQUIRED',
        error: 'Tenant chưa được liên kết với property PMS hợp lệ',
      });
    }
    const input: CaptureLeadInput = {
      tenantId,
      hotelId: propertyId,
      sourceChannel: body.source_channel,
      sourceId: body.source_id,
      sourceEventId: body.source_event_id,
      guestName: body.guest_name,
      guestPhone: body.guest_phone,
      guestEmail: body.guest_email,
      intent: body.intent,
      messageExcerpt: body.message_excerpt,
      conversationUrl: body.conversation_url,
      capturedAt: body.captured_at,
    };
    const queued = queueLeadCapture(input);
    res.status(202).json({
      success: true,
      queued: true,
      outbox_id: queued.id,
      idempotency_key: queued.idempotencyKey,
      deduplicated: queued.deduplicated,
    });
  } catch (error: any) {
    res.status(400).json({ success: false, error: error?.message || 'Invalid lead' });
  }
});

router.get('/outbox/status', (req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.json(getSalesOutboxStats(getHotelId(req)));
});

router.post('/outbox/deliver', superadminOnly, async (_req, res) => {
  try {
    res.json(await deliverSalesOutbox());
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Delivery failed' });
  }
});

export default router;
