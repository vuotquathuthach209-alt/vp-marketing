import crypto from 'node:crypto';
import { db } from '../db';

/**
 * Official channels that Sonder is prepared to integrate with. This is an
 * allowlist, not a claim that OAuth or messaging access has already been
 * approved by the provider.
 */
export const OFFICIAL_CHANNEL_PROVIDERS = [
  'facebook',
  'instagram',
  'zalo',
  'tiktok',
  'whatsapp',
  'google_business',
  'youtube',
] as const;

export type OfficialChannelProvider = typeof OFFICIAL_CHANNEL_PROVIDERS[number];
export type ChannelConnectionStatus =
  | 'pending'
  | 'connected'
  | 'action_required'
  | 'disabled'
  | 'revoked';

type JsonObject = Record<string, unknown>;

interface ProviderRequirement {
  label: string;
  envKeys: string[];
}

interface ProviderDefinition {
  displayName: string;
  authMode: 'oauth';
  approvalRequired: boolean;
  requirements: ProviderRequirement[];
}

const ENCRYPTION_REQUIREMENT: ProviderRequirement = {
  label: 'credential_encryption_key',
  envKeys: ['CHANNEL_TOKEN_ENCRYPTION_KEY'],
};

const META_APP_ID: ProviderRequirement = {
  label: 'app_id',
  envKeys: ['META_APP_ID', 'FB_APP_ID'],
};

const META_APP_SECRET: ProviderRequirement = {
  label: 'app_secret',
  envKeys: ['META_APP_SECRET', 'FB_APP_SECRET'],
};

const META_WEBHOOK_VERIFY_TOKEN: ProviderRequirement = {
  label: 'webhook_verify_token',
  envKeys: ['META_WEBHOOK_VERIFY_TOKEN'],
};

const META_FACEBOOK_LOGIN_CONFIG_ID: ProviderRequirement = {
  label: 'facebook_login_configuration_id',
  envKeys: ['META_FACEBOOK_LOGIN_CONFIG_ID'],
};

const META_INSTAGRAM_LOGIN_CONFIG_ID: ProviderRequirement = {
  label: 'instagram_login_configuration_id',
  envKeys: ['META_INSTAGRAM_LOGIN_CONFIG_ID'],
};

const PROVIDER_DEFINITIONS: Record<OfficialChannelProvider, ProviderDefinition> = {
  facebook: {
    displayName: 'Facebook',
    authMode: 'oauth',
    approvalRequired: true,
    requirements: [META_APP_ID, META_APP_SECRET, META_FACEBOOK_LOGIN_CONFIG_ID, META_WEBHOOK_VERIFY_TOKEN, ENCRYPTION_REQUIREMENT],
  },
  instagram: {
    displayName: 'Instagram',
    authMode: 'oauth',
    approvalRequired: true,
    requirements: [META_APP_ID, META_APP_SECRET, META_INSTAGRAM_LOGIN_CONFIG_ID, META_WEBHOOK_VERIFY_TOKEN, ENCRYPTION_REQUIREMENT],
  },
  zalo: {
    displayName: 'Zalo OA',
    authMode: 'oauth',
    approvalRequired: true,
    requirements: [
      { label: 'app_id', envKeys: ['ZALO_APP_ID'] },
      { label: 'app_secret', envKeys: ['ZALO_APP_SECRET'] },
      ENCRYPTION_REQUIREMENT,
    ],
  },
  tiktok: {
    displayName: 'TikTok Business',
    authMode: 'oauth',
    approvalRequired: true,
    requirements: [
      { label: 'client_key', envKeys: ['TIKTOK_CLIENT_KEY'] },
      { label: 'client_secret', envKeys: ['TIKTOK_CLIENT_SECRET'] },
      ENCRYPTION_REQUIREMENT,
    ],
  },
  whatsapp: {
    displayName: 'WhatsApp Business',
    authMode: 'oauth',
    approvalRequired: true,
    requirements: [
      META_APP_ID,
      META_APP_SECRET,
      { label: 'embedded_signup_config', envKeys: ['WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID'] },
      ENCRYPTION_REQUIREMENT,
    ],
  },
  google_business: {
    displayName: 'Google Business Profile',
    authMode: 'oauth',
    approvalRequired: true,
    requirements: [
      { label: 'client_id', envKeys: ['GOOGLE_CLIENT_ID'] },
      { label: 'client_secret', envKeys: ['GOOGLE_CLIENT_SECRET'] },
      ENCRYPTION_REQUIREMENT,
    ],
  },
  youtube: {
    displayName: 'YouTube',
    authMode: 'oauth',
    approvalRequired: true,
    requirements: [
      { label: 'client_id', envKeys: ['GOOGLE_CLIENT_ID'] },
      { label: 'client_secret', envKeys: ['GOOGLE_CLIENT_SECRET'] },
      ENCRYPTION_REQUIREMENT,
    ],
  },
};

// Additive-only schema. No existing social tables or credentials are migrated:
// doing so without a provider-authorized OAuth exchange would create a false
// connection and could copy legacy plaintext tokens into the new surface.
db.exec(`
  CREATE TABLE IF NOT EXISTS channel_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hotel_id INTEGER NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN (
      'facebook', 'instagram', 'zalo', 'tiktok', 'whatsapp', 'google_business', 'youtube'
    )),
    status TEXT NOT NULL CHECK (status IN (
      'pending', 'connected', 'action_required', 'disabled', 'revoked'
    )),
    external_account_id TEXT NOT NULL,
    external_account_name TEXT,
    scopes_json TEXT NOT NULL DEFAULT '[]',
    property_mapping_json TEXT NOT NULL DEFAULT '{}',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    access_token_ciphertext BLOB,
    access_token_iv BLOB,
    access_token_tag BLOB,
    refresh_token_ciphertext BLOB,
    refresh_token_iv BLOB,
    refresh_token_tag BLOB,
    credential_expires_at INTEGER,
    provider_verified_at INTEGER NOT NULL,
    connected_at INTEGER,
    last_sync_at INTEGER,
    last_error_code TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (hotel_id, provider, external_account_id),
    FOREIGN KEY (hotel_id) REFERENCES mkt_hotels(id)
  );
  CREATE INDEX IF NOT EXISTS idx_channel_connections_tenant_provider
    ON channel_connections(hotel_id, provider, status);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_channel_connections_provider_account
    ON channel_connections(provider, external_account_id);
`);

export interface ProviderReadiness {
  provider: OfficialChannelProvider;
  display_name: string;
  auth_mode: 'oauth';
  configured: boolean;
  approval_required: boolean;
  oauth_implemented: boolean;
  missing: string[];
}

export interface PublicChannelAccount {
  connection_id: number;
  status: ChannelConnectionStatus;
  external_account: {
    id: string;
    name: string | null;
  };
  scopes: string[];
  property_mapping: JsonObject;
  metadata: JsonObject;
  credential_state: 'none' | 'stored_encrypted';
  credential_expires_at: number | null;
  provider_verified_at: number;
  connected_at: number | null;
  last_sync_at: number | null;
  last_error_code: string | null;
  updated_at: number;
}

export interface ChannelInventoryItem {
  provider: OfficialChannelProvider;
  display_name: string;
  status: ChannelConnectionStatus | 'not_connected' | 'not_configured';
  configured: boolean;
  oauth_implemented: boolean;
  connect_available: boolean;
  accounts: PublicChannelAccount[];
}

interface StoredConnectionRow {
  id: number;
  provider: OfficialChannelProvider;
  status: ChannelConnectionStatus;
  external_account_id: string;
  external_account_name: string | null;
  scopes_json: string;
  property_mapping_json: string;
  metadata_json: string;
  has_access_credential: number;
  has_refresh_credential: number;
  credential_expires_at: number | null;
  provider_verified_at: number;
  connected_at: number | null;
  last_sync_at: number | null;
  last_error_code: string | null;
  updated_at: number;
}

export function isOfficialChannelProvider(value: unknown): value is OfficialChannelProvider {
  return typeof value === 'string'
    && (OFFICIAL_CHANNEL_PROVIDERS as readonly string[]).includes(value);
}

function nonEmpty(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasStrongEncryptionKey(env: NodeJS.ProcessEnv): boolean {
  try {
    credentialEncryptionKey(env);
    return true;
  } catch {
    return false;
  }
}

function requirementPresent(requirement: ProviderRequirement, env: NodeJS.ProcessEnv): boolean {
  if (requirement.label === 'credential_encryption_key') return hasStrongEncryptionKey(env);
  if (requirement.label === 'webhook_verify_token') {
    return requirement.envKeys.some((key) => Buffer.byteLength(String(env[key] || ''), 'utf8') >= 32);
  }
  return requirement.envKeys.some((key) => nonEmpty(env[key]));
}

export function getProviderReadiness(
  provider: OfficialChannelProvider,
  env: NodeJS.ProcessEnv = process.env,
): ProviderReadiness {
  const definition = PROVIDER_DEFINITIONS[provider];
  const missing = definition.requirements
    .filter((requirement) => !requirementPresent(requirement, env))
    .map((requirement) => requirement.label);
  return {
    provider,
    display_name: definition.displayName,
    auth_mode: definition.authMode,
    configured: missing.length === 0,
    approval_required: definition.approvalRequired,
    oauth_implemented: provider === 'facebook' || provider === 'instagram',
    missing,
  };
}

export function getAllProviderReadiness(
  env: NodeJS.ProcessEnv = process.env,
): ProviderReadiness[] {
  return OFFICIAL_CHANNEL_PROVIDERS.map((provider) => getProviderReadiness(provider, env));
}

function parseObject(value: string): JsonObject {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function parseScopes(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function publicAccount(row: StoredConnectionRow, now = Date.now()): PublicChannelAccount {
  const hasCredential = Boolean(row.has_access_credential || row.has_refresh_credential);
  const accessExpiredWithoutRefresh = row.credential_expires_at !== null
    && row.credential_expires_at <= now
    && !row.has_refresh_credential;
  const effectiveStatus = row.status === 'connected'
    && (!hasCredential || accessExpiredWithoutRefresh || Boolean(row.last_error_code))
    ? 'action_required'
    : row.status;
  return {
    connection_id: row.id,
    status: effectiveStatus,
    external_account: { id: row.external_account_id, name: row.external_account_name },
    scopes: parseScopes(row.scopes_json),
    property_mapping: parseObject(row.property_mapping_json),
    metadata: parseObject(row.metadata_json),
    credential_state: hasCredential
      ? 'stored_encrypted'
      : 'none',
    credential_expires_at: row.credential_expires_at,
    provider_verified_at: row.provider_verified_at,
    connected_at: row.connected_at,
    last_sync_at: row.last_sync_at,
    last_error_code: row.last_error_code,
    updated_at: row.updated_at,
  };
}

function aggregateStatus(
  accounts: PublicChannelAccount[],
  configured: boolean,
): ChannelInventoryItem['status'] {
  if (accounts.length && !configured) return 'action_required';
  if (accounts.some((account) => account.status === 'action_required')) return 'action_required';
  if (accounts.some((account) => account.status === 'connected')) return 'connected';
  if (accounts.some((account) => account.status === 'pending')) return 'pending';
  if (accounts.some((account) => account.status === 'disabled')) return 'disabled';
  if (accounts.some((account) => account.status === 'revoked')) return 'revoked';
  return configured ? 'not_connected' : 'not_configured';
}

function tenantRows(hotelId: number): StoredConnectionRow[] {
  if (!Number.isSafeInteger(hotelId) || hotelId <= 0) {
    throw new Error('A valid tenant id is required');
  }
  return db.prepare(`
    SELECT
      id, provider, status, external_account_id, external_account_name,
      scopes_json, property_mapping_json, metadata_json,
      CASE WHEN access_token_ciphertext IS NULL THEN 0 ELSE 1 END AS has_access_credential,
      CASE WHEN refresh_token_ciphertext IS NULL THEN 0 ELSE 1 END AS has_refresh_credential,
      credential_expires_at, provider_verified_at, connected_at, last_sync_at, last_error_code, updated_at
    FROM channel_connections
    WHERE hotel_id = ?
    ORDER BY provider ASC, external_account_name COLLATE NOCASE ASC, id ASC
  `).all(hotelId) as StoredConnectionRow[];
}

export function getChannelInventory(
  hotelId: number,
  env: NodeJS.ProcessEnv = process.env,
): ChannelInventoryItem[] {
  const grouped = new Map<OfficialChannelProvider, PublicChannelAccount[]>();
  for (const row of tenantRows(hotelId)) {
    const accounts = grouped.get(row.provider) || [];
    accounts.push(publicAccount(row));
    grouped.set(row.provider, accounts);
  }

  return OFFICIAL_CHANNEL_PROVIDERS.map((provider) => {
    const readiness = getProviderReadiness(provider, env);
    const accounts = grouped.get(provider) || [];
    return {
      provider,
      display_name: readiness.display_name,
      status: aggregateStatus(accounts, readiness.configured),
      configured: readiness.configured,
      oauth_implemented: readiness.oauth_implemented,
      connect_available: readiness.configured && readiness.oauth_implemented,
      accounts,
    };
  });
}

export function getChannelStatus(
  hotelId: number,
  provider: OfficialChannelProvider,
  env: NodeJS.ProcessEnv = process.env,
): ChannelInventoryItem {
  return getChannelInventory(hotelId, env).find((item) => item.provider === provider)!;
}

function credentialEncryptionKey(env: NodeJS.ProcessEnv): Buffer {
  const raw = String(env.CHANNEL_TOKEN_ENCRYPTION_KEY || '').trim();
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  if (raw) {
    try {
      const decoded = Buffer.from(raw, 'base64');
      if (decoded.length === 32 && decoded.toString('base64').replace(/=+$/u, '') === raw.replace(/=+$/u, '')) {
        return decoded;
      }
    } catch {
      // Continue to the strong passphrase form below.
    }
  }
  if (Buffer.byteLength(raw, 'utf8') >= 32) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  throw new Error('CHANNEL_TOKEN_ENCRYPTION_KEY must contain at least 32 bytes');
}

function encryptCredential(value: string, aad: string, env: NodeJS.ProcessEnv) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', credentialEncryptionKey(env), iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

const SENSITIVE_METADATA_KEY = /(token|secret|password|cookie|authorization|credential|api[_-]?key)/iu;

function safeJsonValue(value: unknown, label: string, depth = 0): unknown {
  if (depth > 5) throw new Error(`${label} is nested too deeply`);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((item) => safeJsonValue(item, label, depth + 1));
  if (value && typeof value === 'object') {
    const result: JsonObject = {};
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_METADATA_KEY.test(key)) {
        throw new Error(`${label} must not contain secrets or credentials`);
      }
      result[key] = safeJsonValue(item, label, depth + 1);
    }
    return result;
  }
  throw new Error(`${label} contains an unsupported value`);
}

function safeObject(value: unknown, label: string): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  const result = safeJsonValue(value, label) as JsonObject;
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > 32_768) {
    throw new Error(`${label} is too large`);
  }
  return result;
}

export interface VerifiedOfficialConnectionInput {
  hotelId: number;
  provider: OfficialChannelProvider;
  providerVerifiedAt: number;
  externalAccountId: string;
  externalAccountName?: string | null;
  scopes?: string[];
  propertyMapping?: JsonObject;
  metadata?: JsonObject;
  accessToken?: string;
  refreshToken?: string;
  credentialExpiresAt?: number | null;
}

/**
 * Persistence seam for a future verified OAuth callback. It is deliberately
 * not exposed by the HTTP router. Plaintext credentials can only enter here,
 * require provider configuration plus a dedicated encryption key, and are
 * written only as AES-256-GCM ciphertext.
 */
export function saveVerifiedOfficialConnection(
  input: VerifiedOfficialConnectionInput,
  env: NodeJS.ProcessEnv = process.env,
): PublicChannelAccount {
  if (!Number.isSafeInteger(input.hotelId) || input.hotelId <= 0) {
    throw new Error('A valid tenant id is required');
  }
  if (!isOfficialChannelProvider(input.provider)) throw new Error('Unsupported provider');
  const now = Date.now();
  if (!Number.isSafeInteger(input.providerVerifiedAt) || input.providerVerifiedAt <= 0) {
    throw new Error('Provider verification timestamp is required');
  }
  if (input.providerVerifiedAt > now + 5 * 60_000) {
    throw new Error('Provider verification timestamp cannot be in the future');
  }
  if (!getProviderReadiness(input.provider, env).configured) {
    throw new Error('Official provider configuration is incomplete');
  }

  const externalAccountId = String(input.externalAccountId || '').trim();
  if (!externalAccountId || externalAccountId.length > 255) {
    throw new Error('A valid external account id is required');
  }
  const externalAccountName = input.externalAccountName == null
    ? null
    : String(input.externalAccountName).trim().slice(0, 255) || null;
  const scopes = [...new Set((input.scopes || []).map((scope) => String(scope).trim()).filter(Boolean))]
    .sort();
  if (!scopes.length || scopes.length > 100 || scopes.some((scope) => scope.length > 200)) {
    throw new Error('Verified provider scopes are required and must be bounded');
  }
  const propertyMapping = safeObject(input.propertyMapping || {}, 'property mapping');
  const metadata = safeObject(input.metadata || {}, 'metadata');
  if (!nonEmpty(input.accessToken)) {
    throw new Error('A verified access credential is required');
  }
  if (input.credentialExpiresAt != null
    && (!Number.isSafeInteger(input.credentialExpiresAt) || input.credentialExpiresAt <= now)) {
    throw new Error('Credential expiry must be in the future');
  }
  const aad = `${input.hotelId}:${input.provider}:${externalAccountId}`;
  const access = input.accessToken ? encryptCredential(input.accessToken, aad, env) : null;
  const refresh = input.refreshToken ? encryptCredential(input.refreshToken, aad, env) : null;

  db.prepare(`
    INSERT INTO channel_connections (
      hotel_id, provider, status, external_account_id, external_account_name,
      scopes_json, property_mapping_json, metadata_json,
      access_token_ciphertext, access_token_iv, access_token_tag,
      refresh_token_ciphertext, refresh_token_iv, refresh_token_tag,
      credential_expires_at, provider_verified_at, connected_at, created_at, updated_at
    ) VALUES (?, ?, 'connected', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(hotel_id, provider, external_account_id) DO UPDATE SET
      status = 'connected',
      external_account_name = excluded.external_account_name,
      scopes_json = excluded.scopes_json,
      property_mapping_json = excluded.property_mapping_json,
      metadata_json = excluded.metadata_json,
      access_token_ciphertext = excluded.access_token_ciphertext,
      access_token_iv = excluded.access_token_iv,
      access_token_tag = excluded.access_token_tag,
      refresh_token_ciphertext = excluded.refresh_token_ciphertext,
      refresh_token_iv = excluded.refresh_token_iv,
      refresh_token_tag = excluded.refresh_token_tag,
      credential_expires_at = excluded.credential_expires_at,
      provider_verified_at = excluded.provider_verified_at,
      connected_at = COALESCE(channel_connections.connected_at, excluded.connected_at),
      last_error_code = NULL,
      updated_at = excluded.updated_at
  `).run(
    input.hotelId,
    input.provider,
    externalAccountId,
    externalAccountName,
    JSON.stringify(scopes),
    JSON.stringify(propertyMapping),
    JSON.stringify(metadata),
    access?.ciphertext || null,
    access?.iv || null,
    access?.tag || null,
    refresh?.ciphertext || null,
    refresh?.iv || null,
    refresh?.tag || null,
    input.credentialExpiresAt ?? null,
    input.providerVerifiedAt,
    now,
    now,
    now,
  );

  return getChannelStatus(input.hotelId, input.provider, env).accounts
    .find((account) => account.external_account.id === externalAccountId)!;
}
