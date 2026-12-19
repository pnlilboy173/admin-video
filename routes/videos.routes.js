const express = require('express');
const { getDatabase } = require('../database/init');
const { authenticateToken, requireRole } = require('../middleware/auth.middleware');

const router = express.Router();
router.use(authenticateToken);

// GET /api/videos?search=&category_id=&page=1&limit=10
router.get('/', (req, res) => {
  const search = String(req.query.search || '').trim();
  const categoryId = req.query.category_id ? parseInt(req.query.category_id, 10) : null;
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
  const offset = (page - 1) * limit;

  const conditions = [];
  const params = [];

  if (search) {
    conditions.push('v.title LIKE ?');
    params.push(`%${search}%`);
  }
  if (categoryId && Number.isInteger(categoryId)) {
    conditions.push('v.category_id = ?');
    params.push(categoryId);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const db = getDatabase();
  try {
    const total = db.prepare(`
      SELECT COUNT(*) AS count
      FROM videos v
      ${whereClause}
    `).get(...params).count;

    const items = db.prepare(`
      SELECT
        v.id, v.title, v.description, v.thumbnail, v.video_url,
        v.duration_sec, v.file_size_mb, v.views, v.status,
        v.category_id, c.name AS category_name,
        v.created_by, u.username AS creator_username,
        v.created_at, v.updated_at
      FROM videos v
      LEFT JOIN video_categories c ON c.id = v.category_id
      LEFT JOIN users u ON u.id = v.created_by
      ${whereClause}
      ORDER BY v.id DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset);

    return res.json({
      items,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.max(Math.ceil(total / limit), 1),
      },
    });
  } finally {
    db.close();
  }
});

// GET /api/videos/:id
router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ.' });

  const db = getDatabase();
  try {
    const video = db.prepare(`
      SELECT v.*, c.name AS category_name
      FROM videos v
      LEFT JOIN video_categories c ON c.id = v.category_id
      WHERE v.id = ?
      LIMIT 1
    `).get(id);

    if (!video) return res.status(404).json({ message: 'Không tìm thấy video.' });
    return res.json({ item: video });
  } finally {
    db.close();
  }
});

// POST /api/videos
router.post('/', (req, res) => {
  const title = String(req.body.title || '').trim();
  const description = String(req.body.description || '').trim();
  const thumbnail = String(req.body.thumbnail || '').trim() || '/assets/default-thumb.svg';
  const videoUrl = String(req.body.video_url || '').trim();
  const fileSizeMb = Math.max(Number(req.body.file_size_mb) || 0, 0);
  const views = Math.max(parseInt(req.body.views, 10) || 0, 0);
  const durationSec = Math.max(parseInt(req.body.duration_sec, 10) || 0, 0);
  const status = ['PUBLISHED', 'DRAFT', 'HIDDEN'].includes(req.body.status) ? req.body.status : 'PUBLISHED';
  const categoryId = req.body.category_id ? parseInt(req.body.category_id, 10) : null;

  if (!title) {
    return res.status(400).json({ message: 'Vui lòng nhập tiêu đề video.' });
  }

  const db = getDatabase();
  try {
    const result = db.prepare(`
      INSERT INTO videos (
        title, description, thumbnail, video_url, duration_sec,
        file_size_mb, views, status, category_id, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(title, description, thumbnail, videoUrl, durationSec, fileSizeMb, views, status, categoryId, req.user.id);

    const newId = result.lastInsertRowid;

    db.prepare(`
      INSERT INTO activity_logs (user_id, action, target_type, target_id, details)
      VALUES (?, 'CREATE_VIDEO', 'video', ?, ?)
    `).run(req.user.id, newId, `Tạo video: ${title}`);

    const created = db.prepare(`
      SELECT v.*, c.name AS category_name
      FROM videos v
      LEFT JOIN video_categories c ON c.id = v.category_id
      WHERE v.id = ?
    `).get(newId);

    return res.status(201).json({ message: 'Thêm video thành công.', item: created });
  } finally {
    db.close();
  }
});

// PUT /api/videos/:id
router.put('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ.' });

  const db = getDatabase();
  try {
    const existing = db.prepare('SELECT * FROM videos WHERE id = ? LIMIT 1').get(id);
    if (!existing) return res.status(404).json({ message: 'Không tìm thấy video.' });

    if (req.user.role !== 'ADMIN' && existing.created_by !== req.user.id) {
      return res.status(403).json({ message: 'Bạn chỉ được chỉnh sửa video do chính mình tạo.' });
    }

    const title = req.body.title !== undefined ? String(req.body.title).trim() : existing.title;
    if (!title) return res.status(400).json({ message: 'Tiêu đề video không được để trống.' });

    const description = req.body.description !== undefined ? String(req.body.description).trim() : existing.description;
    const thumbnail = req.body.thumbnail !== undefined ? (String(req.body.thumbnail).trim() || '/assets/default-thumb.svg') : existing.thumbnail;
    const videoUrl = req.body.video_url !== undefined ? String(req.body.video_url).trim() : existing.video_url;
    const fileSizeMb = req.body.file_size_mb !== undefined ? Math.max(Number(req.body.file_size_mb) || 0, 0) : existing.file_size_mb;
    const views = req.body.views !== undefined ? Math.max(parseInt(req.body.views, 10) || 0, 0) : existing.views;
    const durationSec = req.body.duration_sec !== undefined ? Math.max(parseInt(req.body.duration_sec, 10) || 0, 0) : existing.duration_sec;
    const status = req.body.status && ['PUBLISHED', 'DRAFT', 'HIDDEN'].includes(req.body.status) ? req.body.status : existing.status;
    const categoryId = req.body.category_id !== undefined
      ? (req.body.category_id ? parseInt(req.body.category_id, 10) : null)
      : existing.category_id;

    db.prepare(`
      UPDATE videos
      SET title = ?, description = ?, thumbnail = ?, video_url = ?, duration_sec = ?,
          file_size_mb = ?, views = ?, status = ?, category_id = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(title, description, thumbnail, videoUrl, durationSec, fileSizeMb, views, status, categoryId, id);

    db.prepare(`
      INSERT INTO activity_logs (user_id, action, target_type, target_id, details)
      VALUES (?, 'UPDATE_VIDEO', 'video', ?, ?)
    `).run(req.user.id, id, `Cập nhật video: ${title}`);

    const updated = db.prepare(`
      SELECT v.*, c.name AS category_name
      FROM videos v
      LEFT JOIN video_categories c ON c.id = v.category_id
      WHERE v.id = ?
    `).get(id);

    return res.json({ message: 'Cập nhật video thành công.', item: updated });
  } finally {
    db.close();
  }
});

// DELETE /api/videos/:id (ADMIN only)
router.delete('/:id', requireRole('ADMIN'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ.' });

  const db = getDatabase();
  try {
    const existing = db.prepare('SELECT id, title FROM videos WHERE id = ? LIMIT 1').get(id);
    if (!existing) return res.status(404).json({ message: 'Không tìm thấy video.' });

    db.prepare('DELETE FROM videos WHERE id = ?').run(id);
    db.prepare(`
      INSERT INTO activity_logs (user_id, action, target_type, target_id, details)
      VALUES (?, 'DELETE_VIDEO', 'video', ?, ?)
    `).run(req.user.id, id, `Xóa video: ${existing.title}`);

    return res.json({ message: 'Đã xóa video thành công.' });
  } finally {
    db.close();
  }
});

module.exports = router;
