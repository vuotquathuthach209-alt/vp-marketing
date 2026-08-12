import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';

const TEST_JWT_SECRET = 'p0-test-jwt-secret-at-least-32-characters';
const TEST_META_SECRET = 'p0-test-meta-secret-at-least-32-characters';

process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.FB_APP_SECRET = TEST_META_SECRET;
process.env.META_APP_SECRET = TEST_META_SECRET;
process.env.MKT_API_SECRET = 'p0-marketing-test-secret-at-least-32-characters';
process.env.MARKETING_AUTH_SECRET = 'p0-hotel-auth-test-secret-independent-32-chars';
process.env.MKT_PRIVACY_SUBJECT_HASH_SECRET = 'p0-local-privacy-hash-secret-at-least-32-chars';
process.env.PMS_INBOUND_URL = 'https://pms.test.invalid';
const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-mkt-p0-'));
process.env.VP_MARKETING_DATA_DIR = testDataDir;
process.env.V5_FOOTAGE_DIR = path.join(testDataDir, 'media');

let baseUrl = '';
let server: ReturnType<express.Express['listen']>;
let db: any;
let previousFbSecret: { value: string; hotel_id?: number } | undefined;

before(async () => {
  const dbModule = await import('../src/db');
  db = dbModule.db;

  previousFbSecret = db.prepare(
    `SELECT value, hotel_id FROM settings WHERE key = 'fb_app_secret' LIMIT 1`,
  ).get() as { value: string; hotel_id?: number } | undefined;
  db.prepare(
    `INSERT INTO settings (key, value, hotel_id, updated_at) VALUES ('fb_app_secret', ?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(TEST_META_SECRET, Date.now());
  db.prepare(`UPDATE mkt_hotels SET status = 'active', ota_hotel_id = COALESCE(ota_hotel_id, 1001) WHERE id = 1`).run();

  const [
    auth, settings, ota, ocr, footage, v5t, dataDeletion, occupancy,
    analytics, knowledge, retention, autoPost, care, copyright, publishLog, seo,
    media, onboarding, monitoring, ai, domainData,
  ] = await Promise.all([
    import('../src/routes/auth'),
    import('../src/routes/settings'),
    import('../src/routes/ota'),
    import('../src/routes/ocr'),
    import('../src/routes/v5-footage'),
    import('../src/routes/v5t-admin'),
    import('../src/routes/data-deletion'),
    import('../src/routes/occupancy'),
    import('../src/routes/analytics'),
    import('../src/routes/knowledge'),
    import('../src/routes/retention'),
    import('../src/routes/product-auto-post'),
    import('../src/routes/care'),
    import('../src/routes/copyright'),
    import('../src/routes/publish-log'),
    import('../src/routes/seo'),
    import('../src/routes/media'),
    import('../src/routes/onboarding'),
    import('../src/routes/monitoring'),
    import('../src/routes/ai'),
    import('../src/routes/domain-data'),
  ]);

  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use('/auth', auth.default);
  app.use('/settings', settings.default);
  app.use('/ota', ota.default);
  app.use('/ocr', ocr.default);
  app.use('/footage', footage.default);
  app.use('/v5t', v5t.default);
  app.use('/data-deletion', dataDeletion.default);
  app.use('/occupancy', occupancy.default);
  app.use('/legacy/analytics', analytics.default);
  app.use('/legacy/knowledge', knowledge.default);
  app.use('/legacy/retention', retention.default);
  app.use('/legacy/auto-post', autoPost.default);
  app.use('/legacy/care', care.default);
  app.use('/legacy/copyright', copyright.default);
  app.use('/legacy/publish-log', publishLog.default);
  app.use('/legacy/seo', seo.default);
  app.use('/media', media.default);
  app.use('/onboarding', onboarding.default);
  app.use('/monitoring', monitoring.default);
  app.use('/ai', ai.default);
  app.use('/domain', domainData.default);

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }

  if (db) {
    if (previousFbSecret) {
      db.prepare(
        `UPDATE settings SET value = ?, hotel_id = ?, updated_at = ? WHERE key = 'fb_app_secret'`,
      ).run(previousFbSecret.value, previousFbSecret.hotel_id ?? 1, Date.now());
    } else {
      db.prepare(`DELETE FROM settings WHERE key = 'fb_app_secret'`).run();
    }
    db.close();
  }
  fs.rmSync(testDataDir, { recursive: true, force: true });
});

function bearer(role: 'owner' | 'superadmin', hotelId = 1): string {
  if (role === 'superadmin') {
    return `Bearer ${jwt.sign({ admin: true }, TEST_JWT_SECRET, { expiresIn: '5m' })}`;
  }
  const hotel = db.prepare(`SELECT ota_hotel_id FROM mkt_hotels WHERE id = ?`).get(hotelId) as any;
  const otaHotelId = Number(hotel?.ota_hotel_id);
  const email = `p0-owner-${hotelId}@example.invalid`;
  const otaOwnerId = 50_000 + hotelId;
  const now = Date.now();
  db.prepare(`
    INSERT INTO mkt_users
      (email, hotel_id, ota_owner_id, role, display_name, status, created_at, updated_at)
    VALUES (?, ?, ?, 'owner', 'P0 owner', 'active', ?, ?)
    ON CONFLICT(email, hotel_id) DO UPDATE SET
      ota_owner_id = excluded.ota_owner_id, role = 'owner', status = 'active', updated_at = excluded.updated_at
  `).run(email, hotelId, otaOwnerId, now, now);
  const user = db.prepare(`SELECT id FROM mkt_users WHERE email = ? AND hotel_id = ?`).get(email, hotelId) as any;
  const token = jwt.sign(
    { admin: false, hotelId, userId: user.id, role, email, otaHotelId, otaOwnerId },
    TEST_JWT_SECRET,
    { expiresIn: '5m' },
  );
  return `Bearer ${token}`;
}

function authCookie(authorization: string): string {
  return `auth=${authorization.replace(/^Bearer\s+/i, '')}`;
}

test('self-signup is denied before the legacy provisioning handler runs', async () => {
  const beforeCount = (db.prepare(`SELECT COUNT(*) AS n FROM mkt_hotels`).get() as any).n;
  const response = await fetch(`${baseUrl}/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'blocked-signup@example.invalid',
      password: 'password-is-never-used',
      hotel_name: 'Blocked tenant',
    }),
  });
  const body = await response.json() as any;

  assert.equal(response.status, 403);
  assert.equal(body.code, 'SELF_SIGNUP_DISABLED');
  assert.equal((db.prepare(`SELECT COUNT(*) AS n FROM mkt_hotels`).get() as any).n, beforeCount);
});

test('legacy self-signin is denied and a tenant token cannot default to hotel 1', async () => {
  const signin = await fetch(`${baseUrl}/auth/signin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'legacy@example.invalid', password: 'not-used' }),
  });
  assert.equal(signin.status, 403);

  const invalidTenantToken = jwt.sign(
    { admin: false, role: 'owner', userId: 99 },
    TEST_JWT_SECRET,
    { expiresIn: '5m' },
  );
  const settings = await fetch(`${baseUrl}/settings/`, {
    headers: { Authorization: `Bearer ${invalidTenantToken}` },
  });
  assert.equal(settings.status, 401);
});

test('live tenant auth invalidates a disabled user in middleware and /auth/me', async () => {
  const now = Date.now();
  db.prepare(`
    INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
    VALUES (34, 304, 'Auth tenant 34', 'auth-34', 'free', 'active', ?, ?)
  `).run(now, now);
  const authorization = bearer('owner', 34);
  try {
    const valid = await fetch(`${baseUrl}/media/room-images`, {
      headers: { Authorization: authorization },
    });
    assert.equal(valid.status, 200);

    const currentMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: authCookie(authorization) },
    });
    assert.equal((await currentMe.json() as any).authenticated, true);

    db.prepare(`UPDATE mkt_users SET status = 'disabled', updated_at = ? WHERE hotel_id = 34`)
      .run(Date.now());

    const staleApi = await fetch(`${baseUrl}/media/room-images`, {
      headers: { Authorization: authorization },
    });
    assert.equal(staleApi.status, 401);

    const staleMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: authCookie(authorization) },
    });
    assert.deepEqual(await staleMe.json(), { authenticated: false });
  } finally {
    db.prepare(`DELETE FROM mkt_users WHERE hotel_id = 34`).run();
    db.prepare(`DELETE FROM mkt_hotels WHERE id = 34`).run();
  }
});

test('live tenant auth invalidates a token after OTA property remapping', async () => {
  const now = Date.now();
  db.prepare(`
    INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
    VALUES (35, 305, 'Auth tenant 35', 'auth-35', 'free', 'active', ?, ?)
  `).run(now, now);
  const authorization = bearer('owner', 35);
  try {
    db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = 306, updated_at = ? WHERE id = 35`)
      .run(Date.now());

    const staleApi = await fetch(`${baseUrl}/media/room-images`, {
      headers: { Authorization: authorization },
    });
    assert.equal(staleApi.status, 401);

    const staleMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: authCookie(authorization) },
    });
    assert.deepEqual(await staleMe.json(), { authenticated: false });
  } finally {
    db.prepare(`DELETE FROM mkt_users WHERE hotel_id = 35`).run();
    db.prepare(`DELETE FROM mkt_hotels WHERE id = 35`).run();
  }
});

test('OTA login policy rejects stale local status, role, owner, or property associations', async () => {
  const { selectAuthorizedMktUser } = await import('../src/routes/auth');
  const otaUser = {
    ota_owner_id: 700,
    full_name: 'Owner',
    email: 'owner@example.invalid',
    hotel_ids: [701],
    hotels: [{ id: 701, name: 'Mapped hotel', status: 'active' as const }],
  };
  const valid = {
    id: 1,
    email: otaUser.email,
    hotel_id: 17,
    ota_owner_id: 700,
    role: 'owner',
    status: 'active',
    hotel_name: 'Mapped hotel',
    plan: 'free',
    hotel_status: 'active',
    ota_hotel_id: 701,
  };
  assert.equal(selectAuthorizedMktUser([valid], otaUser)?.id, 1);
  assert.equal(selectAuthorizedMktUser([valid], otaUser, 701)?.id, 1);
  assert.equal(selectAuthorizedMktUser([valid], otaUser, 702), null);
  assert.equal(selectAuthorizedMktUser([{ ...valid, status: 'disabled' }], otaUser), null);
  assert.equal(selectAuthorizedMktUser([{ ...valid, role: 'superadmin' }], otaUser), null);
  assert.equal(selectAuthorizedMktUser([{ ...valid, ota_owner_id: 999 }], otaUser), null);
  assert.equal(selectAuthorizedMktUser([{ ...valid, ota_hotel_id: 702 }], otaUser), null);
  assert.equal(selectAuthorizedMktUser([{ ...valid, hotel_status: 'suspended' }], otaUser), null);
});

test('hotel auto-provisioning is atomic and idempotent for one property', async () => {
  const { provisionAuthorizedMktUser } = await import('../src/routes/auth');
  const id = 36;
  const otaHotelId = 736;
  const email = `atomic-${crypto.randomUUID()}@example.invalid`;
  const now = Date.now();
  db.prepare(`
    INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
    VALUES (?, ?, 'Atomic Hotel', ?, 'free', 'active', ?, ?)
  `).run(id, otaHotelId, `atomic-${crypto.randomUUID()}`, now, now);
  const authority = {
    ota_owner_id: 736,
    full_name: 'Atomic Owner',
    email,
    hotel_ids: [otaHotelId],
    hotels: [{ id: otaHotelId, name: 'Atomic Hotel', status: 'active' as const }],
  };
  const linked = { id, ota_hotel_id: otaHotelId, name: 'Atomic Hotel', plan: 'free' };
  try {
    const first = provisionAuthorizedMktUser(authority, linked);
    const second = provisionAuthorizedMktUser(authority, linked);
    assert.equal(first.id, second.id);
    const count = db.prepare(`SELECT COUNT(*) AS total FROM mkt_users WHERE email = ? AND hotel_id = ?`)
      .get(email, id) as { total: number };
    assert.equal(count.total, 1);
  } finally {
    db.prepare(`DELETE FROM mkt_users WHERE hotel_id = ?`).run(id);
    db.prepare(`DELETE FROM mkt_hotels WHERE id = ?`).run(id);
  }
});

test('legacy superadmin remains valid for /auth/me without a tenant user row', async () => {
  const token = jwt.sign({ admin: true }, TEST_JWT_SECRET, { expiresIn: '5m' });
  const response = await fetch(`${baseUrl}/auth/me`, {
    headers: { Cookie: `auth=${token}` },
  });
  const body = await response.json() as any;
  assert.equal(body.authenticated, true);
  assert.equal(body.role, 'superadmin');
});

test('sensitive operational routers reject an owner and accept a superadmin', async () => {
  const paths = [
    '/settings/',
    '/ota/config',
    '/ocr/bank-config',
    '/footage/',
    '/v5t/posts',
  ];

  for (const path of paths) {
    const ownerResponse = await fetch(baseUrl + path, {
      headers: { Authorization: bearer('owner') },
    });
    assert.equal(ownerResponse.status, 403, `${path} must reject owner`);

    const adminResponse = await fetch(baseUrl + path, {
      headers: { Authorization: bearer('superadmin') },
    });
    assert.equal(adminResponse.status, 200, `${path} must accept superadmin`);
  }
});

test('frozen global modules are restricted to superadmin during Phase 0', async () => {
  const paths = [
    '/legacy/analytics/overview',
    '/legacy/knowledge/stats',
    '/legacy/retention/stats',
    '/legacy/auto-post/plan',
    '/legacy/care/overview',
    '/legacy/copyright/overview',
    '/legacy/publish-log/stats',
    '/legacy/seo/overview',
    '/onboarding/status',
    '/monitoring/weekly-report',
  ];

  for (const path of paths) {
    const response = await fetch(baseUrl + path, {
      headers: { Authorization: bearer('owner') },
    });
    assert.equal(response.status, 403, `${path} must reject tenant owner`);
  }
});

test('tenant owners cannot seed, create, or mutate global pricing data', async () => {
  const ownerHeaders = {
    Authorization: bearer('owner'),
    'Content-Type': 'application/json',
  };
  const deniedRequests = [
    fetch(`${baseUrl}/domain/seed`, { method: 'POST', headers: ownerHeaders }),
    fetch(`${baseUrl}/domain/policies`, {
      method: 'POST', headers: ownerHeaders,
      body: JSON.stringify({ global: true, policy_type: 'test', rule_name: 'blocked-global' }),
    }),
    fetch(`${baseUrl}/domain/pricing-rules`, {
      method: 'POST', headers: ownerHeaders,
      body: JSON.stringify({ global: true, rule_type: 'test', rule_name: 'blocked-global', modifier_type: 'fixed', modifier_value: 1 }),
    }),
    fetch(`${baseUrl}/domain/promotions`, {
      method: 'POST', headers: ownerHeaders,
      body: JSON.stringify({ global: true, code: 'BLOCKED', name: 'Blocked global', discount_type: 'fixed', discount_value: 1 }),
    }),
  ];
  for (const response of await Promise.all(deniedRequests)) assert.equal(response.status, 403);

  const now = Date.now();
  const inserted = db.prepare(`
    INSERT INTO hotel_policy_rules
      (hotel_id, policy_type, rule_name, conditions_json, effect_json, description, priority, active, created_at, updated_at)
    VALUES (0, 'test', ?, '{}', '{}', 'unchanged', 0, 1, ?, ?)
  `).run(`global-${crypto.randomUUID()}`, now, now);
  try {
    const update = await fetch(`${baseUrl}/domain/policies/${inserted.lastInsertRowid}`, {
      method: 'PUT', headers: ownerHeaders,
      body: JSON.stringify({ description: 'tenant takeover' }),
    });
    assert.equal(update.status, 404);
    assert.equal(
      (db.prepare(`SELECT description FROM hotel_policy_rules WHERE id = ?`).get(inserted.lastInsertRowid) as any).description,
      'unchanged',
    );
  } finally {
    db.prepare(`DELETE FROM hotel_policy_rules WHERE id = ?`).run(inserted.lastInsertRowid);
  }
});

test('room media is tenant scoped and rejects disguised active content', async () => {
  const now = Date.now();
  for (const [id, otaId] of [[31, 301], [32, 302]]) {
    db.prepare(`
      INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'free', 'active', ?, ?)
      ON CONFLICT(id) DO UPDATE SET status = 'active', updated_at = excluded.updated_at
    `).run(id, otaId, `Media tenant ${id}`, `media-${id}`, now, now);
  }
  const image = db.prepare(`
    INSERT INTO room_images (hotel_id, room_type_name, image_url, caption, display_order, active, created_at)
    VALUES (31, 'Deluxe', 'https://example.invalid/deluxe.jpg', '', 0, 1, ?)
  `).run(now);
  try {
    const owner31 = await fetch(`${baseUrl}/media/room-images`, {
      headers: { Authorization: bearer('owner', 31) },
    });
    const owner32 = await fetch(`${baseUrl}/media/room-images`, {
      headers: { Authorization: bearer('owner', 32) },
    });
    assert.equal((await owner31.json() as any[]).length, 1);
    assert.equal((await owner32.json() as any[]).length, 0);

    const crossDelete = await fetch(`${baseUrl}/media/room-images/${image.lastInsertRowid}`, {
      method: 'DELETE',
      headers: { Authorization: bearer('owner', 32) },
    });
    assert.equal(crossDelete.status, 200);
    assert.equal(
      (db.prepare(`SELECT COUNT(*) AS n FROM room_images WHERE id = ?`).get(image.lastInsertRowid) as any).n,
      1,
    );

    const form = new FormData();
    form.append('file', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'attack.html');
    const upload = await fetch(`${baseUrl}/media/upload`, {
      method: 'POST',
      headers: { Authorization: bearer('owner', 31) },
      body: form,
    });
    assert.equal(upload.status, 400);
  } finally {
    db.prepare(`DELETE FROM room_images WHERE id = ?`).run(image.lastInsertRowid);
    db.prepare(`DELETE FROM mkt_users WHERE hotel_id IN (31, 32)`).run();
    db.prepare(`DELETE FROM mkt_hotels WHERE id IN (31, 32)`).run();
  }
});

test('tenant status is rechecked on every authenticated request', async () => {
  const now = Date.now();
  db.prepare(`
    INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
    VALUES (33, 303, 'Suspended tenant', 'suspended-tenant', 'free', 'suspended', ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = 'suspended', updated_at = excluded.updated_at
  `).run(now, now);
  try {
    const response = await fetch(`${baseUrl}/media/room-images`, {
      headers: { Authorization: bearer('owner', 33) },
    });
    assert.equal(response.status, 401);
  } finally {
    db.prepare(`DELETE FROM mkt_users WHERE hotel_id = 33`).run();
    db.prepare(`DELETE FROM mkt_hotels WHERE id = 33`).run();
  }
});

test('tenant AI image and video generation remain disabled in Phase 0', async () => {
  for (const path of ['/ai/image', '/ai/video']) {
    const response = await fetch(baseUrl + path, {
      method: 'POST',
      headers: { Authorization: bearer('owner'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'must never run' }),
    });
    assert.equal(response.status, 403);
  }
});

test('lead ingestion derives tenant ownership from JWT and manual delivery is admin-only', async () => {
  const sourceEventId = `tenant-event-${crypto.randomUUID()}`;
  const originalTenant = db.prepare(
    `SELECT ota_hotel_id, status FROM mkt_hotels WHERE id = 17`,
  ).get() as any;
  db.prepare(`
    INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
    VALUES (17, 204, 'Mapped test tenant', 'mapped-test', 'free', 'active', ?, ?)
    ON CONFLICT(id) DO UPDATE SET ota_hotel_id = 204, status = 'active', updated_at = excluded.updated_at
  `).run(Date.now(), Date.now());
  db.prepare(`
    INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
    VALUES (18, 205, 'Other tenant', 'other-test', 'free', 'active', ?, ?)
    ON CONFLICT(id) DO UPDATE SET ota_hotel_id = 205, status = 'active', updated_at = excluded.updated_at
  `).run(Date.now(), Date.now());
  const queued = await fetch(`${baseUrl}/occupancy/leads`, {
    method: 'POST',
    headers: {
      Authorization: bearer('owner', 17),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      hotel_id: 999,
      source_channel: 'facebook',
      source_id: 'page-user-test',
      source_event_id: sourceEventId,
      guest_name: 'Tenant-bound guest',
    }),
  });
  const body = await queued.json() as any;
  assert.equal(queued.status, 202);

  const row = db.prepare(
    `SELECT hotel_id, tenant_id, payload_json FROM sonder_sales_outbox WHERE id = ?`,
  ).get(body.outbox_id) as any;
  assert.equal(row.hotel_id, 204);
  assert.equal(row.tenant_id, 17);
  assert.equal(JSON.parse(row.payload_json).payload.hotel_id, 204);

  const otherTenant = await fetch(`${baseUrl}/occupancy/outbox/status`, {
    headers: { Authorization: bearer('owner', 18) },
  });
  const otherStats = await otherTenant.json() as any;
  assert.equal(otherStats.counts.queued || 0, 0);

  const ownerDelivery = await fetch(`${baseUrl}/occupancy/outbox/deliver`, {
    method: 'POST',
    headers: { Authorization: bearer('owner', 17) },
  });
  assert.equal(ownerDelivery.status, 403);

  db.prepare(`DELETE FROM sonder_sales_outbox WHERE id = ?`).run(body.outbox_id);
  if (originalTenant) {
    db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = ?, status = ? WHERE id = 17`)
      .run(originalTenant.ota_hotel_id, originalTenant.status);
  } else {
    db.prepare(`DELETE FROM mkt_users WHERE hotel_id = 17`).run();
    db.prepare(`DELETE FROM mkt_hotels WHERE id = 17`).run();
  }
  db.prepare(`DELETE FROM mkt_users WHERE hotel_id = 18`).run();
  db.prepare(`DELETE FROM mkt_hotels WHERE id = 18`).run();
});

test('lead ingestion fails closed for inactive or unmapped tenants', async () => {
  const now = Date.now();
  db.prepare(`
    INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
    VALUES (19, NULL, 'Unmapped tenant', 'unmapped-test', 'free', 'active', ?, ?)
    ON CONFLICT(id) DO UPDATE SET ota_hotel_id = NULL, status = 'active', updated_at = excluded.updated_at
  `).run(now, now);
  try {
    const response = await fetch(`${baseUrl}/occupancy/leads`, {
      method: 'POST',
      headers: { Authorization: bearer('owner', 19), 'Content-Type': 'application/json' },
      body: JSON.stringify({ source_channel: 'web', source_id: 'x', source_event_id: 'y' }),
    });
    assert.equal(response.status, 401);
  } finally {
    db.prepare(`DELETE FROM mkt_users WHERE hotel_id = 19`).run();
    db.prepare(`DELETE FROM mkt_hotels WHERE id = 19`).run();
  }
});

test('manual deletion queues verification and does not delete supplied user data', async () => {
  const senderId = `p0-manual-${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO customer_contacts (sender_id, phone, page_id, hotel_id, created_at)
     VALUES (?, '0900000000', 0, 1, ?)`,
  ).run(senderId, Date.now());

  try {
    const response = await fetch(`${baseUrl}/data-deletion/manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fb_user_id: senderId }),
    });
    const body = await response.json() as any;

    assert.equal(response.status, 202);
    assert.equal(body.status, 'pending');
    assert.equal(
      (db.prepare(`SELECT COUNT(*) AS n FROM customer_contacts WHERE sender_id = ?`).get(senderId) as any).n,
      1,
    );
    const queued = db.prepare(
      `SELECT status, completed_at FROM data_deletion_requests WHERE confirmation_code = ?`,
    ).get(body.confirmation_code) as any;
    assert.equal(queued.status, 'pending');
    assert.equal(queued.completed_at, null);

    db.prepare(`DELETE FROM data_deletion_requests WHERE confirmation_code = ?`).run(body.confirmation_code);
  } finally {
    db.prepare(`DELETE FROM customer_contacts WHERE sender_id = ?`).run(senderId);
  }
});

test('only superadmin can verify and execute a manual deletion request', async () => {
  const senderId = `p0-manual-verified-${crypto.randomUUID()}`;
  const originalMapping = db.prepare(`SELECT ota_hotel_id FROM mkt_hotels WHERE id = 1`).get() as any;
  db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = NULL WHERE id = 1`).run();
  db.prepare(
    `INSERT INTO customer_contacts (sender_id, phone, page_id, hotel_id, created_at)
     VALUES (?, '0900000000', 0, 1, ?)`,
  ).run(senderId, Date.now());
  let confirmationCode = '';

  try {
    const submitted = await fetch(`${baseUrl}/data-deletion/manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fb_user_id: senderId }),
    });
    confirmationCode = ((await submitted.json()) as any).confirmation_code;

    const publicVerify = await fetch(`${baseUrl}/data-deletion/admin/requests/${confirmationCode}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verified_psid: senderId, verification_reference: 'meta-case-0001' }),
    });
    assert.equal(publicVerify.status, 401);

    const ownerVerify = await fetch(`${baseUrl}/data-deletion/admin/requests/${confirmationCode}/verify`, {
      method: 'POST',
      headers: { Authorization: bearer('owner'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ verified_psid: senderId, verification_reference: 'meta-case-0001' }),
    });
    assert.equal(ownerVerify.status, 401, 'a token for an unmapped tenant must fail closed');

    const listed = await fetch(`${baseUrl}/data-deletion/admin/requests`, {
      headers: { Authorization: bearer('superadmin') },
    });
    const listBody = await listed.json() as any;
    assert.equal(listed.status, 200);
    assert.ok(listBody.requests.some((row: any) => row.confirmation_code === confirmationCode));
    assert.equal(JSON.stringify(listBody).includes(senderId), false, 'admin list must not expose raw subject ids');

    const verified = await fetch(`${baseUrl}/data-deletion/admin/requests/${confirmationCode}/verify`, {
      method: 'POST',
      headers: { Authorization: bearer('superadmin'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ verified_psid: senderId, verification_reference: 'meta-case-0001' }),
    });
    assert.equal(verified.status, 200);

    const executed = await fetch(`${baseUrl}/data-deletion/admin/requests/${confirmationCode}/execute`, {
      method: 'POST',
      headers: { Authorization: bearer('superadmin') },
    });
    assert.equal(executed.status, 202);
    assert.equal(
      (db.prepare(`SELECT COUNT(*) AS n FROM customer_contacts WHERE sender_id = ?`).get(senderId) as any).n,
      0,
    );
    const audit = db.prepare(`
      SELECT status, reviewed_at, review_reference, fb_user_id
        FROM data_deletion_requests WHERE confirmation_code = ?
    `).get(confirmationCode) as any;
    assert.equal(audit.status, 'completed');
    assert.ok(audit.reviewed_at);
    assert.equal(audit.review_reference, 'meta-case-0001');
    assert.match(audit.fb_user_id, /^hash:[a-f0-9]{64}$/);
  } finally {
    db.prepare(`DELETE FROM customer_contacts WHERE sender_id = ?`).run(senderId);
    if (confirmationCode) {
      db.prepare(`DELETE FROM data_deletion_requests WHERE confirmation_code = ?`).run(confirmationCode);
    }
    db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = ? WHERE id = 1`).run(originalMapping?.ota_hotel_id ?? null);
  }
});

test('signed Meta callback remains automatic', async () => {
  const senderId = `p0-meta-${crypto.randomUUID()}`;
  const originalMapping = db.prepare(`SELECT ota_hotel_id FROM mkt_hotels WHERE id = 1`).get() as any;
  db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = NULL WHERE id = 1`).run();
  db.prepare(
    `INSERT INTO customer_contacts (sender_id, phone, page_id, hotel_id, created_at)
     VALUES (?, '0900000000', 0, 1, ?)`,
  ).run(senderId, Date.now());

  const payload = Buffer.from(JSON.stringify({
    algorithm: 'HMAC-SHA256',
    issued_at: Math.floor(Date.now() / 1000),
    user_id: senderId,
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', TEST_META_SECRET)
    .update(payload)
    .digest('base64url');

  let confirmationCode = '';
  try {
    const response = await fetch(`${baseUrl}/data-deletion/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ signed_request: `${signature}.${payload}` }),
    });
    const body = await response.json() as any;
    confirmationCode = body.confirmation_code;

    assert.equal(response.status, 200);
    assert.ok(confirmationCode);
    assert.equal(
      (db.prepare(`SELECT COUNT(*) AS n FROM customer_contacts WHERE sender_id = ?`).get(senderId) as any).n,
      0,
    );
    assert.equal(
      (db.prepare(`SELECT status FROM data_deletion_requests WHERE confirmation_code = ?`).get(confirmationCode) as any).status,
      'completed',
    );
  } finally {
    db.prepare(`DELETE FROM customer_contacts WHERE sender_id = ?`).run(senderId);
    if (confirmationCode) {
      db.prepare(`DELETE FROM data_deletion_requests WHERE confirmation_code = ?`).run(confirmationCode);
    }
    db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = ? WHERE id = 1`)
      .run(originalMapping?.ota_hotel_id ?? null);
  }
});

test('signed Meta callback rejects wrong algorithms and stale requests', async () => {
  for (const payloadBody of [
    { algorithm: 'HMAC-SHA1', issued_at: Math.floor(Date.now() / 1000), user_id: 'meta-invalid-algorithm' },
    { algorithm: 'HMAC-SHA256', issued_at: Math.floor(Date.now() / 1000) - 86_401, user_id: 'meta-stale-request' },
  ]) {
    const payload = Buffer.from(JSON.stringify(payloadBody)).toString('base64url');
    const signature = crypto.createHmac('sha256', TEST_META_SECRET).update(payload).digest('base64url');
    const response = await fetch(`${baseUrl}/data-deletion/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ signed_request: `${signature}.${payload}` }),
    });
    assert.equal(response.status, 400);
  }
});

test('signed Meta callback replay returns the original confirmation without repeating erasure', async () => {
  const senderId = `p0-meta-replay-${crypto.randomUUID()}`;
  const originalMapping = db.prepare(`SELECT ota_hotel_id FROM mkt_hotels WHERE id = 1`).get() as any;
  db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = NULL WHERE id = 1`).run();
  db.prepare(
    `INSERT INTO customer_contacts (sender_id, phone, page_id, hotel_id, created_at)
     VALUES (?, '0900000000', 0, 1, ?)`,
  ).run(senderId, Date.now());

  const payload = Buffer.from(JSON.stringify({
    algorithm: 'HMAC-SHA256',
    issued_at: Math.floor(Date.now() / 1000),
    user_id: senderId,
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', TEST_META_SECRET).update(payload).digest('base64url');
  const signedRequest = `${signature}.${payload}`;
  const digest = crypto.createHash('sha256').update(signedRequest).digest('hex');
  let confirmationCode = '';

  try {
    const submit = () => fetch(`${baseUrl}/data-deletion/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ signed_request: signedRequest }),
    });
    const first = await submit();
    const firstBody = await first.json() as any;
    confirmationCode = firstBody.confirmation_code;
    const second = await submit();
    const secondBody = await second.json() as any;

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(secondBody.confirmation_code, confirmationCode);
    assert.equal(secondBody.url, firstBody.url);
    assert.equal(
      (db.prepare(`SELECT COUNT(*) AS n FROM data_deletion_requests WHERE signed_request_digest = ?`).get(digest) as any).n,
      1,
    );
  } finally {
    db.prepare(`DELETE FROM customer_contacts WHERE sender_id = ?`).run(senderId);
    if (confirmationCode) db.prepare(`DELETE FROM data_deletion_requests WHERE confirmation_code = ?`).run(confirmationCode);
    db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = ? WHERE id = 1`).run(originalMapping?.ota_hotel_id ?? null);
  }
});

test('verified Meta deletion purges every present direct subject identifier table', async () => {
  const senderId = `p0-meta-inventory-${crypto.randomUUID()}`;
  const dataDeletion = await import('../src/routes/data-deletion');
  const insertedTables: string[] = [];
  const skippedDueToConstraints: string[] = [];

  for (const entry of dataDeletion.VERIFIED_SUBJECT_DIRECT_IDENTIFIERS) {
    const tableExists = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(entry.table);
    if (!tableExists) continue;
    const columns = db.prepare(`PRAGMA table_info(${entry.table})`).all() as Array<{
      name: string;
      type: string;
      notnull: number;
      dflt_value: string | null;
      pk: number;
    }>;
    const identifier = entry.columns.find((column) => columns.some((item) => item.name === column));
    if (!identifier) continue;

    const values: Record<string, any> = { [identifier]: senderId };
    let canInsert = true;
    for (const column of columns) {
      if (column.name === identifier || column.pk === 1 || !column.notnull || column.dflt_value !== null) continue;
      const type = String(column.type || '').toUpperCase();
      if (type.includes('INT') || type.includes('REAL') || type.includes('NUM')) values[column.name] = 1;
      else if (type.includes('BLOB')) values[column.name] = Buffer.from('x');
      else values[column.name] = `sentinel-${crypto.randomUUID()}`;
    }
    try {
      const names = Object.keys(values);
      db.prepare(`INSERT INTO ${entry.table} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`)
        .run(...names.map((name) => values[name]));
      insertedTables.push(entry.table);
    } catch {
      canInsert = false;
    }
    if (!canInsert) skippedDueToConstraints.push(entry.table);
  }
  assert.ok(insertedTables.length >= 15, 'inventory sentinel must cover the broad legacy direct-ID surface');
  assert.ok(skippedDueToConstraints.length <= 10, 'too many direct-ID tables could not be seeded');

  const signedPayload = Buffer.from(JSON.stringify({
    algorithm: 'HMAC-SHA256',
    issued_at: Math.floor(Date.now() / 1000),
    user_id: senderId,
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', TEST_META_SECRET)
    .update(signedPayload)
    .digest('base64url');
  let confirmationCode = '';

  try {
    const response = await fetch(`${baseUrl}/data-deletion/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ signed_request: `${signature}.${signedPayload}` }),
    });
    confirmationCode = ((await response.json()) as any).confirmation_code;
    assert.equal(response.status, 200);
    const remaining = dataDeletion.countVerifiedSubjectDirectIdentifierRows(senderId);
    for (const [table, count] of Object.entries(remaining)) {
      assert.equal(count, 0, `${table} retained a verified subject identifier`);
    }
  } finally {
    if (confirmationCode) db.prepare(`DELETE FROM data_deletion_requests WHERE confirmation_code = ?`).run(confirmationCode);
    const subjectHash = crypto.createHash('sha256').update(`facebook\u0000${senderId}`).digest('hex');
    db.prepare(`DELETE FROM sonder_sales_subject_tombstones WHERE subject_key_hash = ?`).run(subjectHash);
  }
});

test('mapped Meta deletion stays pending until PMS confirms completion', async () => {
  const senderId = `p0-meta-mapped-${crypto.randomUUID()}`;
  const originalMapping = db.prepare(`SELECT ota_hotel_id FROM mkt_hotels WHERE id = 1`).get() as any;
  db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = 909 WHERE id = 1`).run();
  db.prepare(
    `INSERT INTO customer_contacts (sender_id, phone, page_id, hotel_id, created_at)
     VALUES (?, '0900000000', 0, 1, ?)`,
  ).run(senderId, Date.now());
  const signedPayload = Buffer.from(JSON.stringify({
    algorithm: 'HMAC-SHA256',
    issued_at: Math.floor(Date.now() / 1000),
    user_id: senderId,
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', TEST_META_SECRET)
    .update(signedPayload)
    .digest('base64url');
  let confirmationCode = '';
  let outboxId: number | null = null;

  try {
    const callback = await fetch(`${baseUrl}/data-deletion/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ signed_request: `${signature}.${signedPayload}` }),
    });
    confirmationCode = ((await callback.json()) as any).confirmation_code;
    const pending = db.prepare(`
      SELECT status, local_completed_at, downstream_status, downstream_outbox_id, completed_at
        FROM data_deletion_requests WHERE confirmation_code = ?
    `).get(confirmationCode) as any;
    assert.equal(pending.status, 'downstream_pending');
    assert.ok(pending.local_completed_at);
    assert.equal(pending.downstream_status, 'queued');
    assert.equal(pending.completed_at, null);
    outboxId = pending.downstream_outbox_id;

    const { deliverPrivacyErasureOutbox } = await import('../src/services/sonder-erasure-bridge');
    const delivery = await deliverPrivacyErasureOutbox({
      fetchImpl: (async () => new Response(JSON.stringify({ success: true, status: 'completed' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
    });
    assert.ok(delivery.delivered >= 1);
    const completed = db.prepare(`
      SELECT status, downstream_status, downstream_completed_at, completed_at
        FROM data_deletion_requests WHERE confirmation_code = ?
    `).get(confirmationCode) as any;
    assert.equal(completed.status, 'completed');
    assert.equal(completed.downstream_status, 'completed');
    assert.ok(completed.downstream_completed_at);
    assert.ok(completed.completed_at);
    assert.equal(
      (db.prepare(`SELECT payload_json FROM sonder_privacy_erasure_outbox WHERE id = ?`).get(outboxId) as any).payload_json,
      null,
    );
  } finally {
    db.prepare(`DELETE FROM customer_contacts WHERE sender_id = ?`).run(senderId);
    if (confirmationCode) db.prepare(`DELETE FROM data_deletion_requests WHERE confirmation_code = ?`).run(confirmationCode);
    if (outboxId) db.prepare(`DELETE FROM sonder_privacy_erasure_outbox WHERE id = ?`).run(outboxId);
    const subjectHash = crypto.createHash('sha256').update(`facebook\u0000${senderId}`).digest('hex');
    db.prepare(`DELETE FROM sonder_sales_subject_tombstones WHERE subject_key_hash = ?`).run(subjectHash);
    db.prepare(`UPDATE mkt_hotels SET ota_hotel_id = ? WHERE id = 1`).run(originalMapping?.ota_hotel_id ?? null);
  }
});
