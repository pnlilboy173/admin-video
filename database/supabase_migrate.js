require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { pgPool } = require('./supabase');
const { getDatabase } = require('./init');

async function migrateToSupabase() {
  if (!pgPool) {
    throw new Error('DATABASE_URL chưa được cấu hình trong .env');
  }

  const schemaSql = fs.readFileSync(path.join(__dirname, 'supabase_schema.sql'), 'utf-8');
  const client = await pgPool.connect();
  const sqlite = getDatabase();

  try {
    console.log('1. Applying schema to Supabase PostgreSQL...');
    await client.query(schemaSql);

    console.log('2. Syncing users...');
    const users = sqlite.prepare('SELECT id, username, email, password_hash, full_name, role, is_active FROM users ORDER BY id').all();
    for (const u of users) {
      await client.query(
        `INSERT INTO users (id, username, email, password_hash, full_name, role, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (username) DO NOTHING`,
        [u.id, u.username, u.email, u.password_hash, u.full_name, u.role, Boolean(u.is_active)]
      );
    }

    console.log('3. Syncing video_categories...');
    const categories = sqlite.prepare('SELECT id, name, slug, description FROM video_categories ORDER BY id').all();
    for (const c of categories) {
      await client.query(
        `INSERT INTO video_categories (id, name, slug, description)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (slug) DO NOTHING`,
        [c.id, c.name, c.slug, c.description]
      );
    }

    console.log('4. Syncing videos...');
    const videos = sqlite.prepare('SELECT id, title, description, thumbnail, video_url, duration_sec, file_size_mb, views, status, category_id, created_by FROM videos ORDER BY id').all();
    for (const v of videos) {
      await client.query(
        `INSERT INTO videos (id, title, description, thumbnail, video_url, duration_sec, file_size_mb, views, status, category_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO NOTHING`,
        [v.id, v.title, v.description, v.thumbnail, v.video_url, v.duration_sec, v.file_size_mb, v.views, v.status, v.category_id, v.created_by]
      );
    }

    console.log('5. Syncing video_views_log...');
    const logs = sqlite.prepare('SELECT video_id, view_date, view_count FROM video_views_log').all();
    for (const l of logs) {
      await client.query(
        `INSERT INTO video_views_log (video_id, view_date, view_count)
         VALUES ($1, $2, $3)
         ON CONFLICT (video_id, view_date) DO NOTHING`,
        [l.video_id, l.view_date, l.view_count]
      );
    }

    // Reset PostgreSQL sequences
    for (const table of ['users', 'video_categories', 'videos', 'video_views_log']) {
      await client.query(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT MAX(id) FROM ${table}), 1))`);
    }

    console.log('Migration to Supabase completed!');
  } finally {
    sqlite.close();
    client.release();
    await pgPool.end();
  }
}

migrateToSupabase().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
