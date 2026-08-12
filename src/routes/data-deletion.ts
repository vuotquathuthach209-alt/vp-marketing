/**
 * Facebook Data Deletion Callback
 *
 * Spec: https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback
 *
 * FB gửi POST với body form-urlencoded: signed_request=<base64url.base64url>
 * - Phần 1: HMAC-SHA256 của phần 2 với META_APP_SECRET
 * - Phần 2: JSON { algorithm, issued_at, user_id, ... }
 *
 * Trả về JSON: { url, confirmation_code }
 *   url = trang status để user theo dõi
 *   confirmation_code = mã tra cứu
 */
import { Router } from 'express';
import crypto from 'crypto';
import { db } from '../db';
import { config } from '../config';
import rateLimit from 'express-rate-limit';
import {
  findSalesSubjectPropertyIds,
  forgetSalesSubject,
  subjectKeyHash,
} from '../services/sonder-sales-bridge';
import { queuePrivacyErasure } from '../services/sonder-erasure-bridge';
import { AuthRequest, authMiddleware, superadminOnly } from '../middleware/auth';

const router = Router();
const manualDeletionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.' },
});

// ── Init audit table ────────────────────────────────────────────────
db.exec(`
CREATE TABLE IF NOT EXISTS data_deletion_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  confirmation_code TEXT UNIQUE NOT NULL,
  fb_user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | downstream_pending | completed | failed
  source TEXT NOT NULL DEFAULT 'fb_callback', -- fb_callback | manual_form | api
  deleted_counts TEXT,                      -- JSON summary of rows deleted
  requested_at INTEGER NOT NULL,
  completed_at INTEGER,
  local_completed_at INTEGER,
  downstream_status TEXT,
  downstream_outbox_id INTEGER,
  downstream_completed_at INTEGER,
  schema_version TEXT NOT NULL DEFAULT 'privacy-erasure.v1',
  reviewed_by INTEGER,
  review_reference TEXT,
  reviewed_at INTEGER,
  signed_request_digest TEXT
);
CREATE INDEX IF NOT EXISTS idx_ddr_code ON data_deletion_requests(confirmation_code);
CREATE INDEX IF NOT EXISTS idx_ddr_fb ON data_deletion_requests(fb_user_id);
`);

const deletionColumns = new Set(
  (db.prepare(`PRAGMA table_info(data_deletion_requests)`).all() as Array<{ name: string }>)
    .map((column) => column.name),
);
for (const [name, ddl] of [
  ['local_completed_at', 'INTEGER'],
  ['downstream_status', 'TEXT'],
  ['downstream_outbox_id', 'INTEGER'],
  ['downstream_completed_at', 'INTEGER'],
  ['schema_version', `TEXT NOT NULL DEFAULT 'privacy-erasure.v1'`],
  ['reviewed_by', 'INTEGER'],
  ['review_reference', 'TEXT'],
  ['reviewed_at', 'INTEGER'],
  ['signed_request_digest', 'TEXT'],
] as const) {
  if (!deletionColumns.has(name)) db.exec(`ALTER TABLE data_deletion_requests ADD COLUMN ${name} ${ddl}`);
}
db.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS idx_ddr_signed_request_digest
  ON data_deletion_requests(signed_request_digest)
  WHERE signed_request_digest IS NOT NULL;
`);

// ── Helpers ─────────────────────────────────────────────────────────
function b64urlDecode(s: string): Buffer {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64');
}

function parseSignedRequest(
  signed: string,
  secret: string,
  nowMs: number = Date.now(),
): { user_id: string; issued_at: number; algorithm: 'HMAC-SHA256' } | null {
  try {
    const [sigB64, payloadB64] = signed.split('.');
    if (!sigB64 || !payloadB64) return null;
    const expected = crypto.createHmac('sha256', secret).update(payloadB64).digest();
    const provided = b64urlDecode(sigB64);
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) return null;
    const payload = JSON.parse(b64urlDecode(payloadB64).toString('utf8')) as Record<string, unknown>;
    if (String(payload.algorithm || '').toUpperCase() !== 'HMAC-SHA256') return null;
    const issuedAt = Number(payload.issued_at);
    const userId = typeof payload.user_id === 'string' ? payload.user_id.trim() : '';
    if (!Number.isSafeInteger(issuedAt) || issuedAt <= 0 || !userId || userId.length > 512) return null;
    const nowSeconds = Math.floor(nowMs / 1000);
    // Meta signed requests are short-lived authorization artifacts. A small
    // future skew is tolerated, while stale requests fail closed.
    if (issuedAt > nowSeconds + 300 || issuedAt < nowSeconds - 86_400) return null;
    return { user_id: userId, issued_at: issuedAt, algorithm: 'HMAC-SHA256' };
  } catch {
    return null;
  }
}

function genCode(): string {
  return crypto.randomBytes(12).toString('hex');
}

// ── Core deletion logic ─────────────────────────────────────────────
/** Explicit allowlist of direct provider-subject identifiers across legacy modules. */
export const VERIFIED_SUBJECT_DIRECT_IDENTIFIERS: ReadonlyArray<{
  table: string;
  columns: readonly string[];
}> = [
  { table: 'customer_contacts', columns: ['sender_id'] },
  { table: 'conversation_memory', columns: ['sender_id'] },
  { table: 'guest_profiles', columns: ['fb_user_id', 'sender_id'] },
  { table: 'pending_bookings', columns: ['fb_sender_id'] },
  { table: 'appointments', columns: ['sender_id'] },
  { table: 'agent_tool_calls', columns: ['sender_id'] },
  { table: 'bot_feedback', columns: ['sender_id'] },
  { table: 'auto_replies', columns: ['sender_id'] },
  { table: 'bot_conversation_state', columns: ['sender_id'] },
  { table: 'bot_booking_drafts', columns: ['sender_id'] },
  { table: 'customer_memory', columns: ['sender_id'] },
  { table: 'ocr_receipts', columns: ['sender_id'] },
  { table: 'bot_reply_outcomes', columns: ['sender_id'] },
  { table: 'funnel_stage_transitions', columns: ['sender_id'] },
  { table: 'promotion_usage', columns: ['sender_id'] },
  { table: 'audience_memberships', columns: ['sender_id'] },
  { table: 'broadcast_sends', columns: ['sender_id'] },
  { table: 'reply_assignments', columns: ['sender_id'] },
  { table: 'scheduled_outreach', columns: ['sender_id'] },
  { table: 'outreach_rate_log', columns: ['sender_id'] },
  { table: 'revenue_events', columns: ['sender_id'] },
  { table: 'attribution_links', columns: ['sender_id'] },
  { table: 'customer_ltv', columns: ['sender_id'] },
  { table: 'sync_bookings', columns: ['sender_id'] },
  { table: 'agentic_template_selections', columns: ['sender_id'] },
  { table: 'agentic_template_tracking', columns: ['sender_id'] },
  { table: 'agentic_opening_cache', columns: ['sender_id'] },
  { table: 'intent_logs', columns: ['sender_id'] },
  { table: 'chatwoot_bridge_mappings', columns: ['fb_psid'] },
] as const;

function deleteAllDataForFbUser(fbUserId: string): Record<string, number> {
    const counts: Record<string, number> = {};
    // Identifiers are static constants above; no user-controlled SQL identifiers.
    for (const entry of VERIFIED_SUBJECT_DIRECT_IDENTIFIERS) {
      const exists = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`)
        .get(entry.table);
      if (!exists) {
        counts[entry.table] = 0;
        continue;
      }
      const available = new Set(
        (db.prepare(`PRAGMA table_info(${entry.table})`).all() as Array<{ name: string }>)
          .map((column) => column.name),
      );
      const columns = entry.columns.filter((column) => available.has(column));
      if (columns.length === 0) {
        counts[entry.table] = 0;
        continue;
      }
      const where = columns.map((column) => `${column} = ?`).join(' OR ');
      const result = db.prepare(`DELETE FROM ${entry.table} WHERE ${where}`)
        .run(...columns.map(() => fbUserId));
      counts[entry.table] = result.changes || 0;
    }

    // Purpose-limited JSON audit/event rows that contain a direct sender key.
    if (hasColumns('events', ['meta'])) {
      counts.events = db.prepare(`
        DELETE FROM events
         WHERE CASE WHEN json_valid(meta) THEN json_extract(meta, '$.sender_id') END = ?
      `).run(fbUserId).changes || 0;
    }
    if (hasColumns('sync_events_log', ['payload_json'])) {
      counts.sync_events_log = db.prepare(`
        DELETE FROM sync_events_log
         WHERE CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.sender_id') END = ?
      `).run(fbUserId).changes || 0;
    }

    // Older manual/audit requests must not keep a raw PSID after a verified request.
    const subjectHash = `hash:${subjectKeyHash('facebook', fbUserId)}`;
    counts.deletion_request_identifiers = db.prepare(`
      UPDATE data_deletion_requests SET fb_user_id = ?
       WHERE fb_user_id = ? OR fb_user_id = ?
    `).run(subjectHash, fbUserId, `psid:${fbUserId}`).changes || 0;
    counts.sales_outbox = forgetSalesSubject('facebook', fbUserId);
    return counts;
}

function hasColumns(table: string, required: string[]): boolean {
  const exists = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table);
  if (!exists) return false;
  const columns = new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((entry) => entry.name),
  );
  return required.every((name) => columns.has(name));
}

/** Test/support helper: prove every present direct-identifier table is clean. */
export function countVerifiedSubjectDirectIdentifierRows(sourceId: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of VERIFIED_SUBJECT_DIRECT_IDENTIFIERS) {
    if (!hasColumns(entry.table, [])) continue;
    const available = new Set(
      (db.prepare(`PRAGMA table_info(${entry.table})`).all() as Array<{ name: string }>)
        .map((column) => column.name),
    );
    const columns = entry.columns.filter((column) => available.has(column));
    if (columns.length === 0) continue;
    const where = columns.map((column) => `${column} = ?`).join(' OR ');
    const row = db.prepare(`SELECT COUNT(*) AS count FROM ${entry.table} WHERE ${where}`)
      .get(...columns.map(() => sourceId)) as { count: number };
    counts[entry.table] = row.count;
  }
  return counts;
}

/**
 * Resolve only explicit local-tenant -> canonical PMS mappings. A privacy
 * operation must never guess that a local hotel id equals a PMS property id.
 */
function resolveCanonicalPropertyIdsForFacebookSubject(fbUserId: string): number[] {
  const ids = new Set(findSalesSubjectPropertyIds('facebook', fbUserId));
  const addRows = (sql: string) => {
    const rows = db.prepare(sql).all(fbUserId) as Array<{ property_id?: number | string | null }>;
    for (const row of rows) {
      const id = Number(row.property_id);
      if (Number.isSafeInteger(id) && id > 0) ids.add(id);
    }
  };

  if (hasColumns('customer_contacts', ['sender_id', 'hotel_id']) && hasColumns('mkt_hotels', ['id', 'ota_hotel_id'])) {
    addRows(`
      SELECT DISTINCT mh.ota_hotel_id AS property_id
        FROM customer_contacts cc
        JOIN mkt_hotels mh ON mh.id = cc.hotel_id
       WHERE cc.sender_id = ? AND mh.ota_hotel_id IS NOT NULL
    `);
  }
  if (hasColumns('guest_profiles', ['fb_user_id', 'hotel_id']) && hasColumns('mkt_hotels', ['id', 'ota_hotel_id'])) {
    addRows(`
      SELECT DISTINCT mh.ota_hotel_id AS property_id
        FROM guest_profiles gp
        JOIN mkt_hotels mh ON mh.id = gp.hotel_id
       WHERE gp.fb_user_id = ? AND mh.ota_hotel_id IS NOT NULL
    `);
  }
  if (
    hasColumns('conversation_memory', ['sender_id', 'page_id'])
    && hasColumns('pages', ['id', 'hotel_id'])
    && hasColumns('mkt_hotels', ['id', 'ota_hotel_id'])
  ) {
    addRows(`
      SELECT DISTINCT mh.ota_hotel_id AS property_id
        FROM conversation_memory cm
        JOIN pages p ON p.id = cm.page_id
        JOIN mkt_hotels mh ON mh.id = p.hotel_id
       WHERE cm.sender_id = ? AND mh.ota_hotel_id IS NOT NULL
    `);
  }

  return [...ids].sort((a, b) => a - b);
}

// ── FB callback endpoint ────────────────────────────────────────────
router.post('/callback', (req, res) => {
  const signed = String((req.body && req.body.signed_request) || '');
  // Security-sensitive callbacks use only immutable process configuration.
  // META_APP_SECRET is canonical; FB_APP_SECRET remains a migration alias.
  const secret = process.env.META_APP_SECRET || process.env.FB_APP_SECRET || '';
  if (!signed || !secret) {
    return res.status(400).json({ error: 'missing signed_request or META_APP_SECRET' });
  }
  const payload = parseSignedRequest(signed, secret);
  if (!payload || !payload.user_id) {
    return res.status(400).json({ error: 'invalid signed_request' });
  }

  const signedRequestDigest = crypto.createHash('sha256').update(signed, 'utf8').digest('hex');
  const base = config.publicUrl;
  const replay = db.prepare(`
    SELECT confirmation_code FROM data_deletion_requests
     WHERE signed_request_digest = ? LIMIT 1
  `).get(signedRequestDigest) as { confirmation_code?: string } | undefined;
  if (replay?.confirmation_code) {
    return res.json({
      url: `${base}/data-deletion/status?code=${replay.confirmation_code}`,
      confirmation_code: replay.confirmation_code,
    });
  }

  const code = genCode();
  const now = Date.now();
  db.prepare(
    `INSERT INTO data_deletion_requests
       (confirmation_code, fb_user_id, status, source, requested_at, downstream_status,
        schema_version, signed_request_digest)
     VALUES (?, ?, 'pending', 'fb_callback', ?, 'not_started', 'privacy-erasure.v1', ?)`
  ).run(code, `hash:${subjectKeyHash('facebook', payload.user_id)}`, now, signedRequestDigest);

  // Local erasure and durable downstream enqueue are one SQLite transaction.
  // A mapped PMS property is never reported complete until PMS confirms it.
  try {
    db.transaction(() => {
      const propertyIds = resolveCanonicalPropertyIdsForFacebookSubject(payload.user_id!);
      const counts = deleteAllDataForFbUser(payload.user_id!);
      const localCompletedAt = Date.now();

      if (propertyIds.length > 0) {
        const downstream = queuePrivacyErasure({
          sourceChannel: 'facebook',
          sourceId: payload.user_id!,
          propertyIds,
          requestReference: code,
          requestedAt: new Date(now).toISOString(),
        });
        const alreadyCompleted = downstream.status === 'sent';
        db.prepare(
          `UPDATE data_deletion_requests
              SET status = ?, deleted_counts = ?, local_completed_at = ?,
                  downstream_status = ?, downstream_outbox_id = ?,
                  downstream_completed_at = ?, completed_at = ?
            WHERE confirmation_code = ?`
        ).run(
          alreadyCompleted ? 'completed' : 'downstream_pending',
          JSON.stringify(counts),
          localCompletedAt,
          alreadyCompleted ? 'completed' : 'queued',
          downstream.id,
          alreadyCompleted ? localCompletedAt : null,
          alreadyCompleted ? localCompletedAt : null,
          code,
        );
      } else {
        // No explicit canonical mapping means there is no safe PMS target. Do
        // not fan out globally; make the not-applicable outcome visible.
        db.prepare(
          `UPDATE data_deletion_requests
              SET status = 'completed', deleted_counts = ?, local_completed_at = ?,
                  downstream_status = 'not_applicable_no_mapped_property', completed_at = ?
            WHERE confirmation_code = ?`
        ).run(JSON.stringify(counts), localCompletedAt, localCompletedAt, code);
      }
    })();
  } catch (e: any) {
    console.error('[data-deletion] verified erasure failed:', e?.message || 'unknown');
    db.prepare(
      `UPDATE data_deletion_requests
          SET status = 'failed', downstream_status = 'not_queued'
        WHERE confirmation_code = ?`
    ).run(code);
  }

  res.json({
    url: `${base}/data-deletion/status?code=${code}`,
    confirmation_code: code,
  });
});

// ── Status endpoint ─────────────────────────────────────────────────
// /api/data-deletion/status → JSON (for programmatic/FB)
// /data-deletion/status     → HTML (human-friendly, URL returned to FB)
router.get('/status', (req, res) => {
  const code = String(req.query.code || '');
  const wantsHtml = !req.baseUrl.startsWith('/api');
  const row = code ? db.prepare(
    `SELECT confirmation_code, status, source, deleted_counts, requested_at, completed_at,
            local_completed_at, downstream_status, downstream_completed_at, schema_version
     FROM data_deletion_requests WHERE confirmation_code = ?`
  ).get(code) as any : null;

  if (!wantsHtml) {
    if (!code) return res.status(400).json({ error: 'missing code' });
    if (!row) return res.status(404).json({ error: 'not found' });
    return res.json({
      confirmation_code: row.confirmation_code,
      status: row.status,
      source: row.source,
      requested_at: row.requested_at,
      completed_at: row.completed_at,
      local_status: row.local_completed_at ? 'completed' : 'pending',
      local_completed_at: row.local_completed_at,
      downstream_status: row.downstream_status,
      downstream_completed_at: row.downstream_completed_at,
      schema_version: row.schema_version,
      deleted: row.deleted_counts ? JSON.parse(row.deleted_counts) : null,
    });
  }

  const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
  const fmt = (ms?: number) => ms ? new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
  const deleted = row?.deleted_counts ? JSON.parse(row.deleted_counts) : null;
  const statusPill = row ? ({
    completed: '<span style="background:#dcfce7;color:#166534;padding:4px 12px;border-radius:999px;font-weight:600">✅ Đã xóa</span>',
    pending:   '<span style="background:#fef3c7;color:#92400e;padding:4px 12px;border-radius:999px;font-weight:600">⏳ Đang xử lý</span>',
    downstream_pending: '<span style="background:#fef3c7;color:#92400e;padding:4px 12px;border-radius:999px;font-weight:600">⏳ Đang đồng bộ PMS</span>',
    failed:    '<span style="background:#fee2e2;color:#991b1b;padding:4px 12px;border-radius:999px;font-weight:600">❌ Lỗi</span>',
  } as any)[row.status] || row.status : '';

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Trạng thái xóa dữ liệu — VP Marketing</title>
<script src="https://cdn.tailwindcss.com"></script>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>body{font-family:'Inter',sans-serif;background:linear-gradient(180deg,#eef2ff,#f6f7fb);min-height:100vh}</style>
</head><body class="text-slate-800">
<div class="max-w-2xl mx-auto px-5 py-12">
  <a href="/data-deletion.html" class="text-sm text-indigo-600 hover:underline">← Hướng dẫn xóa dữ liệu</a>
  <h1 class="text-3xl font-extrabold mt-3 mb-6">Trạng thái yêu cầu xóa</h1>
  ${!code ? `
    <div class="bg-white rounded-2xl shadow-lg p-8 text-center">
      <p class="text-slate-500">Thiếu mã xác nhận. Nhập mã bên dưới để tra cứu:</p>
      <form method="GET" class="mt-4 flex gap-2">
        <input name="code" class="flex-1 border rounded-lg px-3 py-2 text-sm" placeholder="Mã xác nhận" required />
        <button class="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-semibold">Tra cứu</button>
      </form>
    </div>` : !row ? `
    <div class="bg-white rounded-2xl shadow-lg p-8 text-center">
      <p class="text-2xl">❓</p>
      <h2 class="text-xl font-bold mt-2">Không tìm thấy mã</h2>
      <p class="text-slate-500 mt-2">Mã <code class="bg-slate-100 px-2 py-0.5 rounded">${esc(code)}</code> không có trong hệ thống.</p>
    </div>` : `
    <div class="bg-white rounded-2xl shadow-lg p-8">
      <div class="flex items-center justify-between mb-4">
        <div><div class="text-xs text-slate-500 mb-1">Mã xác nhận</div><code class="bg-slate-100 px-3 py-1 rounded font-mono">${esc(row.confirmation_code)}</code></div>
        ${statusPill}
      </div>
      <table class="w-full text-sm">
        <tr><td class="py-2 text-slate-500">Thời gian yêu cầu</td><td class="py-2 font-medium text-right">${fmt(row.requested_at)}</td></tr>
        <tr class="border-t"><td class="py-2 text-slate-500">Xóa tại Marketing</td><td class="py-2 font-medium text-right">${row.local_completed_at ? 'Đã hoàn tất' : 'Đang xử lý'}</td></tr>
        <tr class="border-t"><td class="py-2 text-slate-500">Đồng bộ PMS</td><td class="py-2 font-medium text-right">${esc(row.downstream_status || 'not_started')}</td></tr>
        <tr class="border-t"><td class="py-2 text-slate-500">Thời gian hoàn tất</td><td class="py-2 font-medium text-right">${fmt(row.completed_at)}</td></tr>
        <tr class="border-t"><td class="py-2 text-slate-500">Nguồn yêu cầu</td><td class="py-2 font-medium text-right">${row.source === 'fb_callback' ? 'Facebook' : row.source === 'manual_form' ? 'Biểu mẫu thủ công' : esc(row.source)}</td></tr>
      </table>
      ${deleted ? `
      <div class="mt-6 pt-5 border-t">
        <h3 class="font-semibold mb-3">Chi tiết dữ liệu đã xóa</h3>
        <ul class="text-sm space-y-1">
          ${Object.entries(deleted).map(([k, v]) => `<li class="flex justify-between"><span class="text-slate-500">${esc(k)}</span><span class="font-mono font-semibold">${esc(v)} bản ghi</span></li>`).join('')}
        </ul>
      </div>` : ''}
      <p class="text-xs text-slate-400 mt-6 text-center">Yêu cầu xóa vĩnh viễn theo Nghị định 13/2023/NĐ-CP và chính sách Meta.</p>
    </div>`}
  <div class="text-center mt-6 text-xs text-slate-400">
    <a href="/privacy.html" class="hover:underline">Bảo mật</a> • <a href="/terms.html" class="hover:underline">Điều khoản</a> • <a href="/" class="hover:underline">Trang chủ</a>
  </div>
</div></body></html>`);
});

// ── Manual deletion request (form from /data-deletion.html) ─────────
router.post('/manual', manualDeletionLimiter, (req, res) => {
  const fbUserId = String(req.body?.fb_user_id || '').trim();
  const email = String(req.body?.email || '').trim();
  if (!fbUserId && !email) {
    return res.status(400).json({ error: 'fb_user_id hoặc email là bắt buộc' });
  }
  if (fbUserId.length > 128 || email.length > 254) {
    return res.status(400).json({ error: 'Dữ liệu yêu cầu không hợp lệ' });
  }
  const code = genCode();
  const now = Date.now();

  // P0 containment: a public form must never delete records based only on an
  // unverified PSID/email supplied by the caller. Queue the request for
  // identity verification. The signed Meta callback above remains automatic.
  db.prepare(
    `INSERT INTO data_deletion_requests (confirmation_code, fb_user_id, status, source, requested_at)
     VALUES (?, ?, 'pending', 'manual_form', ?)`
  ).run(code, fbUserId || `email:${email}`, now);
  res.status(202).json({
    ok: true,
    confirmation_code: code,
    status_url: `/data-deletion/status?code=${code}`,
    status: 'pending',
    message: 'Yêu cầu đã được tiếp nhận và chờ xác minh danh tính.',
  });
});

// Manual submissions require an authenticated superadmin to verify identity.
// The public caller can never self-verify or execute the erasure.
router.get('/admin/requests', authMiddleware, superadminOnly, (_req: AuthRequest, res) => {
  const rows = db.prepare(`
    SELECT confirmation_code, status, source, requested_at, local_completed_at,
           downstream_status, completed_at
      FROM data_deletion_requests
     WHERE source = 'manual_form'
     ORDER BY requested_at ASC
     LIMIT 100
  `).all();
  res.json({ requests: rows });
});

router.post('/admin/requests/:code/reject', authMiddleware, superadminOnly, (req: AuthRequest, res) => {
  const code = String(req.params.code || '');
  const result = db.prepare(`
    UPDATE data_deletion_requests
       SET status = 'failed', downstream_status = 'rejected_identity_not_verified',
           reviewed_by = ?, review_reference = ?, reviewed_at = ?
     WHERE confirmation_code = ? AND source = 'manual_form' AND status = 'pending'
  `).run(
    req.user?.userId || null,
    String(req.body?.reason || 'identity_not_verified').slice(0, 255),
    Date.now(),
    code,
  );
  if (result.changes === 0) return res.status(409).json({ error: 'Yêu cầu không còn ở trạng thái chờ xác minh' });
  return res.json({ success: true, status: 'rejected' });
});

router.post('/admin/requests/:code/verify', authMiddleware, superadminOnly, (req: AuthRequest, res) => {
  const code = String(req.params.code || '');
  const verifiedPsid = String(req.body?.verified_psid || '').trim();
  const reference = String(req.body?.verification_reference || '').trim();
  if (!/^[A-Za-z0-9_-]{3,128}$/.test(verifiedPsid) || reference.length < 8 || reference.length > 255) {
    return res.status(400).json({ error: 'PSID hoặc bằng chứng xác minh không hợp lệ' });
  }
  const result = db.prepare(`
    UPDATE data_deletion_requests
       SET fb_user_id = ?, reviewed_by = ?, review_reference = ?, reviewed_at = ?,
           downstream_status = 'identity_verified'
     WHERE confirmation_code = ? AND source = 'manual_form' AND status = 'pending'
  `).run(`psid:${verifiedPsid}`, req.user?.userId || null, reference, Date.now(), code);
  if (result.changes === 0) return res.status(409).json({ error: 'Yêu cầu không còn ở trạng thái chờ xác minh' });
  return res.json({ success: true, status: 'identity_verified' });
});

router.post('/admin/requests/:code/execute', authMiddleware, superadminOnly, (req: AuthRequest, res) => {
  const code = String(req.params.code || '');
  const row = db.prepare(`
    SELECT fb_user_id FROM data_deletion_requests
     WHERE confirmation_code = ? AND source = 'manual_form' AND status = 'pending'
  `).get(code) as { fb_user_id: string } | undefined;
  if (!row) return res.status(409).json({ error: 'Yêu cầu không còn ở trạng thái chờ xác minh' });
  if (!String(row.fb_user_id).startsWith('psid:')) {
    return res.status(422).json({
      error: 'Quản trị viên phải lưu định danh dưới dạng psid:<ID> sau khi xác minh với Meta',
    });
  }
  const sourceId = String(row.fb_user_id).slice(5).trim();
  if (!sourceId) return res.status(422).json({ error: 'PSID đã xác minh không hợp lệ' });

  try {
    db.transaction(() => {
      const propertyIds = resolveCanonicalPropertyIdsForFacebookSubject(sourceId);
      const counts = deleteAllDataForFbUser(sourceId);
      const localCompletedAt = Date.now();
      db.prepare(`
        UPDATE data_deletion_requests
           SET fb_user_id = ?, deleted_counts = ?, local_completed_at = ?
         WHERE confirmation_code = ?
      `).run(`hash:${subjectKeyHash('facebook', sourceId)}`, JSON.stringify(counts), localCompletedAt, code);

      if (propertyIds.length > 0) {
        const downstream = queuePrivacyErasure({
          sourceChannel: 'facebook',
          sourceId,
          propertyIds,
          requestReference: code,
          requestedAt: new Date(localCompletedAt).toISOString(),
        });
        db.prepare(`
          UPDATE data_deletion_requests
             SET status = 'downstream_pending', downstream_status = 'queued',
                 downstream_outbox_id = ?
           WHERE confirmation_code = ?
        `).run(downstream.id, code);
      } else {
        db.prepare(`
          UPDATE data_deletion_requests
             SET status = 'completed', downstream_status = 'not_applicable_no_mapped_property',
                 completed_at = ?
           WHERE confirmation_code = ?
        `).run(localCompletedAt, code);
      }
    })();
    return res.status(202).json({ success: true, status: 'processing' });
  } catch (error: any) {
    console.error('[data-deletion] manual verified erasure failed:', error?.message || 'unknown');
    return res.status(500).json({ success: false, error: 'Không thể thực thi yêu cầu xóa' });
  }
});

export default router;
