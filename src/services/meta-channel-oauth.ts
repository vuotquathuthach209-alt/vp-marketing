import crypto from 'node:crypto';
import { db } from '../db';
import { config } from '../config';
import { saveVerifiedOfficialConnection } from './channel-connections';
import { queueLeadCapture } from './sonder-sales-bridge';

export type MetaProvider = 'facebook' | 'instagram';

export interface MetaActor {
  hotelId: number;
  actorKey: string;
}

interface MetaCandidate {
  id: string;
  name: string;
  page_id: string;
  account_type: 'page' | 'professional';
}

interface MetaPage {
  id: string;
  name?: string;
  access_token?: string;
  tasks?: string[];
  instagram_business_account?: { id?: string; name?: string; username?: string };
}

interface MetaSessionRow {
  id: number;
  hotel_id: number;
  actor_key: string;
  provider: MetaProvider;
  status: string;
  candidates_json: string | null;
  user_token_ciphertext: Buffer | null;
  user_token_iv: Buffer | null;
  user_token_tag: Buffer | null;
  scopes_json: string | null;
  expires_at: number;
}

const STATE_TTL_MS = 10 * 60_000;
const GRAPH_TIMEOUT_MS = 12_000;
const MAX_GRAPH_RESPONSE_BYTES = 1_000_000;
const REQUIRED_SCOPES: Record<MetaProvider, string[]> = {
  // pages_read_engagement is deliberately excluded until Conversations history
  // is implemented and can be justified separately during App Review.
  facebook: ['pages_show_list', 'pages_manage_metadata', 'pages_messaging'],
  instagram: ['pages_show_list', 'pages_manage_metadata', 'instagram_basic', 'instagram_manage_messages'],
};

function loginConfigId(provider: MetaProvider, env: NodeJS.ProcessEnv): string {
  return String(provider === 'facebook'
    ? env.META_FACEBOOK_LOGIN_CONFIG_ID
    : env.META_INSTAGRAM_LOGIN_CONFIG_ID).trim();
}

db.exec(`
CREATE TABLE IF NOT EXISTS meta_oauth_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  state_hash TEXT NOT NULL UNIQUE,
  selection_token_hash TEXT UNIQUE,
  hotel_id INTEGER NOT NULL,
  actor_key TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('facebook', 'instagram')),
  status TEXT NOT NULL CHECK (status IN (
    'pending_auth', 'exchanging', 'pending_selection', 'selecting', 'completed', 'failed'
  )),
  candidates_json TEXT,
  user_token_ciphertext BLOB,
  user_token_iv BLOB,
  user_token_tag BLOB,
  scopes_json TEXT,
  error_code TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  completed_at INTEGER,
  FOREIGN KEY (hotel_id) REFERENCES mkt_hotels(id)
);
CREATE INDEX IF NOT EXISTS idx_meta_oauth_expiry ON meta_oauth_sessions(expires_at, status);

CREATE TABLE IF NOT EXISTS meta_webhook_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delivery_digest TEXT NOT NULL UNIQUE,
  object_type TEXT NOT NULL,
  entry_count INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  received_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS meta_webhook_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_digest TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL CHECK (provider IN ('facebook', 'instagram')),
  connection_id INTEGER,
  tenant_id INTEGER,
  event_kind TEXT NOT NULL DEFAULT 'message',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'projected', 'failed')),
  outbox_id INTEGER,
  last_error_code TEXT,
  received_at INTEGER NOT NULL,
  projected_at INTEGER,
  FOREIGN KEY (connection_id) REFERENCES channel_connections(id),
  FOREIGN KEY (tenant_id) REFERENCES mkt_hotels(id)
);
CREATE INDEX IF NOT EXISTS idx_meta_webhook_events_status
  ON meta_webhook_events(status, received_at, id);
`);

function metaAppId(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.META_APP_ID || env.FB_APP_ID || '').trim();
}

function metaAppSecret(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.META_APP_SECRET || env.FB_APP_SECRET || '').trim();
}

export function metaGraphVersion(env: NodeJS.ProcessEnv = process.env): string {
  const value = String(env.META_GRAPH_VERSION || 'v26.0').trim();
  if (!/^v\d+\.\d+$/u.test(value)) throw new Error('META_GRAPH_VERSION is invalid');
  return value;
}

function encryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const raw = String(env.CHANNEL_TOKEN_ENCRYPTION_KEY || '').trim();
  if (/^[0-9a-f]{64}$/iu.test(raw)) return Buffer.from(raw, 'hex');
  try {
    const decoded = Buffer.from(raw, 'base64');
    if (raw && decoded.length === 32 && decoded.toString('base64').replace(/=+$/u, '') === raw.replace(/=+$/u, '')) {
      return decoded;
    }
  } catch { /* try passphrase */ }
  if (Buffer.byteLength(raw, 'utf8') >= 32) return crypto.createHash('sha256').update(raw).digest();
  throw new Error('CHANNEL_TOKEN_ENCRYPTION_KEY is invalid');
}

function encryptPendingToken(value: string, sessionId: number, env = process.env) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(env), iv);
  cipher.setAAD(Buffer.from(`meta-oauth:${sessionId}`, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

function decryptPendingToken(row: MetaSessionRow, env = process.env): string {
  if (!row.user_token_ciphertext || !row.user_token_iv || !row.user_token_tag) throw new Error('OAUTH_TOKEN_MISSING');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(env), row.user_token_iv);
  decipher.setAAD(Buffer.from(`meta-oauth:${row.id}`, 'utf8'));
  decipher.setAuthTag(row.user_token_tag);
  return Buffer.concat([decipher.update(row.user_token_ciphertext), decipher.final()]).toString('utf8');
}

function digest(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function applyAppSecretProof(url: URL, token: string, env: NodeJS.ProcessEnv): void {
  const appsecretTime = Math.floor(Date.now() / 1000).toString();
  const proof = crypto.createHmac('sha256', metaAppSecret(env))
    .update(`${token}|${appsecretTime}`, 'utf8')
    .digest('hex');
  url.searchParams.set('appsecret_time', appsecretTime);
  url.searchParams.set('appsecret_proof', proof);
}

function validActor(actor: MetaActor): void {
  if (!Number.isSafeInteger(actor.hotelId) || actor.hotelId <= 0 || !actor.actorKey || actor.actorKey.length > 200) {
    throw new Error('INVALID_META_ACTOR');
  }
}

export function metaCallbackUrl(): string {
  return `${config.publicUrl}/api/channels/oauth/meta/callback`;
}

export function metaProviderForState(state: string): MetaProvider | null {
  if (!state || state.length > 256) return null;
  const row = db.prepare(`
    SELECT provider FROM meta_oauth_sessions
     WHERE state_hash = ? AND status = 'pending_auth' AND expires_at > ? LIMIT 1
  `).get(digest(state), Date.now()) as { provider?: MetaProvider } | undefined;
  return row?.provider === 'facebook' || row?.provider === 'instagram' ? row.provider : null;
}

/** Consume a provider-denied callback so the same state can never be reused. */
export function denyMetaOAuth(state: string, expectedActor: MetaActor): MetaProvider | null {
  if (!state || state.length > 256) return null;
  validActor(expectedActor);
  const stateHash = digest(state);
  const row = db.prepare(`
    SELECT provider FROM meta_oauth_sessions
     WHERE state_hash = ? AND hotel_id = ? AND actor_key = ?
       AND status = 'pending_auth' AND expires_at > ? LIMIT 1
  `).get(stateHash, expectedActor.hotelId, expectedActor.actorKey, Date.now()) as { provider?: MetaProvider } | undefined;
  if (row?.provider !== 'facebook' && row?.provider !== 'instagram') return null;
  const consumed = db.prepare(`
    UPDATE meta_oauth_sessions
       SET status = 'failed', error_code = 'META_AUTH_DENIED'
     WHERE state_hash = ? AND hotel_id = ? AND actor_key = ? AND status = 'pending_auth'
  `).run(stateHash, expectedActor.hotelId, expectedActor.actorKey);
  return consumed.changes === 1 ? row.provider : null;
}

function initiatingActorIsLive(row: MetaSessionRow): boolean {
  if (row.actor_key === 'superadmin') {
    return Boolean(db.prepare(`SELECT 1 FROM mkt_hotels WHERE id = ? AND status = 'active'`).get(row.hotel_id));
  }
  const match = /^user:(\d+)$/u.exec(row.actor_key);
  if (!match) return false;
  const userId = Number(match[1]);
  if (!Number.isSafeInteger(userId) || userId <= 0) return false;
  return Boolean(db.prepare(`
    SELECT 1
      FROM mkt_users u
      JOIN mkt_hotels h ON h.id = u.hotel_id
     WHERE u.id = ? AND u.hotel_id = ?
       AND u.status = 'active' AND h.status = 'active'
       AND u.role = 'owner'
     LIMIT 1
  `).get(userId, row.hotel_id));
}

export function beginMetaOAuth(provider: MetaProvider, actor: MetaActor, env = process.env) {
  validActor(actor);
  const appId = metaAppId(env);
  const appSecret = metaAppSecret(env);
  const providerLoginConfigId = loginConfigId(provider, env);
  const webhookVerifyToken = String(env.META_WEBHOOK_VERIFY_TOKEN || '').trim();
  encryptionKey(env);
  if (!appId || !appSecret || !providerLoginConfigId
      || Buffer.byteLength(webhookVerifyToken, 'utf8') < 32) {
    throw new Error('META_NOT_CONFIGURED');
  }
  const now = Date.now();
  db.prepare(`DELETE FROM meta_oauth_sessions WHERE expires_at < ?`).run(now - 24 * 60 * 60_000);
  const state = crypto.randomBytes(32).toString('base64url');
  db.prepare(`
    INSERT INTO meta_oauth_sessions
      (state_hash, hotel_id, actor_key, provider, status, created_at, expires_at)
    VALUES (?, ?, ?, ?, 'pending_auth', ?, ?)
  `).run(digest(state), actor.hotelId, actor.actorKey, provider, now, now + STATE_TTL_MS);
  const url = new URL(`https://www.facebook.com/${metaGraphVersion(env)}/dialog/oauth`);
  url.searchParams.set('client_id', appId);
  url.searchParams.set('redirect_uri', metaCallbackUrl());
  url.searchParams.set('state', state);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('config_id', providerLoginConfigId);
  // Reauthorization refreshes data access after an expired/revoked grant while
  // still showing only the permissions in the reviewed Login configuration.
  url.searchParams.set('auth_type', 'reauthorize');
  return { authorization_url: url.toString(), state_expires_at: now + STATE_TTL_MS };
}

async function boundedJson(response: Response): Promise<any> {
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MAX_GRAPH_RESPONSE_BYTES) throw new Error('META_RESPONSE_TOO_LARGE');
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_GRAPH_RESPONSE_BYTES) throw new Error('META_RESPONSE_TOO_LARGE');
  let body: any;
  try { body = JSON.parse(text); } catch { throw new Error('META_RESPONSE_INVALID'); }
  if (!response.ok || body?.error) throw new Error('META_API_REJECTED');
  return body;
}

async function graphJson(url: URL, init: RequestInit = {}, fetchImpl: typeof fetch = fetch): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GRAPH_TIMEOUT_MS);
  try {
    return await boundedJson(await fetchImpl(url, { ...init, signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

async function exchangeCode(code: string, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch): Promise<string> {
  const version = metaGraphVersion(env);
  const shortUrl = new URL(`https://graph.facebook.com/${version}/oauth/access_token`);
  shortUrl.searchParams.set('client_id', metaAppId(env));
  shortUrl.searchParams.set('client_secret', metaAppSecret(env));
  shortUrl.searchParams.set('redirect_uri', metaCallbackUrl());
  shortUrl.searchParams.set('code', code);
  const short = await graphJson(shortUrl, {}, fetchImpl);
  if (typeof short.access_token !== 'string' || !short.access_token) throw new Error('META_TOKEN_MISSING');

  const longUrl = new URL(`https://graph.facebook.com/${version}/oauth/access_token`);
  longUrl.searchParams.set('grant_type', 'fb_exchange_token');
  longUrl.searchParams.set('client_id', metaAppId(env));
  longUrl.searchParams.set('client_secret', metaAppSecret(env));
  longUrl.searchParams.set('fb_exchange_token', short.access_token);
  const long = await graphJson(longUrl, {}, fetchImpl);
  if (typeof long.access_token !== 'string' || !long.access_token) throw new Error('META_LONG_TOKEN_MISSING');
  return long.access_token;
}

async function debugToken(token: string, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch) {
  const url = new URL(`https://graph.facebook.com/${metaGraphVersion(env)}/debug_token`);
  url.searchParams.set('input_token', token);
  url.searchParams.set('access_token', `${metaAppId(env)}|${metaAppSecret(env)}`);
  const body = await graphJson(url, {}, fetchImpl);
  const data = body?.data || {};
  if (data.is_valid !== true || String(data.app_id) !== metaAppId(env)) throw new Error('META_TOKEN_INVALID');
  const scopes = Array.isArray(data.scopes) ? data.scopes.filter((scope: unknown) => typeof scope === 'string') : [];
  const tokenExpiresAt = Number(data.expires_at) > 0 ? Number(data.expires_at) * 1000 : null;
  const dataAccessExpiresAt = Number(data.data_access_expires_at) > 0
    ? Number(data.data_access_expires_at) * 1000
    : null;
  const expiries = [tokenExpiresAt, dataAccessExpiresAt].filter((value): value is number => value !== null);
  return { scopes, expiresAt: expiries.length ? Math.min(...expiries) : null };
}

async function listPages(userToken: string, env: NodeJS.ProcessEnv, fetchImpl: typeof fetch): Promise<MetaPage[]> {
  let url: URL | null = new URL(`https://graph.facebook.com/${metaGraphVersion(env)}/me/accounts`);
  url.searchParams.set('fields', 'id,name,access_token,tasks,instagram_business_account{id,name,username}');
  url.searchParams.set('limit', '100');
  applyAppSecretProof(url, userToken, env);
  const pages: MetaPage[] = [];
  for (let page = 0; url && page < 5; page += 1) {
    const body = await graphJson(url, { headers: { Authorization: `Bearer ${userToken}` } }, fetchImpl);
    if (Array.isArray(body.data)) pages.push(...body.data);
    const next = typeof body?.paging?.next === 'string' ? new URL(body.paging.next) : null;
    if (next && next.protocol === 'https:' && next.hostname === 'graph.facebook.com') {
      next.searchParams.delete('access_token');
      applyAppSecretProof(next, userToken, env);
      url = next;
    }
    else url = null;
  }
  return pages;
}

function candidatesFor(provider: MetaProvider, pages: MetaPage[]): MetaCandidate[] {
  // Meta exposes Page tasks rather than one universal "messaging admin" bit.
  // MESSAGING and MODERATE are the documented operational tasks for the two
  // messaging products; content-only MANAGE/CREATE_CONTENT is not sufficient.
  const eligibleTasks = provider === 'facebook'
    ? new Set(['MESSAGING', 'MODERATE'])
    : new Set(['MESSAGING', 'MODERATE']);
  const eligible = pages.filter((page) => Array.isArray(page.tasks)
    && page.tasks.some((task) => eligibleTasks.has(task)));
  if (provider === 'facebook') {
    return eligible.filter((page) => page.id && page.access_token).map((page) => ({
      id: String(page.id), name: String(page.name || page.id), page_id: String(page.id), account_type: 'page',
    }));
  }
  return eligible.filter((page) => page.access_token && page.instagram_business_account?.id).map((page) => ({
    id: String(page.instagram_business_account!.id),
    name: String(page.instagram_business_account!.username || page.instagram_business_account!.name || page.instagram_business_account!.id),
    page_id: String(page.id),
    account_type: 'professional',
  }));
}

function selectPageToken(provider: MetaProvider, candidateId: string, pages: MetaPage[]) {
  for (const page of pages) {
    if (provider === 'facebook' && String(page.id) === candidateId && page.access_token) return { page, token: page.access_token };
    if (provider === 'instagram' && String(page.instagram_business_account?.id) === candidateId && page.access_token) {
      return { page, token: page.access_token };
    }
  }
  return null;
}

async function subscribeCandidate(
  provider: MetaProvider,
  externalId: string,
  token: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch,
): Promise<void> {
  const url = new URL(`https://graph.facebook.com/${metaGraphVersion(env)}/${encodeURIComponent(externalId)}/subscribed_apps`);
  applyAppSecretProof(url, token, env);
  // Both connectors share the owning Page subscription. Keep this list to the
  // common message fields so connecting one channel cannot erase the other.
  url.searchParams.set('subscribed_fields', 'messages');
  const body = await graphJson(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }, fetchImpl);
  if (body.success !== true) throw new Error('META_SUBSCRIBE_FAILED');
}

async function unsubscribeCandidate(
  externalId: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch,
): Promise<void> {
  const token = `${metaAppId(env)}|${metaAppSecret(env)}`;
  const url = new URL(`https://graph.facebook.com/${metaGraphVersion(env)}/${encodeURIComponent(externalId)}/subscribed_apps`);
  const body = await graphJson(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  }, fetchImpl);
  if (body.success !== true) throw new Error('META_REMOTE_UNSUBSCRIBE_FAILED');
}

async function finalizeCandidate(
  row: MetaSessionRow,
  candidateId: string,
  userToken: string,
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch,
) {
  const pages = await listPages(userToken, env, fetchImpl);
  const candidates = candidatesFor(row.provider, pages);
  if (!candidates.some((candidate) => candidate.id === candidateId)) throw new Error('META_ASSET_NOT_AUTHORIZED');
  const selected = selectPageToken(row.provider, candidateId, pages);
  if (!selected) throw new Error('META_ASSET_TOKEN_MISSING');
  const proof = await debugToken(selected.token, env, fetchImpl);
  for (const scope of REQUIRED_SCOPES[row.provider]) {
    if (!proof.scopes.includes(scope)) throw new Error('META_REQUIRED_SCOPE_MISSING');
  }
  const candidate = candidates.find((item) => item.id === candidateId)!;
  const crossTenantPage = db.prepare(`
    SELECT 1 FROM channel_connections
     WHERE hotel_id != ? AND provider IN ('facebook', 'instagram')
       AND status IN ('connected', 'action_required', 'pending')
       AND (
         json_extract(metadata_json, '$.page_id') = ?
         OR (provider = 'facebook' AND external_account_id = ?)
       )
     LIMIT 1
  `).get(row.hotel_id, candidate.page_id, candidate.page_id);
  if (crossTenantPage) throw new Error('META_PAGE_ATTACHED_OTHER_TENANT');
  // Page-linked Instagram messaging is subscribed through the owning Page
  // with its Page access token, not through the Instagram account id.
  await subscribeCandidate(row.provider, candidate.page_id, selected.token, env, fetchImpl);
  let account;
  try {
    const hotel = db.prepare(`SELECT ota_hotel_id FROM mkt_hotels WHERE id = ?`).get(row.hotel_id) as { ota_hotel_id?: number } | undefined;
    account = saveVerifiedOfficialConnection({
      hotelId: row.hotel_id,
      provider: row.provider,
      providerVerifiedAt: Date.now(),
      externalAccountId: candidate.id,
      externalAccountName: candidate.name,
      scopes: proof.scopes,
      propertyMapping: { mkt_hotel_id: row.hotel_id, ota_hotel_id: hotel?.ota_hotel_id ?? null },
      metadata: { account_type: candidate.account_type, page_id: candidate.page_id },
      accessToken: selected.token,
      credentialExpiresAt: proof.expiresAt,
    }, env);
  } catch (error) {
    // Avoid an untracked provider subscription if persistence is rejected.
    try { await unsubscribeCandidate(candidate.page_id, env, fetchImpl); }
    catch { /* preserve the persistence error */ }
    throw error;
  }
  db.prepare(`
    UPDATE meta_oauth_sessions
       SET status = 'completed', completed_at = ?, user_token_ciphertext = NULL,
           user_token_iv = NULL, user_token_tag = NULL, selection_token_hash = NULL
     WHERE id = ?
  `).run(Date.now(), row.id);
  return account;
}

export async function completeMetaOAuth(
  state: string,
  code: string,
  expectedActor: MetaActor,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<{ outcome: 'connected'; provider: MetaProvider } | { outcome: 'selection'; provider: MetaProvider; selectionToken: string }> {
  if (!state || state.length > 256 || !code || code.length > 4096) throw new Error('META_CALLBACK_INVALID');
  validActor(expectedActor);
  const stateHash = digest(state);
  const now = Date.now();
  const claimed = db.prepare(`
    UPDATE meta_oauth_sessions SET status = 'exchanging'
     WHERE state_hash = ? AND hotel_id = ? AND actor_key = ?
       AND status = 'pending_auth' AND expires_at > ?
  `).run(stateHash, expectedActor.hotelId, expectedActor.actorKey, now);
  if (claimed.changes !== 1) throw new Error('META_STATE_INVALID');
  const row = db.prepare(`SELECT * FROM meta_oauth_sessions WHERE state_hash = ?`).get(stateHash) as MetaSessionRow;
  try {
    if (!initiatingActorIsLive(row)) throw new Error('META_ACTOR_REVOKED');
    const userToken = await exchangeCode(code, env, fetchImpl);
    const proof = await debugToken(userToken, env, fetchImpl);
    for (const scope of REQUIRED_SCOPES[row.provider]) {
      if (!proof.scopes.includes(scope)) throw new Error('META_REQUIRED_SCOPE_MISSING');
    }
    const pages = await listPages(userToken, env, fetchImpl);
    const candidates = candidatesFor(row.provider, pages);
    if (candidates.length === 0) throw new Error('META_NO_ELIGIBLE_ASSET');
    if (candidates.length === 1) {
      await finalizeCandidate(row, candidates[0].id, userToken, env, fetchImpl);
      return { outcome: 'connected', provider: row.provider };
    }
    const selectionToken = crypto.randomBytes(32).toString('base64url');
    const encrypted = encryptPendingToken(userToken, row.id, env);
    db.prepare(`
      UPDATE meta_oauth_sessions
         SET status = 'pending_selection', candidates_json = ?, selection_token_hash = ?,
             user_token_ciphertext = ?, user_token_iv = ?, user_token_tag = ?, scopes_json = ?
       WHERE id = ? AND status = 'exchanging'
    `).run(
      JSON.stringify(candidates), digest(selectionToken), encrypted.ciphertext, encrypted.iv,
      encrypted.tag, JSON.stringify(proof.scopes), row.id,
    );
    return { outcome: 'selection', provider: row.provider, selectionToken };
  } catch (error) {
    db.prepare(`UPDATE meta_oauth_sessions SET status = 'failed', error_code = ? WHERE id = ?`)
      .run(error instanceof Error ? error.message.slice(0, 80) : 'META_CALLBACK_FAILED', row.id);
    throw error;
  }
}

function selectionRow(selectionToken: string, actor: MetaActor): MetaSessionRow | null {
  validActor(actor);
  return (db.prepare(`
    SELECT * FROM meta_oauth_sessions
     WHERE selection_token_hash = ? AND status = 'pending_selection'
       AND hotel_id = ? AND actor_key = ? AND expires_at > ?
     LIMIT 1
  `).get(digest(selectionToken), actor.hotelId, actor.actorKey, Date.now()) as MetaSessionRow | undefined) || null;
}

export function getPendingMetaSelection(selectionToken: string, actor: MetaActor) {
  const row = selectionRow(selectionToken, actor);
  if (!row) throw new Error('META_SELECTION_INVALID');
  const candidates = JSON.parse(row.candidates_json || '[]') as MetaCandidate[];
  return { provider: row.provider, expires_at: row.expires_at, candidates };
}

export async function selectMetaAsset(
  selectionToken: string,
  actor: MetaActor,
  candidateId: string,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
) {
  const row = selectionRow(selectionToken, actor);
  if (!row || !candidateId || candidateId.length > 255) throw new Error('META_SELECTION_INVALID');
  const candidates = JSON.parse(row.candidates_json || '[]') as MetaCandidate[];
  if (!candidates.some((candidate) => candidate.id === candidateId)) throw new Error('META_ASSET_NOT_AUTHORIZED');
  const claimed = db.prepare(`UPDATE meta_oauth_sessions SET status = 'selecting' WHERE id = ? AND status = 'pending_selection'`)
    .run(row.id);
  if (claimed.changes !== 1) throw new Error('META_SELECTION_ALREADY_USED');
  try {
    return await finalizeCandidate({ ...row, status: 'selecting' }, candidateId, decryptPendingToken(row, env), env, fetchImpl);
  } catch (error) {
    db.prepare(`UPDATE meta_oauth_sessions SET status = 'failed', error_code = ? WHERE id = ?`)
      .run(error instanceof Error ? error.message.slice(0, 80) : 'META_SELECTION_FAILED', row.id);
    throw error;
  }
}

export function verifyMetaWebhookSignature(rawBody: Buffer, signature: string, env = process.env): boolean {
  const match = /^sha256=([0-9a-f]{64})$/iu.exec(signature || '');
  const secret = metaAppSecret(env);
  if (!match || !secret || !Buffer.isBuffer(rawBody)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  const provided = Buffer.from(match[1], 'hex');
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

export function recordMetaWebhookReceipt(rawBody: Buffer, body: any): { duplicate: boolean } {
  const deliveryDigest = digest(rawBody.toString('base64'));
  const objectType = typeof body?.object === 'string' ? body.object.slice(0, 40) : 'unknown';
  const entryCount = Array.isArray(body?.entry) ? body.entry.length : 0;
  const result = db.prepare(`
    INSERT OR IGNORE INTO meta_webhook_receipts
      (delivery_digest, object_type, entry_count, status, received_at)
    VALUES (?, ?, ?, 'received', ?)
  `).run(deliveryDigest, objectType, entryCount, Date.now());
  return { duplicate: result.changes === 0 };
}

interface MetaInboundMessage {
  provider: MetaProvider;
  providerEventId: string;
  externalAccountId: string;
  senderId: string;
  excerpt: string;
  capturedAt: string;
}

function parseInboundMessages(body: any): MetaInboundMessage[] {
  const provider: MetaProvider | null = body?.object === 'page'
    ? 'facebook'
    : body?.object === 'instagram' ? 'instagram' : null;
  if (!provider || !Array.isArray(body?.entry)) return [];
  const messages: MetaInboundMessage[] = [];
  for (const entry of body.entry.slice(0, 100)) {
    const externalAccountId = typeof entry?.id === 'string' ? entry.id.trim() : '';
    if (!externalAccountId || !Array.isArray(entry?.messaging)) continue;
    for (const event of entry.messaging.slice(0, 100)) {
      const providerEventId = typeof event?.message?.mid === 'string' ? event.message.mid.trim() : '';
      const senderId = typeof event?.sender?.id === 'string' ? event.sender.id.trim() : '';
      if (!providerEventId || !senderId || event?.message?.is_echo === true) continue;
      const text = typeof event?.message?.text === 'string' ? event.message.text.trim() : '';
      const hasAttachment = Array.isArray(event?.message?.attachments) && event.message.attachments.length > 0;
      if (!text && !hasAttachment) continue;
      let timestamp = Number(event?.timestamp);
      if (Number.isFinite(timestamp) && timestamp > 0 && timestamp < 1_000_000_000_000) timestamp *= 1000;
      messages.push({
        provider,
        providerEventId: providerEventId.slice(0, 255),
        externalAccountId: externalAccountId.slice(0, 255),
        senderId: senderId.slice(0, 255),
        excerpt: (text || '[Khách gửi tệp đính kèm]').slice(0, 500),
        capturedAt: Number.isFinite(timestamp) && timestamp > 0
          ? new Date(timestamp).toISOString()
          : new Date().toISOString(),
      });
    }
  }
  return messages;
}

function inboundConnection(message: MetaInboundMessage) {
  return db.prepare(`
    SELECT c.id, c.hotel_id, h.ota_hotel_id
      FROM channel_connections c
      JOIN mkt_hotels h ON h.id = c.hotel_id
     WHERE c.provider = ? AND c.external_account_id = ?
       AND c.status IN ('connected', 'action_required') AND h.status = 'active'
     LIMIT 1
  `).get(message.provider, message.externalAccountId) as {
    id?: number;
    hotel_id?: number;
    ota_hotel_id?: number;
  } | undefined;
}

/**
 * Persist each signed customer message into the existing durable sales outbox
 * before Meta receives HTTP 200. The event table stores only a one-way digest
 * and operational ids; raw identifiers/content remain in the bounded privacy-
 * aware outbox and are removed by its existing erasure/retention workflow.
 */
export function persistMetaWebhook(
  rawBody: Buffer,
  body: any,
): { duplicateDelivery: boolean; discovered: number; projected: number; duplicates: number } {
  return db.transaction(() => {
    const now = Date.now();
    db.prepare(`DELETE FROM meta_webhook_receipts WHERE received_at < ?`)
      .run(now - 30 * 24 * 60 * 60_000);
    db.prepare(`DELETE FROM meta_webhook_events WHERE status = 'projected' AND received_at < ?`)
      .run(now - 90 * 24 * 60 * 60_000);
    const receipt = recordMetaWebhookReceipt(rawBody, body);
    const messages = parseInboundMessages(body);
    let projected = 0;
    let duplicates = 0;
    let handled = 0;
    for (const message of messages) {
      const connection = inboundConnection(message);
      // A Page may be subscribed only to activate its linked Instagram object.
      // Ignore signed Page events for channels this tenant did not attach;
      // unknown/unmapped data is never persisted as customer content.
      if (!connection) continue;
      handled += 1;
      const eventDigest = digest(
        `${message.provider}\u0000${message.externalAccountId}\u0000${message.providerEventId}`,
      );
      const existing = db.prepare(`SELECT status FROM meta_webhook_events WHERE event_digest = ?`)
        .get(eventDigest) as { status?: string } | undefined;
      if (existing?.status === 'projected') {
        duplicates += 1;
        continue;
      }
      const tenantId = Number(connection?.hotel_id);
      const propertyId = Number(connection?.ota_hotel_id);
      if (!Number.isSafeInteger(tenantId) || tenantId <= 0
          || !Number.isSafeInteger(propertyId) || propertyId <= 0) {
        throw new Error('META_INBOUND_PROPERTY_MAPPING_REQUIRED');
      }
      const queued = queueLeadCapture({
        tenantId,
        hotelId: propertyId,
        sourceChannel: message.provider,
        sourceId: message.senderId,
        sourceEventId: message.providerEventId,
        intent: 'inquiry',
        messageExcerpt: message.excerpt,
        conversationUrl: message.provider === 'facebook'
          ? `https://business.facebook.com/latest/inbox/all?asset_id=${encodeURIComponent(message.externalAccountId)}`
          : 'https://www.instagram.com/direct/inbox/',
        capturedAt: message.capturedAt,
      });
      db.prepare(`
        INSERT INTO meta_webhook_events
          (event_digest, provider, connection_id, tenant_id, event_kind, status,
           outbox_id, received_at, projected_at)
        VALUES (?, ?, ?, ?, 'message', 'projected', ?, ?, ?)
        ON CONFLICT(event_digest) DO UPDATE SET
          connection_id = excluded.connection_id,
          tenant_id = excluded.tenant_id,
          status = 'projected',
          outbox_id = excluded.outbox_id,
          last_error_code = NULL,
          projected_at = excluded.projected_at
      `).run(eventDigest, message.provider, connection!.id, tenantId, queued.id, Date.now(), Date.now());
      if (queued.deduplicated) duplicates += 1;
      else projected += 1;
    }
    return {
      duplicateDelivery: receipt.duplicate,
      discovered: handled,
      projected,
      duplicates,
    };
  })();
}

export function getMetaConnectionCredential(connectionId: number, hotelId: number) {
  const row = db.prepare(`
    SELECT provider, external_account_id, metadata_json,
           access_token_ciphertext, access_token_iv, access_token_tag
      FROM channel_connections WHERE id = ? AND hotel_id = ? AND provider IN ('facebook','instagram')
  `).get(connectionId, hotelId) as any;
  if (!row?.access_token_ciphertext) throw new Error('META_CONNECTION_NOT_FOUND');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), row.access_token_iv);
  decipher.setAAD(Buffer.from(`${hotelId}:${row.provider}:${row.external_account_id}`, 'utf8'));
  decipher.setAuthTag(row.access_token_tag);
  const token = Buffer.concat([decipher.update(row.access_token_ciphertext), decipher.final()]).toString('utf8');
  let subscriptionTargetId = String(row.external_account_id);
  try {
    const metadata = JSON.parse(String(row.metadata_json || '{}'));
    if (typeof metadata?.page_id === 'string' && metadata.page_id) subscriptionTargetId = metadata.page_id;
  } catch { /* fall back to the external account id */ }
  return {
    provider: row.provider as MetaProvider,
    externalAccountId: String(row.external_account_id),
    subscriptionTargetId,
    token,
  };
}

export async function disconnectMetaConnection(
  connectionId: number,
  hotelId: number,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
) {
  const connection = getMetaConnectionCredential(connectionId, hotelId);
  const sibling = db.prepare(`
    SELECT 1 FROM channel_connections
     WHERE id != ? AND status IN ('connected', 'action_required', 'pending')
       AND provider IN ('facebook', 'instagram')
       AND (
         json_extract(metadata_json, '$.page_id') = ?
         OR (provider = 'facebook' AND external_account_id = ?)
       )
     LIMIT 1
  `).get(connectionId, connection.subscriptionTargetId, connection.subscriptionTargetId);
  if (!sibling) {
    try {
      await unsubscribeCandidate(connection.subscriptionTargetId, env, fetchImpl);
    } catch {
      // Keep the encrypted credential so an operator can safely retry remote
      // unsubscription. Dropping it here could leave an untracked live webhook.
      db.prepare(`
        UPDATE channel_connections
           SET status = 'action_required', last_error_code = 'REMOTE_UNSUBSCRIBE_FAILED', updated_at = ?
         WHERE id = ? AND hotel_id = ?
      `).run(Date.now(), connectionId, hotelId);
      throw new Error('META_REMOTE_UNSUBSCRIBE_FAILED');
    }
  }
  db.prepare(`
    UPDATE channel_connections
       SET status = 'revoked', access_token_ciphertext = NULL, access_token_iv = NULL,
           access_token_tag = NULL, refresh_token_ciphertext = NULL, refresh_token_iv = NULL,
           refresh_token_tag = NULL, credential_expires_at = NULL,
           last_error_code = ?, updated_at = ?
     WHERE id = ? AND hotel_id = ?
  `).run(null, Date.now(), connectionId, hotelId);
  return { provider_unsubscribed: !sibling, subscription_retained_for_sibling: Boolean(sibling) };
}

/** Revalidate stored Meta credentials at least daily, as required by Meta. */
export async function validateMetaConnections(
  options: { now?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ checked: number; healthy: number; failed: number; configured: boolean }> {
  if (!metaAppId() || !metaAppSecret()) {
    return { checked: 0, healthy: 0, failed: 0, configured: false };
  }
  const now = options.now || Date.now();
  const rows = db.prepare(`
    SELECT id, hotel_id, provider, last_sync_at
      FROM channel_connections
     WHERE provider IN ('facebook', 'instagram')
       AND status IN ('connected', 'action_required')
       AND access_token_ciphertext IS NOT NULL
       AND (last_sync_at IS NULL OR last_sync_at < ? OR status = 'action_required')
     ORDER BY COALESCE(last_sync_at, 0), id
     LIMIT 100
  `).all(now - 24 * 60 * 60_000) as Array<{
    id: number;
    hotel_id: number;
    provider: MetaProvider;
  }>;
  let healthy = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const credential = getMetaConnectionCredential(row.id, row.hotel_id);
      const proof = await debugToken(credential.token, process.env, options.fetchImpl || fetch);
      for (const scope of REQUIRED_SCOPES[row.provider]) {
        if (!proof.scopes.includes(scope)) throw new Error('META_REQUIRED_SCOPE_MISSING');
      }
      db.prepare(`
        UPDATE channel_connections
           SET status = 'connected', credential_expires_at = ?, last_sync_at = ?,
               last_error_code = NULL, updated_at = ?
         WHERE id = ? AND hotel_id = ?
      `).run(proof.expiresAt, now, now, row.id, row.hotel_id);
      healthy += 1;
    } catch (error) {
      const code = error instanceof Error && /^[A-Z0-9_]{1,80}$/u.test(error.message)
        ? error.message
        : 'META_CREDENTIAL_VALIDATION_FAILED';
      db.prepare(`
        UPDATE channel_connections
           SET status = 'action_required', last_sync_at = ?, last_error_code = ?, updated_at = ?
         WHERE id = ? AND hotel_id = ?
      `).run(now, code, now, row.id, row.hotel_id);
      failed += 1;
    }
  }
  return { checked: rows.length, healthy, failed, configured: true };
}
