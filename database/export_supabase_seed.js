const fs = require('fs');
const path = require('path');
const { getDatabase } = require('./init');

function sqlValue(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return `'${String(v).replace(/'/g, "''")}'`;
}

function exportSupabaseSeed() {
  const db = getDatabase();
  const lines = [];

  lines.push('-- Supabase (PostgreSQL) Seed Data for Video Admin');
  lines.push('-- Chạy file này SAU KHI đã chạy database/supabase_schema.sql trong Supabase SQL Editor');
  lines.push('-- Tất cả tài khoản (admin1, user1..user10) đều có mật khẩu: 123456 (đã hash bcryptjs)');
  lines.push('');
  lines.push('BEGIN;');
  lines.push('');

  // 1. users
  lines.push('-- 1. Seed users (admin1 + user1..user10)');
  const users = db
    .prepare('SELECT id, username, email, password_hash, full_name, role, is_active FROM users ORDER BY id')
    .all();
  for (const u of users) {
    lines.push(
      `INSERT INTO users (id, username, email, password_hash, full_name, role, is_active) VALUES (${u.id}, ${sqlValue(u.username)}, ${sqlValue(u.email)}, ${sqlValue(u.password_hash)}, ${sqlValue(u.full_name)}, ${sqlValue(u.role)}, ${u.is_active ? 'TRUE' : 'FALSE'}) ON CONFLICT (username) DO NOTHING;`
    );
  }
  lines.push('');

  // 2. video_categories
  lines.push('-- 2. Seed video_categories');
  const categories = db
    .prepare('SELECT id, name, slug, description FROM video_categories ORDER BY id')
    .all();
  for (const c of categories) {
    lines.push(
      `INSERT INTO video_categories (id, name, slug, description) VALUES (${c.id}, ${sqlValue(c.name)}, ${sqlValue(c.slug)}, ${sqlValue(c.description)}) ON CONFLICT (slug) DO NOTHING;`
    );
  }
  lines.push('');

  // 3. videos
  lines.push('-- 3. Seed videos');
  const videos = db
    .prepare(
      'SELECT id, title, description, thumbnail, video_url, duration_sec, file_size_mb, views, status, category_id, created_by FROM videos ORDER BY id'
    )
    .all();
  for (const v of videos) {
    lines.push(
      `INSERT INTO videos (id, title, description, thumbnail, video_url, duration_sec, file_size_mb, views, status, category_id, created_by) VALUES (${v.id}, ${sqlValue(v.title)}, ${sqlValue(v.description)}, ${sqlValue(v.thumbnail)}, ${sqlValue(v.video_url)}, ${v.duration_sec}, ${v.file_size_mb}, ${v.views}, ${sqlValue(v.status)}, ${sqlValue(v.category_id)}, ${sqlValue(v.created_by)}) ON CONFLICT (id) DO NOTHING;`
    );
  }
  lines.push('');

  // 4. video_views_log
  lines.push('-- 4. Seed video_views_log (biểu đồ line theo ngày / tháng)');
  const logs = db
    .prepare('SELECT video_id, view_date, view_count FROM video_views_log ORDER BY view_date, video_id')
    .all();
  for (const l of logs) {
    lines.push(
      `INSERT INTO video_views_log (video_id, view_date, view_count) VALUES (${l.video_id}, ${sqlValue(l.view_date)}, ${l.view_count}) ON CONFLICT (video_id, view_date) DO NOTHING;`
    );
  }
  lines.push('');

  // 5. Reset sequences
  lines.push('-- 5. Reset PostgreSQL sequences để không bị trùng ID khi thêm mới');
  for (const table of ['users', 'video_categories', 'videos', 'video_views_log']) {
    lines.push(
      `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT MAX(id) FROM ${table}), 1));`
    );
  }
  lines.push('');
  lines.push('COMMIT;');
  lines.push('');

  const outPath = path.join(__dirname, 'supabase_seed.sql');
  fs.writeFileSync(outPath, lines.join('\n'), 'utf-8');
  db.close();

  console.log(`Exported ${outPath}:`, {
    users: users.length,
    video_categories: categories.length,
    videos: videos.length,
    video_views_log: logs.length,
  });
}

if (require.main === module) {
  exportSupabaseSeed();
}

module.exports = { exportSupabaseSeed };
