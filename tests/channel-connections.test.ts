import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import jwt from 'jsonwebtoken';

const TEST_JWT_SECRET = 'channel-test-jwt-secret-at-least-32-characters';
const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-mkt-channels-'));
const providerEnvKeys = [
  'META_APP_ID', 'META_APP_SECRET', 'FB_APP_ID', 'FB_APP_SECRET',
  'META_FACEBOOK_LOGIN_CONFIG_ID', 'META_INSTAGRAM_LOGIN_CONFIG_ID',
  'ZALO_APP_ID', 'ZALO_APP_SECRET', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET',
  'WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
  'CHANNEL_TOKEN_ENCRYPTION_KEY', 'META_WEBHOOK_VERIFY_TOKEN',
];

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.VP_MARKETING_DATA_DIR = testDataDir;
for (const key of providerEnvKeys) delete process.env[key];

let db: any;
let service: typeof import('../src/services/channel-connections');
let server: ReturnType<express.Express['listen']>;
let baseUrl = '';
let secondHotelId = 0;
const tenantOneCredential = 'tenant-one-access-credential-never-return';
const tenantTwoCredential = 'tenant-two-access-credential-never-return';
const configuredMetaEnv: NodeJS.ProcessEnv = {
  ...process.env,
  FB_APP_ID: 'official-test-app-id',
  FB_APP_SECRET: 'official-test-app-secret',
  META_FACEBOOK_LOGIN_CONFIG_ID: 'official-facebook-login-configuration-id',
  META_INSTAGRAM_LOGIN_CONFIG_ID: 'official-instagram-login-configuration-id',
  META_WEBHOOK_VERIFY_TOKEN: 'official-test-webhook-verify-token-at-least-32-bytes',
  CHANNEL_TOKEN_ENCRYPTION_KEY: 'channel-test-encryption-key-at-least-32-bytes',
};

before(async () => {
  db = (await import('../src/db')).db;
  service = await import('../src/services/channel-connections');
  const channelRoutes = (await import('../src/routes/channel-connections')).default;
  const now = Date.now();

  db.prepare(`UPDATE mkt_hotels SET status = 'active', ota_hotel_id = 1001, updated_at = ? WHERE id = 1`)
    .run(now);
  const inserted = db.prepare(`
    INSERT INTO mkt_hotels
      (ota_hotel_id, name, slug, plan, status, config, features, created_at, updated_at)
    VALUES (1002, 'Tenant Two', 'tenant-two', 'pro', 'active', '{}', '{}', ?, ?)
  `).run(now, now);
  secondHotelId = Number(inserted.lastInsertRowid);

  service.saveVerifiedOfficialConnection({
    hotelId: 1,
    provider: 'facebook',
    providerVerifiedAt: now,
    externalAccountId: 'page-tenant-one',
    externalAccountName: 'Tenant One Page',
    scopes: ['pages_messaging', 'pages_manage_metadata'],
    propertyMapping: { pms_property_id: 1001 },
    metadata: { account_type: 'page' },
    accessToken: tenantOneCredential,
  }, configuredMetaEnv);
  service.saveVerifiedOfficialConnection({
    hotelId: secondHotelId,
    provider: 'instagram',
    providerVerifiedAt: now,
    externalAccountId: 'ig-tenant-two',
    externalAccountName: 'Tenant Two Instagram',
    scopes: ['instagram_manage_messages'],
    propertyMapping: { pms_property_id: 1002 },
    metadata: { account_type: 'professional' },
    accessToken: tenantTwoCredential,
  }, configuredMetaEnv);

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/channels', channelRoutes);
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
  db?.close();
  fs.rmSync(testDataDir, { recursive: true, force: true });
});

function bearer(role: 'owner' | 'staff' | 'superadmin', hotelId = 1): string {
  if (role === 'superadmin') {
    return `Bearer ${jwt.sign({ admin: true }, TEST_JWT_SECRET, { expiresIn: '5m' })}`;
  }
  const hotel = db.prepare(`SELECT ota_hotel_id FROM mkt_hotels WHERE id = ?`).get(hotelId) as any;
  const email = `channel-owner-${hotelId}@example.invalid`;
  const otaOwnerId = 70_000 + hotelId;
  const now = Date.now();
  db.prepare(`
    INSERT INTO mkt_users
      (email, hotel_id, ota_owner_id, role, display_name, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'Channel user', 'active', ?, ?)
    ON CONFLICT(email, hotel_id) DO UPDATE SET
      ota_owner_id = excluded.ota_owner_id,
      role = excluded.role,
      status = 'active',
      updated_at = excluded.updated_at
  `).run(email, hotelId, otaOwnerId, role, now, now);
  const user = db.prepare(`SELECT id FROM mkt_users WHERE email = ? AND hotel_id = ?`)
    .get(email, hotelId) as any;
  return `Bearer ${jwt.sign({
    admin: false,
    hotelId,
    userId: user.id,
    otaHotelId: Number(hotel.ota_hotel_id),
    otaOwnerId,
    role,
    email,
  }, TEST_JWT_SECRET, { expiresIn: '5m' })}`;
}

test('provider inventory uses the fixed official allowlist', async () => {
  assert.deepEqual(service.OFFICIAL_CHANNEL_PROVIDERS, [
    'facebook', 'instagram', 'zalo', 'tiktok', 'whatsapp', 'google_business', 'youtube',
  ]);
  assert.equal(service.isOfficialChannelProvider('facebook'), true);
  assert.equal(service.isOfficialChannelProvider('linkedin'), false);

  const response = await fetch(`${baseUrl}/channels/connections/linkedin/status`, {
    headers: { Authorization: bearer('owner') },
  });
  const body = await response.json() as any;
  assert.equal(response.status, 400);
  assert.equal(body.code, 'UNSUPPORTED_PROVIDER');
  assert.deepEqual(body.allowed_providers, service.OFFICIAL_CHANNEL_PROVIDERS);
});

test('owner sees only its own connection inventory and cannot select another hotel', async () => {
  const ownResponse = await fetch(`${baseUrl}/channels/connections`, {
    headers: { Authorization: bearer('owner', 1) },
  });
  const ownBody = await ownResponse.json() as any;
  assert.equal(ownResponse.status, 200);
  assert.match(ownResponse.headers.get('cache-control') || '', /private/);
  assert.match(ownResponse.headers.get('cache-control') || '', /no-store/);
  assert.equal(ownBody.hotel_id, 1);
  assert.equal(ownBody.items.length, service.OFFICIAL_CHANNEL_PROVIDERS.length);
  assert.equal(ownBody.items.find((item: any) => item.provider === 'facebook').accounts.length, 1);
  assert.equal(ownBody.items.find((item: any) => item.provider === 'instagram').accounts.length, 0);
  assert.equal(JSON.stringify(ownBody).includes('Tenant Two Instagram'), false);

  const crossTenant = await fetch(`${baseUrl}/channels/connections?hotel_id=${secondHotelId}`, {
    headers: { Authorization: bearer('owner', 1) },
  });
  assert.equal(crossTenant.status, 403);
  assert.equal((await crossTenant.json() as any).code, 'TENANT_ACCESS_DENIED');

  const bodyOverride = await fetch(`${baseUrl}/channels/connections/facebook/connect-init`, {
    method: 'POST',
    headers: { Authorization: bearer('owner', 1), 'Content-Type': 'application/json' },
    body: JSON.stringify({ hotel_id: secondHotelId }),
  });
  assert.equal(bodyOverride.status, 403);
  assert.equal((await bodyOverride.json() as any).code, 'TENANT_ACCESS_DENIED');
});

test('credentials are encrypted at rest and never returned by inventory endpoints', async () => {
  const stored = db.prepare(`
    SELECT access_token_ciphertext, access_token_iv, access_token_tag
    FROM channel_connections
    WHERE hotel_id = 1 AND provider = 'facebook'
  `).get() as any;
  assert.ok(Buffer.isBuffer(stored.access_token_ciphertext));
  assert.ok(Buffer.isBuffer(stored.access_token_iv));
  assert.ok(Buffer.isBuffer(stored.access_token_tag));
  assert.notEqual(stored.access_token_ciphertext.toString('utf8'), tenantOneCredential);

  const response = await fetch(`${baseUrl}/channels/connections`, {
    headers: { Authorization: bearer('owner', 1) },
  });
  const body = await response.json() as any;
  const serialized = JSON.stringify(body);
  assert.equal(serialized.includes(tenantOneCredential), false);
  assert.equal(serialized.includes(tenantTwoCredential), false);
  assert.doesNotMatch(serialized, /access_token|refresh_token|ciphertext|token_iv|token_tag/i);
  assert.equal(
    body.items.find((item: any) => item.provider === 'facebook').accounts[0].credential_state,
    'stored_encrypted',
  );
});

test('connected is reported only while provider configuration and credentials are usable', () => {
  const usable = service.getChannelStatus(1, 'facebook', configuredMetaEnv);
  assert.equal(usable.status, 'connected');
  assert.equal(usable.accounts[0].status, 'connected');

  db.prepare(`
    UPDATE channel_connections
    SET last_error_code = 'TOKEN_REVOKED', updated_at = ?
    WHERE hotel_id = 1 AND provider = 'facebook'
  `).run(Date.now());
  const failed = service.getChannelStatus(1, 'facebook', configuredMetaEnv);
  assert.equal(failed.status, 'action_required');
  assert.equal(failed.accounts[0].status, 'action_required');

  db.prepare(`
    UPDATE channel_connections
    SET last_error_code = NULL, updated_at = ?
    WHERE hotel_id = 1 AND provider = 'facebook'
  `).run(Date.now());
  const missingConfig = service.getChannelStatus(1, 'facebook', process.env);
  assert.equal(missingConfig.status, 'action_required');
});

test('provider readiness is restricted to superadmin and contains no secret values', async () => {
  const ownerResponse = await fetch(`${baseUrl}/channels/providers/readiness`, {
    headers: { Authorization: bearer('owner', 1) },
  });
  assert.equal(ownerResponse.status, 403);

  const adminResponse = await fetch(`${baseUrl}/channels/providers/readiness`, {
    headers: { Authorization: bearer('superadmin') },
  });
  const body = await adminResponse.json() as any;
  assert.equal(adminResponse.status, 200);
  assert.equal(body.items.length, service.OFFICIAL_CHANNEL_PROVIDERS.length);
  assert.equal(body.items.find((item: any) => item.provider === 'facebook').oauth_implemented, true);
  assert.equal(body.items.find((item: any) => item.provider === 'instagram').oauth_implemented, true);
  assert.equal(body.items.filter((item: any) => !['facebook', 'instagram'].includes(item.provider))
    .every((item: any) => item.oauth_implemented === false), true);
  assert.equal(JSON.stringify(body).includes('official-test-app-secret'), false);

  const tenantTwo = await fetch(`${baseUrl}/channels/connections?hotel_id=${secondHotelId}`, {
    headers: { Authorization: bearer('superadmin') },
  });
  const tenantTwoBody = await tenantTwo.json() as any;
  assert.equal(tenantTwo.status, 200);
  assert.equal(tenantTwoBody.hotel_id, secondHotelId);
  assert.equal(
    tenantTwoBody.items.find((item: any) => item.provider === 'instagram').accounts[0]
      .external_account.name,
    'Tenant Two Instagram',
  );
});

test('connect-init never creates a fake connection before official OAuth exists', async () => {
  const countBefore = (db.prepare(`SELECT COUNT(*) AS count FROM channel_connections`).get() as any).count;
  const notConfigured = await fetch(`${baseUrl}/channels/connections/facebook/connect-init`, {
    method: 'POST',
    headers: { Authorization: bearer('owner', 1), 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(notConfigured.status, 501);
  assert.equal((await notConfigured.json() as any).code, 'PROVIDER_NOT_CONFIGURED');

  process.env.FB_APP_ID = configuredMetaEnv.FB_APP_ID;
  process.env.FB_APP_SECRET = configuredMetaEnv.FB_APP_SECRET;
  process.env.META_FACEBOOK_LOGIN_CONFIG_ID = configuredMetaEnv.META_FACEBOOK_LOGIN_CONFIG_ID;
  process.env.META_WEBHOOK_VERIFY_TOKEN = configuredMetaEnv.META_WEBHOOK_VERIFY_TOKEN;
  process.env.CHANNEL_TOKEN_ENCRYPTION_KEY = configuredMetaEnv.CHANNEL_TOKEN_ENCRYPTION_KEY;
  try {
    const configured = await fetch(`${baseUrl}/channels/connections/facebook/connect-init`, {
      method: 'POST',
      headers: { Authorization: bearer('owner', 1), 'Content-Type': 'application/json' },
      body: '{}',
    });
    const body = await configured.json() as any;
    assert.equal(configured.status, 501);
    assert.equal(body.code, 'OFFICIAL_OAUTH_FLOW_NOT_IMPLEMENTED');
    assert.equal(body.status, 'not_connected');
  } finally {
    delete process.env.FB_APP_ID;
    delete process.env.FB_APP_SECRET;
    delete process.env.META_FACEBOOK_LOGIN_CONFIG_ID;
    delete process.env.META_WEBHOOK_VERIFY_TOKEN;
    delete process.env.CHANNEL_TOKEN_ENCRYPTION_KEY;
  }

  const countAfter = (db.prepare(`SELECT COUNT(*) AS count FROM channel_connections`).get() as any).count;
  assert.equal(countAfter, countBefore);
});

test('staff can inspect but cannot initiate channel management', async () => {
  const inventory = await fetch(`${baseUrl}/channels/connections`, {
    headers: { Authorization: bearer('staff', 1) },
  });
  assert.equal(inventory.status, 200);
  const attempt = await fetch(`${baseUrl}/channels/connections/facebook/connect-init`, {
    method: 'POST',
    headers: { Authorization: bearer('staff', 1), 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(attempt.status, 403);
  assert.equal((await attempt.json() as any).code, 'CHANNEL_MANAGEMENT_FORBIDDEN');
});

test('one official external account cannot be silently attached to two tenants', () => {
  assert.throws(() => service.saveVerifiedOfficialConnection({
    hotelId: secondHotelId,
    provider: 'facebook',
    providerVerifiedAt: Date.now(),
    externalAccountId: 'page-tenant-one',
    externalAccountName: 'Duplicate Page',
    scopes: ['pages_messaging'],
    propertyMapping: { pms_property_id: 1002 },
    metadata: { account_type: 'page' },
    accessToken: 'different-encrypted-credential',
  }, configuredMetaEnv), /UNIQUE constraint failed/);
});

test('verified persistence rejects tokenless, scopeless, expired or future claims', () => {
  const base = {
    hotelId: 1,
    provider: 'facebook' as const,
    providerVerifiedAt: Date.now(),
    externalAccountId: 'invalid-claim',
    propertyMapping: {},
    metadata: {},
  };
  assert.throws(() => service.saveVerifiedOfficialConnection({
    ...base, scopes: ['pages_messaging'],
  }, configuredMetaEnv), /access credential/);
  assert.throws(() => service.saveVerifiedOfficialConnection({
    ...base, accessToken: 'credential',
  }, configuredMetaEnv), /scopes/);
  assert.throws(() => service.saveVerifiedOfficialConnection({
    ...base, scopes: ['pages_messaging'], accessToken: 'credential', credentialExpiresAt: Date.now() - 1,
  }, configuredMetaEnv), /expiry/);
  assert.throws(() => service.saveVerifiedOfficialConnection({
    ...base, scopes: ['pages_messaging'], accessToken: 'credential', providerVerifiedAt: Date.now() + 10 * 60_000,
  }, configuredMetaEnv), /future/);
});

test('connection metadata rejects credential-shaped fields', () => {
  assert.throws(() => service.saveVerifiedOfficialConnection({
    hotelId: 1,
    provider: 'facebook',
    providerVerifiedAt: Date.now(),
    externalAccountId: 'unsafe-metadata',
    scopes: ['pages_messaging'],
    accessToken: 'credential',
    metadata: { access_token: 'must-not-be-stored-as-metadata' },
  }, configuredMetaEnv), /must not contain secrets or credentials/);
});
