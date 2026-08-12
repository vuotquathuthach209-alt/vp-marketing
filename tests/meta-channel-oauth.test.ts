import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import express from 'express';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-mkt-meta-oauth-'));
process.env.NODE_ENV = 'test';
process.env.VP_MARKETING_DATA_DIR = testDataDir;
process.env.PUBLIC_URL = 'https://app.sondervn.com';
process.env.META_APP_ID = 'meta-test-app';
process.env.META_APP_SECRET = 'meta-test-secret';
process.env.META_FACEBOOK_LOGIN_CONFIG_ID = 'meta-test-facebook-login-config';
process.env.META_INSTAGRAM_LOGIN_CONFIG_ID = 'meta-test-instagram-login-config';
process.env.META_GRAPH_VERSION = 'v26.0';
process.env.CHANNEL_TOKEN_ENCRYPTION_KEY = 'meta-channel-encryption-key-with-at-least-32-bytes';
process.env.META_WEBHOOK_VERIFY_TOKEN = 'meta-webhook-verification-token-at-least-32-bytes';
process.env.MKT_PRIVACY_SUBJECT_HASH_SECRET = 'meta-test-privacy-hash-secret-at-least-32-bytes';

let db: any;
let meta: typeof import('../src/services/meta-channel-oauth');
let scheduler: typeof import('../src/services/occupancy-scheduler');
let metaActorKey = '';
let webhookServer: ReturnType<express.Express['listen']>;
let webhookBaseUrl = '';

before(async () => {
  db = (await import('../src/db')).db;
  meta = await import('../src/services/meta-channel-oauth');
  scheduler = await import('../src/services/occupancy-scheduler');
  const webhookRouter = (await import('../src/routes/meta-channels')).metaWebhookRouter;
  db.prepare(`UPDATE mkt_hotels SET status='active', ota_hotel_id=7001 WHERE id=1`).run();
  const now = Date.now();
  db.prepare(`
    INSERT INTO mkt_users
      (email, hotel_id, ota_owner_id, role, display_name, status, created_at, updated_at)
    VALUES ('meta-owner@example.invalid', 1, 99001, 'owner', 'Meta owner', 'active', ?, ?)
  `).run(now, now);
  const user = db.prepare(`SELECT id FROM mkt_users WHERE email='meta-owner@example.invalid' AND hotel_id=1`).get() as any;
  metaActorKey = `user:${user.id}`;
  const app = express();
  app.use(express.json({
    verify: (req: any, _res, buffer) => { req.rawBody = Buffer.from(buffer); },
  }));
  app.use('/webhook/meta', webhookRouter);
  await new Promise<void>((resolve) => {
    webhookServer = app.listen(0, '127.0.0.1', resolve);
  });
  webhookBaseUrl = `http://127.0.0.1:${(webhookServer.address() as AddressInfo).port}`;
});

after(async () => {
  if (webhookServer) {
    await new Promise<void>((resolve, reject) => {
      webhookServer.close((error) => error ? reject(error) : resolve());
    });
  }
  db?.close();
  fs.rmSync(testDataDir, { recursive: true, force: true });
});

const facebookScopes = [
  'pages_show_list', 'pages_manage_metadata', 'pages_messaging',
];
interface GraphCall { url: URL; method: string; authorization: string }

function graphMock(
  pages: any[],
  options: { scopes?: string[]; calls?: GraphCall[] } = {},
) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input.toString() : input.url);
    const headers = new Headers(init?.headers);
    options.calls?.push({
      url,
      method: String(init?.method || 'GET'),
      authorization: headers.get('authorization') || '',
    });
    if (url.pathname.endsWith('/oauth/access_token') && url.searchParams.has('code')) {
      return Response.json({ access_token: 'short-user-token' });
    }
    if (url.pathname.endsWith('/oauth/access_token') && url.searchParams.get('grant_type') === 'fb_exchange_token') {
      return Response.json({ access_token: 'long-user-token' });
    }
    if (url.pathname.endsWith('/debug_token')) {
      return Response.json({
        data: { is_valid: true, app_id: 'meta-test-app', scopes: options.scopes || facebookScopes, expires_at: 0 },
      });
    }
    if (url.pathname.endsWith('/me/accounts')) return Response.json({ data: pages });
    if (url.pathname.endsWith('/subscribed_apps') && init?.method === 'POST') return Response.json({ success: true });
    if (url.pathname.endsWith('/subscribed_apps') && init?.method === 'DELETE') return Response.json({ success: true });
    return Response.json({ error: { message: 'unexpected test request' } }, { status: 400 });
  }) as typeof fetch;
}

function oauthState(provider: 'facebook' | 'instagram'): string {
  const started = meta.beginMetaOAuth(provider, { hotelId: 1, actorKey: metaActorKey });
  const url = new URL(started.authorization_url);
  assert.equal(url.origin, 'https://www.facebook.com');
  assert.equal(url.pathname, '/v26.0/dialog/oauth');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://app.sondervn.com/api/channels/oauth/meta/callback');
  assert.equal(
    url.searchParams.get('config_id'),
    provider === 'facebook'
      ? 'meta-test-facebook-login-config'
      : 'meta-test-instagram-login-config',
  );
  assert.equal(url.searchParams.has('scope'), false);
  assert.equal(url.searchParams.get('auth_type'), 'reauthorize');
  const state = url.searchParams.get('state') || '';
  assert.ok(state.length >= 40);
  assert.equal(JSON.stringify(db.prepare(`SELECT * FROM meta_oauth_sessions ORDER BY id DESC LIMIT 1`).get()).includes(state), false);
  return state;
}

function currentActor() {
  return { hotelId: 1, actorKey: metaActorKey };
}

test('one eligible Page is verified, subscribed and persisted only as encrypted credential', async () => {
  const state = oauthState('facebook');
  const result = await meta.completeMetaOAuth(state, 'one-use-code', currentActor(), process.env, graphMock([{
    id: '7001001',
    name: 'Sonder Test Page',
    access_token: 'verified-page-token',
    tasks: ['MESSAGING', 'MODERATE'],
  }]));
  assert.deepEqual(result, { outcome: 'connected', provider: 'facebook' });
  const stored = db.prepare(`
    SELECT status, external_account_id, access_token_ciphertext, provider_verified_at
      FROM channel_connections WHERE provider='facebook' AND external_account_id='7001001'
  `).get() as any;
  assert.equal(stored.status, 'connected');
  assert.equal(stored.external_account_id, '7001001');
  assert.ok(Buffer.isBuffer(stored.access_token_ciphertext));
  assert.notEqual(stored.access_token_ciphertext.toString('utf8'), 'verified-page-token');
  assert.ok(stored.provider_verified_at > 0);

  await assert.rejects(
    () => meta.completeMetaOAuth(state, 'replayed-code', currentActor(), process.env, graphMock([])),
    /META_STATE_INVALID/,
  );
});

test('multiple Pages require an actor-bound explicit selection', async () => {
  const pages = [
    { id: '7002001', name: 'Sonder A', access_token: 'page-a-token', tasks: ['MESSAGING'] },
    { id: '7002002', name: 'Sonder B', access_token: 'page-b-token', tasks: ['MESSAGING'] },
  ];
  const state = oauthState('facebook');
  const result = await meta.completeMetaOAuth(state, 'multi-code', currentActor(), process.env, graphMock(pages));
  assert.equal(result.outcome, 'selection');
  if (result.outcome !== 'selection') return;
  const pending = meta.getPendingMetaSelection(result.selectionToken, { hotelId: 1, actorKey: metaActorKey });
  assert.deepEqual(pending.candidates.map((item) => item.id), ['7002001', '7002002']);
  assert.throws(
    () => meta.getPendingMetaSelection(result.selectionToken, { hotelId: 1, actorKey: 'user:2' }),
    /META_SELECTION_INVALID/,
  );
  await meta.selectMetaAsset(
    result.selectionToken,
    { hotelId: 1, actorKey: metaActorKey },
    '7002002',
    process.env,
    graphMock(pages),
  );
  const stored = db.prepare(`SELECT external_account_id FROM channel_connections WHERE external_account_id='7002002'`).get() as any;
  assert.equal(stored.external_account_id, '7002002');
});

test('Page-linked Instagram subscribes and disconnects through its owning Page', async () => {
  const calls: GraphCall[] = [];
  const instagramScopes = [
    'pages_show_list', 'pages_manage_metadata', 'instagram_basic', 'instagram_manage_messages',
  ];
  const pages = [{
    id: '7003001',
    name: 'Sonder Instagram Page',
    access_token: 'instagram-page-token',
    tasks: ['MESSAGING'],
    instagram_business_account: { id: '1784147003001', username: 'sonder.test' },
  }];
  const result = await meta.completeMetaOAuth(
    oauthState('instagram'),
    'instagram-code',
    currentActor(),
    process.env,
    graphMock(pages, { scopes: instagramScopes, calls }),
  );
  assert.deepEqual(result, { outcome: 'connected', provider: 'instagram' });
  const subscribe = calls.find((call) => call.method === 'POST' && call.url.pathname.endsWith('/subscribed_apps'));
  assert.equal(subscribe?.url.pathname, '/v26.0/7003001/subscribed_apps');
  assert.match(subscribe?.url.searchParams.get('appsecret_proof') || '', /^[0-9a-f]{64}$/);
  assert.match(subscribe?.url.searchParams.get('appsecret_time') || '', /^\d{10}$/);
  assert.equal(subscribe?.url.searchParams.has('access_token'), false);

  const stored = db.prepare(`
    SELECT id, external_account_id, metadata_json
      FROM channel_connections WHERE provider='instagram' AND external_account_id='1784147003001'
  `).get() as any;
  assert.equal(JSON.parse(stored.metadata_json).page_id, '7003001');
  await meta.disconnectMetaConnection(stored.id, 1, process.env, graphMock([], { calls }));
  const unsubscribe = calls.find((call) => call.method === 'DELETE' && call.url.pathname.endsWith('/subscribed_apps'));
  assert.equal(unsubscribe?.url.pathname, '/v26.0/7003001/subscribed_apps');
  assert.equal(unsubscribe?.authorization, 'Bearer meta-test-app|meta-test-secret');
});

test('denied callback consumes state and a disabled initiating actor cannot exchange it', async () => {
  const deniedState = oauthState('facebook');
  assert.equal(meta.denyMetaOAuth(deniedState, currentActor()), 'facebook');
  assert.equal(meta.denyMetaOAuth(deniedState, currentActor()), null);
  await assert.rejects(
    () => meta.completeMetaOAuth(deniedState, 'must-not-exchange', currentActor(), process.env, graphMock([])),
    /META_STATE_INVALID/,
  );

  const revokedState = oauthState('facebook');
  const userId = Number(metaActorKey.split(':')[1]);
  db.prepare(`UPDATE mkt_users SET status='disabled' WHERE id=?`).run(userId);
  try {
    await assert.rejects(
      () => meta.completeMetaOAuth(revokedState, 'must-not-exchange', currentActor(), process.env, graphMock([])),
      /META_ACTOR_REVOKED/,
    );
  } finally {
    db.prepare(`UPDATE mkt_users SET status='active' WHERE id=?`).run(userId);
  }
});

test('OAuth state cannot be claimed by a different browser actor', async () => {
  const state = oauthState('facebook');
  await assert.rejects(
    () => meta.completeMetaOAuth(
      state,
      'cross-actor-code',
      { hotelId: 1, actorKey: 'user:999999' },
      process.env,
      graphMock([]),
    ),
    /META_STATE_INVALID/,
  );
  const pending = db.prepare(`SELECT status FROM meta_oauth_sessions ORDER BY id DESC LIMIT 1`).get() as any;
  assert.equal(pending.status, 'pending_auth');
  const routeSource = fs.readFileSync(path.join(process.cwd(), 'src/routes/meta-channels.ts'), 'utf8');
  assert.match(routeSource, /router\.get\('\/oauth\/meta\/callback', authMiddleware/);
  assert.match(routeSource, /completeMetaOAuth\(state, code, actor\(req\)\)/);
});

test('signed Meta messages are durably projected by mid before webhook ACK', async () => {
  const payload = {
    object: 'page',
    entry: [{
      id: '7001001',
      messaging: [{
        sender: { id: 'psid-test-7001' },
        recipient: { id: '7001001' },
        timestamp: 1_786_464_000_000,
        message: { mid: 'mid-test-7001', text: 'Tôi muốn đặt phòng ngày mai' },
      }],
    }],
  };
  const raw = Buffer.from(JSON.stringify(payload));
  const signature = `sha256=${crypto.createHmac('sha256', process.env.META_APP_SECRET!).update(raw).digest('hex')}`;
  assert.equal(meta.verifyMetaWebhookSignature(raw, signature), true);
  assert.equal(meta.verifyMetaWebhookSignature(Buffer.from('{}'), signature), false);
  const firstResponse = await fetch(`${webhookBaseUrl}/webhook/meta`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature },
    body: raw,
  });
  const first = await firstResponse.json() as any;
  assert.equal(firstResponse.status, 200);
  delete first.success;
  assert.deepEqual(first, { duplicateDelivery: false, discovered: 1, projected: 1, duplicates: 0 });
  const secondResponse = await fetch(`${webhookBaseUrl}/webhook/meta`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature },
    body: raw,
  });
  const second = await secondResponse.json() as any;
  assert.equal(secondResponse.status, 200);
  delete second.success;
  assert.deepEqual(second, { duplicateDelivery: true, discovered: 1, projected: 0, duplicates: 1 });
  const outbox = db.prepare(`
    SELECT status, source_channel, payload_json FROM sonder_sales_outbox
     WHERE idempotency_key LIKE 'mkt_lead_%' ORDER BY id DESC LIMIT 1
  `).get() as any;
  assert.equal(outbox.status, 'queued');
  assert.equal(outbox.source_channel, 'facebook');
  assert.match(outbox.payload_json, /Tôi muốn đặt phòng ngày mai/);
  const event = db.prepare(`SELECT status, outbox_id, event_digest FROM meta_webhook_events`).get() as any;
  assert.equal(event.status, 'projected');
  assert.ok(event.outbox_id > 0);
  assert.equal(
    event.event_digest,
    crypto.createHash('sha256').update('facebook\u00007001001\u0000mid-test-7001').digest('hex'),
  );
  assert.equal(JSON.stringify(event).includes('psid-test-7001'), false);
  assert.equal(JSON.stringify(event).includes('Tôi muốn'), false);

  const unmapped = Buffer.from(JSON.stringify({
    object: 'page',
    entry: [{
      id: 'unmapped-page',
      messaging: [{ sender: { id: 'sender' }, message: { mid: 'unmapped-mid', text: 'hello' } }],
    }],
  }));
  const unmappedSignature = `sha256=${crypto.createHmac('sha256', process.env.META_APP_SECRET!).update(unmapped).digest('hex')}`;
  const failed = await fetch(`${webhookBaseUrl}/webhook/meta`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': unmappedSignature },
    body: unmapped,
  });
  assert.equal(failed.status, 200);
  assert.deepEqual(await failed.json(), {
    success: true,
    duplicateDelivery: false,
    discovered: 0,
    projected: 0,
    duplicates: 0,
  });
});

test('Facebook and Instagram siblings share one Page subscription safely in either disconnect order', async () => {
  for (const [suffix, firstProvider] of [['1', 'facebook'], ['2', 'instagram']] as const) {
    const pageId = `70050${suffix}`;
    const instagramId = `17841470050${suffix}`;
    const page = {
      id: pageId,
      name: `Shared Page ${suffix}`,
      access_token: `shared-page-token-${suffix}`,
      tasks: ['MESSAGING'],
      instagram_business_account: { id: instagramId, username: `sonder.shared.${suffix}` },
    };
    await meta.completeMetaOAuth(
      oauthState('facebook'),
      `facebook-shared-${suffix}`,
      currentActor(),
      process.env,
      graphMock([page], { scopes: facebookScopes }),
    );
    await meta.completeMetaOAuth(
      oauthState('instagram'),
      `instagram-shared-${suffix}`,
      currentActor(),
      process.env,
      graphMock([page], {
        scopes: ['pages_show_list', 'pages_manage_metadata', 'instagram_basic', 'instagram_manage_messages'],
      }),
    );
    const facebook = db.prepare(`SELECT id FROM channel_connections WHERE provider='facebook' AND external_account_id=?`)
      .get(pageId) as any;
    const instagram = db.prepare(`SELECT id FROM channel_connections WHERE provider='instagram' AND external_account_id=?`)
      .get(instagramId) as any;
    const calls: GraphCall[] = [];
    const first = firstProvider === 'facebook' ? facebook : instagram;
    const second = firstProvider === 'facebook' ? instagram : facebook;
    const retained = await meta.disconnectMetaConnection(first.id, 1, process.env, graphMock([], { calls }));
    assert.deepEqual(retained, { provider_unsubscribed: false, subscription_retained_for_sibling: true });
    assert.equal(calls.filter((call) => call.method === 'DELETE').length, 0);
    const removed = await meta.disconnectMetaConnection(second.id, 1, process.env, graphMock([], { calls }));
    assert.deepEqual(removed, { provider_unsubscribed: true, subscription_retained_for_sibling: false });
    const deletes = calls.filter((call) => call.method === 'DELETE');
    assert.equal(deletes.length, 1);
    assert.equal(deletes[0].url.pathname, `/v26.0/${pageId}/subscribed_apps`);
  }
});

test('one underlying Meta Page cannot be split across two Sonder tenants', async () => {
  const now = Date.now();
  const hotel = db.prepare(`
    INSERT INTO mkt_hotels
      (ota_hotel_id, name, slug, plan, status, config, features, created_at, updated_at)
    VALUES (7002, 'Meta Tenant Two', 'meta-tenant-two', 'pro', 'active', '{}', '{}', ?, ?)
  `).run(now, now);
  const hotelId = Number(hotel.lastInsertRowid);
  const user = db.prepare(`
    INSERT INTO mkt_users
      (email, hotel_id, ota_owner_id, role, display_name, status, created_at, updated_at)
    VALUES ('meta-owner-two@example.invalid', ?, 99002, 'owner', 'Meta owner two', 'active', ?, ?)
  `).run(hotelId, now, now);
  const actorTwo = { hotelId, actorKey: `user:${Number(user.lastInsertRowid)}` };
  const started = meta.beginMetaOAuth('instagram', actorTwo);
  const state = new URL(started.authorization_url).searchParams.get('state') || '';
  const calls: GraphCall[] = [];
  await assert.rejects(
    () => meta.completeMetaOAuth(
      state,
      'cross-tenant-page-code',
      actorTwo,
      process.env,
      graphMock([{
        id: '7001001',
        name: 'Sonder Test Page',
        access_token: 'other-tenant-token',
        tasks: ['MESSAGING'],
        instagram_business_account: { id: '178414-cross-tenant', username: 'cross.tenant' },
      }], {
        scopes: ['pages_show_list', 'pages_manage_metadata', 'instagram_basic', 'instagram_manage_messages'],
        calls,
      }),
    ),
    /META_PAGE_ATTACHED_OTHER_TENANT/,
  );
  assert.equal(calls.some((call) => call.method === 'POST' && call.url.pathname.endsWith('/subscribed_apps')), false);
});

test('daily Meta validation uses current scopes and marks revoked credentials actionable', async () => {
  db.prepare(`UPDATE channel_connections SET last_sync_at=NULL WHERE provider='facebook' AND external_account_id='7001001'`)
    .run();
  const healthy = await meta.validateMetaConnections({
    now: Date.now(),
    fetchImpl: graphMock([], { scopes: facebookScopes }),
  });
  assert.ok(healthy.checked >= 1);
  assert.ok(healthy.healthy >= 1);

  db.prepare(`UPDATE channel_connections SET last_sync_at=NULL WHERE provider='facebook' AND external_account_id='7001001'`)
    .run();
  const invalid = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input.toString() : input.url);
    if (url.pathname.endsWith('/debug_token')) {
      return Response.json({ data: { is_valid: false, app_id: 'meta-test-app', scopes: [] } });
    }
    return Response.json({ error: { message: 'unexpected request' } }, { status: 400 });
  }) as typeof fetch;
  const failed = await meta.validateMetaConnections({ now: Date.now() + 1, fetchImpl: invalid });
  assert.ok(failed.failed >= 1);
  const row = db.prepare(`SELECT status, last_error_code FROM channel_connections WHERE external_account_id='7001001'`)
    .get() as any;
  assert.equal(row.status, 'action_required');
  assert.equal(row.last_error_code, 'META_TOKEN_INVALID');

  // Static scheduler contract: the daily validator is part of focused runtime,
  // not merely a helper that tests call directly.
  assert.match(scheduler.startOccupancyScheduler.toString(), /validateMetaConnections/);
});

test('disconnect unsubscribes and destroys the local credential', async () => {
  const connection = db.prepare(`SELECT id FROM channel_connections WHERE external_account_id='7001001'`).get() as any;
  const failingDelete = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input.toString() : input.url);
    if (url.pathname.endsWith('/subscribed_apps') && init?.method === 'DELETE') {
      return Response.json({ error: { message: 'temporary provider failure' } }, { status: 503 });
    }
    return Response.json({ error: { message: 'unexpected test request' } }, { status: 400 });
  }) as typeof fetch;
  await assert.rejects(
    () => meta.disconnectMetaConnection(connection.id, 1, process.env, failingDelete),
    /META_REMOTE_UNSUBSCRIBE_FAILED/,
  );
  const retryable = db.prepare(`SELECT status, access_token_ciphertext FROM channel_connections WHERE id=?`)
    .get(connection.id) as any;
  assert.equal(retryable.status, 'action_required');
  assert.ok(Buffer.isBuffer(retryable.access_token_ciphertext));

  const result = await meta.disconnectMetaConnection(connection.id, 1, process.env, graphMock([]));
  assert.equal(result.provider_unsubscribed, true);
  const stored = db.prepare(`SELECT status, access_token_ciphertext FROM channel_connections WHERE id=?`).get(connection.id) as any;
  assert.equal(stored.status, 'revoked');
  assert.equal(stored.access_token_ciphertext, null);
});
