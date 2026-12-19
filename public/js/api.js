const API_BASE = '/api';

function getToken() {
  return localStorage.getItem('va_token') || sessionStorage.getItem('va_token');
}

function getStoredUser() {
  const raw = localStorage.getItem('va_user') || sessionStorage.getItem('va_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveSession(token, user, remember = true) {
  clearSession();
  const store = remember ? localStorage : sessionStorage;
  store.setItem('va_token', token);
  store.setItem('va_user', JSON.stringify(user));
}

function clearSession() {
  localStorage.removeItem('va_token');
  localStorage.removeItem('va_user');
  sessionStorage.removeItem('va_token');
  sessionStorage.removeItem('va_user');
}

function showToast(message, type = 'info') {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3200);
}

async function apiRequest(endpoint, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401 && !endpoint.startsWith('/auth/login')) {
      clearSession();
      if (!window.location.pathname.endsWith('login.html')) {
        window.location.href = '/login.html';
      }
    }
    const err = new Error(data.message || 'Đã có lỗi xảy ra.');
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('en-US');
}

function setupSidebarToggle() {
  const btn = document.getElementById('mobileMenuBtn');
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebarOverlay');
  if (!btn || !sidebar || !overlay) return;

  btn.addEventListener('click', () => {
    sidebar.classList.toggle('open');
    overlay.classList.toggle('open');
  });

  overlay.addEventListener('click', () => {
    sidebar.classList.remove('open');
    overlay.classList.remove('open');
  });
}

async function requireAuth() {
  const token = getToken();
  if (!token) {
    window.location.href = '/login.html';
    return null;
  }

  try {
    const res = await apiRequest('/auth/me');
    const user = res.user;
    const store = localStorage.getItem('va_token') ? localStorage : sessionStorage;
    store.setItem('va_user', JSON.stringify(user));

    const userNameEl = document.getElementById('topbarUser');
    const avatarEl = document.getElementById('topbarAvatar');
    const roleBadgeEl = document.getElementById('sidebarRoleBadge');

    if (userNameEl) userNameEl.textContent = `${user.username} (${user.role})`;
    if (avatarEl) avatarEl.textContent = user.username.slice(0, 1).toUpperCase();
    if (roleBadgeEl) {
      roleBadgeEl.textContent = `Role: ${user.role}`;
      roleBadgeEl.className = `role-chip ${user.role === 'ADMIN' ? 'admin' : 'user'}`;
    }

    const navRolesEl = document.getElementById('navRoles');
    if (navRolesEl) {
      navRolesEl.style.display = user.role === 'ADMIN' ? 'flex' : 'none';
    }

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', (e) => {
        e.preventDefault();
        clearSession();
        window.location.href = '/login.html';
      });
    }

    setupSidebarToggle();
    return user;
  } catch {
    clearSession();
    window.location.href = '/login.html';
    return null;
  }
}
