const express = require('express');
const { getDatabase } = require('../database/init');
const { authenticateToken } = require('../middleware/auth.middleware');

const router = express.Router();
router.use(authenticateToken);

// GET /api/dashboard/summary
router.get('/summary', (req, res) => {
  const db = getDatabase();
  try {
    const stats = db.prepare(`
      SELECT
        COUNT(*) AS total_videos,
        COALESCE(SUM(views), 0) AS total_views,
        ROUND(COALESCE(SUM(file_size_mb), 0), 2) AS total_storage_mb
      FROM videos
    `).get();

    const storageLimitGb = Number(process.env.STORAGE_LIMIT_GB || 50);

    return res.json({
      total_videos: stats.total_videos,
      total_views: stats.total_views,
      total_storage_mb: stats.total_storage_mb,
      storage_limit_gb: storageLimitGb,
    });
  } finally {
    db.close();
  }
});

// GET /api/dashboard/top-videos?limit=10
router.get('/top-videos', (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);
  const db = getDatabase();
  try {
    const items = db.prepare(`
      SELECT id, title, views
      FROM videos
      ORDER BY views DESC, id ASC
      LIMIT ?
    `).all(limit);

    return res.json({ items });
  } finally {
    db.close();
  }
});

// GET /api/dashboard/views-trend?range=day|month
router.get('/views-trend', (req, res) => {
  const range = req.query.range === 'month' ? 'month' : 'day';
  const db = getDatabase();
  try {
    let items;
    if (range === 'month') {
      items = db.prepare(`
        SELECT
          strftime('%Y-%m', view_date) AS label,
          SUM(view_count) AS total_views
        FROM video_views_log
        WHERE view_date >= date('now', '-11 months', 'start of month')
        GROUP BY strftime('%Y-%m', view_date)
        ORDER BY label ASC
      `).all();
    } else {
      items = db.prepare(`
        SELECT
          view_date AS label,
          SUM(view_count) AS total_views
        FROM video_views_log
        WHERE view_date >= date('now', '-29 days')
        GROUP BY view_date
        ORDER BY view_date ASC
      `).all();
    }

    return res.json({ range, items });
  } finally {
    db.close();
  }
});

module.exports = router;
