const express = require('express');
const { getDatabase } = require('../database/init');
const { authenticateToken, requireRole } = require('../middleware/auth.middleware');

const router = express.Router();
router.use(authenticateToken, requireRole('ADMIN'));

// GET /api/users (ADMIN only)
router.get('/', (req, res) => {
  const db = getDatabase();
  try {
    const items = db.prepare(`
      SELECT id, username, email, full_name, role, is_active, created_at, updated_at
      FROM users
      ORDER BY id ASC
    `).all();
    return res.json({ items });
  } finally {
    db.close();
  }
});

// PATCH /api/users/:id (ADMIN only)
router.patch('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ message: 'ID không hợp lệ.' });

  const db = getDatabase();
  try {
    const existing = db.prepare('SELECT id, role, is_active FROM users WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ message: 'Không tìm thấy người dùng.' });

    const role = req.body.role && ['ADMIN', 'USER'].includes(req.body.role) ? req.body.role : existing.role;
    const isActive = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;

    if (id === req.user.id && role !== 'ADMIN') {
      return res.status(400).json({ message: 'Bạn không thể tự hạ quyền của chính mình.' });
    }

    db.prepare(`
      UPDATE users SET role = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?
    `).run(role, isActive, id);

    db.prepare(`
      INSERT INTO activity_logs (user_id, action, target_type, target_id, details)
      VALUES (?, 'UPDATE_USER_ROLE', 'user', ?, ?)
    `).run(req.user.id, id, `Đổi quyền user #${id} sang ${role}`);

    const updated = db.prepare(`
      SELECT id, username, email, full_name, role, is_active, created_at, updated_at
      FROM users WHERE id = ?
    `).get(id);

    return res.json({ message: 'Cập nhật người dùng thành công.', item: updated });
  } finally {
    db.close();
  }
});

module.exports = router;
