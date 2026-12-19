let currentUser = null;
let allUsers = [];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function updateSummaryCounts() {
  const total = allUsers.length;
  const admins = allUsers.filter((u) => u.role === 'ADMIN').length;
  const users = allUsers.filter((u) => u.role === 'USER').length;

  document.getElementById('countTotalUsers').textContent = formatNumber(total);
  document.getElementById('countAdmins').textContent = formatNumber(admins);
  document.getElementById('countUsers').textContent = formatNumber(users);
}

function renderUsersTable() {
  const tbody = document.getElementById('rolesTableBody');
  const search = document.getElementById('roleSearchInput').value.trim().toLowerCase();
  const roleFilter = document.getElementById('roleFilterSelect').value;

  const filtered = allUsers.filter((u) => {
    const matchSearch =
      !search ||
      u.username.toLowerCase().includes(search) ||
      u.email.toLowerCase().includes(search);
    const matchRole = !roleFilter || u.role === roleFilter;
    return matchSearch && matchRole;
  });

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Không tìm thấy tài khoản phù hợp.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((u) => {
      const isSelf = u.id === currentUser.id;
      const chipClass = u.role === 'ADMIN' ? 'admin' : 'user';

      return `
        <tr>
          <td><strong>#${u.id}</strong></td>
          <td>
            <div class="video-title-main">${escapeHtml(u.username)} ${isSelf ? '<span style="font-size:11px;color:var(--text-muted);font-weight:500;">(Bạn)</span>' : ''}</div>
            <div class="video-meta-sub">${escapeHtml(u.full_name || '')}</div>
          </td>
          <td>${escapeHtml(u.email)}</td>
          <td><span class="role-chip ${chipClass}">${escapeHtml(u.role)}</span></td>
          <td>
            <div class="actions-cell">
              <select
                class="form-control"
                style="width: 110px; padding: 6px 8px; font-size: 13px;"
                data-role-select="${u.id}"
                ${isSelf ? 'disabled title="Không thể tự hạ quyền của chính mình"' : ''}
              >
                <option value="USER" ${u.role === 'USER' ? 'selected' : ''}>USER</option>
                <option value="ADMIN" ${u.role === 'ADMIN' ? 'selected' : ''}>ADMIN</option>
              </select>
              <button
                type="button"
                class="btn btn-sm btn-primary"
                data-save-role="${u.id}"
                ${isSelf ? 'disabled' : ''}
              >
                Lưu
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('[data-save-role]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const userId = Number(btn.dataset.saveRole);
      const select = tbody.querySelector(`[data-role-select="${userId}"]`);
      const newRole = select?.value;
      const targetUser = allUsers.find((u) => u.id === userId);
      if (!targetUser || !newRole) return;

      if (targetUser.role === newRole) {
        showToast(`Tài khoản ${targetUser.username} đã có quyền ${newRole}.`, 'info');
        return;
      }

      btn.disabled = true;
      try {
        const res = await apiRequest(`/users/${userId}`, {
          method: 'PATCH',
          body: JSON.stringify({ role: newRole }),
        });
        const idx = allUsers.findIndex((u) => u.id === userId);
        if (idx !== -1) allUsers[idx] = res.item;
        updateSummaryCounts();
        renderUsersTable();
        showToast(`Đã đổi quyền ${targetUser.username} sang ${newRole}.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
      }
    });
  });
}

async function loadUsers() {
  const data = await apiRequest('/users');
  allUsers = data.items || [];
  updateSummaryCounts();
  renderUsersTable();
}

document.addEventListener('DOMContentLoaded', async () => {
  currentUser = await requireAuth();
  if (!currentUser) return;

  if (currentUser.role !== 'ADMIN') {
    showToast('Chỉ tài khoản ADMIN mới được truy cập trang Phân Quyền.', 'error');
    setTimeout(() => {
      window.location.href = '/dashboard.html';
    }, 600);
    return;
  }

  document.getElementById('roleSearchInput').addEventListener('input', renderUsersTable);
  document.getElementById('roleFilterSelect').addEventListener('change', renderUsersTable);

  try {
    await loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
});
