import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

/**
 * Dynamic config: đọc DB settings trước, fallback env, fallback default.
 * Admin có thể thay đổi tất cả config từ UI mà không cần Railway.
 */
function dbGet(key: string): string {
  try {
    // Lazy import to avoid circular dependency (config loads before db)
    const { getSetting } = require('./db');
    return getSetting(key) || '';
  } catch { return ''; }
}

/** Read from DB first, then env, then default */
function cfg(dbKey: string, envKey: string, defaultVal: string = ''): string {
  return dbGet(dbKey) || process.env[envKey] || defaultVal;
}

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  adminPassword: process.env.ADMIN_PASSWORD || 'change-me-now',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  tz: process.env.TZ || 'Asia/Ho_Chi_Minh',

  // AI Keys — DB settings trước, env fallback
  get anthropicApiKey() { return cfg('anthropic_api_key', 'ANTHROPIC_API_KEY'); },
  get falApiKey() { return cfg('fal_api_key', 'FAL_API_KEY'); },

  // Facebook
  get fbAppId() { return cfg('fb_app_id', 'FB_APP_ID'); },
  get fbAppSecret() { return cfg('fb_app_secret', 'FB_APP_SECRET'); },

  // Public base URL (for callback URLs, email links, FB data-deletion status page)
  // Security boundary for OAuth/webhook/deletion callbacks. This origin must
  // be immutable for the process lifetime and may not be overridden by a
  // tenant/global DB setting.
  get publicUrl() { return (process.env.PUBLIC_URL || 'https://app.sondervn.com').replace(/\/+$/, ''); },

  // VNPay
  get vnpTmnCode() { return cfg('vnp_tmn_code', 'VNP_TMN_CODE'); },
  get vnpHashSecret() { return cfg('vnp_hash_secret', 'VNP_HASH_SECRET'); },
  vnpUrl: process.env.VNP_URL || 'https://sandbox.vnpayment.vn/paymentv2/vnapigw.html',
  get vnpReturnUrl() { return cfg('vnp_return_url', 'VNP_RETURN_URL', 'http://localhost:3000/api/payment/vnpay-return'); },

  // MoMo
  get momoPartnerCode() { return cfg('momo_partner_code', 'MOMO_PARTNER_CODE'); },
  get momoAccessKey() { return cfg('momo_access_key', 'MOMO_ACCESS_KEY'); },
  get momoSecretKey() { return cfg('momo_secret_key', 'MOMO_SECRET_KEY'); },
  momoEndpoint: process.env.MOMO_ENDPOINT || 'https://test-payment.momo.vn/v2/gateway/api/create',
  get momoReturnUrl() { return cfg('momo_return_url', 'MOMO_RETURN_URL', 'http://localhost:3000/api/payment/momo-return'); },
  get momoIpnUrl() { return cfg('momo_ipn_url', 'MOMO_IPN_URL', 'http://localhost:3000/api/payment/momo-ipn'); },

  // Email (SMTP)
  get smtpHost() { return cfg('smtp_host', 'SMTP_HOST', 'smtp.gmail.com'); },
  get smtpPort() { return parseInt(cfg('smtp_port', 'SMTP_PORT', '587')); },
  get smtpUser() { return cfg('smtp_user', 'SMTP_USER'); },
  get smtpPass() { return cfg('smtp_pass', 'SMTP_PASS'); },
  get smtpFrom() { return cfg('smtp_from', 'SMTP_FROM', 'VP Marketing <noreply@sondervn.com>'); },

  dataDir: path.resolve(process.env.VP_MARKETING_DATA_DIR || path.join(process.cwd(), 'data')),
  mediaDir: path.resolve(process.env.VP_MARKETING_DATA_DIR || path.join(process.cwd(), 'data'), 'media'),
  uploadsDir: path.resolve(process.env.VP_MARKETING_DATA_DIR || path.join(process.cwd(), 'data'), 'uploads'),
  dbPath: path.resolve(process.env.VP_MARKETING_DATA_DIR || path.join(process.cwd(), 'data'), 'db.sqlite'),
};

const DEFAULT_ADMIN_PASSWORDS = new Set(['', 'change-me-now', 'admin', 'password']);
const DEFAULT_JWT_SECRETS = new Set([
  '',
  'dev-secret-change-me',
  'secret',
  'changeme',
  'replace-with-random-long-string-at-least-32-chars',
]);

/**
 * Production must never boot with development authentication credentials.
 * Keep this check environment-only: these two values protect process startup
 * and must not depend on mutable application settings.
 */
export function assertSecureRuntimeConfig(env: NodeJS.ProcessEnv = process.env): void {
  if ((env.NODE_ENV || 'development') !== 'production') return;

  const adminPassword = env.ADMIN_PASSWORD || '';
  const jwtSecret = env.JWT_SECRET || '';
  const errors: string[] = [];

  if (adminPassword.length < 16 || DEFAULT_ADMIN_PASSWORDS.has(adminPassword.toLowerCase())) {
    errors.push('ADMIN_PASSWORD must be a non-default value with at least 16 characters');
  }
  if (jwtSecret.length < 32 || DEFAULT_JWT_SECRETS.has(jwtSecret.toLowerCase())) {
    errors.push('JWT_SECRET must be a non-default value with at least 32 characters');
  }
  if (adminPassword && jwtSecret && adminPassword === jwtSecret) {
    errors.push('ADMIN_PASSWORD and JWT_SECRET must be different values');
  }

  const pmsInboundUrl = (env.PMS_INBOUND_URL || '').trim();
  const publicUrl = (env.PUBLIC_URL || '').trim();
  const marketingSecret = (env.MKT_API_SECRET || '').trim();
  const localPrivacyHashSecret = env.MKT_PRIVACY_SUBJECT_HASH_SECRET || '';
  const salesBridgeRequired = String(env.SALES_BRIDGE_REQUIRED || '').toLowerCase() === 'true';
  const occupancyDeskMode = !/^(0|false|no)$/i.test(env.OCCUPANCY_DESK_MODE || 'true');
  if (!occupancyDeskMode) {
    errors.push('OCCUPANCY_DESK_MODE must remain enabled in the Phase 0 production runtime');
  }
  try {
    const parsedPublicUrl = new URL(publicUrl);
    if (parsedPublicUrl.protocol !== 'https:' || parsedPublicUrl.origin !== publicUrl.replace(/\/+$/, '')) {
      errors.push('PUBLIC_URL must be an HTTPS origin without a path');
    }
  } catch {
    errors.push('PUBLIC_URL must be configured as the canonical HTTPS origin');
  }
  if (salesBridgeRequired && (!pmsInboundUrl || !marketingSecret)) {
    errors.push('Sales bridge is required but PMS_INBOUND_URL/MKT_API_SECRET are missing');
  }
  if (!!pmsInboundUrl !== !!marketingSecret) {
    errors.push('PMS_INBOUND_URL and MKT_API_SECRET must be configured together');
  }
  if (marketingSecret && marketingSecret.length < 32) {
    errors.push('MKT_API_SECRET must contain at least 32 characters');
  }
  if (Buffer.byteLength(localPrivacyHashSecret, 'utf8') < 32) {
    errors.push('MKT_PRIVACY_SUBJECT_HASH_SECRET must contain at least 32 bytes');
  }
  if (localPrivacyHashSecret && localPrivacyHashSecret === marketingSecret) {
    errors.push('MKT_PRIVACY_SUBJECT_HASH_SECRET must be independent from MKT_API_SECRET');
  }
  if (pmsInboundUrl) {
    try {
      if (new URL(pmsInboundUrl).protocol !== 'https:') {
        errors.push('PMS_INBOUND_URL must use HTTPS in production');
      }
    } catch {
      errors.push('PMS_INBOUND_URL must be a valid HTTPS URL');
    }
  }

  const metaAppId = (env.META_APP_ID || env.FB_APP_ID || '').trim();
  const metaAppSecret = (env.META_APP_SECRET || env.FB_APP_SECRET || '').trim();
  const metaWebhookVerifyToken = (env.META_WEBHOOK_VERIFY_TOKEN || '').trim();
  const metaFacebookLoginConfigId = (env.META_FACEBOOK_LOGIN_CONFIG_ID || '').trim();
  const metaInstagramLoginConfigId = (env.META_INSTAGRAM_LOGIN_CONFIG_ID || '').trim();
  const channelEncryptionKey = (env.CHANNEL_TOKEN_ENCRYPTION_KEY || '').trim();
  if (metaAppId || metaAppSecret || metaWebhookVerifyToken
      || metaFacebookLoginConfigId || metaInstagramLoginConfigId) {
    if (!metaAppId || !metaAppSecret
        || (!metaFacebookLoginConfigId && !metaInstagramLoginConfigId)
        || Buffer.byteLength(metaWebhookVerifyToken, 'utf8') < 32
        || Buffer.byteLength(channelEncryptionKey, 'utf8') < 32) {
      errors.push('Meta OAuth requires app id, app secret, at least one provider-specific Login for Business configuration id, a 32-byte webhook verify token, and a 32-byte channel encryption key');
    }
  }

  try {
    const hotelAuthUrl = new URL(env.HOTEL_AUTH_URL || 'https://sondervn.com/api/hotel/auth/login');
    if (hotelAuthUrl.protocol !== 'https:' || hotelAuthUrl.hostname !== 'sondervn.com'
        || hotelAuthUrl.pathname !== '/api/hotel/auth/login'
        || hotelAuthUrl.username || hotelAuthUrl.password || hotelAuthUrl.search || hotelAuthUrl.hash) {
      errors.push('HOTEL_AUTH_URL must be the canonical Sonder HTTPS hotel login endpoint');
    }
  } catch {
    errors.push('HOTEL_AUTH_URL must be the canonical Sonder HTTPS hotel login endpoint');
  }

  if (errors.length > 0) {
    throw new Error(`Refusing insecure production startup: ${errors.join('; ')}`);
  }
}
