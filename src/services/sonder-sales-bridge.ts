import crypto from 'crypto';
import { db } from '../db';

const LEAD_CHANNELS = ['facebook', 'zalo', 'tiktok', 'instagram', 'email', 'web', 'other'] as const;
const LEAD_INTENTS = ['inquiry', 'booking_intent', 'complaint', 'review', 'subscribe', 'other'] as const;
const MAX_ATTEMPTS = 12;
const CLAIM_TIMEOUT_MS = 5 * 60_000;
const DEFAULT_PII_RETENTION_DAYS = 30;

export type LeadChannel = typeof LEAD_CHANNELS[number];
export type LeadIntent = typeof LEAD_INTENTS[number];

export interface CaptureLeadInput {
  /** Local Marketing tenant id used only for isolation and operations. */
  tenantId: number;
  /** Canonical PMS/OTA property id, not the local Marketing tenant id. */
  hotelId: number;
  sourceChannel: LeadChannel;
  sourceId: string;
  /** Stable provider event/message id. Retries must reuse this value. */
  sourceEventId: string;
  guestName?: string;
  guestPhone?: string;
  guestEmail?: string;
  intent?: LeadIntent;
  messageExcerpt?: string;
  conversationUrl?: string;
  capturedAt?: string;
}

interface OutboxRow {
  id: number;
  idempotency_key: string;
  payload_json: string;
  attempts: number;
}

function localPrivacyHashSecret(): string {
  const secret = String(process.env.MKT_PRIVACY_SUBJECT_HASH_SECRET || '');
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('MKT_PRIVACY_SUBJECT_HASH_SECRET must contain at least 32 bytes');
  }
  return secret;
}

export function subjectKeyHash(sourceChannel: string, sourceId: string): string {
  return crypto.createHmac('sha256', localPrivacyHashSecret())
    .update(`v1\u0000${sourceChannel}\u0000${sourceId}`)
    .digest('hex');
}

function legacySubjectKeyHash(sourceChannel: string, sourceId: string): string {
  return crypto.createHash('sha256').update(`${sourceChannel}\u0000${sourceId}`).digest('hex');
}

/**
 * Return only canonical PMS property ids previously attached to this subject.
 * This is intentionally sourced from the durable outbox instead of guessing a
 * tenant/property mapping during a privacy operation.
 */
export function findSalesSubjectPropertyIds(sourceChannel: LeadChannel, sourceId: string): number[] {
  const normalizedSourceId = cleanText(sourceId, 255);
  if (!normalizedSourceId) return [];
  const rows = db.prepare(`
    SELECT DISTINCT hotel_id
      FROM sonder_sales_outbox
     WHERE subject_key_hash IN (?, ?) AND source_channel = ? AND hotel_id > 0
     ORDER BY hotel_id
  `).all(
    subjectKeyHash(sourceChannel, normalizedSourceId),
    legacySubjectKeyHash(sourceChannel, normalizedSourceId),
    sourceChannel,
  ) as Array<{ hotel_id: number }>;
  return rows
    .map((row) => Number(row.hotel_id))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
}

db.exec(`
CREATE TABLE IF NOT EXISTS sonder_sales_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  idempotency_key TEXT NOT NULL UNIQUE,
  event_kind TEXT NOT NULL,
  hotel_id INTEGER NOT NULL,
  tenant_id INTEGER,
  source_channel TEXT NOT NULL,
  payload_json TEXT,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK(status IN ('queued','processing','failed','sent')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  last_http_status INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sales_outbox_due
  ON sonder_sales_outbox(status, next_attempt_at, id);
CREATE INDEX IF NOT EXISTS idx_sales_outbox_hotel
  ON sonder_sales_outbox(hotel_id, created_at DESC);
CREATE TABLE IF NOT EXISTS sonder_sales_subject_tombstones (
  subject_key_hash TEXT PRIMARY KEY,
  source_channel TEXT NOT NULL,
  deleted_at INTEGER NOT NULL
);
`);

const outboxColumns = db.prepare(`PRAGMA table_info(sonder_sales_outbox)`).all() as Array<{ name: string }>;
if (!outboxColumns.some((column) => column.name === 'subject_key_hash')) {
  db.exec(`ALTER TABLE sonder_sales_outbox ADD COLUMN subject_key_hash TEXT`);
}
if (!outboxColumns.some((column) => column.name === 'tenant_id')) {
  db.exec(`ALTER TABLE sonder_sales_outbox ADD COLUMN tenant_id INTEGER`);
}
db.exec(`CREATE INDEX IF NOT EXISTS idx_sales_outbox_subject ON sonder_sales_outbox(subject_key_hash)`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_sales_outbox_tenant ON sonder_sales_outbox(tenant_id, created_at DESC)`);

function cleanText(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function assertPositiveInt(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${field} must be a positive integer`);
}

function normalizeDateTime(value?: string): string {
  if (!value) return new Date().toISOString();
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new Error('capturedAt must be an ISO datetime');
  return parsed.toISOString();
}

function normalizeConversationUrl(value?: string): string | undefined {
  const raw = cleanText(value, 2_000);
  if (!raw) return undefined;
  const parsed = new URL(raw);
  if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('conversationUrl must use http or https');
  return parsed.toString();
}

export function makeLeadIdempotencyKey(input: Pick<CaptureLeadInput, 'hotelId' | 'sourceChannel' | 'sourceId' | 'sourceEventId'>): string {
  const stableSource = [input.hotelId, input.sourceChannel, input.sourceId, input.sourceEventId].join('\u0000');
  return `mkt_lead_${crypto.createHash('sha256').update(stableSource).digest('hex').slice(0, 48)}`;
}

function buildLeadEnvelope(input: CaptureLeadInput, idempotencyKey: string) {
  assertPositiveInt(input.hotelId, 'hotelId');
  if (!LEAD_CHANNELS.includes(input.sourceChannel)) throw new Error('sourceChannel is not supported');
  const intent = input.intent || 'inquiry';
  if (!LEAD_INTENTS.includes(intent)) throw new Error('intent is not supported');

  const sourceId = cleanText(input.sourceId, 255);
  const sourceEventId = cleanText(input.sourceEventId, 255);
  if (!sourceId) throw new Error('sourceId is required');
  if (!sourceEventId) throw new Error('sourceEventId is required');
  const emittedAt = normalizeDateTime(input.capturedAt);

  return {
    envelope: {
      source: 'bot-mkt',
      type: 'lead.captured',
      idempotency_key: idempotencyKey,
      emitted_at: emittedAt,
      contract_version: 'v1',
    },
    kind: 'lead.captured',
    payload: {
      source_channel: input.sourceChannel,
      source_id: sourceId,
      guest_name: cleanText(input.guestName, 255),
      guest_phone: cleanText(input.guestPhone, 32),
      guest_email: cleanText(input.guestEmail, 255),
      intent,
      hotel_id: input.hotelId,
      message_excerpt: cleanText(input.messageExcerpt, 500),
      conversation_url: normalizeConversationUrl(input.conversationUrl),
      captured_at: emittedAt,
    },
  };
}

export function queueLeadCapture(input: CaptureLeadInput): {
  id: number;
  idempotencyKey: string;
  deduplicated: boolean;
} {
  assertPositiveInt(input.tenantId, 'tenantId');
  const idempotencyKey = makeLeadIdempotencyKey(input);
  const envelope = buildLeadEnvelope(input, idempotencyKey);
  const subjectHash = subjectKeyHash(input.sourceChannel, cleanText(input.sourceId, 255));
  const deleted = db.prepare(
    `SELECT 1 FROM sonder_sales_subject_tombstones WHERE subject_key_hash IN (?, ?)`,
  ).get(subjectHash, legacySubjectKeyHash(input.sourceChannel, cleanText(input.sourceId, 255)));
  if (deleted) throw new Error('lead subject has an active deletion tombstone');
  const now = Date.now();
  const result = db.prepare(`
    INSERT OR IGNORE INTO sonder_sales_outbox
      (idempotency_key, event_kind, hotel_id, tenant_id, source_channel, payload_json,
       subject_key_hash, status, attempts, next_attempt_at, created_at, updated_at)
    VALUES (?, 'lead.captured', ?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?)
  `).run(
    idempotencyKey,
    input.hotelId,
    input.tenantId,
    input.sourceChannel,
    JSON.stringify(envelope),
    subjectHash,
    now,
    now,
    now,
  );
  const row = db.prepare('SELECT id FROM sonder_sales_outbox WHERE idempotency_key = ?')
    .get(idempotencyKey) as { id: number };
  return { id: row.id, idempotencyKey, deduplicated: result.changes === 0 };
}

/**
 * Cancel undelivered events for a deleted social subject and prevent requeue.
 * The tombstone stores only a one-way hash, never the raw platform identifier.
 */
export function forgetSalesSubject(sourceChannel: LeadChannel, sourceId: string): number {
  const normalizedSourceId = cleanText(sourceId, 255);
  if (!normalizedSourceId) throw new Error('sourceId is required for deletion');
  const hash = subjectKeyHash(sourceChannel, normalizedSourceId);
  const legacyHash = legacySubjectKeyHash(sourceChannel, normalizedSourceId);
  const now = Date.now();
  return db.transaction(() => {
    db.prepare(`
      INSERT INTO sonder_sales_subject_tombstones (subject_key_hash, source_channel, deleted_at)
      VALUES (?, ?, ?)
      ON CONFLICT(subject_key_hash) DO UPDATE SET deleted_at = excluded.deleted_at
    `).run(hash, sourceChannel, now);
    const result = db.prepare(`
      UPDATE sonder_sales_outbox
         SET status = 'failed', payload_json = NULL,
             last_error = 'Cancelled by verified data-deletion request', updated_at = ?
       WHERE subject_key_hash IN (?, ?) AND status != 'sent'
    `).run(now, hash, legacyHash);
    return result.changes;
  })();
}

function pmsConfig(): { url: string; secret: string } | null {
  const secret = process.env.MKT_API_SECRET?.trim() || '';
  const base = (process.env.PMS_INBOUND_URL || '').trim().replace(/\/$/, '');
  if (!secret || !base) return null;
  const parsed = new URL(base);
  if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('PMS_INBOUND_URL must use http or https');
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
    throw new Error('PMS_INBOUND_URL must use https in production');
  }
  return { url: `${base}/api/inbound/marketing-event`, secret };
}

export function isSalesBridgeConfigured(): boolean {
  return pmsConfig() !== null;
}

function retryDelayMs(attempt: number): number {
  return Math.min(60 * 60_000, 15_000 * (2 ** Math.max(0, attempt - 1)));
}

function piiRetentionMs(): number {
  const requested = Number(process.env.SALES_OUTBOX_PII_RETENTION_DAYS || DEFAULT_PII_RETENTION_DAYS);
  const days = Number.isFinite(requested) ? Math.min(90, Math.max(1, requested)) : DEFAULT_PII_RETENTION_DAYS;
  return days * 24 * 60 * 60_000;
}

function safeError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error || 'delivery failed');
  return text.replace(/[\r\n\t]+/g, ' ').slice(0, 500);
}

/** Remove undelivered contact data after the declared retention window. */
export function scrubExpiredSalesOutbox(now: number = Date.now()): number {
  const result = db.prepare(`
    UPDATE sonder_sales_outbox
       SET status = 'failed', payload_json = NULL,
           last_error = 'Undelivered payload expired by retention policy', updated_at = ?
     WHERE status IN ('queued','failed')
       AND payload_json IS NOT NULL
       AND created_at < ?
  `).run(now, now - piiRetentionMs());
  return result.changes;
}

export async function deliverSalesOutbox(
  options: { limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ configured: boolean; delivered: number; failed: number; skipped: number }> {
  const now = Date.now();
  db.prepare(`
    UPDATE sonder_sales_outbox
       SET status = 'queued', next_attempt_at = ?, updated_at = ?
     WHERE status = 'processing' AND updated_at < ?
  `).run(now, now, now - CLAIM_TIMEOUT_MS);
  scrubExpiredSalesOutbox(now);

  const config = pmsConfig();
  if (!config) return { configured: false, delivered: 0, failed: 0, skipped: 0 };

  const limit = Math.min(100, Math.max(1, options.limit || 25));
  const rows = db.prepare(`
    SELECT id, idempotency_key, payload_json, attempts
      FROM sonder_sales_outbox
     WHERE status IN ('queued','failed')
       AND payload_json IS NOT NULL
       AND attempts < ?
       AND next_attempt_at <= ?
     ORDER BY next_attempt_at ASC, id ASC
     LIMIT ?
  `).all(MAX_ATTEMPTS, now, limit) as OutboxRow[];

  const fetchImpl = options.fetchImpl || fetch;
  let delivered = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of rows) {
    const claimed = db.prepare(`
      UPDATE sonder_sales_outbox
         SET status = 'processing', attempts = attempts + 1, updated_at = ?
       WHERE id = ? AND status IN ('queued','failed')
    `).run(Date.now(), row.id);
    if (claimed.changes === 0) {
      skipped++;
      continue;
    }

    const attempt = row.attempts + 1;
    let httpStatus: number | null = null;
    try {
      const signature = crypto.createHmac('sha256', config.secret).update(row.payload_json).digest('hex');
      const response = await fetchImpl(config.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Mkt-Signature': signature,
          'X-Sonder-Source': 'bot-mkt',
          'X-Idempotency-Key': row.idempotency_key,
        },
        body: row.payload_json,
        signal: AbortSignal.timeout(10_000),
      });
      httpStatus = response.status;
      const result = await response.json().catch(() => null) as { success?: boolean } | null;
      if (!response.ok || result?.success !== true) throw new Error(`PMS rejected event with HTTP ${response.status}`);

      const sentAt = Date.now();
      db.prepare(`
        UPDATE sonder_sales_outbox
           SET status = 'sent', payload_json = NULL, last_http_status = ?,
               last_error = NULL, sent_at = ?, updated_at = ?
         WHERE id = ? AND status = 'processing'
      `).run(httpStatus, sentAt, sentAt, row.id);
      delivered++;
    } catch (error) {
      const failedAt = Date.now();
      const exhausted = attempt >= MAX_ATTEMPTS ? 1 : 0;
      db.prepare(`
        UPDATE sonder_sales_outbox
           SET status = 'failed', payload_json = CASE WHEN ? = 1 THEN NULL ELSE payload_json END,
               next_attempt_at = ?, last_http_status = ?,
               last_error = ?, updated_at = ?
         WHERE id = ? AND status = 'processing'
      `).run(exhausted, failedAt + retryDelayMs(attempt), httpStatus, safeError(error), failedAt, row.id);
      failed++;
    }
  }

  return { configured: true, delivered, failed, skipped };
}

export function getSalesOutboxStats(hotelId?: number) {
  const where = hotelId ? 'WHERE tenant_id = ?' : '';
  const params = hotelId ? [hotelId] : [];
  const rows = db.prepare(`
    SELECT status, COUNT(*) AS count
      FROM sonder_sales_outbox ${where}
     GROUP BY status
  `).all(...params) as Array<{ status: string; count: number }>;
  const evidence = db.prepare(`
    SELECT
      MAX(CASE WHEN status = 'sent' THEN sent_at END) AS last_success_at,
      MAX(CASE WHEN status = 'failed' THEN updated_at END) AS last_failure_at
    FROM sonder_sales_outbox ${where}
  `).get(...params) as { last_success_at?: number | null; last_failure_at?: number | null };
  return {
    configured: !!(process.env.MKT_API_SECRET && process.env.PMS_INBOUND_URL),
    counts: Object.fromEntries(rows.map((row) => [row.status, row.count])),
    last_success_at: evidence?.last_success_at ?? null,
    last_failure_at: evidence?.last_failure_at ?? null,
  };
}
