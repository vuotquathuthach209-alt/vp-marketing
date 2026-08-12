import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { config } from '../config';
import { db } from '../db';
import { authMiddleware, AuthRequest, getHotelId } from '../middleware/auth';
import sharp from 'sharp';

const router = Router();
router.use(authMiddleware);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Chỉ cho phép ảnh JPEG, PNG hoặc WebP'));
    }
  },
});

async function persistVerifiedImage(file: Express.Multer.File): Promise<{
  filename: string;
  mimeType: string;
  size: number;
}> {
  const metadata = await sharp(file.buffer).metadata();
  const formats: Record<string, { extension: string; mimeType: string }> = {
    jpeg: { extension: 'jpg', mimeType: 'image/jpeg' },
    png: { extension: 'png', mimeType: 'image/png' },
    webp: { extension: 'webp', mimeType: 'image/webp' },
  };
  const verified = formats[metadata.format || ''];
  if (!verified) throw new Error('unsupported image format');
  const filename = `upload-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${verified.extension}`;
  fs.writeFileSync(path.join(config.mediaDir, filename), file.buffer);
  return { filename, mimeType: verified.mimeType, size: file.buffer.length };
}

// Upload file thủ công
router.post('/upload', upload.single('file'), async (req: AuthRequest, res) => {
  if (!req.file) return res.status(400).json({ error: 'Khong co file' });
  try {
    const hotelId = getHotelId(req);
    const image = await persistVerifiedImage(req.file);
    const result = db
      .prepare(
        `INSERT INTO media (filename, mime_type, size, source, hotel_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(image.filename, image.mimeType, image.size, 'upload', hotelId, Date.now());
    res.json({ id: result.lastInsertRowid, filename: image.filename });
  } catch {
    res.status(400).json({ error: 'Tệp tải lên không phải ảnh JPEG, PNG hoặc WebP hợp lệ' });
  }
});

// Danh sach media — per hotel
router.get('/', (req: AuthRequest, res) => {
  const hotelId = getHotelId(req);
  const items = db
    .prepare(`SELECT id, filename, mime_type, size, source, prompt, created_at FROM media WHERE hotel_id = ? ORDER BY id DESC LIMIT 200`)
    .all(hotelId);
  res.json(items);
});

// Xem file media
router.get('/file/:filename', (req: AuthRequest, res) => {
  const filename = path.basename(String(req.params.filename)); // chống path traversal
  const hotelId = getHotelId(req);
  const owned = db.prepare(`SELECT id FROM media WHERE filename = ? AND hotel_id = ? LIMIT 1`)
    .get(filename, hotelId);
  if (!owned) return res.status(404).json({ error: 'Không tìm thấy' });
  const filepath = path.join(config.mediaDir, filename);
  if (!fs.existsSync(filepath)) return res.status(404).json({ error: 'Không tìm thấy' });
  res.sendFile(filepath);
});

// Xóa media
router.delete('/:id', (req: AuthRequest, res) => {
  const hotelId = getHotelId(req);
  const id = parseInt(req.params.id as string, 10);
  const row = db.prepare(`SELECT filename FROM media WHERE id = ? AND hotel_id = ?`).get(id, hotelId) as { filename: string } | undefined;
  if (row) {
    const filepath = path.join(config.mediaDir, row.filename);
    if (fs.existsSync(filepath)) fs.unlinkSync(filepath);
  }
  db.prepare(`DELETE FROM media WHERE id = ? AND hotel_id = ?`).run(id, hotelId);
  res.json({ ok: true });
});

// ══════ Room Images Management ══════

// GET /api/media/room-images — list room images for current hotel
router.get('/room-images', (req: AuthRequest, res) => {
  const hotelId = getHotelId(req);
  const images = db.prepare(
    `SELECT * FROM room_images WHERE hotel_id = ? ORDER BY room_type_name, display_order`
  ).all(hotelId);
  res.json(images);
});

// POST /api/media/room-images — add a room image (URL-based)
router.post('/room-images', (req: AuthRequest, res) => {
  const hotelId = getHotelId(req);
  const { room_type_name, image_url, caption, display_order } = req.body;
  if (!room_type_name || !image_url) {
    return res.status(400).json({ error: 'room_type_name và image_url là bắt buộc' });
  }
  let parsedImageUrl: URL;
  try { parsedImageUrl = new URL(String(image_url)); }
  catch { return res.status(400).json({ error: 'image_url không hợp lệ' }); }
  if (!['http:', 'https:'].includes(parsedImageUrl.protocol)) {
    return res.status(400).json({ error: 'image_url phải dùng HTTP hoặc HTTPS' });
  }
  const result = db.prepare(
    `INSERT INTO room_images (hotel_id, room_type_name, image_url, caption, display_order, active, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)`
  ).run(hotelId, room_type_name, parsedImageUrl.toString(), caption || '', display_order || 0, Date.now());
  res.json({ id: result.lastInsertRowid, ok: true });
});

// DELETE /api/media/room-images/:id — delete a room image
router.delete('/room-images/:id', (req: AuthRequest, res) => {
  const hotelId = getHotelId(req);
  db.prepare(`DELETE FROM room_images WHERE id = ? AND hotel_id = ?`).run(req.params.id, hotelId);
  res.json({ ok: true });
});

// POST /api/media/room-images/upload — bulk multipart upload
// Form fields: room_type_name (required), caption (optional), files[] (up to 10 images)
router.post('/room-images/upload', upload.array('files', 10), async (req: AuthRequest, res) => {
  const hotelId = getHotelId(req);
  const { room_type_name, caption } = req.body;
  if (!room_type_name) return res.status(400).json({ error: 'room_type_name bắt buộc' });
  const files = (req.files || []) as Express.Multer.File[];
  if (files.length === 0) return res.status(400).json({ error: 'Chưa chọn file nào' });

  const persisted: Array<{ file: Express.Multer.File; filename: string }> = [];
  for (const file of files) {
    try {
      const image = await persistVerifiedImage(file);
      persisted.push({ file, filename: image.filename });
    } catch {
      for (const cleanup of persisted) {
        const cleanupPath = path.join(config.mediaDir, cleanup.filename);
        if (fs.existsSync(cleanupPath)) fs.unlinkSync(cleanupPath);
      }
      return res.status(400).json({ error: 'Tệp tải lên không phải ảnh JPEG, PNG hoặc WebP hợp lệ' });
    }
  }

  // Never derive durable public URLs from the untrusted Host header.
  const base = config.publicUrl.replace(/\/+$/, '');
  const now = Date.now();
  const ins = db.prepare(
    `INSERT INTO room_images (hotel_id, room_type_name, image_url, caption, display_order, active, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)`
  );
  const created: number[] = [];
  const tx = db.transaction(() => {
    for (let i = 0; i < persisted.length; i++) {
      const f = persisted[i];
      // Use public /media/ route (no auth) so Facebook/clients can fetch
      const url = `${base}/media/${encodeURIComponent(f.filename)}`;
      const r = ins.run(hotelId, room_type_name, url, caption || '', i, now + i);
      created.push(Number(r.lastInsertRowid));
    }
  });
  try {
    tx();
  } catch {
    for (const item of persisted) {
      const cleanupPath = path.join(config.mediaDir, item.filename);
      if (fs.existsSync(cleanupPath)) fs.unlinkSync(cleanupPath);
    }
    return res.status(500).json({ error: 'Khong the luu anh phong' });
  }
  res.json({ ok: true, count: created.length, ids: created });
});

export default router;
