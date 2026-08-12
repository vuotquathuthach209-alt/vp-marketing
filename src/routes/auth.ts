import { Request, Response, Router } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from '../config';
import { db } from '../db';
import { liveAuthUserFromPayload } from '../middleware/auth';

const router = Router();

// Rate limiting: max 5 login attempts per IP per 15 minutes
const loginAttempts: Map<string, { count: number; resetAt: number }> = new Map();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const authCookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: config.nodeEnv === 'production',
  maxAge: 30 * 24 * 60 * 60 * 1000,
};

interface OtaAuthIdentity {
  ota_owner_id: number;
  full_name: string;
  email: string;
  hotel_ids: number[];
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
      && ownedHotels.has(otaHotelId);
  }) || null;
}

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  entry.count++;
  return entry.count <= MAX_ATTEMPTS;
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

function hotelAuthorityUrl(env: NodeJS.ProcessEnv): URL {
  const url = new URL(env.HOTEL_AUTH_URL || 'https://sondervn.com/api/hotel/auth/login');
  if (url.protocol !== 'https:' || url.hostname !== 'sondervn.com'
      || url.pathname !== '/api/hotel/auth/login' || url.username || url.password
      || url.search || url.hash) {
    throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_NOT_CONFIGURED');
  }
  return url;
}

/**
 * Delegate password verification to Sonder's canonical hotel-auth service.
 * Marketing never reads password hashes or stores the returned Web/PMS tokens.
 */
export async function verifyHotelCredentials(
  rawEmail: string,
  password: string,
  fetchImpl: typeof fetch = fetch,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OtaAuthIdentity | null> {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !password) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchImpl(hotelAuthorityUrl(env), {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > 64 * 1024) throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_INVALID_RESPONSE');
    const raw = await response.text();
    if (Buffer.byteLength(raw, 'utf8') > 64 * 1024) {
      throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_INVALID_RESPONSE');
    }
    let body: any = null;
    try { body = raw ? JSON.parse(raw) : null; }
    catch { throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_INVALID_RESPONSE'); }
    if (response.status === 400 || response.status === 401 || response.status === 403) return null;
    if (response.status === 429) throw new HotelAuthorityError(429, 'HOTEL_AUTHORITY_RATE_LIMITED');
    if (!response.ok || body?.success !== true) throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_UNAVAILABLE');

    const ownerId = Number(body?.owner?.id);
    const ownerEmail = String(body?.owner?.email || '').trim().toLowerCase();
    const fullName = String(body?.owner?.fullName || '').trim();
    const hotels = Array.isArray(body?.hotels) ? body.hotels : [];
    const hotelIds = [...new Set<number>(hotels
      .filter((hotel: any) => hotel?.status === 'active' || hotel?.status === 'pending')
      .map((hotel: any) => Number(hotel?.id))
      .filter((id: number) => Number.isSafeInteger(id) && id > 0))];
    if (!Number.isSafeInteger(ownerId) || ownerId <= 0 || ownerEmail !== email
        || !fullName || hotelIds.length === 0) {
      throw new HotelAuthorityError(503, 'HOTEL_AUTHORITY_INVALID_RESPONSE');
    }
    return { ota_owner_id: ownerId, full_name: fullName, email: ownerEmail, hotel_ids: hotelIds };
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
  if (!checkLoginRateLimit(ip)) {
    return res.status(429).json({ error: 'Qua nhieu lan dang nhap. Vui long doi 15 phut.' });
  }

  const { password, email } = req.body;

  // Mode 1: Admin password (backward compat / superadmin)
  if (password && !email) {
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
  if (email && password) {
    try {
      // Step 1: Verify against OTA DB (read-only)
      const normalizedEmail = String(email).trim().toLowerCase();
      const otaUser = await verifyHotelCredentials(normalizedEmail, password);
      if (!otaUser) {
        return res.status(401).json({ error: 'Email hoặc mật khẩu không đúng' });
      }

      // Step 2: A local user is an authorization record, not just an email
      // cache. Inspect inactive and stale rows as well so they can never fall
      // through into auto-provisioning.
      const localUsers = db.prepare(`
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
      `).all(otaUser.email) as LocalMktAuthUser[];
      let mktUser = selectAuthorizedMktUser(localUsers, otaUser);

      if (!mktUser) {
        if (localUsers.length > 0) {
          return res.status(403).json({
            error: 'Quyền truy cập Marketing không còn khớp với tài khoản OTA. Liên hệ quản trị Sonder.',
          });
        }

        // Check if there's an mkt_hotel linked to any of their OTA hotels
        let linkedHotel: { id: number; ota_hotel_id: number; name: string; plan: string } | null = null;

        for (const otaHotelId of otaUser.hotel_ids) {
          const linked = db.prepare(
            `SELECT id, ota_hotel_id, name, plan
               FROM mkt_hotels
              WHERE ota_hotel_id = ? AND status = 'active'`
          ).get(otaHotelId) as { id: number; ota_hotel_id: number; name: string; plan: string } | undefined;
          if (linked) {
            linkedHotel = linked;
            break;
          }
        }

        if (!linkedHotel) {
          return res.status(403).json({
            error: 'Tài khoản chưa được cấp quyền sử dụng VP Marketing. Liên hệ admin.',
            ota_verified: true,
          });
        }

        // Auto-create MKT user
        const now = Date.now();
        const r = db.prepare(`
          INSERT INTO mkt_users (email, hotel_id, ota_owner_id, role, display_name, last_login, status, created_at, updated_at)
          VALUES (?, ?, ?, 'owner', ?, ?, 'active', ?, ?)
        `).run(otaUser.email, linkedHotel.id, otaUser.ota_owner_id, otaUser.full_name, now, now, now);

        mktUser = {
          id: Number(r.lastInsertRowid),
          email: otaUser.email,
          hotel_id: linkedHotel.id,
          role: 'owner',
          display_name: otaUser.full_name,
          hotel_name: linkedHotel.name,
          plan: linkedHotel.plan,
          hotel_status: 'active',
          ota_hotel_id: linkedHotel.ota_hotel_id,
          status: 'active',
          ota_owner_id: otaUser.ota_owner_id,
        };
      }

      // Step 3: Check hotel is active
      if (mktUser.hotel_status !== 'active') {
        return res.status(403).json({ error: 'Khách sạn đang tạm ngừng. Liên hệ admin.' });
      }

      const linkedOtaHotelId = Number(mktUser.ota_hotel_id);
      if (!Number.isSafeInteger(linkedOtaHotelId) || linkedOtaHotelId <= 0
          || !otaUser.hotel_ids.includes(linkedOtaHotelId)) {
        return res.status(403).json({
          error: 'Cơ sở Marketing không còn thuộc tài khoản OTA này. Liên hệ quản trị Sonder.',
        });
      }

      // Update only after every mutable association has passed validation.
      db.prepare(`UPDATE mkt_users SET last_login = ? WHERE id = ?`).run(Date.now(), mktUser.id);

      // Step 4: Issue JWT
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
        { expiresIn: '8h' }
      );

      res.cookie('auth', token, authCookieOptions);

      return res.json({
        ok: true,
        mode: 'hotel',
        hotel_name: mktUser.hotel_name,
        plan: mktUser.plan,
        role: mktUser.role,
      });
    } catch (e: any) {
      if (e instanceof HotelAuthorityError) {
        const message = e.status === 429
          ? 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau.'
          : 'Dịch vụ xác thực Sonder đang tạm thời không khả dụng. Vui lòng thử lại.';
        return res.status(e.status).json({ error: message, code: e.message });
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
    res.json({
      authenticated: true,
      hotelId: user.hotelId,
      role: user.role,
      email: user.email,
      admin: user.admin,
    });
  } catch {
    res.json({ authenticated: false });
  }
});

export default router;
