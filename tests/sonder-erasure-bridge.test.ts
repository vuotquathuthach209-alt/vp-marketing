import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-mkt-erasure-'));
const testSecret = 'privacy-erasure-test-secret-at-least-32-chars';
process.env.NODE_ENV = 'test';
process.env.VP_MARKETING_DATA_DIR = testDataDir;
process.env.MKT_API_SECRET = testSecret;
process.env.MKT_PRIVACY_SUBJECT_HASH_SECRET = 'erasure-local-privacy-hash-secret-32-bytes';
process.env.PMS_INBOUND_URL = 'https://pms.test.invalid';

let db: any;
let bridge: typeof import('../src/services/sonder-erasure-bridge');

before(async () => {
  db = (await import('../src/db')).db;
  bridge = await import('../src/services/sonder-erasure-bridge');
  db.exec(`
    CREATE TABLE IF NOT EXISTS data_deletion_requests (
      confirmation_code TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      local_completed_at INTEGER,
      downstream_status TEXT,
      downstream_completed_at INTEGER,
      completed_at INTEGER
    )
  `);
});

after(() => {
  db?.close();
  fs.rmSync(testDataDir, { recursive: true, force: true });
});

function input(reference: string) {
  return {
    sourceChannel: 'facebook' as const,
    sourceId: `subject-${reference}`,
    propertyIds: [11, 9],
    requestReference: reference,
    requestedAt: '2026-08-12T08:00:00.000Z',
  };
}

test('queue is idempotent, versioned and purpose-limited', () => {
  const first = bridge.queuePrivacyErasure(input('request_0001'));
  const retry = bridge.queuePrivacyErasure(input('request_0001'));
  assert.equal(first.deduplicated, false);
  assert.equal(retry.deduplicated, true);
  assert.equal(retry.id, first.id);

  const row = db.prepare(`
    SELECT schema_version, purpose, property_ids_json, payload_json
      FROM sonder_privacy_erasure_outbox WHERE id = ?
  `).get(first.id) as any;
  const payload = JSON.parse(row.payload_json);
  assert.equal(row.schema_version, 'privacy-erasure.v1');
  assert.equal(row.purpose, 'verified_data_subject_erasure');
  assert.deepEqual(JSON.parse(row.property_ids_json), [9, 11]);
  assert.deepEqual(payload.scope.property_ids, [9, 11]);
  assert.equal(payload.subject.source_id, 'subject-request_0001');
});

test('PMS completion ACK marks downstream complete and erases local raw identifier', async () => {
  const reference = 'request_0002';
  db.prepare(`
    INSERT INTO data_deletion_requests
      (confirmation_code, status, local_completed_at, downstream_status)
    VALUES (?, 'downstream_pending', ?, 'queued')
  `).run(reference, Date.now());
  const queued = bridge.queuePrivacyErasure(input(reference));
  let calls = 0;

  const result = await bridge.deliverPrivacyErasureOutbox({
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      calls++;
      assert.equal(String(url), 'https://pms.test.invalid/api/inbound/marketing-erasure-command');
      const body = String(init?.body || '');
      const headers = new Headers(init?.headers);
      const expected = crypto.createHmac('sha256', testSecret).update(body).digest('hex');
      assert.equal(headers.get('X-Mkt-Signature'), expected);
      assert.equal(headers.get('X-Idempotency-Key'), JSON.parse(body).envelope.idempotency_key);
      return new Response(JSON.stringify({ success: true, status: 'completed' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  assert.ok(calls >= 1);
  assert.ok(result.delivered >= 1);
  assert.deepEqual(
    db.prepare(`SELECT status, payload_json FROM sonder_privacy_erasure_outbox WHERE id = ?`).get(queued.id),
    { status: 'sent', payload_json: null },
  );
  const request = db.prepare(`
    SELECT status, downstream_status, completed_at, downstream_completed_at
      FROM data_deletion_requests WHERE confirmation_code = ?
  `).get(reference) as any;
  assert.equal(request.status, 'completed');
  assert.equal(request.downstream_status, 'completed');
  assert.ok(request.completed_at);
  assert.ok(request.downstream_completed_at);
});

test('network or false completion ACK remains retryable and never reports completed', async () => {
  const reference = 'request_0003';
  db.prepare(`
    INSERT INTO data_deletion_requests
      (confirmation_code, status, local_completed_at, downstream_status)
    VALUES (?, 'downstream_pending', ?, 'queued')
  `).run(reference, Date.now());
  const queued = bridge.queuePrivacyErasure(input(reference));

  const result = await bridge.deliverPrivacyErasureOutbox({
    fetchImpl: (async () => new Response(JSON.stringify({ success: true, status: 'pending' }), {
      status: 202,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch,
  });

  assert.ok(result.failed >= 1);
  const outbox = db.prepare(`
    SELECT status, payload_json, attempts FROM sonder_privacy_erasure_outbox WHERE id = ?
  `).get(queued.id) as any;
  assert.equal(outbox.status, 'failed');
  assert.ok(outbox.payload_json, 'retry needs the raw id until PMS confirms completion');
  assert.equal(outbox.attempts, 1);
  const request = db.prepare(`
    SELECT status, downstream_status, completed_at
      FROM data_deletion_requests WHERE confirmation_code = ?
  `).get(reference) as any;
  assert.equal(request.status, 'downstream_pending');
  assert.equal(request.downstream_status, 'retrying');
  assert.equal(request.completed_at, null);
});
