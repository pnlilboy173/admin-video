const express = require('express');
const { getDatabase } = require('../database/init');
const { authenticateToken, requireRole } = require('../middleware/auth.middleware');

const router = express.Router();
router.use(authenticateToken);

function toSlug(str) {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// GET /api/categories
router.get('/', (req, res) => {
  const db = getDatabase();
  try {
    const items = db.prepare(`
      SELECT id, name, slug, description, created_at
      FROM video_categories
      ORDER BY id ASC
    `).all();
    return res.json({ items });
  } finally {
    db.close();
  }
});

// POST /api/categories (ADMIN)
router.post('/', requireRole('ADMIN'), (req, res) => {
  const name = String(req.body.name || '').trim();
  const description = String(req.body.description || '').trim();
  if (!name) return res.status(400).json({ message: 'Vui lòng nhập tên danh mục.' });

  const slug = toSlug(name);
  const db = getDatabase();
  try {
    const result = db.prepare(`
      INSERT INTO video_categories (name, slug, description)
      VALUES (?, ?, ?)
    `).run(name, slug, description);

    const created = db.prepare('SELECT * FROM video_categories WHERE id = ?').get(result.lastInsertRowid);
    return res.status(201).json({ message: 'Thêm danh mục thành công.', item: created });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ message: 'Danh mục đã tồn tại.' });
    }
    throw err;
  } finally {
    db.close();
  }
});

// PUT /api/categories/:id (ADMIN)
router.put('/:id', requireRole('ADMIN'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const name = String(req.body.name || '').trim();
  const description = String(req.body.description || '').trim();
  if (!id || !name) return res.status(400).json({ message: 'Dữ liệu không hợp lệ.' });

  const slug = toSlug(name);
  const db = getDatabase();
  try {
    const info = db.prepare(`
      UPDATE video_categories SET name = ?, slug = ?, description = ? WHERE id = ?
    `).run(name, slug, description, id);

    if (info.changes === 0) return res.status(404).json({ message: 'Không tìm thấy danh mục.' });
    const updated = db.prepare('SELECT * FROM video_categories WHERE id = ?').get(id);
    return res.json({ message: 'Cập nhật danh mục thành công.', item: updated });
  } finally {
    db.close();
  }
});

// DELETE /api/categories/:id (ADMIN)
router.delete('/:id', requireRole('ADMIN'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ.' });

  const db = getDatabase();
  try {
    const info = db.prepare('DELETE FROM video_categories WHERE id = ?').run(id);
    if (info.changes === 0) return res.status(404).json({ message: 'Không tìm thấy danh mục.' });
    return res.json({ message: 'Đã xóa danh mục.' });
  } finally {
    db.close();
  }
});

module.exports = router;
