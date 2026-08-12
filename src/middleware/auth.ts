import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { db } from '../db';

/**
 * Sprint 9 Phase 1 — Multi-tenant Auth
 *
 * JWT payload: { admin, hotelId, userId, otaHotelId, otaOwnerId, role, email }
 * - admin: true = old-style admin login (backward compat)
 * - hotelId: mkt_hotels.id — inject vào mọi request
 * - userId: mkt_users.id
 * - otaHotelId/otaOwnerId: mutable OTA association snapshot, rechecked per request
 * - role: superadmin | owner | staff
 */

export interface AuthUser {
  admin: boolean;
  hotelId: number;
  userId?: number;
  otaHotelId?: number;
  otaOwnerId?: number;
  role?: string;      // superadmin | owner | staff
  email?: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

const ALLOWED_ROLES = new Set(['superadmin', 'owner', 'staff']);

/** Convert a verified JWT payload into a tenant-safe application identity. */
export function authUserFromPayload(payload: any): AuthUser | null {
  const legacyAdmin = payload?.admin === true
    && (!payload?.role || payload.role === 'superadmin');
  const role = legacyAdmin ? 'superadmin' : payload?.role;
  const hotelId = legacyAdmin ? 1 : Number(payload?.hotelId);
  const userId = Number(payload?.userId);
  const otaHotelId = Number(payload?.otaHotelId);
  const otaOwnerId = Number(payload?.otaOwnerId);
  const email = typeof payload?.email === 'string' ? payload.email.trim() : '';

  if (!ALLOWED_ROLES.has(role)) return null;
  if (role === 'superadmin' && !legacyAdmin) return null;
  if (!Number.isSafeInteger(hotelId) || hotelId <= 0) return null;
  if (!legacyAdmin) {
    if (!Number.isSafeInteger(userId) || userId <= 0) return null;
    if (!Number.isSafeInteger(otaHotelId) || otaHotelId <= 0) return null;
    if (!Number.isSafeInteger(otaOwnerId) || otaOwnerId <= 0) return null;
    if (!email || !email.includes('@')) return null;
  }

  return {
    admin: role === 'superadmin',
    hotelId,
    userId: Number.isSafeInteger(userId) ? userId : undefined,
    otaHotelId: Number.isSafeInteger(otaHotelId) ? otaHotelId : undefined,
    otaOwnerId: Number.isSafeInteger(otaOwnerId) ? otaOwnerId : undefined,
    role,
    email: email || undefined,
  };
}

/**
 * Revalidate mutable tenant identity on every request. A signed JWT proves who
 * received it; it must not preserve access after the local user is disabled or
 * its OTA property mapping is changed by an administrator.
 */
export function liveAuthUserFromPayload(payload: any): AuthUser | null {
  const user = authUserFromPayload(payload);
  if (!user) return null;

  // Backward compatibility is limited to superadmin. Tenant tokens always need
  // a concrete live user and the exact property mapping recorded in the JWT.
  if (user.role === 'superadmin') return user;

  const live = db.prepare(`
    SELECT
      u.id AS user_id,
      u.email,
      u.hotel_id,
      u.role,
      u.status AS user_status,
      u.ota_owner_id,
      h.ota_hotel_id,
      h.status AS hotel_status
    FROM mkt_users u
    JOIN mkt_hotels h ON h.id = u.hotel_id
    WHERE u.id = ? AND u.hotel_id = ?
    LIMIT 1
  `).get(user.userId, user.hotelId) as {
    user_id?: number;
    email?: string;
    hotel_id?: number;
    role?: string;
    user_status?: string;
    ota_owner_id?: number | null;
    ota_hotel_id?: number | null;
    hotel_status?: string;
  } | undefined;

  if (!live || live.user_status !== 'active' || live.hotel_status !== 'active') return null;
  if (!ALLOWED_ROLES.has(live.role || '') || live.role !== user.role) return null;
  if (Number(live.ota_hotel_id) !== user.otaHotelId) return null;
  if (Number(live.ota_owner_id) !== user.otaOwnerId) return null;
  if (!live.email || live.email.toLowerCase() !== user.email?.toLowerCase()) return null;

  return user;
}

export function authMiddleware(req: AuthRequest, res: Response, next: NextFunction) {
  const token = req.cookies?.auth || req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Chưa đăng nhập' });

  try {
    const payload = jwt.verify(token, config.jwtSecret) as any;

    // Backward compatibility is restricted to old explicit admin tokens.
    // Tenant users without hotelId must fail closed instead of falling into hotel 1.
    const user = liveAuthUserFromPayload(payload);
    if (!user) return res.status(401).json({ error: 'Token thiếu thông tin tenant hợp lệ' });
    req.user = user;

    next();
  } catch {
    return res.status(401).json({ error: 'Token không hợp lệ' });
  }
}

/** Middleware: chỉ cho superadmin */
export function superadminOnly(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'superadmin') {
    return res.status(403).json({ error: 'Chỉ super admin mới được truy cập' });
  }
  next();
}

/** Helper: lấy hotelId từ request (guaranteed after authMiddleware) */
export function getHotelId(req: AuthRequest): number {
  if (!req.user || !Number.isSafeInteger(req.user.hotelId) || req.user.hotelId <= 0) {
    throw new Error('Authenticated tenant context is missing');
  }
  return req.user.hotelId;
}
