const bcrypt = require('bcryptjs');
const { getDatabase, initDatabase } = require('./init');

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function seedDatabase() {
  initDatabase();
  const db = getDatabase();

  // 1. Seed users (idempotent)
  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (username, email, password_hash, full_name, role, is_active)
    VALUES (?, ?, ?, ?, ?, 1)
  `);

  const adminHash = bcrypt.hashSync('123456', 10);
  const userHash = bcrypt.hashSync('123456', 10);

  insertUser.run('admin1', 'admin1@gmail.com', adminHash, 'Quản trị viên 1', 'ADMIN');
  for (let i = 1; i <= 10; i++) {
    insertUser.run(`user${i}`, `user${i}@gmail.com`, userHash, `Người dùng ${i}`, 'USER');
  }

  const adminUser = db.prepare('SELECT id FROM users WHERE username = ?').get('admin1');
  const regularUser = db.prepare('SELECT id FROM users WHERE username = ?').get('user1');

  // 2. Seed categories (idempotent)
  const categories = [
    ['Lập trình & Vibe Coding', 'lap-trinh-vibe-coding', 'Các video hướng dẫn lập trình và xây dựng web với AI'],
    ['Thiết kế UI/UX', 'thiet-ke-ui-ux', 'Kiến thức bố cục, màu sắc Light Mode và trải nghiệm người dùng'],
    ['Cơ sở dữ liệu', 'co-so-du-lieu', 'Thiết kế bảng, SQLite, index và tối ưu truy vấn'],
    ['Công cụ AI', 'cong-cu-ai', 'Mẹo sử dụng AI hỗ trợ học tập và phát triển sản phẩm'],
    ['Hướng dẫn chung', 'huong-dan-chung', 'Kinh nghiệm triển khai, quản lý dự án và bảo mật cơ bản'],
  ];

  const insertCategory = db.prepare(`
    INSERT OR IGNORE INTO video_categories (name, slug, description)
    VALUES (?, ?, ?)
  `);

  for (const cat of categories) {
    insertCategory.run(...cat);
  }

  const categoryRows = db.prepare('SELECT id, slug FROM video_categories').all();
  const catBySlug = Object.fromEntries(categoryRows.map((c) => [c.slug, c.id]));

  // 3. Seed 15 sample videos (only if table is empty to stay idempotent)
  const videoCount = db.prepare('SELECT COUNT(*) AS count FROM videos').get().count;
  if (videoCount === 0) {
    const sampleVideos = [
      ['Hướng dẫn Vibe Coding căn bản cho người mới', 'Bắt đầu xây dựng website đầu tiên cùng AI từ file tài liệu .MD.', 'https://picsum.photos/seed/vid01/320/180', 980, 420.5, 48200, 'PUBLISHED', 'lap-trinh-vibe-coding', adminUser.id],
      ['Thiết kế Dashboard Light Mode nền trắng sạch đẹp', 'Cách chọn bảng màu, typography và khoảng trắng chuẩn SaaS.', 'https://picsum.photos/seed/vid02/320/180', 760, 315.2, 35120, 'PUBLISHED', 'thiet-ke-ui-ux', adminUser.id],
      ['SQLite cho người mới bắt đầu từ A đến Z', 'Tạo bảng, ràng buộc khóa ngoại và viết truy vấn nhanh gọn.', 'https://picsum.photos/seed/vid03/320/180', 1120, 540.0, 29400, 'PUBLISHED', 'co-so-du-lieu', adminUser.id],
      ['Xây dựng trang Login & Register an toàn', 'Hash mật khẩu bằng bcryptjs và xác thực phiên bằng JWT.', 'https://picsum.photos/seed/vid04/320/180', 845, 390.8, 24850, 'PUBLISHED', 'lap-trinh-vibe-coding', adminUser.id],
      ['Vẽ biểu đồ cột & biểu đồ đường với Chart.js', 'Hiển thị Top 10 video và lượt xem theo ngày/tháng trực quan.', 'https://picsum.photos/seed/vid05/320/180', 640, 265.4, 21300, 'PUBLISHED', 'thiet-ke-ui-ux', regularUser.id],
      ['Quản lý dự án nhỏ với file AGENTS.md', 'Cách viết rule để AI Agent code nhất quán và ít lỗi hơn.', 'https://picsum.photos/seed/vid06/320/180', 530, 198.6, 18750, 'PUBLISHED', 'cong-cu-ai', adminUser.id],
      ['Tối ưu truy vấn SQL bằng Index cơ bản', 'Hiểu khi nào nên đánh index cho bảng videos và view logs.', 'https://picsum.photos/seed/vid07/320/180', 720, 310.0, 16420, 'PUBLISHED', 'co-so-du-lieu', adminUser.id],
      ['CRUD danh sách video với Modal Edit & Delete', 'Xử lý thêm, sửa, xóa bằng Vanilla JavaScript và fetch API.', 'https://picsum.photos/seed/vid08/320/180', 890, 445.5, 14980, 'PUBLISHED', 'lap-trinh-vibe-coding', regularUser.id],
      ['Responsive layout với CSS Grid và Flexbox', 'Làm trang admin hiển thị mượt trên desktop, tablet và mobile.', 'https://picsum.photos/seed/vid09/320/180', 680, 285.0, 12640, 'PUBLISHED', 'thiet-ke-ui-ux', regularUser.id],
      ['Tạo API REST bằng Node.js và Express trong 15 phút', 'Cấu trúc route rõ ràng, dễ bảo trì cho người mới.', 'https://picsum.photos/seed/vid10/320/180', 910, 470.2, 11200, 'PUBLISHED', 'lap-trinh-vibe-coding', adminUser.id],
      ['Triển khai luồng Forgot Password nội bộ', 'Sinh mã reset 6 số có thời hạn và cập nhật mật khẩu mới.', 'https://picsum.photos/seed/vid11/320/180', 590, 230.0, 8450, 'PUBLISHED', 'huong-dan-chung', adminUser.id],
      ['Phân quyền ADMIN và USER đúng cách', 'Kiểm soát quyền chỉnh sửa và xóa ở cả Frontend và Backend.', 'https://picsum.photos/seed/vid12/320/180', 610, 255.8, 6920, 'PUBLISHED', 'huong-dan-chung', adminUser.id],
      ['Thiết kế ERD cho hệ thống quản lý video', 'Xác định quan hệ giữa users, videos và video_categories.', 'https://picsum.photos/seed/vid13/320/180', 540, 212.4, 5310, 'PUBLISHED', 'co-so-du-lieu', regularUser.id],
      ['Mẹo viết prompt chia nhỏ theo từng Phase', 'Giảm bug khi Vibe Coding bằng cách kiểm thử sau mỗi bước.', 'https://picsum.photos/seed/vid14/320/180', 480, 175.0, 3890, 'PUBLISHED', 'cong-cu-ai', adminUser.id],
      ['Checklist bảo mật cơ bản cho web Express', 'Parameterized queries, ẩn password_hash và kiểm tra input.', 'https://picsum.photos/seed/vid15/320/180', 420, 152.3, 1950, 'PUBLISHED', 'huong-dan-chung', adminUser.id],
    ];

    const insertVideo = db.prepare(`
      INSERT INTO videos (
        title, description, thumbnail, video_url, duration_sec,
        file_size_mb, views, status, category_id, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertManyVideos = db.transaction((rows) => {
      for (const row of rows) {
        insertVideo.run(
          row[0],
          row[1],
          row[2],
          '',
          row[3],
          row[4],
          row[5],
          row[6],
          catBySlug[row[7]],
          row[8]
        );
      }
    });

    insertManyVideos(sampleVideos);
  }

  // 4. Seed video_views_log for last 12 months + last 30 days (only if empty)
  const logCount = db.prepare('SELECT COUNT(*) AS count FROM video_views_log').get().count;
  if (logCount === 0) {
    const videos = db.prepare('SELECT id FROM videos ORDER BY id ASC').all();
    const insertLog = db.prepare(`
      INSERT OR IGNORE INTO video_views_log (video_id, view_date, view_count)
      VALUES (?, ?, ?)
    `);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const insertLogsTx = db.transaction(() => {
      // Seed monthly anchor points for the previous 11 months so the 12-month chart looks rich
      for (let m = 11; m >= 1; m--) {
        const d = new Date(today.getFullYear(), today.getMonth() - m, 15);
        const dateStr = formatDate(d);
        const growthFactor = 12 - m;
        for (let i = 0; i < videos.length; i++) {
          const base = 180 + growthFactor * 55 + ((i * 37) % 190);
          insertLog.run(videos[i].id, dateStr, base);
        }
      }

      // Seed daily points for the last 30 days
      for (let dayOffset = 29; dayOffset >= 0; dayOffset--) {
        const d = new Date(today);
        d.setDate(today.getDate() - dayOffset);
        const dateStr = formatDate(d);
        const trendBoost = (29 - dayOffset) * 2;
        for (let i = 0; i < 6; i++) {
          const vid = videos[(i + dayOffset) % videos.length];
          const count = 45 + trendBoost + ((dayOffset * 13 + i * 29) % 85);
          insertLog.run(vid.id, dateStr, count);
        }
      }
    });

    insertLogsTx();
  }

  // 5. Print summary
  const summary = {
    users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    video_categories: db.prepare('SELECT COUNT(*) AS c FROM video_categories').get().c,
    videos: db.prepare('SELECT COUNT(*) AS c FROM videos').get().c,
    video_views_log: db.prepare('SELECT COUNT(*) AS c FROM video_views_log').get().c,
  };

  db.close();
  console.log('Seed completed:', summary);
}

if (require.main === module) {
  seedDatabase();
}

module.exports = { seedDatabase };
