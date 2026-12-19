require('dotenv').config();
const path = require('path');
const express = require('express');
const { seedDatabase } = require('./database/seed');
const { checkSupabaseConnection } = require('./database/supabase');

const authRoutes = require('./routes/auth.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const videosRoutes = require('./routes/videos.routes');
const categoriesRoutes = require('./routes/categories.routes');
const usersRoutes = require('./routes/users.routes');

// Ensure DB schema & seed data exist before starting server
seedDatabase();

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.get('/api/health/supabase', async (req, res) => {
  const status = await checkSupabaseConnection();
  res.json(status);
});
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/videos', videosRoutes);
app.use('/api/categories', categoriesRoutes);
app.use('/api/users', usersRoutes);

// Default entry redirect
app.get('/', (req, res) => {
  res.redirect('/login.html');
});

// 404 handler for unknown API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({ message: 'API endpoint không tồn tại.' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({ message: 'Đã xảy ra lỗi máy chủ.' });
});

app.listen(PORT, () => {
  console.log(`Video Admin server is running at http://localhost:${PORT}`);
});
