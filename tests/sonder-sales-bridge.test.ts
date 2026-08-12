import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-mkt-sales-'));
const testSecret = 'sales-bridge-test-secret-at-least-32-characters';
process.env.NODE_ENV = 'test';
process.env.VP_MARKETING_DATA_DIR = testDataDir;
process.env.MKT_API_SECRET = testSecret;
process.env.MKT_PRIVACY_SUBJECT_HASH_SECRET = 'sales-local-privacy-hash-secret-32-bytes';
process.env.PMS_INBOUND_URL = 'https://pms.test.invalid';

let db: any;
let bridge: typeof import('../src/services/sonder-sales-bridge');

before(async () => {
  bridge = await import('../src/services/sonder-sales-bridge');
  db = (await import('../src/db')).db;
});

after(() => {
  db?.close();
  fs.rmSync(testDataDir, { recursive: true, force: true });
});

function lead(sourceEventId: string) {
  return {
    tenantId: 17,
    hotelId: 17,
    sourceChannel: 'facebook' as const,
    sourceId: 'page-user-123',
    sourceEventId,
    guestName: 'Nguyen Van A',
    guestPhone: '0900000000',
    intent: 'booking_intent' as const,
    messageExcerpt: 'Can phong 2 dem',
    conversationUrl: 'https://business.facebook.com/latest/inbox/all',
    capturedAt: '2026-08-12T01:02:03.000Z',
  };
}

test('lead retries reuse a stable idempotency key and create one outbox row', () => {
  const first = bridge.queueLeadCapture(lead('message-001'));
  const retry = bridge.queueLeadCapture(lead('message-001'));

  assert.equal(first.deduplicated, false);
  assert.equal(retry.deduplicated, true);
  assert.equal(retry.id, first.id);
  assert.equal(retry.idempotencyKey, first.idempotencyKey);
  assert.equal(
    (db.prepare('SELECT COUNT(*) AS count FROM sonder_sales_outbox').get() as any).count,
    1,
  );
});

test('delivery signs the exact body, sends once and erases delivered PII', async () => {
  let calls = 0;
  const result = await bridge.deliverSalesOutbox({
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      calls++;
      assert.equal(String(url), 'https://pms.test.invalid/api/inbound/marketing-event');
      const body = String(init?.body || '');
      const headers = new Headers(init?.headers);
      const expected = crypto.createHmac('sha256', testSecret).update(body).digest('hex');
      assert.equal(headers.get('X-Mkt-Signature'), expected);
      assert.equal(headers.get('X-Idempotency-Key'), JSON.parse(body).envelope.idempotency_key);
      assert.equal(JSON.parse(body).payload.hotel_id, 17);
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  assert.equal(calls, 1);
  assert.deepEqual(result, { configured: true, delivered: 1, failed: 0, skipped: 0 });
  const row = db.prepare(
    `SELECT status, attempts, payload_json, last_error FROM sonder_sales_outbox WHERE idempotency_key = ?`,
  ).get(bridge.makeLeadIdempotencyKey(lead('message-001'))) as any;
  assert.equal(row.status, 'sent');
  assert.equal(row.attempts, 1);
  assert.equal(row.payload_json, null);
  assert.equal(row.last_error, null);
});

test('failed delivery retains the stable event for a later retry', async () => {
  const queued = bridge.queueLeadCapture(lead('message-002'));
  const result = await bridge.deliverSalesOutbox({
    fetchImpl: (async () => new Response(JSON.stringify({ success: false }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch,
  });

  assert.deepEqual(result, { configured: true, delivered: 0, failed: 1, skipped: 0 });
  const row = db.prepare(
    `SELECT status, attempts, payload_json, next_attempt_at, last_http_status
       FROM sonder_sales_outbox WHERE id = ?`,
  ).get(queued.id) as any;
  assert.equal(row.status, 'failed');
  assert.equal(row.attempts, 1);
  assert.ok(row.payload_json.includes('message-002') === false, 'provider event id is envelope-only metadata');
  assert.ok(row.next_attempt_at > Date.now());
  assert.equal(row.last_http_status, 503);
});

test('expired or exhausted delivery payloads do not retain guest PII indefinitely', async () => {
  const expired = bridge.queueLeadCapture(lead('message-expired'));
  db.prepare(`UPDATE sonder_sales_outbox SET created_at = ? WHERE id = ?`)
    .run(Date.now() - 31 * 24 * 60 * 60_000, expired.id);
  assert.equal(bridge.scrubExpiredSalesOutbox(), 1);
  assert.deepEqual(
    db.prepare(`SELECT status, payload_json FROM sonder_sales_outbox WHERE id = ?`).get(expired.id),
    { status: 'failed', payload_json: null },
  );

  const exhausted = bridge.queueLeadCapture(lead('message-exhausted'));
  db.prepare(`UPDATE sonder_sales_outbox SET attempts = 11 WHERE id = ?`).run(exhausted.id);
  const result = await bridge.deliverSalesOutbox({
    fetchImpl: (async () => new Response(JSON.stringify({ success: false }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch,
  });
  assert.equal(result.failed, 1);
  assert.deepEqual(
    db.prepare(`SELECT status, attempts, payload_json FROM sonder_sales_outbox WHERE id = ?`).get(exhausted.id),
    { status: 'failed', attempts: 12, payload_json: null },
  );
});

test('verified subject deletion cancels queued PII and prevents requeue', () => {
  const input = { ...lead('message-forgotten'), sourceId: `forgotten-${crypto.randomUUID()}` };
  const queued = bridge.queueLeadCapture(input);
  assert.equal(bridge.forgetSalesSubject('facebook', input.sourceId), 1);
  assert.deepEqual(
    db.prepare(`SELECT status, payload_json FROM sonder_sales_outbox WHERE id = ?`).get(queued.id),
    { status: 'failed', payload_json: null },
  );
  assert.throws(() => bridge.queueLeadCapture({ ...input, sourceEventId: 'message-after-delete' }), /tombstone/);
});
