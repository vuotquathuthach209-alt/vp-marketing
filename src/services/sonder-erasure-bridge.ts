import crypto from 'crypto';
import { db } from '../db';
import type { LeadChannel } from './sonder-sales-bridge';
import { subjectKeyHash } from './sonder-sales-bridge';

const CHANNELS = ['facebook', 'zalo', 'tiktok', 'instagram', 'email', 'web', 'other'] as const;
const CLAIM_TIMEOUT_MS = 5 * 60_000;
const SCHEMA_VERSION = 'privacy-erasure.v1';
const PURPOSE = 'verified_data_subject_erasure';

export interface QueuePrivacyErasureInput {
  sourceChannel: LeadChannel;
  sourceId: string;
  /** Canonical PMS property ids. An empty or guessed scope is never allowed. */
  propertyIds: number[];
  /** Non-PII local confirmation code used to update the public status record. */
  requestReference: string;
  requestedAt?: string;
}

interface ErasureOutboxRow {
  id: number;
  idempotency_key: string;
  request_reference: string;
  payload_json: string;
  attempts: number;
}

db.exec(`
CREATE TABLE IF NOT EXISTS sonder_bridge_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sonder_privacy_erasure_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  idempotency_key TEXT NOT NULL UNIQUE,
  schema_version TEXT NOT NULL CHECK(schema_version = 'privacy-erasure.v1'),
  purpose TEXT NOT NULL CHECK(purpose = 'verified_data_subject_erasure'),
  request_reference TEXT NOT NULL,
  source_channel TEXT NOT NULL,
  subject_key_hash TEXT NOT NULL,
  property_ids_json TEXT NOT NULL,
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
CREATE INDEX IF NOT EXISTS idx_privacy_erasure_due
  ON sonder_privacy_erasure_outbox(status, next_attempt_at, id);
CREATE INDEX IF NOT EXISTS idx_privacy_erasure_subject
  ON sonder_privacy_erasure_outbox(subject_key_hash, source_channel);
CREATE INDEX IF NOT EXISTS idx_privacy_erasure_request
  ON sonder_privacy_erasure_outbox(request_reference);
`);
db.prepare(`
  INSERT OR IGNORE INTO sonder_bridge_schema_migrations (version, applied_at)
  VALUES (?, ?)
`).run(SCHEMA_VERSION, Date.now());

function cleanText(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function normalizePropertyIds(values: number[]): number[] {
  if (!Array.isArray(values)) throw new Error('propertyIds must be an array');
  const normalized = [...new Set(values.map(Number))]
    .filter((value) => Number.isSafeInteger(value) && value > 0)
    .sort((a, b) => a - b);
  if (normalized.length === 0) throw new Error('at least one canonical property id is required');
  if (normalized.length > 100) throw new Error('property scope is too large');
  if (normalized.length !== values.length) {
    const suppliedUnique = new Set(values.map(Number));
    if (normalized.length !== suppliedUnique.size || values.some((value) => !Number.isSafeInteger(Number(value)) || Number(value) <= 0)) {
      throw new Error('propertyIds contains an invalid property id');
    }
  }
  return normalized;
}

function normalizeRequestedAt(value?: string): string {
  const parsed = value ? new Date(value) : new Date();
  if (!Number.isFinite(parsed.getTime())) throw new Error('requestedAt must be an ISO datetime');
  return parsed.toISOString();
}

function makeErasureIdempotencyKey(input: {
  sourceChannel: string;
  sourceId: string;
  propertyIds: number[];
  requestReference: string;
}): string {
  const stable = [
    SCHEMA_VERSION,
    input.requestReference,
    input.sourceChannel,
    input.sourceId,
    input.propertyIds.join(','),
  ].join('\u0000');
  return `privacy_erasure_${crypto.createHash('sha256').update(stable).digest('hex').slice(0, 48)}`;
}

export function queuePrivacyErasure(input: QueuePrivacyErasureInput): {
  id: number;
  idempotencyKey: string;
  deduplicated: boolean;
  status: string;
} {
  if (!CHANNELS.includes(input.sourceChannel as typeof CHANNELS[number])) {
    throw new Error('sourceChannel is not supported');
  }
  const sourceId = cleanText(input.sourceId, 255);
  if (!sourceId) throw new Error('sourceId is required');
  const requestReference = cleanText(input.requestReference, 128);
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(requestReference)) {
    throw new Error('requestReference is invalid');
  }
  const propertyIds = normalizePropertyIds(input.propertyIds);
  const requestedAt = normalizeRequestedAt(input.requestedAt);
  const idempotencyKey = makeErasureIdempotencyKey({
    sourceChannel: input.sourceChannel,
    sourceId,
    propertyIds,
    requestReference,
  });
  const body = {
    schema_version: SCHEMA_VERSION,
    purpose: PURPOSE,
    envelope: {
      source: 'bot-mkt',
      type: 'privacy.erasure.requested',
      idempotency_key: idempotencyKey,
      emitted_at: requestedAt,
      contract_version: 'v1',
    },
    subject: {
      source_channel: input.sourceChannel,
      source_id: sourceId,
    },
    scope: { property_ids: propertyIds },
    requested_at: requestedAt,
  };
  const now = Date.now();
  const result = db.prepare(`
    INSERT OR IGNORE INTO sonder_privacy_erasure_outbox
      (idempotency_key, schema_version, purpose, request_reference, source_channel,
       subject_key_hash, property_ids_json, payload_json, status, attempts,
       next_attempt_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?)
  `).run(
    idempotencyKey,
    SCHEMA_VERSION,
    PURPOSE,
    requestReference,
    input.sourceChannel,
    subjectKeyHash(input.sourceChannel, sourceId),
    JSON.stringify(propertyIds),
    JSON.stringify(body),
    now,
    now,
    now,
  );
  const row = db.prepare(`
    SELECT id, status FROM sonder_privacy_erasure_outbox WHERE idempotency_key = ?
  `).get(idempotencyKey) as { id: number; status: string };
  return {
    id: row.id,
    idempotencyKey,
    deduplicated: result.changes === 0,
    status: row.status,
  };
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
  return { url: `${base}/api/inbound/marketing-erasure-command`, secret };
}

export function isPrivacyErasureBridgeConfigured(): boolean {
  return pmsConfig() !== null;
}

function retryDelayMs(attempt: number): number {
  const exponent = Math.min(8, Math.max(0, attempt - 1));
  return Math.min(60 * 60_000, 15_000 * (2 ** exponent));
}

function safeError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error || 'delivery failed');
  return text.replace(/[\r\n\t]+/g, ' ').slice(0, 300);
}

function deletionRequestHasColumns(): boolean {
  const table = db.prepare(`
    SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'data_deletion_requests'
  `).get();
  if (!table) return false;
  const names = new Set((db.prepare(`PRAGMA table_info(data_deletion_requests)`).all() as Array<{ name: string }>)
    .map((column) => column.name));
  return ['local_completed_at', 'downstream_status', 'downstream_completed_at'].every((name) => names.has(name));
}

function updateDeletionRequest(reference: string, outcome: 'completed' | 'retrying', now: number): void {
  if (!deletionRequestHasColumns()) return;
  if (outcome === 'completed') {
    db.prepare(`
      UPDATE data_deletion_requests
         SET status = 'completed', downstream_status = 'completed',
             downstream_completed_at = ?, completed_at = ?
       WHERE confirmation_code = ? AND local_completed_at IS NOT NULL
    `).run(now, now, reference);
    return;
  }
  db.prepare(`
    UPDATE data_deletion_requests
       SET downstream_status = 'retrying'
     WHERE confirmation_code = ? AND status = 'downstream_pending'
  `).run(reference);
}

export async function deliverPrivacyErasureOutbox(
  options: { limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ configured: boolean; delivered: number; failed: number; skipped: number }> {
  const now = Date.now();
  db.prepare(`
    UPDATE sonder_privacy_erasure_outbox
       SET status = 'queued', next_attempt_at = ?, updated_at = ?
     WHERE status = 'processing' AND updated_at < ?
  `).run(now, now, now - CLAIM_TIMEOUT_MS);

  const config = pmsConfig();
  if (!config) return { configured: false, delivered: 0, failed: 0, skipped: 0 };

  const limit = Math.min(100, Math.max(1, options.limit || 25));
  const rows = db.prepare(`
    SELECT id, idempotency_key, request_reference, payload_json, attempts
      FROM sonder_privacy_erasure_outbox
     WHERE status IN ('queued','failed')
       AND payload_json IS NOT NULL
       AND next_attempt_at <= ?
     ORDER BY next_attempt_at ASC, id ASC
     LIMIT ?
  `).all(now, limit) as ErasureOutboxRow[];

  const fetchImpl = options.fetchImpl || fetch;
  let delivered = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of rows) {
    const claimed = db.prepare(`
      UPDATE sonder_privacy_erasure_outbox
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
      const result = await response.json().catch(() => null) as { success?: boolean; status?: string } | null;
      if (!response.ok || result?.success !== true || result?.status !== 'completed') {
        throw new Error(`PMS rejected erasure command with HTTP ${response.status}`);
      }

      const sentAt = Date.now();
      db.transaction(() => {
        db.prepare(`
          UPDATE sonder_privacy_erasure_outbox
             SET status = 'sent', payload_json = NULL, last_http_status = ?,
                 last_error = NULL, sent_at = ?, updated_at = ?
           WHERE id = ? AND status = 'processing'
        `).run(httpStatus, sentAt, sentAt, row.id);
        updateDeletionRequest(row.request_reference, 'completed', sentAt);
      })();
      delivered++;
    } catch (error) {
      const failedAt = Date.now();
      db.transaction(() => {
        db.prepare(`
          UPDATE sonder_privacy_erasure_outbox
             SET status = 'failed', next_attempt_at = ?, last_http_status = ?,
                 last_error = ?, updated_at = ?
           WHERE id = ? AND status = 'processing'
        `).run(failedAt + retryDelayMs(attempt), httpStatus, safeError(error), failedAt, row.id);
        updateDeletionRequest(row.request_reference, 'retrying', failedAt);
      })();
      failed++;
    }
  }

  return { configured: true, delivered, failed, skipped };
}

export function getPrivacyErasureOutboxStats() {
  const rows = db.prepare(`
    SELECT status, COUNT(*) AS count
      FROM sonder_privacy_erasure_outbox
     GROUP BY status
  `).all() as Array<{ status: string; count: number }>;
  return {
    configured: !!(process.env.MKT_API_SECRET && process.env.PMS_INBOUND_URL),
    counts: Object.fromEntries(rows.map((row) => [row.status, row.count])),
  };
}
