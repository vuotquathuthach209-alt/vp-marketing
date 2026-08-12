import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-mkt-hotel-auth-'));
const serviceSecret = 'hotel-auth-test-secret-with-more-than-32-bytes';
const jwtSecret = 'hotel-auth-test-jwt-secret-with-more-than-32-bytes';
const fixedTimestamp = 1_786_500_123_456;
const fixedNonce = 'ab'.repeat(32);
const authorityEnv = {
  HOTEL_AUTH_URL: 'https://sondervn.com/api/internal/marketing-auth/verify',
  MARKETING_AUTH_SECRET: serviceSecret,
} as NodeJS.ProcessEnv;

process.env.NODE_ENV = 'test';
process.env.VP_MARKETING_DATA_DIR = dataDir;
process.env.MARKETING_AUTH_SECRET = serviceSecret;
process.env.JWT_SECRET = jwtSecret;

let authModule: typeof import('../src/routes/auth');
let testDb: any;

before(async () => {
  testDb = (await import('../src/db')).db;
  authModule = await import('../src/routes/auth');
});

after(() => {
  testDb?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function authorityResponse(body: unknown, status = 200) {
  return (async () => Response.json(body, { status })) as typeof fetch;
}

function dependencies(fetchImpl: typeof fetch, env: NodeJS.ProcessEnv = authorityEnv) {
  return {
    fetchImpl,
    env,
    now: () => fixedTimestamp,
    nonce: () => fixedNonce,
  };
}

test('signed internal authority binds normalized email, password, original IP, timestamp and nonce', async () => {
  let submittedRaw = '';
  const fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    assert.equal(String(input), 'https://sondervn.com/api/internal/marketing-auth/verify');
    assert.equal(init?.redirect, 'error');
    submittedRaw = String(init?.body);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('x-mkt-auth-timestamp'), String(fixedTimestamp));
    assert.equal(headers.get('x-mkt-auth-nonce'), fixedNonce);
    assert.equal(
      headers.get('x-mkt-auth-signature'),
      crypto.createHmac('sha256', serviceSecret)
        .update(`${fixedTimestamp}.${fixedNonce}.${submittedRaw}`)
        .digest('hex'),
    );
    return Response.json({
      success: true,
      token: 'must-not-be-returned',
      refreshToken: 'must-not-be-returned',
      owner: { id: 17, email: 'owner@hotel.vn', fullName: 'Hotel Owner' },
      hotels: [
        { id: 25, name: 'Sonder One', status: 'active' },
        { id: 26, name: 'Sonder Pending', status: 'pending' },
        { id: 27, status: 'suspended' },
      ],
    });
  }) as typeof fetch;

  const result = await authModule.verifyHotelCredentials(
    ' OWNER@HOTEL.VN ',
    'secret',
    '::ffff:203.0.113.8',
    dependencies(fetchImpl),
  );
  assert.deepEqual(JSON.parse(submittedRaw), {
    email: 'owner@hotel.vn',
    password: 'secret',
    client_ip: '203.0.113.8',
  });
  assert.deepEqual(result, {
    ota_owner_id: 17,
    email: 'owner@hotel.vn',
    full_name: 'Hotel Owner',
    hotel_ids: [25],
    hotels: [{ id: 25, name: 'Sonder One', status: 'active' }],
  });
  assert.equal(JSON.stringify(result).includes('must-not-be-returned'), false);
});

test('invalid credentials stay indistinguishable while authority and rate failures stay explicit', async () => {
  assert.equal(await authModule.verifyHotelCredentials(
    'owner@hotel.vn',
    'bad',
    '203.0.113.8',
    dependencies(authorityResponse({ success: false, code: 'INVALID_CREDENTIALS' }, 401)),
  ), null);
  await assert.rejects(
    () => authModule.verifyHotelCredentials(
      'owner@hotel.vn',
      'secret',
      '203.0.113.8',
      dependencies(authorityResponse({ error: 'boom' }, 500)),
    ),
    /HOTEL_AUTHORITY_UNAVAILABLE/,
  );
  await assert.rejects(
    () => authModule.verifyHotelCredentials(
      'owner@hotel.vn',
      'secret',
      '203.0.113.8',
      dependencies(authorityResponse({ code: 'INVALID_SERVICE_AUTH' }, 401)),
    ),
    /HOTEL_AUTHORITY_UNAVAILABLE/,
  );
  await assert.rejects(
    () => authModule.verifyHotelCredentials(
      'owner@hotel.vn',
      'secret',
      '203.0.113.8',
      dependencies(authorityResponse({ code: 'ACCOUNT_NOT_ELIGIBLE' }, 403)),
    ),
    /HOTEL_ACCOUNT_NOT_ELIGIBLE/,
  );
  await assert.rejects(
    () => authModule.verifyHotelCredentials(
      'owner@hotel.vn',
      'secret',
      '203.0.113.8',
      dependencies(authorityResponse({ code: 'AUTH_RATE_LIMITED' }, 429)),
    ),
    /HOTEL_AUTHORITY_RATE_LIMITED/,
  );
});

test('authority URL, shared secret and response identity fail closed', async () => {
  const ok = authorityResponse({ success: true });
  await assert.rejects(
    () => authModule.verifyHotelCredentials(
      'owner@hotel.vn',
      'secret',
      '203.0.113.8',
      dependencies(ok, {
        HOTEL_AUTH_URL: 'https://sondervn.com/api/hotel/auth/login',
        MARKETING_AUTH_SECRET: serviceSecret,
      } as NodeJS.ProcessEnv),
    ),
    /HOTEL_AUTHORITY_NOT_CONFIGURED/,
  );
  await assert.rejects(
    () => authModule.verifyHotelCredentials(
      'owner@hotel.vn',
      'secret',
      '203.0.113.8',
      dependencies(ok, { MARKETING_AUTH_SECRET: 'short' } as NodeJS.ProcessEnv),
    ),
    /HOTEL_AUTHORITY_NOT_CONFIGURED/,
  );
  await assert.rejects(
    () => authModule.verifyHotelCredentials(
      'owner@hotel.vn',
      'secret',
      '203.0.113.8',
      dependencies(authorityResponse({
        success: true,
        owner: { id: 17, email: 'other@hotel.vn', fullName: 'Other' },
        hotels: [{ id: 25, status: 'active' }],
      })),
    ),
    /HOTEL_AUTHORITY_INVALID_RESPONSE/,
  );
});

test('malformed or oversized hotel login fields are rejected before fetch', async () => {
  let fetchCalls = 0;
  const neverFetch = (async () => {
    fetchCalls += 1;
    throw new Error('must not fetch');
  }) as typeof fetch;
  const cases: Array<[unknown, unknown, unknown]> = [
    [{ email: 'owner@hotel.vn' }, 'secret', '203.0.113.8'],
    ['not-an-email', 'secret', '203.0.113.8'],
    [`${'a'.repeat(250)}@x.vn`, 'secret', '203.0.113.8'],
    ['owner@hotel.vn', { password: 'secret' }, '203.0.113.8'],
    ['owner@hotel.vn', 'x'.repeat(1025), '203.0.113.8'],
    ['owner@hotel.vn', 'secret', '203.0.113.8, 198.51.100.2'],
    ['owner@hotel.vn', 'secret', 'not-an-ip'],
  ];
  for (const [email, password, ip] of cases) {
    await assert.rejects(
      () => authModule.verifyHotelCredentials(email, password, ip, dependencies(neverFetch)),
      /HOTEL_AUTH_INPUT_INVALID/,
    );
  }
  assert.equal(fetchCalls, 0);
});

test('auth cookie lifetime bounds canonical ownership revocation to one hour', () => {
  assert.equal(authModule.AUTH_COOKIE_MAX_AGE_MS, 60 * 60 * 1000);
});

test('hotel login route forwards the socket IP and emits a one-hour cookie and JWT', async () => {
  const nativeFetch = globalThis.fetch;
  const email = `route-owner-${crypto.randomUUID()}@hotel.vn`;
  const originalHotel = testDb.prepare(
    `SELECT ota_hotel_id FROM mkt_hotels WHERE id = 1`,
  ).get() as { ota_hotel_id: number | null } | undefined;
  testDb.prepare(`UPDATE mkt_hotels SET ota_hotel_id = 25, status = 'active' WHERE id = 1`).run();

  const app = express();
  app.set('trust proxy', false);
  app.use(express.json());
  app.use('/api/auth', authModule.default);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');

  let forwardedIp = '';
  globalThis.fetch = (async (_input: URL | RequestInfo, init?: RequestInit) => {
    forwardedIp = JSON.parse(String(init?.body)).client_ip;
    return Response.json({
      success: true,
      owner: { id: 17, email, fullName: 'Route Owner' },
      hotels: [{ id: 25, name: 'Sonder Vietnam', status: 'active' }],
    });
  }) as typeof fetch;

  try {
    const response = await nativeFetch(`http://127.0.0.1:${address.port}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'secret' }),
    });
    const body = await response.json() as any;
    assert.equal(response.status, 200);
    assert.equal(body.mode, 'hotel');
    assert.equal(forwardedIp, '127.0.0.1');

    const setCookie = response.headers.get('set-cookie') || '';
    assert.match(setCookie, /(?:^|;)\s*Max-Age=3600(?:;|$)/i);
    const encodedToken = /(?:^|;)\s*auth=([^;]+)/i.exec(setCookie)?.[1];
    assert.ok(encodedToken);
    const payload = jwt.verify(decodeURIComponent(encodedToken), jwtSecret) as jwt.JwtPayload;
    assert.equal(Number(payload.exp) - Number(payload.iat), 60 * 60);
  } finally {
    globalThis.fetch = nativeFetch;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    testDb.prepare(`DELETE FROM mkt_users WHERE email = ?`).run(email);
    testDb.prepare(`UPDATE mkt_hotels SET ota_hotel_id = ? WHERE id = 1`)
      .run(originalHotel?.ota_hotel_id ?? null);
  }
});

test('multi-property login reveals choices only after password verification and enforces explicit ownership', async () => {
  const nativeFetch = globalThis.fetch;
  const email = `multi-owner-${crypto.randomUUID()}@hotel.vn`;
  const firstId = 41;
  const secondId = 42;
  const firstOta = 941;
  const secondOta = 942;
  const now = Date.now();
  for (const [id, otaId, name] of [[firstId, firstOta, 'Hotel One'], [secondId, secondOta, 'Hotel Two']] as const) {
    testDb.prepare(`
      INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'free', 'active', ?, ?)
    `).run(id, otaId, name, `multi-${id}-${crypto.randomUUID()}`, now, now);
  }

  const app = express();
  app.set('trust proxy', false);
  app.use(express.json());
  app.use('/api/auth', authModule.default);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/api/auth/login`;

  try {
    globalThis.fetch = authorityResponse({ success: false, code: 'INVALID_CREDENTIALS' }, 401);
    const denied = await nativeFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'wrong' }),
    });
    assert.equal(denied.status, 401);
    assert.equal(JSON.stringify(await denied.json()).includes('Hotel One'), false);

    globalThis.fetch = authorityResponse({
      success: true,
      owner: { id: 941, email, fullName: 'Multi Owner' },
      hotels: [
        { id: firstOta, name: 'Hotel One', status: 'active' },
        { id: secondOta, name: 'Hotel Two', status: 'active' },
      ],
    });
    const needsSelection = await nativeFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'correct' }),
    });
    const choices = await needsSelection.json() as any;
    assert.equal(needsSelection.status, 409);
    assert.equal(choices.code, 'PROPERTY_SELECTION_REQUIRED');
    assert.deepEqual(choices.properties.map((item: any) => item.hotel_id), [firstOta, secondOta]);

    const wrongProperty = await nativeFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'correct', hotel_id: 999_999 }),
    });
    assert.equal(wrongProperty.status, 403);
    assert.equal((await wrongProperty.json() as any).code, 'PROPERTY_NOT_ELIGIBLE');

    const selected = await nativeFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'correct', hotel_id: secondOta }),
    });
    assert.equal(selected.status, 200);
    const token = /(?:^|;)\s*auth=([^;]+)/i.exec(selected.headers.get('set-cookie') || '')?.[1];
    assert.ok(token);
    const payload = jwt.verify(decodeURIComponent(token), jwtSecret) as jwt.JwtPayload;
    assert.equal(payload.otaHotelId, secondOta);
  } finally {
    globalThis.fetch = nativeFetch;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    testDb.prepare(`DELETE FROM mkt_users WHERE email = ?`).run(email);
    testDb.prepare(`DELETE FROM mkt_hotels WHERE id IN (?, ?)`).run(firstId, secondId);
  }
});

test('disabled local property is omitted and cannot be selected or re-provisioned', async () => {
  const nativeFetch = globalThis.fetch;
  const email = `disabled-owner-${crypto.randomUUID()}@hotel.vn`;
  const localId = 43;
  const otaId = 943;
  const now = Date.now();
  testDb.prepare(`
    INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, created_at, updated_at)
    VALUES (?, ?, 'Disabled Hotel', ?, 'free', 'active', ?, ?)
  `).run(localId, otaId, `disabled-${crypto.randomUUID()}`, now, now);
  testDb.prepare(`
    INSERT INTO mkt_users
      (email, hotel_id, ota_owner_id, role, display_name, status, created_at, updated_at)
    VALUES (?, ?, 943, 'owner', 'Disabled Owner', 'disabled', ?, ?)
  `).run(email, localId, now, now);

  const app = express();
  app.set('trust proxy', false);
  app.use(express.json());
  app.use('/api/auth', authModule.default);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  globalThis.fetch = authorityResponse({
    success: true,
    owner: { id: 943, email, fullName: 'Disabled Owner' },
    hotels: [{ id: otaId, name: 'Disabled Hotel', status: 'active' }],
  });
  try {
    const response = await nativeFetch(`http://127.0.0.1:${address.port}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'correct', hotel_id: otaId }),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json() as any).code, 'PROPERTY_NOT_ELIGIBLE');
    const rows = testDb.prepare(`SELECT COUNT(*) AS total FROM mkt_users WHERE email = ? AND hotel_id = ?`)
      .get(email, localId) as { total: number };
    assert.equal(rows.total, 1);
  } finally {
    globalThis.fetch = nativeFetch;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    testDb.prepare(`DELETE FROM mkt_users WHERE email = ?`).run(email);
    testDb.prepare(`DELETE FROM mkt_hotels WHERE id = ?`).run(localId);
  }
});
