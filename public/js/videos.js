let currentUser = null;
let currentPage = 1;
const PAGE_LIMIT = 10;
let pendingDeleteId = null;
let searchDebounce = null;
let videosCache = [];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openModal(id) {
  document.getElementById(id)?.classList.add('open');
}

function closeModal(id) {
  document.getElementById(id)?.classList.remove('open');
}

async function loadCategories() {
  const data = await apiRequest('/categories');
  const items = data.items || [];
  const filterSelect = document.getElementById('categoryFilter');
  const formSelect = document.getElementById('videoCategory');

  for (const cat of items) {
    const opt1 = document.createElement('option');
    opt1.value = cat.id;
    opt1.textContent = cat.name;
    filterSelect.appendChild(opt1);

    const opt2 = document.createElement('option');
    opt2.value = cat.id;
    opt2.textContent = cat.name;
    formSelect.appendChild(opt2);
  }
}

function renderVideosTable(items) {
  const tbody = document.getElementById('videosTableBody');
  videosCache = items;

  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Không tìm thấy video phù hợp.</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map((v) => {
      const canEdit = currentUser.role === 'ADMIN' || v.created_by === currentUser.id;
      const canDelete = currentUser.role === 'ADMIN';

      return `
        <tr>
          <td><strong>#${v.id}</strong></td>
          <td>
            <div class="video-title-main">${escapeHtml(v.title)}</div>
            <div class="video-meta-sub">${escapeHtml(v.category_name || 'Chưa phân loại')} • ${Number(v.file_size_mb || 0).toFixed(1)} MB</div>
          </td>
          <td>
            <img
              class="video-thumb"
              src="${escapeHtml(v.thumbnail || '/assets/default-thumb.svg')}"
              alt="${escapeHtml(v.title)}"
              onerror="this.onerror=null;this.src='/assets/default-thumb.svg';"
            />
          </td>
          <td><strong>${formatNumber(v.views)}</strong></td>
          <td>
            <div class="actions-cell">
              ${
                canEdit
                  ? `<button type="button" class="btn btn-sm btn-edit" data-edit-id="${v.id}">Edit</button>`
                  : `<span style="color:var(--text-muted);font-size:12px;">Chỉ xem</span>`
              }
              ${
                canDelete
                  ? `<button type="button" class="btn btn-sm btn-delete" data-delete-id="${v.id}">Delete</button>`
                  : ''
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('[data-edit-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.editId);
      const video = videosCache.find((item) => item.id === id);
      if (video) openEditModal(video);
    });
  });

  tbody.querySelectorAll('[data-delete-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.deleteId);
      const video = videosCache.find((item) => item.id === id);
      if (video) openDeleteModal(video);
    });
  });
}

function renderPagination(pagination) {
  const infoEl = document.getElementById('paginationInfo');
  const btnsEl = document.getElementById('paginationBtns');
  const { page, limit, total, total_pages } = pagination;

  if (total === 0) {
    infoEl.textContent = '0 video';
    btnsEl.innerHTML = '';
    return;
  }

  const start = (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);
  infoEl.textContent = `Hiển thị ${start}–${end} / ${total} video`;

  let html = `<button type="button" class="page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>&lt;</button>`;
  for (let p = 1; p <= total_pages; p++) {
    html += `<button type="button" class="page-btn ${p === page ? 'active' : ''}" data-page="${p}">${p}</button>`;
  }
  html += `<button type="button" class="page-btn" data-page="${page + 1}" ${page >= total_pages ? 'disabled' : ''}>&gt;</button>`;
  btnsEl.innerHTML = html;

  btnsEl.querySelectorAll('[data-page]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.dataset.page);
      if (target >= 1 && target <= total_pages && target !== currentPage) {
        currentPage = target;
        loadVideos();
      }
    });
  });
}

async function loadVideos() {
  const search = document.getElementById('searchInput').value.trim();
  const categoryId = document.getElementById('categoryFilter').value;
  const params = new URLSearchParams({
    page: String(currentPage),
    limit: String(PAGE_LIMIT),
  });
  if (search) params.set('search', search);
  if (categoryId) params.set('category_id', categoryId);

  const data = await apiRequest(`/videos?${params.toString()}`);
  renderVideosTable(data.items || []);
  renderPagination(data.pagination);
}

function openAddModal() {
  document.getElementById('videoModalTitle').textContent = 'Thêm video mới';
  document.getElementById('videoId').value = '';
  document.getElementById('videoTitle').value = '';
  document.getElementById('videoThumbnail').value = '';
  document.getElementById('videoCategory').value = '';
  document.getElementById('videoViews').value = '0';
  document.getElementById('videoSize').value = '120';
  document.getElementById('videoStatus').value = 'PUBLISHED';
  document.getElementById('videoDescription').value = '';
  openModal('videoModal');
}

function openEditModal(video) {
  document.getElementById('videoModalTitle').textContent = `Chỉnh sửa video #${video.id}`;
  document.getElementById('videoId').value = video.id;
  document.getElementById('videoTitle').value = video.title || '';
  document.getElementById('videoThumbnail').value = video.thumbnail || '';
  document.getElementById('videoCategory').value = video.category_id || '';
  document.getElementById('videoViews').value = video.views ?? 0;
  document.getElementById('videoSize').value = video.file_size_mb ?? 0;
  document.getElementById('videoStatus').value = video.status || 'PUBLISHED';
  document.getElementById('videoDescription').value = video.description || '';
  openModal('videoModal');
}

function openDeleteModal(video) {
  pendingDeleteId = video.id;
  document.getElementById('deleteVideoName').textContent = `"${video.title}" (#${video.id})`;
  openModal('deleteModal');
}

document.addEventListener('DOMContentLoaded', async () => {
  currentUser = await requireAuth();
  if (!currentUser) return;

  // Close buttons & backdrop click
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.remove('open');
    });
  });

  try {
    await loadCategories();
    await loadVideos();
  } catch (err) {
    showToast(err.message, 'error');
  }

  document.getElementById('addVideoBtn').addEventListener('click', openAddModal);

  document.getElementById('searchInput').addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      currentPage = 1;
      loadVideos().catch((err) => showToast(err.message, 'error'));
    }, 250);
  });

  document.getElementById('categoryFilter').addEventListener('change', () => {
    currentPage = 1;
    loadVideos().catch((err) => showToast(err.message, 'error'));
  });

  document.getElementById('videoForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('videoId').value;
    const payload = {
      title: document.getElementById('videoTitle').value.trim(),
      thumbnail: document.getElementById('videoThumbnail').value.trim(),
      category_id: document.getElementById('videoCategory').value || null,
      views: Number(document.getElementById('videoViews').value) || 0,
      file_size_mb: Number(document.getElementById('videoSize').value) || 0,
      status: document.getElementById('videoStatus').value,
      description: document.getElementById('videoDescription').value.trim(),
    };

    const saveBtn = document.getElementById('saveVideoBtn');
    saveBtn.disabled = true;
    try {
      if (id) {
        await apiRequest(`/videos/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        showToast('Cập nhật video thành công.', 'success');
      } else {
        await apiRequest('/videos', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Thêm video mới thành công.', 'success');
      }
      closeModal('videoModal');
      await loadVideos();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  });

  document.getElementById('confirmDeleteBtn').addEventListener('click', async () => {
    if (!pendingDeleteId) return;
    const btn = document.getElementById('confirmDeleteBtn');
    btn.disabled = true;
    try {
      await apiRequest(`/videos/${pendingDeleteId}`, { method: 'DELETE' });
      showToast('Đã xóa video thành công.', 'success');
      pendingDeleteId = null;
      closeModal('deleteModal');
      await loadVideos();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
});
