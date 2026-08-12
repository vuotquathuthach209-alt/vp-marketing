import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-mkt-hotel-auth-'));
process.env.NODE_ENV = 'test';
process.env.VP_MARKETING_DATA_DIR = dataDir;

let verifyHotelCredentials: typeof import('../src/routes/auth').verifyHotelCredentials;
let testDb: any;

before(async () => {
  testDb = (await import('../src/db')).db;
  ({ verifyHotelCredentials } = await import('../src/routes/auth'));
});

after(() => {
  testDb?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function authorityResponse(body: unknown, status = 200) {
  return (async () => Response.json(body, { status })) as typeof fetch;
}

test('canonical authority normalizes identity and never returns its session tokens', async () => {
  let submitted: any;
  const fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    assert.equal(String(input), 'https://sondervn.com/api/hotel/auth/login');
    assert.equal(init?.redirect, 'error');
    submitted = JSON.parse(String(init?.body));
    return Response.json({
      success: true,
      token: 'must-not-be-returned',
      refreshToken: 'must-not-be-returned',
      owner: { id: '17', email: 'owner@hotel.vn', fullName: 'Hotel Owner' },
      hotels: [
        { id: '25', status: 'active' },
        { id: '26', status: 'pending' },
        { id: '27', status: 'suspended' },
      ],
    });
  }) as typeof fetch;
  const result = await verifyHotelCredentials(' OWNER@HOTEL.VN ', 'secret', fetchImpl);
  assert.deepEqual(submitted, { email: 'owner@hotel.vn', password: 'secret' });
  assert.deepEqual(result, {
    ota_owner_id: 17,
    email: 'owner@hotel.vn',
    full_name: 'Hotel Owner',
    hotel_ids: [25, 26],
  });
  assert.equal(JSON.stringify(result).includes('must-not-be-returned'), false);
});

test('invalid credentials stay indistinguishable while authority failures return a stable outage', async () => {
  assert.equal(await verifyHotelCredentials(
    'owner@hotel.vn', 'bad', authorityResponse({ success: false }, 401),
  ), null);
  await assert.rejects(
    () => verifyHotelCredentials('owner@hotel.vn', 'secret', authorityResponse({ error: 'boom' }, 500)),
    /HOTEL_AUTHORITY_UNAVAILABLE/,
  );
});

test('authority URL and response identity fail closed', async () => {
  await assert.rejects(
    () => verifyHotelCredentials('owner@hotel.vn', 'secret', authorityResponse({ success: true }), {
      HOTEL_AUTH_URL: 'https://attacker.invalid/login',
    } as NodeJS.ProcessEnv),
    /HOTEL_AUTHORITY_NOT_CONFIGURED/,
  );
  await assert.rejects(
    () => verifyHotelCredentials('owner@hotel.vn', 'secret', authorityResponse({
      success: true,
      owner: { id: '17', email: 'other@hotel.vn', fullName: 'Other' },
      hotels: [{ id: '25', status: 'active' }],
    })),
    /HOTEL_AUTHORITY_INVALID_RESPONSE/,
  );
});
