import { Request, Response, Router } from 'express';
import crypto from 'node:crypto';
import { isIP } from 'node:net';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from '../config';
import { db } from '../db';
import { liveAuthUserFromPayload } from '../middleware/auth';

const router = Router();

// Hotel sessions are deliberately short-lived: the local mapping is checked on
// every request and canonical Web ownership is re-established at most one hour
// later by a fresh credential exchange.
export const AUTH_COOKIE_MAX_AGE_MS = 60 * 60 * 1000;
const authCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: config.nodeEnv === 'production',
  maxAge: AUTH_COOKIE_MAX_AGE_MS,
};

export const HOTEL_SELECTION_COOKIE_NAME = 'hotel_property_selection';
export const HOTEL_SELECTION_MAX_AGE_MS = 5 * 60 * 1000;
const HOTEL_SELECTION_ISSUER = 'sonder-vp-marketing';
const HOTEL_SELECTION_AUDIENCE = 'hotel-property-selection';
const hotelSelectionCookieOptions = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: config.nodeEnv === 'production',
  maxAge: HOTEL_SELECTION_MAX_AGE_MS,
  path: '/api/auth',
};

/** Express-rate-limit hook: ordinary success and verified selection control flow do not spend guesses. */
export function isSuccessfulHotelLoginOutcome(statusCode: number, authenticatedOutcome: boolean): boolean {
  return statusCode < 400 || authenticatedOutcome;
}

const HOTEL_AUTH_ENDPOINT = 'https://sondervn.com/api/internal/marketing-auth/verify';
const HOTEL_AUTH_RESPONSE_LIMIT_BYTES = 64 * 1024;
const HOTEL_EMAIL_MAX_LENGTH = 254;
const HOTEL_PASSWORD_MAX_LENGTH = 1024;
const HOTEL_NAME_MAX_LENGTH = 200;

interface OtaAuthIdentity {
  ota_owner_id: number;
  full_name: string;
  email: string;
  hotel_ids: number[];
  hotels: Array<{ id: number; name: string; status: 'active' }>;
}

interface LocalMktAuthUser {
  id: number;
  email: string;
  hotel_id: number;
  ota_owner_id: number | null;
  role: string;
  status: string;
  display_name?: string;
  hotel_name: string;
  plan: string;
  hotel_status: string;
  ota_hotel_id: number | null;
}

/** Pure policy helper kept exported so association rules have focused tests. */
export function selectAuthorizedMktUser(
  users: LocalMktAuthUser[],
  otaUser: OtaAuthIdentity,
  requestedOtaHotelId?: number,
): LocalMktAuthUser | null {
  const ownedHotels = new Set(
    otaUser.hotel_ids.filter((id) => Number.isSafeInteger(id) && id > 0),
  );
  return users.find((user) => {
    const otaHotelId = Number(user.ota_hotel_id);
    return user.status === 'active'
      && user.hotel_status === 'active'
      && (user.role === 'owner' || user.role === 'staff')
      && Number(user.ota_owner_id) === otaUser.ota_owner_id
      && Number.isSafeInteger(otaHotelId)
      && otaHotelId > 0
      && (requestedOtaHotelId === undefined || otaHotelId === requestedOtaHotelId)
      && ownedHotels.has(otaHotelId);
  }) || null;
}

/**
 * Sprint 9 Phase 1 — Multi-tenant Auth
 *
 * 2 modes:
 * 1. Admin password (backward compat): POST /login { password }
 * 2. OTA email login: POST /login { email, password }
 *    - Verify credentials against OTA DB (hotel_owners table) — READ ONLY
 *    - Check mkt_permissions for access
 *    - Issue JWT with { hotelId, userId, otaHotelId, otaOwnerId, role, email }
 */

class HotelAuthorityError extends Error {
  constructor(public readonly status: number, code: string) { super(code); }
}

interface LinkedMktHotel {
  id: number;
  ota_hotel_id: number;
  name: string;
  plan: string;
}

interface HotelSelectionScope {
  hotel_id: number;
  ota_hotel_id: number;
}

interface HotelSelectionPayload extends jwt.JwtPayload {
  purpose: 'hotel_property_selection';
  ota_owner_id: number;
  email: string;
  full_name: string;
  properties: HotelSelectionScope[];
  jti: string;
  exp: number;
}

function clearHotelSelection(res: Response) {
  res.clearCookie(HOTEL_SELECTION_COOKIE_NAME, {
    httpOnly: hotelSelectionCookieOptions.httpOnly,
    sameSite: hotelSelectionCookieOptions.sameSite,
    secure: hotelSelectionCookieOptions.secure,
    path: hotelSelectionCookieOptions.path,
  });
}

function issueHotelSelection(
  res: Response,
  otaUser: OtaAuthIdentity,
  linkedHotels: LinkedMktHotel[],
) {
  const token = jwt.sign(
    {
      purpose: 'hotel_property_selection',
      ota_owner_id: otaUser.ota_owner_id,
      email: otaUser.email,
      full_name: otaUser.full_name,
      properties: linkedHotels.map((hotel) => ({
        hotel_id: hotel.id,
        ota_hotel_id: hotel.ota_hotel_id,
      })),
    },
    config.jwtSecret,
    {
      algorithm: 'HS256',
      audience: HOTEL_SELECTION_AUDIENCE,
      issuer: HOTEL_SELECTION_ISSUER,
      jwtid: crypto.randomBytes(32).toString('hex'),
      expiresIn: Math.floor(HOTEL_SELECTION_MAX_AGE_MS / 1000),
    },
  );
  res.cookie(HOTEL_SELECTION_COOKIE_NAME, token, hotelSelectionCookieOptions);
}

function verifiedHotelSelection(rawToken: unknown): HotelSelectionPayload {
  if (typeof rawToken !== 'string' || rawToken.length < 1 || rawToken.length > 8192) {
    throw new HotelAuthorityError(401, 'HOTEL_SELECTION_INVALID');
  }
  let decoded: string | jwt.JwtPayload;
  try {
    decoded = jwt.verify(rawToken, config.jwtSecret, {
      algorithms: ['HS256'],
      audience: HOTEL_SELECTION_AUDIENCE,
      issuer: HOTEL_SELECTION_ISSUER,
    });
  } catch {
    throw new HotelAuthorityError(401, 'HOTEL_SELECTION_INVALID');
  }
  if (!decoded || typeof decoded === 'string'
      || decoded.purpose !== 'hotel_property_selection'
      || !Number.isSafeInteger(decoded.ota_owner_id) || Number(decoded.ota_owner_id) <= 0
      || typeof decoded.email !== 'string' || normalizedHotelEmail(decoded.email) !== decoded.email
      || typeof decoded.full_name !== 'string' || !decoded.full_name.trim()
      || decoded.full_name.trim().length > HOTEL_NAME_MAX_LENGTH
      || typeof decoded.jti !== 'string' || !/^[a-f0-9]{64}$/i.test(decoded.jti)
      || !Number.isSafeInteger(decoded.exp) || Number(decoded.exp) <= 0
      || !Array.isArray(decoded.properties)
      || decoded.properties.length < 2 || decoded.properties.length > 100) {
    throw new HotelAuthorityError(401, 'HOTEL_SELECTION_INVALID');
  }
  const properties: HotelSelectionScope[] = [];
  const localIds = new Set<number>();
  const otaIds = new Set<number>();
  for (const raw of decoded.properties) {
    if (!raw || typeof raw !== 'object'
        || !Number.isSafeInteger(raw.hotel_id) || Number(raw.hotel_id) <= 0
        || !Number.isSafeInteger(raw.ota_hotel_id) || Number(raw.ota_hotel_id) <= 0
        || localIds.has(Number(raw.hotel_id)) || otaIds.has(Number(raw.ota_hotel_id))) {
      throw new HotelAuthorityError(401, 'HOTEL_SELECTION_INVALID');
    }
    const scope = { hotel_id: Number(raw.hotel_id), ota_hotel_id: Number(raw.ota_hotel_id) };
    properties.push(scope);
    localIds.add(scope.hotel_id);
    otaIds.add(scope.ota_hotel_id);
  }
  return {
    ...decoded,
    purpose: 'hotel_property_selection',
    ota_owner_id: Number(decoded.ota_owner_id),
    email: decoded.email,
    full_name: decoded.full_name.trim(),
    properties,
    jti: decoded.jti,
    exp: Number(decoded.exp),
  } as HotelSelectionPayload;
}

/** Atomically consumes the selection JWT ID so a copied cookie cannot replay. */
function claimHotelSelection(payload: HotelSelectionPayload): boolean {
  const now = Date.now();
  const expiresAt = payload.exp * 1000;
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) return false;
  const jtiHash = crypto.createHash('sha256').update(payload.jti).digest('hex');
  return db.transaction(() => {
    db.prepare(`DELETE FROM hotel_auth_selection_claims WHERE expires_at <= ?`).run(now);
    const claimed = db.prepare(`
      INSERT OR IGNORE INTO hotel_auth_selection_claims (jti_hash, expires_at, claimed_at)
      VALUES (?, ?, ?)
    `).run(jtiHash, expiresAt, now);
    return claimed.changes === 1;
  })();
}

function requestedOtaHotelId(body: Record<string, unknown>): number | undefined {
  if (!Object.prototype.hasOwnProperty.call(body, 'hotel_id') || body.hotel_id === '') return undefined;
  const value = typeof body.hotel_id === 'string' && /^\d+$/.test(body.hotel_id)
    ? Number(body.hotel_id)
    : body.hotel_id;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new HotelAuthorityError(400, 'HOTEL_AUTH_INPUT_INVALID');
  }
  return Number(value);
}

function linkedMarketingHotels(otaUser: OtaAuthIdentity): LinkedMktHotel[] {
  const linked: LinkedMktHotel[] = [];
  for (const hotel of otaUser.hotels) {
    const row = db.prepare(`
      SELECT id, ota_hotel_id, name, plan
        FROM mkt_hotels
       WHERE ota_hotel_id = ? AND status = 'active'
       ORDER BY id
       LIMIT 1
    `).get(hotel.id) as LinkedMktHotel | undefined;
    if (row) linked.push(row);
  }
  return linked;
}

function loadLocalMktUsers(email: string): LocalMktAuthUser[] {
  return db.prepare(`
    SELECT
      u.*,
      h.name AS hotel_name,
      h.plan,
      h.status AS hotel_status,
      h.ota_hotel_id
    FROM mkt_users u
    JOIN mkt_hotels h ON h.id = u.hotel_id
    WHERE lower(u.email) = lower(?)
    ORDER BY u.id
  `).all(email) as LocalMktAuthUser[];
}

/**
 * Provision exactly one approved property inside a SQLite transaction. The
 * INSERT OR IGNORE + authoritative re-read makes concurrent login requests
 * converge on the same UNIQUE(email, hotel_id) row without reviving a disabled
 * or stale authorization record.
 */
export function provisionAuthorizedMktUser(
  otaUser: OtaAuthIdentity,
  linkedHotel: LinkedMktHotel,
): LocalMktAuthUser {
  return db.transaction(() => {
    const existing = loadLocalMktUsers(otaUser.email)
      .filter((user) => Number(user.hotel_id) === linkedHotel.id);
    if (existing.length > 0) {
      const authorized = selectAuthorizedMktUser(existing, otaUser, linkedHotel.ota_hotel_id);
      if (!authorized) throw new HotelAuthorityError(403, 'HOTEL_LOCAL_ACCESS_MISMATCH');
      return authorized;
    }

    const now = Date.now();
    db.prepare(`
      INSERT OR IGNORE INTO mkt_users
        (email, hotel_id, ota_owner_id, role, display_name, last_login, status, created_at, updated_at)
      VALUES (?, ?, ?, 'owner', ?, ?, 'active', ?, ?)
    `).run(otaUser.email, linkedHotel.id, otaUser.ota_owner_id, otaUser.full_name, now, now, now);

    const created = loadLocalMktUsers(otaUser.email)
      .filter((user) => Number(user.hotel_id) === linkedHotel.id);
    const authorized = selectAuthorizedMktUser(created, otaUser, linkedHotel.ota_hotel_id);
    if (!authorized) throw new HotelAuthorityError(403, 'HOTEL_LOCAL_ACCESS_MISMATCH');
    return authorized;
  })();
}

function finishHotelLogin(
  res: Response,
  mktUser: LocalMktAuthUser,
  otaUser: OtaAuthIdentity,
) {
  if (mktUser.hotel_status !== 'active') {
    throw new HotelAuthorityError(403, 'HOTEL_LOCAL_ACCESS_MISMATCH');
  }
  const linkedOtaHotelId = Number(mktUser.ota_hotel_id);
  if (!Number.isSafeInteger(linkedOtaHotelId) || linkedOtaHotelId <= 0
      || !otaUser.hotel_ids.includes(linkedOtaHotelId)) {
    throw new HotelAuthorityError(403, 'HOTEL_LOCAL_ACCESS_MISMATCH');
  }

  db.prepare(`UPDATE mkt_users SET last_login = ? WHERE id = ?`).run(Date.now(), mktUser.id);
  const token = jwt.sign(
    {
      admin: false,
      hotelId: mktUser.hotel_id,
      userId: mktUser.id,
      otaHotelId: linkedOtaHotelId,
      otaOwnerId: otaUser.ota_owner_id,
      role: mktUser.role || 'owner',
      email: mktUser.email,
    },
    config.jwtSecret,
    { expiresIn: '1h' },
  );
  clearHotelSelection(res);
  res.cookie('auth', token, authCookieOptions);
  res.locals.hotelAuthSucceeded = true;
  return res.json({
    ok: true,
    mode: 'hotel',
    hotel_name: mktUser.hotel_name,
    plan: mktUser.plan,
    role: mktUser.role,
  });
}

function respondHotelAuthorityError(res: Response, error: HotelAuthorityError) {
  clearHotelSelection(res);
  const message = error.message === 'HOTEL_SELECTION_INVALID'
    ? 'Phiên chọn cơ sở đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.'
    : error.message === 'PROPERTY_NOT_ELIGIBLE'
      ? 'Cơ sở đã chọn không được cấp quyền Marketing cho tài khoản này.'
      : error.status === 400
        ? 'Dữ liệu đăng nhập không hợp lệ.'
        : error.status === 403
          ? 'Tài khoản khách sạn chưa đủ điều kiện sử dụng Marketing. Vui lòng liên hệ quản trị Sonder.'
          : error.status === 429
            ? 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau.'
            : 'Dịch vụ xác thực Sonder đang tạm thời không khả dụng. Vui lòng thử lại.';
  return res.status(error.status).json({ error: message, code: error.message });
}

function hotelAuthorityUrl(env: NodeJS.ProcessEnv): URL {
  const url = new URL(env.HOTEL_AUTH_URL || HOTEL_AUTH_ENDPOINT);
  if (url.origin !== 'https://sondervn.com'
      || url.pathname !== '/api/internal/marketing-auth/verify'
      || url.username || url.password || url.search || url.hash) {
    throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_NOT_CONFIGURED');
  }
  return url;
}

function normalizedHotelEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > HOTEL_EMAIL_MAX_LENGTH
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function normalizedClientIp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const candidate = value.trim();
  if (!candidate || candidate.includes(',')) return null;
  const ipv4 = candidate.startsWith('::ffff:') ? candidate.slice(7) : candidate;
  return isIP(ipv4) ? ipv4 : null;
}

interface HotelAuthDependencies {
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  nonce?: () => string;
}

/**
 * Delegate password verification to Sonder's canonical hotel-auth service.
 * Marketing never reads password hashes or stores the returned Web/PMS tokens.
 */
export async function verifyHotelCredentials(
  rawEmail: unknown,
  rawPassword: unknown,
  rawClientIp: unknown,
  dependencies: HotelAuthDependencies = {},
): Promise<OtaAuthIdentity | null> {
  const email = normalizedHotelEmail(rawEmail);
  const clientIp = normalizedClientIp(rawClientIp);
  if (!email || typeof rawPassword !== 'string' || rawPassword.length < 1
      || rawPassword.length > HOTEL_PASSWORD_MAX_LENGTH || !clientIp) {
    throw new HotelAuthorityError(400, 'HOTEL_AUTH_INPUT_INVALID');
  }

  const fetchImpl = dependencies.fetchImpl || fetch;
  const env = dependencies.env || process.env;
  const secret = (env.MARKETING_AUTH_SECRET || '').trim();
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_NOT_CONFIGURED');
  }

  const timestamp = String(Math.trunc((dependencies.now || Date.now)()));
  const nonce = (dependencies.nonce || (() => crypto.randomBytes(32).toString('hex')))();
  if (!/^\d{13}$/.test(timestamp) || !/^[a-f0-9]{64}$/i.test(nonce)) {
    throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_NOT_CONFIGURED');
  }
  const rawBody = JSON.stringify({ email, password: rawPassword, client_ip: clientIp });
  const signature = crypto.createHmac('sha256', secret)
    .update(`${timestamp}.${nonce}.${rawBody}`)
    .digest('hex');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchImpl(hotelAuthorityUrl(env), {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Mkt-Auth-Timestamp': timestamp,
        'X-Mkt-Auth-Nonce': nonce,
        'X-Mkt-Auth-Signature': signature,
      },
      body: rawBody,
    });
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > HOTEL_AUTH_RESPONSE_LIMIT_BYTES) {
      throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_INVALID_RESPONSE');
    }
    const raw = await response.text();
    if (Buffer.byteLength(raw, 'utf8') > HOTEL_AUTH_RESPONSE_LIMIT_BYTES) {
      throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_INVALID_RESPONSE');
    }
    let body: any = null;
    try { body = raw ? JSON.parse(raw) : null; }
    catch { throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_INVALID_RESPONSE'); }
    if (response.status === 401 && body?.code === 'INVALID_CREDENTIALS') return null;
    if (response.status === 403 && body?.code === 'ACCOUNT_NOT_ELIGIBLE') {
      throw new HotelAuthorityError(403, 'HOTEL_ACCOUNT_NOT_ELIGIBLE');
    }
    if (response.status === 429 && body?.code === 'AUTH_RATE_LIMITED') {
      throw new HotelAuthorityError(429, 'HOTEL_AUTHORITY_RATE_LIMITED');
    }
    if (!response.ok || body?.success !== true) throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_UNAVAILABLE');

    const ownerId = body?.owner?.id;
    const ownerEmail = normalizedHotelEmail(body?.owner?.email);
    const fullName = typeof body?.owner?.fullName === 'string' ? body.owner.fullName.trim() : '';
    const rawHotels = Array.isArray(body?.hotels) ? body.hotels : [];
    const hotels: Array<{ id: number; name: string; status: 'active' }> = rawHotels
      .filter((hotel: any) => hotel && typeof hotel === 'object'
        && hotel.status === 'active'
        && typeof hotel.name === 'string'
        && hotel.name.trim().length > 0
        && hotel.name.trim().length <= HOTEL_NAME_MAX_LENGTH
        && Number.isSafeInteger(hotel.id)
        && hotel.id > 0)
      .map((hotel: any) => ({ id: hotel.id, name: hotel.name.trim(), status: 'active' as const }));
    const uniqueHotels = [...new Map(hotels.map((hotel) => [hotel.id, hotel])).values()];
    const hotelIds = uniqueHotels.map((hotel) => hotel.id);
    if (!Number.isSafeInteger(ownerId) || ownerId <= 0 || ownerEmail !== email
        || !fullName || fullName.length > HOTEL_NAME_MAX_LENGTH || hotelIds.length === 0) {
      throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_INVALID_RESPONSE');
    }
    return {
      ota_owner_id: ownerId,
      full_name: fullName,
      email: ownerEmail,
      hotel_ids: hotelIds,
      hotels: uniqueHotels,
    };
  } catch (error) {
    if (error instanceof HotelAuthorityError) throw error;
    throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
  }
}

router.post('/login', async (req, res) => {
  // Express derives req.ip from the explicitly configured trusted proxy. Do
  // not read X-Forwarded-For directly: a client reaching the app port could
  // otherwise rotate that header and bypass the login limiter.
  const ip = req.ip || req.socket.remoteAddress || '';
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const { password, email } = body;
  const hasEmailField = Object.prototype.hasOwnProperty.call(body, 'email');
  const hasPasswordField = Object.prototype.hasOwnProperty.call(body, 'password');
  const hasHotelField = Object.prototype.hasOwnProperty.call(body, 'hotel_id');

  // Step 2 of a multi-property hotel login. The password was already checked
  // in step 1; the browser now presents only the short-lived HttpOnly handoff
  // cookie and the selected canonical property ID.
  if (hasHotelField && !hasEmailField && !hasPasswordField) {
    clearHotelSelection(res);
    try {
      const selectedOtaHotelId = requestedOtaHotelId(body);
      if (selectedOtaHotelId === undefined) {
        throw new HotelAuthorityError(400, 'HOTEL_AUTH_INPUT_INVALID');
      }
      const selection = verifiedHotelSelection(req.cookies?.[HOTEL_SELECTION_COOKIE_NAME]);
      // Consume before resolving the submitted property. A wrong-property
      // attempt therefore cannot probe then replay the same verified handoff.
      if (!claimHotelSelection(selection)) {
        throw new HotelAuthorityError(401, 'HOTEL_SELECTION_INVALID');
      }
      const scope = selection.properties.find((item) => item.ota_hotel_id === selectedOtaHotelId);
      if (!scope) throw new HotelAuthorityError(403, 'PROPERTY_NOT_ELIGIBLE');

      const linkedHotel = db.prepare(`
        SELECT id, ota_hotel_id, name, plan
          FROM mkt_hotels
         WHERE id = ? AND ota_hotel_id = ? AND status = 'active'
         LIMIT 1
      `).get(scope.hotel_id, scope.ota_hotel_id) as LinkedMktHotel | undefined;
      if (!linkedHotel) throw new HotelAuthorityError(403, 'PROPERTY_NOT_ELIGIBLE');

      const otaUser: OtaAuthIdentity = {
        ota_owner_id: selection.ota_owner_id,
        full_name: selection.full_name,
        email: selection.email,
        hotel_ids: selection.properties.map((item) => item.ota_hotel_id),
        hotels: selection.properties.map((item) => ({
          id: item.ota_hotel_id,
          name: item.ota_hotel_id === linkedHotel.ota_hotel_id ? linkedHotel.name : 'Authorized property',
          status: 'active',
        })),
      };
      const existing = loadLocalMktUsers(otaUser.email)
        .filter((user) => Number(user.hotel_id) === linkedHotel.id);
      const mktUser = selectAuthorizedMktUser(existing, otaUser, linkedHotel.ota_hotel_id)
        || provisionAuthorizedMktUser(otaUser, linkedHotel);
      return finishHotelLogin(res, mktUser, otaUser);
    } catch (error: any) {
      if (error instanceof HotelAuthorityError) return respondHotelAuthorityError(res, error);
      console.error('[auth] property selection error:', error);
      return res.status(500).json({
        error: 'Đăng nhập thất bại. Vui lòng đăng nhập lại.',
        code: 'HOTEL_SELECTION_FAILED',
      });
    }
  }

  // Any new credential/admin attempt supersedes a stale property handoff.
  clearHotelSelection(res);

  // Mode 1: Admin password (backward compat / superadmin)
  if (!hasEmailField && typeof password === 'string') {
    if (password.length < 1 || password.length > HOTEL_PASSWORD_MAX_LENGTH) {
      return res.status(400).json({ error: 'Du lieu dang nhap khong hop le' });
    }
    if (password !== config.adminPassword) {
      return res.status(401).json({ error: 'Sai mật khẩu' });
    }
    const token = jwt.sign(
      { admin: true, hotelId: 1, role: 'superadmin' },
      config.jwtSecret,
      { expiresIn: '30d' }
    );
    res.cookie('auth', token, authCookieOptions);
    return res.json({ ok: true, mode: 'admin' });
  }

  // Mode 2: OTA email login
  if (hasEmailField) {
    try {
      // Step 1: Verify against OTA DB (read-only)
      const selectedOtaHotelId = requestedOtaHotelId(body);
      const otaUser = await verifyHotelCredentials(email, password, ip);
      if (!otaUser) {
        return res.status(401).json({ error: 'Email hoặc mật khẩu không đúng' });
      }

      // Step 2: Resolve the property explicitly when one owner has multiple
      // active Marketing mappings. A local disabled/stale row for a property is
      // never replaced by auto-provisioning.
      const localUsers = loadLocalMktUsers(otaUser.email);
      const linkedHotels = linkedMarketingHotels(otaUser);
      const accessibleHotels = linkedHotels.filter((linked) => {
        const rows = localUsers.filter((user) => Number(user.hotel_id) === linked.id);
        return rows.length === 0
          || selectAuthorizedMktUser(rows, otaUser, linked.ota_hotel_id) !== null;
      });

      let linkedHotel: LinkedMktHotel | undefined;
      if (selectedOtaHotelId !== undefined) {
        linkedHotel = accessibleHotels.find((hotel) => hotel.ota_hotel_id === selectedOtaHotelId);
        if (!linkedHotel) {
          return res.status(403).json({
            error: 'Cơ sở đã chọn không được cấp quyền Marketing cho tài khoản này.',
            code: 'PROPERTY_NOT_ELIGIBLE',
          });
        }
      } else if (accessibleHotels.length > 1) {
        issueHotelSelection(res, otaUser, accessibleHotels);
        // This is authenticated control flow, not a failed login attempt.
        res.locals.hotelAuthSucceeded = true;
        return res.status(409).json({
          error: 'Tài khoản có nhiều cơ sở. Vui lòng chọn cơ sở cần quản lý.',
          code: 'HOTEL_SELECTION_REQUIRED',
          properties: accessibleHotels.map((hotel) => ({
            hotel_id: hotel.ota_hotel_id,
            name: hotel.name,
          })),
          selection_expires_in: Math.floor(HOTEL_SELECTION_MAX_AGE_MS / 1000),
        });
      } else {
        [linkedHotel] = accessibleHotels;
      }

      if (!linkedHotel) {
        return res.status(403).json({
          error: linkedHotels.length > 0
            ? 'Quyền truy cập Marketing không còn khớp với tài khoản Sonder. Liên hệ quản trị.'
            : 'Tài khoản chưa được cấp quyền sử dụng VP Marketing. Liên hệ admin.',
          ota_verified: true,
        });
      }

      const existingForHotel = localUsers.filter((user) => Number(user.hotel_id) === linkedHotel.id);
      const mktUser = selectAuthorizedMktUser(
        existingForHotel,
        otaUser,
        linkedHotel.ota_hotel_id,
      ) || provisionAuthorizedMktUser(otaUser, linkedHotel);

      return finishHotelLogin(res, mktUser, otaUser);
    } catch (e: any) {
      if (e instanceof HotelAuthorityError) {
        return respondHotelAuthorityError(res, e);
      }
      // v23: don't leak internal error details to client
      console.error('[auth] login error:', e);
      return res.status(500).json({ error: 'Đăng nhập thất bại. Vui lòng thử lại.' });
    }
  }

  return res.status(400).json({ error: 'Cần password (admin) hoặc email + password (hotel owner)' });
});

/**
 * SELF-SIGNUP — zero-touch onboarding.
 * KS/SMB bất kỳ đăng ký trực tiếp, free trial 7 ngày, không cần admin approve.
 * Body: { email, password, hotel_name, phone?, industry?, website_url? }
 */
/**
 * P0 containment: VP Marketing is an internal Sonder back-office service.
 * Keep the legacy signup implementation in place for now, but make it
 * unreachable until an approved provisioning flow replaces self-signup.
 */
export function selfSignupDisabled(_req: Request, res: Response) {
  return res.status(403).json({
    error: 'Tu dang ky da tam khoa. Tai khoan chi duoc cap qua quan tri Sonder.',
    code: 'SELF_SIGNUP_DISABLED',
  });
}

router.post('/signup', selfSignupDisabled, async (req, res) => {
  try {
    const { email, password, hotel_name, phone, industry, website_url, ref_code } = req.body || {};

    if (!email || !password || !hotel_name) {
      return res.status(400).json({ error: 'Thiếu email, password, hoặc tên cơ sở' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Email không hợp lệ' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Mật khẩu tối thiểu 8 ký tự' });
    }
    const validIndustries = ['hotel', 'restaurant', 'spa', 'clinic', 'real_estate', 'education', 'ecommerce', 'other'];
    const ind = validIndustries.includes(industry) ? industry : 'hotel';

    // Duplicate check
    const dupe = db.prepare(`SELECT id FROM mkt_users WHERE email = ? LIMIT 1`).get(email) as any;
    if (dupe) return res.status(409).json({ error: 'Email đã được đăng ký. Thử đăng nhập?' });

    const now = Date.now();
    const trialEnds = now + 7 * 24 * 3600 * 1000;
    const slug = (hotel_name as string).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) + '-' + Math.random().toString(36).slice(2, 6);

    // Create tenant (mkt_hotels row) trên plan 'free' với trial
    const hotelRes = db.prepare(`
      INSERT INTO mkt_hotels (name, slug, plan, status, config, features, max_posts_per_day, max_pages, industry, website_url, trial_ends_at, activated_at, created_at, updated_at)
      VALUES (?, ?, 'free', 'active', '{}', '{"chatbot":true,"autopilot":false,"booking":true,"analytics":true}', 1, 1, ?, ?, ?, ?, ?, ?)
    `).run(hotel_name, slug, ind, website_url || null, trialEnds, now, now, now);
    const hotelId = Number(hotelRes.lastInsertRowid);

    // Hash password + create user
    const hash = await bcrypt.hash(password, 10);
    const userRes = db.prepare(`
      INSERT INTO mkt_users (email, hotel_id, role, display_name, phone, password_hash, signup_source, last_login, status, created_at, updated_at)
      VALUES (?, ?, 'owner', ?, ?, ?, 'self', ?, 'active', ?, ?)
    `).run(email, hotelId, hotel_name, phone || null, hash, now, now, now);
    const userId = Number(userRes.lastInsertRowid);

    // Track event
    try {
      const { trackEvent } = require('../services/events');
      trackEvent({ event: 'signup_completed', hotelId, userId, meta: { industry: ind, ref_code: ref_code || null }, ip: req.ip });
    } catch {}

    // Seed industry wiki (12-15 entries khởi động phù hợp ngành)
    try {
      const { seedIndustryWiki } = require('../services/industry');
      const seeded = seedIndustryWiki(hotelId, ind);
      console.log(`[signup] seeded ${seeded} industry wiki entries (${ind}) for hotel ${hotelId}`);
    } catch (e: any) { console.error('[signup] seed wiki fail:', e?.message); }

    // Notify admin (best effort)
    try {
      const { notifyAdmin } = require('../services/telegram');
      if (typeof notifyAdmin === 'function') {
        notifyAdmin(`🎉 Self-signup mới\n${hotel_name} (${email})\nNgành: ${ind}\nHotel #${hotelId}`).catch(() => {});
      }
    } catch {}

    // Kick off auto-wiki nếu có website_url (background, không block response)
    if (website_url) {
      setImmediate(async () => {
        try {
          const { autoWikiFromUrl } = require('../services/auto-wiki');
          await autoWikiFromUrl(hotelId, website_url);
        } catch (e: any) { console.error('[signup] auto-wiki fail:', e?.message); }
      });
    }

    // Issue JWT
    const token = jwt.sign(
      { admin: false, hotelId, userId, role: 'owner', email },
      config.jwtSecret,
      { expiresIn: '30d' }
    );
    res.cookie('auth', token, authCookieOptions);

    res.json({
      ok: true,
      hotel_id: hotelId,
      user_id: userId,
      plan: 'free',
      trial_ends_at: trialEnds,
      auto_wiki_started: !!website_url,
    });
  } catch (e: any) {
    // v23: don't leak details
    console.error('[auth] signup error:', e);
    res.status(500).json({ error: 'Đăng ký thất bại. Vui lòng thử lại hoặc liên hệ support.' });
  }
});

/** LOGIN bằng email+password với password_hash (self-signup users) */
router.post('/signin', selfSignupDisabled, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Thiếu email/password' });

    const user = db.prepare(
      `SELECT u.*, h.name AS hotel_name, h.plan, h.status AS hotel_status, h.trial_ends_at, h.plan_expires_at
       FROM mkt_users u LEFT JOIN mkt_hotels h ON h.id = u.hotel_id
       WHERE u.email = ? AND u.signup_source = 'self' AND u.status = 'active' LIMIT 1`
    ).get(email) as any;
    if (!user || !user.password_hash) return res.status(401).json({ error: 'Sai email hoặc mật khẩu' });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Sai email hoặc mật khẩu' });

    if (user.hotel_status !== 'active') return res.status(403).json({ error: 'Tài khoản tạm ngừng. Liên hệ support.' });

    db.prepare(`UPDATE mkt_users SET last_login = ? WHERE id = ?`).run(Date.now(), user.id);

    const token = jwt.sign(
      { admin: false, hotelId: user.hotel_id, userId: user.id, role: user.role || 'owner', email: user.email },
      config.jwtSecret,
      { expiresIn: '30d' }
    );
    res.cookie('auth', token, authCookieOptions);

    res.json({
      ok: true, mode: 'self', hotel_name: user.hotel_name, plan: user.plan,
      trial_ends_at: user.trial_ends_at, plan_expires_at: user.plan_expires_at,
    });
  } catch (e: any) {
    // v23: don't leak details
    console.error('[auth] signin error:', e);
    res.status(500).json({ error: 'Đăng nhập thất bại. Vui lòng thử lại.' });
  }
});

router.post('/logout', (req, res) => {
  clearHotelSelection(res);
  res.clearCookie('auth', {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
  });
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const token = req.cookies?.auth;
  if (!token) return res.json({ authenticated: false });
  try {
    const payload = jwt.verify(token, config.jwtSecret) as any;
    const user = liveAuthUserFromPayload(payload);
    if (!user) return res.json({ authenticated: false });
    const hotel = db.prepare(`
      SELECT name, ota_hotel_id
        FROM mkt_hotels
       WHERE id = ? AND status = 'active'
       LIMIT 1
    `).get(user.hotelId) as { name?: string; ota_hotel_id?: number | null } | undefined;
    if (!user.admin && (!hotel || Number(hotel.ota_hotel_id) !== user.otaHotelId)) {
      return res.json({ authenticated: false });
    }
    res.json({
      authenticated: true,
      hotelId: user.hotelId,
      hotelName: hotel?.name || (user.admin ? 'Quản trị hệ thống' : undefined),
      otaHotelId: user.otaHotelId,
      role: user.role,
      email: user.email,
      admin: user.admin,
    });
  } catch {
    res.json({ authenticated: false });
  }
});

export default router;
