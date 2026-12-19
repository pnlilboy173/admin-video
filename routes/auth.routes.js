const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getDatabase } = require('../database/init');
const { authenticateToken, JWT_SECRET } = require('../middleware/auth.middleware');

const router = express.Router();

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// POST /api/auth/login
router.post('/login', (req, res) => {
  const identifier = String(req.body.identifier || req.body.username || req.body.email || '').trim();
  const password = String(req.body.password || '');

  if (!identifier || !password) {
    return res.status(400).json({ message: 'Vui lòng nhập tài khoản và mật khẩu.' });
  }

  const db = getDatabase();
  try {
    const user = db.prepare(`
      SELECT id, username, email, password_hash, full_name, role, is_active
      FROM users
      WHERE username = ? OR email = ?
      LIMIT 1
    `).get(identifier, identifier);

    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ message: 'Sai tài khoản hoặc mật khẩu.' });
    }

    if (!user.is_active) {
      return res.status(403).json({ message: 'Tài khoản đã bị khóa.' });
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    db.prepare(`
      INSERT INTO activity_logs (user_id, action, target_type, target_id, details)
      VALUES (?, 'LOGIN', 'user', ?, ?)
    `).run(user.id, user.id, `Đăng nhập thành công: ${user.username}`);

    return res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
      },
    });
  } finally {
    db.close();
  }
});

// POST /api/auth/register
router.post('/register', (req, res) => {
  const username = String(req.body.username || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const fullName = String(req.body.full_name || '').trim();
  const password = String(req.body.password || '');

  if (!username || !email || !password) {
    return res.status(400).json({ message: 'Vui lòng nhập đầy đủ username, email và mật khẩu.' });
  }
  if (username.length < 3) {
    return res.status(400).json({ message: 'Username phải có ít nhất 3 ký tự.' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ message: 'Email không đúng định dạng.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ message: 'Mật khẩu phải có ít nhất 6 ký tự.' });
  }

  const db = getDatabase();
  try {
    const existing = db.prepare(`
      SELECT id FROM users WHERE username = ? OR email = ? LIMIT 1
    `).get(username, email);

    if (existing) {
      return res.status(409).json({ message: 'Username hoặc email đã tồn tại.' });
    }

    const passwordHash = bcrypt.hashSync(password, 10);
    const result = db.prepare(`
      INSERT INTO users (username, email, password_hash, full_name, role, is_active)
      VALUES (?, ?, ?, ?, 'USER', 1)
    `).run(username, email, passwordHash, fullName);

    return res.status(201).json({
      message: 'Đăng ký thành công.',
      user: {
        id: result.lastInsertRowid,
        username,
        email,
        full_name: fullName,
        role: 'USER',
      },
    });
  } finally {
    db.close();
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!email || !isValidEmail(email)) {
    return res.status(400).json({ message: 'Vui lòng nhập email hợp lệ.' });
  }

  const db = getDatabase();
  try {
    const user = db.prepare('SELECT id, username, email FROM users WHERE email = ? LIMIT 1').get(email);
    if (!user) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản với email này.' });
    }

    const resetCode = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    db.prepare(`
      INSERT INTO password_resets (user_id, reset_code, expires_at, used)
      VALUES (?, ?, ?, 0)
    `).run(user.id, resetCode, expiresAt);

    console.log(`[DEMO RESET CODE] email=${email} code=${resetCode}`);

    return res.json({
      message: 'Đã tạo mã đặt lại mật khẩu (hiệu lực 15 phút).',
      demo_reset_code: resetCode,
      expires_in_minutes: 15,
    });
  } finally {
    db.close();
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const resetCode = String(req.body.reset_code || '').trim();
  const newPassword = String(req.body.new_password || '');

  if (!email || !resetCode || !newPassword) {
    return res.status(400).json({ message: 'Vui lòng nhập đầy đủ email, mã xác nhận và mật khẩu mới.' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ message: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
  }

  const db = getDatabase();
  try {
    const user = db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get(email);
    if (!user) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });
    }

    const resetRow = db.prepare(`
      SELECT id, expires_at, used
      FROM password_resets
      WHERE user_id = ? AND reset_code = ?
      ORDER BY id DESC
      LIMIT 1
    `).get(user.id, resetCode);

    if (!resetRow || resetRow.used === 1) {
      return res.status(400).json({ message: 'Mã xác nhận không hợp lệ hoặc đã được sử dụng.' });
    }

    if (new Date(resetRow.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ message: 'Mã xác nhận đã hết hạn.' });
    }

    const passwordHash = bcrypt.hashSync(newPassword, 10);
    const updateTx = db.transaction(() => {
      db.prepare(`
        UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?
      `).run(passwordHash, user.id);

      db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(resetRow.id);
    });
    updateTx();

    return res.json({ message: 'Đổi mật khẩu thành công. Bạn có thể đăng nhập ngay.' });
  } finally {
    db.close();
  }
});

// GET /api/auth/me
router.get('/me', authenticateToken, (req, res) => {
  const db = getDatabase();
  try {
    const user = db.prepare(`
      SELECT id, username, email, full_name, role, is_active, created_at
      FROM users
      WHERE id = ?
      LIMIT 1
    `).get(req.user.id);

    if (!user) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng.' });
    }
    return res.json({ user });
  } finally {
    db.close();
  }
});

module.exports = router;
