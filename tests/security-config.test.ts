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
    MKT_API_SECRET: 'a-strong-marketing-secret-with-more-than-32-characters',
    MARKETING_AUTH_SECRET: 'a-different-hotel-auth-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
    PUBLIC_URL: 'https://app.sondervn.com',
  }));
});

test('production cannot re-enable frozen legacy schedulers during Phase 0', () => {
  assert.throws(() => assertSecureRuntimeConfig({
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 'a-strong-admin-password-for-runtime',
    JWT_SECRET: 'a-strong-jwt-signing-secret-with-more-than-32-characters',
    MKT_API_SECRET: 'a-strong-marketing-secret-with-more-than-32-characters',
    MARKETING_AUTH_SECRET: 'a-different-hotel-auth-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
    PUBLIC_URL: 'https://app.sondervn.com',
    OCCUPANCY_DESK_MODE: 'false',
  }), /OCCUPANCY_DESK_MODE/);
});

test('production sales bridge is either disabled or configured as a complete HTTPS pair', () => {
  const base = {
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 'a-strong-admin-password-for-runtime',
    JWT_SECRET: 'a-strong-jwt-signing-secret-with-more-than-32-characters',
    MKT_API_SECRET: 'a-strong-marketing-secret-with-more-than-32-characters',
    MARKETING_AUTH_SECRET: 'a-different-hotel-auth-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
    PUBLIC_URL: 'https://app.sondervn.com',
  };
  assert.throws(
    () => assertSecureRuntimeConfig({ ...base, SALES_BRIDGE_REQUIRED: 'true' }),
    /Sales bridge is required/,
  );
  assert.throws(
    () => assertSecureRuntimeConfig({
      ...base,
      PMS_INBOUND_URL: 'https://pms.example',
      MKT_API_SECRET: '',
    }),
    /requires MKT_API_SECRET/,
  );
  assert.throws(
    () => assertSecureRuntimeConfig({
      ...base,
      PMS_INBOUND_URL: 'http://pms.example',
      MKT_API_SECRET: 'a-strong-marketing-secret-with-32-characters',
      MARKETING_AUTH_SECRET: 'a-different-hotel-auth-secret-with-more-than-32-characters',
    }),
    /HTTPS/,
  );
  assert.doesNotThrow(() => assertSecureRuntimeConfig({
    ...base,
    PMS_INBOUND_URL: 'https://pms.example',
    MKT_API_SECRET: 'a-strong-marketing-secret-with-more-than-32-characters',
    MARKETING_AUTH_SECRET: 'a-different-hotel-auth-secret-with-more-than-32-characters',
  }));
});

test('production pins hotel authentication to the signed internal Sonder endpoint', () => {
  const base = {
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 'a-strong-admin-password-for-runtime',
    JWT_SECRET: 'a-strong-jwt-signing-secret-with-more-than-32-characters',
    MKT_API_SECRET: 'a-strong-marketing-secret-with-more-than-32-characters',
    MARKETING_AUTH_SECRET: 'a-different-hotel-auth-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
    PUBLIC_URL: 'https://app.sondervn.com',
  };
  assert.throws(
    () => assertSecureRuntimeConfig({ ...base, MARKETING_AUTH_SECRET: '' }),
    /MARKETING_AUTH_SECRET.*signed hotel authentication/,
  );
  assert.throws(
    () => assertSecureRuntimeConfig({ ...base, MARKETING_AUTH_SECRET: base.MKT_API_SECRET }),
    /independent from MKT_API_SECRET/,
  );
  assert.throws(
    () => assertSecureRuntimeConfig({
      ...base,
      HOTEL_AUTH_URL: 'https://sondervn.com/api/hotel/auth/login',
    }),
    /canonical signed Sonder hotel-auth endpoint/,
  );
  assert.doesNotThrow(() => assertSecureRuntimeConfig({
    ...base,
    HOTEL_AUTH_URL: 'https://sondervn.com/api/internal/marketing-auth/verify',
  }));
});

test('production binds the Marketing origin to loopback', () => {
  const base = {
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 'a-strong-admin-password-for-runtime',
    JWT_SECRET: 'a-strong-jwt-signing-secret-with-more-than-32-characters',
    MKT_API_SECRET: 'a-strong-marketing-secret-with-more-than-32-characters',
    MARKETING_AUTH_SECRET: 'a-different-hotel-auth-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
    PUBLIC_URL: 'https://app.sondervn.com',
  };
  assert.throws(() => assertSecureRuntimeConfig({ ...base, BIND_HOST: '0.0.0.0' }), /BIND_HOST/);
  assert.doesNotThrow(() => assertSecureRuntimeConfig({ ...base, BIND_HOST: '127.0.0.1' }));
});

test('production requires one canonical HTTPS public origin', () => {
  const base = {
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 'a-strong-admin-password-for-runtime',
    JWT_SECRET: 'a-strong-jwt-signing-secret-with-more-than-32-characters',
    MKT_API_SECRET: 'a-strong-marketing-secret-with-more-than-32-characters',
    MARKETING_AUTH_SECRET: 'a-different-hotel-auth-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
  };
  assert.throws(() => assertSecureRuntimeConfig(base), /PUBLIC_URL/);
  assert.throws(() => assertSecureRuntimeConfig({ ...base, PUBLIC_URL: 'http://app.sondervn.com' }), /PUBLIC_URL/);
  assert.throws(() => assertSecureRuntimeConfig({ ...base, PUBLIC_URL: 'https://app.sondervn.com/path' }), /PUBLIC_URL/);
  assert.doesNotThrow(() => assertSecureRuntimeConfig({ ...base, PUBLIC_URL: 'https://app.sondervn.com' }));
});

test('production Meta OAuth is either disabled or configured as one complete secure set', () => {
  const base = {
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 'a-strong-admin-password-for-runtime',
    JWT_SECRET: 'a-strong-jwt-signing-secret-with-more-than-32-characters',
    MKT_API_SECRET: 'a-strong-marketing-secret-with-more-than-32-characters',
    MARKETING_AUTH_SECRET: 'a-different-hotel-auth-secret-with-more-than-32-characters',
    MKT_PRIVACY_SUBJECT_HASH_SECRET: 'a-stable-local-privacy-hash-secret-with-more-than-32-characters',
    PUBLIC_URL: 'https://app.sondervn.com',
  };
  assert.throws(
    () => assertSecureRuntimeConfig({ ...base, META_APP_ID: 'partial-meta-app' }),
    /Meta OAuth requires/,
  );
  assert.throws(
    () => assertSecureRuntimeConfig({
      ...base,
      META_APP_ID: 'meta-app',
      META_APP_SECRET: 'meta-secret',
      META_FACEBOOK_LOGIN_CONFIG_ID: 'meta-facebook-login-config',
      META_WEBHOOK_VERIFY_TOKEN: 'short',
      CHANNEL_TOKEN_ENCRYPTION_KEY: 'a-strong-channel-encryption-key-at-least-32-bytes',
    }),
    /Meta OAuth requires/,
  );
  assert.doesNotThrow(() => assertSecureRuntimeConfig({
    ...base,
    META_APP_ID: 'meta-app',
    META_APP_SECRET: 'meta-secret',
    META_FACEBOOK_LOGIN_CONFIG_ID: 'meta-facebook-login-config',
    META_WEBHOOK_VERIFY_TOKEN: 'a-strong-meta-webhook-token-at-least-32-bytes',
    CHANNEL_TOKEN_ENCRYPTION_KEY: 'a-strong-channel-encryption-key-at-least-32-bytes',
  }));
});
