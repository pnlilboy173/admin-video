let topVideosChart = null;
let viewsTrendChart = null;

function truncateLabel(text, maxLen = 18) {
  if (!text) return '';
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
}

function formatStorage(totalMb) {
  if (totalMb >= 1024) {
    return `${(totalMb / 1024).toFixed(2)} GB`;
  }
  return `${Number(totalMb).toFixed(1)} MB`;
}

async function loadSummary() {
  const data = await apiRequest('/dashboard/summary');
  const totalVideosEl = document.getElementById('kpiTotalVideos');
  const totalViewsEl = document.getElementById('kpiTotalViews');
  const storageEl = document.getElementById('kpiStorage');
  const storageBarEl = document.getElementById('kpiStorageBar');
  const storageMetaEl = document.getElementById('kpiStorageMeta');

  totalVideosEl.textContent = formatNumber(data.total_videos);
  totalViewsEl.textContent = formatNumber(data.total_views);
  storageEl.textContent = formatStorage(data.total_storage_mb);

  const limitMb = (data.storage_limit_gb || 50) * 1024;
  const percent = Math.min((data.total_storage_mb / limitMb) * 100, 100);
  storageBarEl.style.width = `${percent.toFixed(1)}%`;
  storageMetaEl.textContent = `Đã dùng ${percent.toFixed(1)}% trên hạn mức ${data.storage_limit_gb} GB`;
}

async function loadTopVideosChart() {
  const data = await apiRequest('/dashboard/top-videos?limit=10');
  const items = data.items || [];
  const fullTitles = items.map((v) => v.title);
  const shortLabels = items.map((v) => truncateLabel(v.title, 16));
  const values = items.map((v) => v.views);

  const ctx = document.getElementById('topVideosChart');
  if (topVideosChart) topVideosChart.destroy();

  topVideosChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: shortLabels,
      datasets: [
        {
          label: 'Lượt xem',
          data: values,
          backgroundColor: '#2563EB',
          hoverBackgroundColor: '#1D4ED8',
          borderRadius: 6,
          maxBarThickness: 48,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0F172A',
          padding: 10,
          callbacks: {
            title(tooltipItems) {
              const idx = tooltipItems[0].dataIndex;
              return fullTitles[idx] || '';
            },
            label(context) {
              return ` Lượt xem: ${formatNumber(context.raw)}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: '#475569', font: { size: 12 } },
        },
        y: {
          beginAtZero: true,
          grid: { color: '#F1F5F9' },
          ticks: {
            color: '#475569',
            callback: (val) => formatNumber(val),
          },
        },
      },
    },
  });
}

async function loadViewsTrendChart(range = 'day') {
  const data = await apiRequest(`/dashboard/views-trend?range=${range}`);
  const items = data.items || [];
  const labels = items.map((item) => item.label);
  const values = items.map((item) => item.total_views);

  const subtitle = document.getElementById('trendSubtitle');
  if (subtitle) {
    subtitle.textContent =
      range === 'month'
        ? 'Thống kê lượt xem 12 tháng gần nhất'
        : 'Thống kê lượt xem 30 ngày gần nhất';
  }

  const ctx = document.getElementById('viewsTrendChart');
  if (viewsTrendChart) viewsTrendChart.destroy();

  viewsTrendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Tổng lượt xem',
          data: values,
          borderColor: '#2563EB',
          backgroundColor: 'rgba(37, 99, 235, 0.08)',
          borderWidth: 2.5,
          tension: 0.35,
          fill: true,
          pointRadius: 3,
          pointHoverRadius: 5,
          pointBackgroundColor: '#FFFFFF',
          pointBorderColor: '#2563EB',
          pointBorderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0F172A',
          padding: 10,
          callbacks: {
            label(context) {
              return ` Lượt xem: ${formatNumber(context.raw)}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: '#475569', maxTicksLimit: 12, font: { size: 12 } },
        },
        y: {
          beginAtZero: true,
          grid: { color: '#F1F5F9' },
          ticks: {
            color: '#475569',
            callback: (val) => formatNumber(val),
          },
        },
      },
    },
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireAuth();
  if (!user) return;

  try {
    await Promise.all([loadSummary(), loadTopVideosChart(), loadViewsTrendChart('day')]);
  } catch (err) {
    showToast(err.message, 'error');
  }

  const btnDay = document.getElementById('btnRangeDay');
  const btnMonth = document.getElementById('btnRangeMonth');

  btnDay.addEventListener('click', async () => {
    btnDay.classList.add('active');
    btnMonth.classList.remove('active');
    await loadViewsTrendChart('day');
  });

  btnMonth.addEventListener('click', async () => {
    btnMonth.classList.add('active');
    btnDay.classList.remove('active');
    await loadViewsTrendChart('month');
  });
});
