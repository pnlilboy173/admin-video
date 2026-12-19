import bcrypt from 'bcryptjs';

const encoder = new TextEncoder();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function toSlug(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ===== Base64URL & JWT (Web Crypto HS256) =====
function b64urlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) base64 += '=';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function signJwt(payload, secret, expiresInSec = 7 * 24 * 3600) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const body = { ...payload, exp };

  const headerB64 = b64urlEncode(encoder.encode(JSON.stringify(header)));
  const bodyB64 = b64urlEncode(encoder.encode(JSON.stringify(body)));
  const data = `${headerB64}.${bodyB64}`;

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data)));
  return `${data}.${b64urlEncode(sig)}`;
}

async function verifyJwt(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('Invalid token');
  const [headerB64, bodyB64, sigB64] = parts;
  const data = `${headerB64}.${bodyB64}`;

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    b64urlDecode(sigB64),
    encoder.encode(data)
  );
  if (!valid) throw new Error('Invalid signature');

  const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(bodyB64)));
  if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
    throw new Error('Token expired');
  }
  return payload;
}

// ===== Supabase PostgREST Helper =====
function getSupabaseConfig(env) {
  const url = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY || env.SUPABASE_PUBLISHABLE_KEY || '');
  return { url, key };
}

async function sbFetch(env, path, options = {}) {
  const { url, key } = getSupabaseConfig(env);
  if (!url || !key) {
    throw new Error('Thiếu cấu hình SUPABASE_URL hoặc SUPABASE_KEY trên Cloudflare Workers.');
  }

  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  const resp = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers,
  });

  const contentRange = resp.headers.get('content-range');
  const text = await resp.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!resp.ok) {
    const msg = (data && data.message) || (data && data.error) || `Supabase error (${resp.status})`;
    const err = new Error(msg);
    err.status = resp.status;
    err.details = data;
    throw err;
  }

  return { data, contentRange, status: resp.status };
}

async function authenticate(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return null;

  const secret = env.JWT_SECRET || 'change-me-in-cloudflare-secrets';
  try {
    return await verifyJwt(token, secret);
  } catch {
    return null;
  }
}

async function logActivity(env, userId, action, targetType, targetId, details) {
  try {
    await sbFetch(env, 'activity_logs', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        user_id: userId,
        action,
        target_type: targetType,
        target_id: targetId,
        details,
      }),
    });
  } catch {
    // Non-blocking audit log
  }
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

// ===== Route Handler =====
async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const jwtSecret = env.JWT_SECRET || 'change-me-in-cloudflare-secrets';
  const storageLimitGb = Number(env.STORAGE_LIMIT_GB || 50);

  // Health check
  if (path === '/api/health/supabase' && method === 'GET') {
    const cfg = getSupabaseConfig(env);
    const result = {
      configured: Boolean(cfg.url && cfg.key),
      url: cfg.url || null,
      users_table_accessible: false,
      error: null,
    };
    if (result.configured) {
      try {
        await sbFetch(env, 'users?select=id&limit=1');
        result.users_table_accessible = true;
      } catch (err) {
        result.error = err.message;
      }
    }
    return json(result);
  }

  // ===== AUTH =====
  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(request);
    const identifier = String(body.identifier || body.username || body.email || '').trim();
    const password = String(body.password || '');
    if (!identifier || !password) {
      return json({ message: 'Vui lòng nhập tài khoản và mật khẩu.' }, 400);
    }

    const encodedId = encodeURIComponent(identifier);
    const { data: rows } = await sbFetch(
      env,
      `users?select=id,username,email,password_hash,full_name,role,is_active&or=(username.eq.${encodedId},email.eq.${encodedId})&limit=1`
    );
    const user = rows && rows[0];
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return json({ message: 'Sai tài khoản hoặc mật khẩu.' }, 401);
    }
    if (!user.is_active) {
      return json({ message: 'Tài khoản đã bị khóa.' }, 403);
    }

    const token = await signJwt(
      { id: user.id, username: user.username, email: user.email, role: user.role },
      jwtSecret
    );
    await logActivity(env, user.id, 'LOGIN', 'user', user.id, `Đăng nhập thành công: ${user.username}`);

    return json({
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
      },
    });
  }

  if (path === '/api/auth/register' && method === 'POST') {
    const body = await readJsonBody(request);
    const username = String(body.username || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const fullName = String(body.full_name || '').trim();
    const password = String(body.password || '');

    if (!username || !email || !password) {
      return json({ message: 'Vui lòng nhập đầy đủ username, email và mật khẩu.' }, 400);
    }
    if (username.length < 3) return json({ message: 'Username phải có ít nhất 3 ký tự.' }, 400);
    if (!isValidEmail(email)) return json({ message: 'Email không đúng định dạng.' }, 400);
    if (password.length < 6) return json({ message: 'Mật khẩu phải có ít nhất 6 ký tự.' }, 400);

    const { data: existing } = await sbFetch(
      env,
      `users?select=id&or=(username.eq.${encodeURIComponent(username)},email.eq.${encodeURIComponent(email)})&limit=1`
    );
    if (existing && existing.length > 0) {
      return json({ message: 'Username hoặc email đã tồn tại.' }, 409);
    }

    const passwordHash = bcrypt.hashSync(password, 10);
    const { data: created } = await sbFetch(env, 'users?select=id,username,email,full_name,role', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        username,
        email,
        password_hash: passwordHash,
        full_name: fullName,
        role: 'USER',
        is_active: true,
      }),
    });

    return json({ message: 'Đăng ký thành công.', user: created[0] }, 201);
  }

  if (path === '/api/auth/forgot-password' && method === 'POST') {
    const body = await readJsonBody(request);
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || !isValidEmail(email)) {
      return json({ message: 'Vui lòng nhập email hợp lệ.' }, 400);
    }

    const { data: users } = await sbFetch(
      env,
      `users?select=id,email&email=eq.${encodeURIComponent(email)}&limit=1`
    );
    const user = users && users[0];
    if (!user) return json({ message: 'Không tìm thấy tài khoản với email này.' }, 404);

    const resetCode = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await sbFetch(env, 'password_resets', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        user_id: user.id,
        reset_code: resetCode,
        expires_at: expiresAt,
        used: false,
      }),
    });

    return json({
      message: 'Đã tạo mã đặt lại mật khẩu (hiệu lực 15 phút).',
      demo_reset_code: resetCode,
      expires_in_minutes: 15,
    });
  }

  if (path === '/api/auth/reset-password' && method === 'POST') {
    const body = await readJsonBody(request);
    const email = String(body.email || '').trim().toLowerCase();
    const resetCode = String(body.reset_code || '').trim();
    const newPassword = String(body.new_password || '');

    if (!email || !resetCode || !newPassword) {
      return json({ message: 'Vui lòng nhập đầy đủ email, mã xác nhận và mật khẩu mới.' }, 400);
    }
    if (newPassword.length < 6) {
      return json({ message: 'Mật khẩu mới phải có ít nhất 6 ký tự.' }, 400);
    }

    const { data: users } = await sbFetch(
      env,
      `users?select=id&email=eq.${encodeURIComponent(email)}&limit=1`
    );
    const user = users && users[0];
    if (!user) return json({ message: 'Không tìm thấy tài khoản.' }, 404);

    const { data: resets } = await sbFetch(
      env,
      `password_resets?select=id,expires_at,used&user_id=eq.${user.id}&reset_code=eq.${encodeURIComponent(resetCode)}&order=id.desc&limit=1`
    );
    const resetRow = resets && resets[0];
    if (!resetRow || resetRow.used) {
      return json({ message: 'Mã xác nhận không hợp lệ hoặc đã được sử dụng.' }, 400);
    }
    if (new Date(resetRow.expires_at).getTime() < Date.now()) {
      return json({ message: 'Mã xác nhận đã hết hạn.' }, 400);
    }

    const passwordHash = bcrypt.hashSync(newPassword, 10);
    await sbFetch(env, `users?id=eq.${user.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ password_hash: passwordHash, updated_at: new Date().toISOString() }),
    });
    await sbFetch(env, `password_resets?id=eq.${resetRow.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ used: true }),
    });

    return json({ message: 'Đổi mật khẩu thành công. Bạn có thể đăng nhập ngay.' });
  }

  // ===== Protected Routes =====
  const authUser = await authenticate(request, env);
  if (!authUser) {
    return json({ message: 'Chưa đăng nhập hoặc phiên đã hết hạn.' }, 401);
  }

  if (path === '/api/auth/me' && method === 'GET') {
    const { data: rows } = await sbFetch(
      env,
      `users?select=id,username,email,full_name,role,is_active,created_at&id=eq.${authUser.id}&limit=1`
    );
    if (!rows || !rows[0]) return json({ message: 'Không tìm thấy người dùng.' }, 404);
    return json({ user: rows[0] });
  }

  // ===== DASHBOARD =====
  if (path === '/api/dashboard/summary' && method === 'GET') {
    const { data: rows } = await sbFetch(env, 'videos?select=views,file_size_mb');
    const totalVideos = rows.length;
    const totalViews = rows.reduce((sum, v) => sum + (Number(v.views) || 0), 0);
    const totalStorageMb = Number(
      rows.reduce((sum, v) => sum + (Number(v.file_size_mb) || 0), 0).toFixed(2)
    );
    return json({
      total_videos: totalVideos,
      total_views: totalViews,
      total_storage_mb: totalStorageMb,
      storage_limit_gb: storageLimitGb,
    });
  }

  if (path === '/api/dashboard/top-videos' && method === 'GET') {
    const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit'), 10) || 10, 1), 50);
    const { data: items } = await sbFetch(
      env,
      `videos?select=id,title,views&order=views.desc,id.asc&limit=${limit}`
    );
    return json({ items });
  }

  if (path === '/api/dashboard/views-trend' && method === 'GET') {
    const range = url.searchParams.get('range') === 'month' ? 'month' : 'day';
    const sinceDate = new Date();
    if (range === 'month') {
      sinceDate.setMonth(sinceDate.getMonth() - 11);
      sinceDate.setDate(1);
    } else {
      sinceDate.setDate(sinceDate.getDate() - 29);
    }
    const sinceStr = sinceDate.toISOString().slice(0, 10);

    const { data: logs } = await sbFetch(
      env,
      `video_views_log?select=view_date,view_count&view_date=gte.${sinceStr}&order=view_date.asc&limit=5000`
    );

    const grouped = new Map();
    for (const row of logs || []) {
      const label = range === 'month' ? String(row.view_date).slice(0, 7) : String(row.view_date).slice(0, 10);
      grouped.set(label, (grouped.get(label) || 0) + (Number(row.view_count) || 0));
    }
    const items = Array.from(grouped.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, total_views]) => ({ label, total_views }));

    return json({ range, items });
  }

  // ===== VIDEOS =====
  if (path === '/api/videos' && method === 'GET') {
    const search = String(url.searchParams.get('search') || '').trim();
    const categoryId = parseInt(url.searchParams.get('category_id'), 10);
    const page = Math.max(parseInt(url.searchParams.get('page'), 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit'), 10) || 10, 1), 100);
    const offset = (page - 1) * limit;

    const filters = [];
    if (search) filters.push(`title=ilike.*${encodeURIComponent(search)}*`);
    if (Number.isInteger(categoryId) && categoryId > 0) filters.push(`category_id=eq.${categoryId}`);
    const filterStr = filters.length ? `&${filters.join('&')}` : '';

    const { data: rows, contentRange } = await sbFetch(
      env,
      `videos?select=id,title,description,thumbnail,video_url,duration_sec,file_size_mb,views,status,category_id,created_by,created_at,updated_at,video_categories(name)&order=id.desc&limit=${limit}&offset=${offset}${filterStr}`,
      { headers: { Prefer: 'count=exact' } }
    );

    const total = contentRange && contentRange.includes('/')
      ? parseInt(contentRange.split('/')[1], 10) || rows.length
      : rows.length;

    const items = (rows || []).map((v) => ({
      ...v,
      category_name: v.video_categories ? v.video_categories.name : null,
      video_categories: undefined,
    }));

    return json({
      items,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.max(Math.ceil(total / limit), 1),
      },
    });
  }

  if (path === '/api/videos' && method === 'POST') {
    const body = await readJsonBody(request);
    const title = String(body.title || '').trim();
    if (!title) return json({ message: 'Vui lòng nhập tiêu đề video.' }, 400);

    const payload = {
      title,
      description: String(body.description || '').trim(),
      thumbnail: String(body.thumbnail || '').trim() || '/assets/default-thumb.svg',
      video_url: String(body.video_url || '').trim(),
      duration_sec: Math.max(parseInt(body.duration_sec, 10) || 0, 0),
      file_size_mb: Math.max(Number(body.file_size_mb) || 0, 0),
      views: Math.max(parseInt(body.views, 10) || 0, 0),
      status: ['PUBLISHED', 'DRAFT', 'HIDDEN'].includes(body.status) ? body.status : 'PUBLISHED',
      category_id: body.category_id ? parseInt(body.category_id, 10) : null,
      created_by: authUser.id,
    };

    const { data: created } = await sbFetch(env, 'videos?select=*', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(payload),
    });

    await logActivity(env, authUser.id, 'CREATE_VIDEO', 'video', created[0]?.id, `Tạo video: ${title}`);
    return json({ message: 'Thêm video thành công.', item: created[0] }, 201);
  }

  const videoMatch = path.match(/^\/api\/videos\/(\d+)$/);
  if (videoMatch) {
    const id = parseInt(videoMatch[1], 10);

    if (method === 'GET') {
      const { data: rows } = await sbFetch(env, `videos?select=*,video_categories(name)&id=eq.${id}&limit=1`);
      if (!rows || !rows[0]) return json({ message: 'Không tìm thấy video.' }, 404);
      const item = { ...rows[0], category_name: rows[0].video_categories?.name || null };
      delete item.video_categories;
      return json({ item });
    }

    if (method === 'PUT') {
      const { data: rows } = await sbFetch(env, `videos?select=*&id=eq.${id}&limit=1`);
      const existing = rows && rows[0];
      if (!existing) return json({ message: 'Không tìm thấy video.' }, 404);

      if (authUser.role !== 'ADMIN' && existing.created_by !== authUser.id) {
        return json({ message: 'Bạn chỉ được chỉnh sửa video do chính mình tạo.' }, 403);
      }

      const body = await readJsonBody(request);
      const title = body.title !== undefined ? String(body.title).trim() : existing.title;
      if (!title) return json({ message: 'Tiêu đề video không được để trống.' }, 400);

      const updates = {
        title,
        description: body.description !== undefined ? String(body.description).trim() : existing.description,
        thumbnail: body.thumbnail !== undefined ? (String(body.thumbnail).trim() || '/assets/default-thumb.svg') : existing.thumbnail,
        video_url: body.video_url !== undefined ? String(body.video_url).trim() : existing.video_url,
        duration_sec: body.duration_sec !== undefined ? Math.max(parseInt(body.duration_sec, 10) || 0, 0) : existing.duration_sec,
        file_size_mb: body.file_size_mb !== undefined ? Math.max(Number(body.file_size_mb) || 0, 0) : existing.file_size_mb,
        views: body.views !== undefined ? Math.max(parseInt(body.views, 10) || 0, 0) : existing.views,
        status: body.status && ['PUBLISHED', 'DRAFT', 'HIDDEN'].includes(body.status) ? body.status : existing.status,
        category_id: body.category_id !== undefined ? (body.category_id ? parseInt(body.category_id, 10) : null) : existing.category_id,
        updated_at: new Date().toISOString(),
      };

      const { data: updated } = await sbFetch(env, `videos?id=eq.${id}&select=*`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(updates),
      });

      await logActivity(env, authUser.id, 'UPDATE_VIDEO', 'video', id, `Cập nhật video: ${title}`);
      return json({ message: 'Cập nhật video thành công.', item: updated[0] });
    }

    if (method === 'DELETE') {
      if (authUser.role !== 'ADMIN') {
        return json({ message: 'Bạn không có quyền thực hiện thao tác này.' }, 403);
      }
      const { data: rows } = await sbFetch(env, `videos?select=id,title&id=eq.${id}&limit=1`);
      if (!rows || !rows[0]) return json({ message: 'Không tìm thấy video.' }, 404);

      await sbFetch(env, `videos?id=eq.${id}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
      await logActivity(env, authUser.id, 'DELETE_VIDEO', 'video', id, `Xóa video: ${rows[0].title}`);
      return json({ message: 'Đã xóa video thành công.' });
    }
  }

  // ===== CATEGORIES =====
  if (path === '/api/categories' && method === 'GET') {
    const { data: items } = await sbFetch(
      env,
      'video_categories?select=id,name,slug,description,created_at&order=id.asc'
    );
    return json({ items });
  }

  if (path === '/api/categories' && method === 'POST') {
    if (authUser.role !== 'ADMIN') return json({ message: 'Chỉ ADMIN mới có quyền.' }, 403);
    const body = await readJsonBody(request);
    const name = String(body.name || '').trim();
    if (!name) return json({ message: 'Vui lòng nhập tên danh mục.' }, 400);

    const { data: created } = await sbFetch(env, 'video_categories?select=*', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        name,
        slug: toSlug(name),
        description: String(body.description || '').trim(),
      }),
    });
    return json({ message: 'Thêm danh mục thành công.', item: created[0] }, 201);
  }

  // ===== USERS (ADMIN ONLY) =====
  if (path === '/api/users' && method === 'GET') {
    if (authUser.role !== 'ADMIN') {
      return json({ message: 'Bạn không có quyền thực hiện thao tác này.' }, 403);
    }
    const { data: items } = await sbFetch(
      env,
      'users?select=id,username,email,full_name,role,is_active,created_at,updated_at&order=id.asc'
    );
    return json({ items });
  }

  const userMatch = path.match(/^\/api\/users\/(\d+)$/);
  if (userMatch && method === 'PATCH') {
    if (authUser.role !== 'ADMIN') {
      return json({ message: 'Bạn không có quyền thực hiện thao tác này.' }, 403);
    }
    const id = parseInt(userMatch[1], 10);
    const body = await readJsonBody(request);

    const { data: rows } = await sbFetch(env, `users?select=id,role,is_active&id=eq.${id}&limit=1`);
    const existing = rows && rows[0];
    if (!existing) return json({ message: 'Không tìm thấy người dùng.' }, 404);

    const role = body.role && ['ADMIN', 'USER'].includes(body.role) ? body.role : existing.role;
    const isActive = body.is_active !== undefined ? Boolean(body.is_active) : existing.is_active;

    if (id === authUser.id && role !== 'ADMIN') {
      return json({ message: 'Bạn không thể tự hạ quyền của chính mình.' }, 400);
    }

    const { data: updated } = await sbFetch(
      env,
      `users?id=eq.${id}&select=id,username,email,full_name,role,is_active,created_at,updated_at`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ role, is_active: isActive, updated_at: new Date().toISOString() }),
      }
    );

    await logActivity(env, authUser.id, 'UPDATE_USER_ROLE', 'user', id, `Đổi quyền user #${id} sang ${role}`);
    return json({ message: 'Cập nhật người dùng thành công.', item: updated[0] });
  }

  return json({ message: 'API endpoint không tồn tại.' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        return json({ message: err.message || 'Đã xảy ra lỗi máy chủ.' }, err.status || 500);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
