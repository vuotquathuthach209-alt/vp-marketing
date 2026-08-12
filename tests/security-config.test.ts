import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertSecureRuntimeConfig } from '../src/config';

test('development can use local-only defaults', () => {
  assert.doesNotThrow(() => assertSecureRuntimeConfig({ NODE_ENV: 'development' }));
});

test('production refuses default or missing authentication secrets', () => {
  assert.throws(
    () => assertSecureRuntimeConfig({ NODE_ENV: 'production' }),
    /Refusing insecure production startup/,
  );
  assert.throws(
    () => assertSecureRuntimeConfig({
      NODE_ENV: 'production',
      ADMIN_PASSWORD: 'change-me-now',
      JWT_SECRET: 'dev-secret-change-me',
    }),
    /Refusing insecure production startup/,
  );
});

test('production accepts strong independently supplied secrets', () => {
  assert.doesNotThrow(() => assertSecureRuntimeConfig({
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 'a-strong-admin-password-for-runtime',
    JWT_SECRET: 'a-strong-jwt-signing-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
  }));
});

test('production cannot re-enable frozen legacy schedulers during Phase 0', () => {
  assert.throws(() => assertSecureRuntimeConfig({
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 'a-strong-admin-password-for-runtime',
    JWT_SECRET: 'a-strong-jwt-signing-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
    OCCUPANCY_DESK_MODE: 'false',
  }), /OCCUPANCY_DESK_MODE/);
});

test('production sales bridge is either disabled or configured as a complete HTTPS pair', () => {
  const base = {
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 'a-strong-admin-password-for-runtime',
    JWT_SECRET: 'a-strong-jwt-signing-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
  };
  assert.throws(
    () => assertSecureRuntimeConfig({ ...base, SALES_BRIDGE_REQUIRED: 'true' }),
    /Sales bridge is required/,
  );
  assert.throws(
    () => assertSecureRuntimeConfig({ ...base, PMS_INBOUND_URL: 'https://pms.example' }),
    /configured together/,
  );
  assert.throws(
    () => assertSecureRuntimeConfig({
      ...base,
      PMS_INBOUND_URL: 'http://pms.example',
      MKT_API_SECRET: 'a-strong-marketing-secret-with-32-characters',
    }),
    /HTTPS/,
  );
  assert.doesNotThrow(() => assertSecureRuntimeConfig({
    ...base,
    PMS_INBOUND_URL: 'https://pms.example',
    MKT_API_SECRET: 'a-strong-marketing-secret-with-more-than-32-characters',
  }));
});
