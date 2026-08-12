const state = {
  user: null,
  status: null,
  channels: [],
  seo: null,
  activeTab: 'attention',
};

// A historical success proves the integration worked once, not that the PMS
// endpoint is healthy now. Keep the green state bounded and label older
// evidence honestly until a fresh delivery or an explicit health check exists.
const BRIDGE_RECENT_SUCCESS_MS = 24 * 60 * 60 * 1000;

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || body.message || `Yêu cầu thất bại (${response.status})`);
  return body;
}

function show(element, visible) {
  if (element) element.classList.toggle('hidden', !visible);
}

function setLoginMode(mode) {
  document.getElementById('login-mode').value = mode;
  show(document.getElementById('login-hotel-fields'), mode === 'hotel');
  show(document.getElementById('login-admin-fields'), mode === 'admin');
  document.getElementById('login-tab-hotel').classList.toggle('active', mode === 'hotel');
  document.getElementById('login-tab-admin').classList.toggle('active', mode === 'admin');
  document.getElementById('login-hotel-password').required = mode === 'hotel';
  document.getElementById('login-email').required = mode === 'hotel';
  document.getElementById('login-password').required = mode === 'admin';
}

function showLogin() {
  show(document.getElementById('login-view'), true);
  show(document.getElementById('app-view'), false);
}

function resetDashboardData() {
  state.status = null;
  state.channels = [];
  state.seo = null;
  for (const id of ['count-queued', 'count-processing', 'count-failed', 'count-sent', 'result-delivered']) {
    document.getElementById(id).textContent = '—';
  }
  document.getElementById('channel-grid').replaceChildren(
    Object.assign(document.createElement('p'), {
      className: 'muted',
      textContent: 'Đang kiểm tra khả năng kết nối các kênh…',
    }),
  );
  document.getElementById('seo-summary').textContent = '';
  document.getElementById('seo-targets').replaceChildren();
  const seoOverall = document.getElementById('seo-overall');
  seoOverall.className = 'status-chip neutral';
  const dot = document.createElement('span');
  dot.className = 'status-dot';
  seoOverall.replaceChildren(dot, document.createTextNode('Đang kiểm tra'));
  const bridge = document.getElementById('bridge-chip');
  bridge.className = 'status-chip neutral';
  const bridgeDot = document.createElement('span');
  bridgeDot.className = 'status-dot';
  bridge.replaceChildren(bridgeDot, document.createTextNode('Đang kiểm tra PMS'));
  document.getElementById('attention-heading').textContent = 'Đang kiểm tra luồng lead…';
  document.getElementById('attention-detail').textContent = 'Revenue Desk đang đọc trạng thái chuyển dữ liệu của cơ sở hiện tại.';
  document.getElementById('retry-btn').disabled = true;
  show(document.getElementById('global-error'), false);
}

function showApp() {
  resetDashboardData();
  show(document.getElementById('login-view'), false);
  show(document.getElementById('app-view'), true);
  const admin = state.user?.role === 'superadmin';
  document.querySelectorAll('.admin-only').forEach((element) => show(element, admin));
  const label = admin ? 'Quản trị hệ thống' : (state.user?.email || 'Cơ sở hiện tại');
  document.getElementById('sidebar-user').textContent = label;
  switchTab('attention');
  void refreshAll();
}

async function checkAuth() {
  try {
    const result = await api('/auth/me');
    if (!result.authenticated) return showLogin();
    state.user = {
      role: result.role || (result.admin ? 'superadmin' : 'owner'),
      email: result.email || '',
    };
    showApp();
  } catch {
    showLogin();
  }
}

function switchTab(tab) {
  const allowed = new Set(['attention', 'opportunities', 'results']);
  if (!allowed.has(tab)) tab = 'attention';
  state.activeTab = tab;
  document.querySelectorAll('[data-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.panel !== tab);
  });
  document.querySelectorAll('[data-tab]').forEach((button) => {
    button.classList.toggle('active', button.dataset.tab === tab);
  });
  const titles = { attention: 'Cần xử lý', opportunities: 'Cơ hội', results: 'Kết quả' };
  document.getElementById('page-title').textContent = titles[tab];
}

function safeCount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
}

function renderStatus(result) {
  state.status = result;
  const counts = result.counts || {};
  const queued = safeCount(counts.queued);
  const processing = safeCount(counts.processing);
  const failed = safeCount(counts.failed);
  const sent = safeCount(counts.sent);
  document.getElementById('count-queued').textContent = String(queued);
  document.getElementById('count-processing').textContent = String(processing);
  document.getElementById('count-failed').textContent = String(failed);
  document.getElementById('count-sent').textContent = String(sent);
  document.getElementById('result-delivered').textContent = String(sent);

  const chip = document.getElementById('bridge-chip');
  const lastSuccessAt = Number(result.last_success_at);
  const successAge = Date.now() - lastSuccessAt;
  const hasSuccessEvidence = Number.isFinite(lastSuccessAt) && lastSuccessAt > 0;
  const hasRecentSuccess = hasSuccessEvidence
    && successAge >= 0
    && successAge <= BRIDGE_RECENT_SUCCESS_MS;
  const chipState = !result.configured
    ? 'warning'
    : failed > 0
      ? 'danger'
      : hasRecentSuccess
        ? 'ready'
        : hasSuccessEvidence
          ? 'warning'
          : 'neutral';
  const chipLabel = !result.configured
    ? 'PMS chưa cấu hình'
    : failed > 0
      ? 'Có lần chuyển PMS lỗi'
      : hasRecentSuccess
        ? 'PMS đã xác nhận gần đây'
        : hasSuccessEvidence
          ? 'PMS cần kiểm tra lại kết nối'
        : 'PMS đã cấu hình · chưa kiểm chứng';
  chip.className = `status-chip ${chipState}`;
  const chipDot = document.createElement('span');
  chipDot.className = 'status-dot';
  chip.replaceChildren(chipDot, document.createTextNode(chipLabel));
  document.getElementById('retry-btn').disabled = !result.configured;

  const heading = document.getElementById('attention-heading');
  const detail = document.getElementById('attention-detail');
  if (!result.configured) {
    heading.textContent = 'Luồng nhận lead đang bị khóa';
    detail.textContent = 'Cần cấu hình cầu nối PMS trước khi tiếp nhận nhu cầu mới.';
  } else if (failed > 0) {
    heading.textContent = `${failed} lead cần kiểm tra`;
    detail.textContent = 'Hệ thống sẽ tự retry; quản trị viên có thể yêu cầu chạy lại ngay.';
  } else if (queued + processing > 0) {
    heading.textContent = `${queued + processing} lead đang được bàn giao`;
    detail.textContent = 'Outbox đang chuyển dữ liệu sang PMS với khóa chống trùng lặp.';
  } else {
    heading.textContent = hasSuccessEvidence ? 'Không có lỗi trong hàng đợi' : 'Chưa có lead cần xử lý';
    detail.textContent = hasRecentSuccess
      ? 'PMS đã xác nhận một lần bàn giao gần đây; hiện không có lead đang chờ hoặc lỗi.'
      : hasSuccessEvidence
        ? 'Lần xác nhận gần nhất đã cũ; cần một lần giao lead hoặc kiểm tra kết nối mới trước khi coi PMS đang hoạt động.'
      : 'Cầu nối đã cấu hình nhưng chưa có lần bàn giao thành công để kiểm chứng đầu-cuối.';
  }
}

const CHANNEL_STATUS_LABELS = {
  connected: 'Đã kết nối',
  action_required: 'Cần xác thực lại',
  pending: 'Đang chờ duyệt',
  disabled: 'Đã tắt',
  revoked: 'Đã thu hồi',
  not_connected: 'Chưa kết nối',
  not_configured: 'Chưa cấu hình App',
};

const CHANNEL_DESCRIPTIONS = {
  facebook: 'Messenger và bình luận từ Facebook Page',
  instagram: 'Tin nhắn của tài khoản Instagram Professional',
  zalo: 'Hội thoại từ Zalo Official Account',
  tiktok: 'Lead và hội thoại Business được nền tảng cấp quyền',
  whatsapp: 'WhatsApp Business Platform chính thức',
  google_business: 'Review, hồ sơ và nguồn liên hệ Google Business',
  youtube: 'Bình luận từ kênh YouTube của doanh nghiệp',
};

const SEO_TARGET_LABELS = {
  robots: 'Robots',
  main_sitemap: 'Sitemap chính',
  news_sitemap: 'Sitemap tin tức',
  homepage: 'Trang chủ',
  news: 'Tin tức',
  hotels: 'Khách sạn',
  apartments: 'Căn hộ',
  saigon_area: 'Khu vực Sài Gòn',
};

const SEO_ISSUE_LABELS = {
  page_missing_canonical: 'Thiếu thẻ canonical',
  page_missing_title: 'Thiếu tiêu đề trang',
  page_missing_description: 'Thiếu mô tả tìm kiếm',
  page_noindex: 'Trang đang bị chặn lập chỉ mục',
  page_missing_h1: 'Thiếu tiêu đề H1',
  page_missing_structured_data: 'Thiếu dữ liệu có cấu trúc',
  http_error: 'Website trả về lỗi HTTP',
  request_timeout: 'Website phản hồi quá chậm',
};

function renderChannels(result) {
  const grid = document.getElementById('channel-grid');
  const items = Array.isArray(result.items) ? result.items : [];
  state.channels = items;
  grid.replaceChildren();

  for (const item of items) {
    const card = document.createElement('article');
    card.className = `channel-card channel-${item.status}`;

    const heading = document.createElement('div');
    heading.className = 'channel-card-heading';
    const name = document.createElement('strong');
    name.textContent = item.display_name || item.provider;
    const badge = document.createElement('span');
    badge.className = `mini-status ${item.status}`;
    badge.textContent = CHANNEL_STATUS_LABELS[item.status] || 'Chưa sẵn sàng';
    heading.append(name, badge);

    const description = document.createElement('p');
    description.className = 'muted';
    description.textContent = CHANNEL_DESCRIPTIONS[item.provider] || 'Kênh doanh nghiệp chính thức';

    const detail = document.createElement('small');
    const accounts = Array.isArray(item.accounts) ? item.accounts : [];
    const usable = accounts.filter((account) => account.status === 'connected').length;
    detail.textContent = usable
      ? `${usable} tài khoản đang ở trạng thái kết nối`
      : accounts.length
        ? `${accounts.length} tài khoản đã ghi nhận nhưng chưa sẵn sàng`
      : 'OAuth chưa được kích hoạt; hệ thống không tạo kết nối giả.';

    card.append(heading, description, detail);
    grid.append(card);
  }

  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'Chưa có danh mục kênh khả dụng.';
    grid.append(empty);
  }
}

function renderSeoHealth(result) {
  state.seo = result;
  const overall = document.getElementById('seo-overall');
  const stateClass = result.overall === 'healthy'
    ? 'ready'
    : result.overall === 'needs_attention' ? 'warning' : 'danger';
  overall.className = `status-chip ${stateClass}`;
  const dot = document.createElement('span');
  dot.className = 'status-dot';
  overall.replaceChildren(dot, document.createTextNode(
    result.overall === 'healthy' ? 'SEO ổn định' : result.overall === 'needs_attention' ? 'Có điểm cần xử lý' : 'Không kiểm tra được',
  ));

  const summary = result.summary || {};
  const summaryNode = document.getElementById('seo-summary');
  summaryNode.textContent = `${safeCount(summary.ok)}/${safeCount(summary.checked)} mục tốt · ${safeCount(summary.warning)} cảnh báo · ${safeCount(summary.error)} lỗi`;

  const targetList = document.getElementById('seo-targets');
  targetList.replaceChildren();
  for (const target of Array.isArray(result.targets) ? result.targets : []) {
    const row = document.createElement('div');
    row.className = 'seo-target-row';
    const label = document.createElement('strong');
    label.textContent = SEO_TARGET_LABELS[target.key] || target.label || target.key;
    const message = document.createElement('span');
    const firstIssue = Array.isArray(target.issues) ? target.issues[0] : null;
    message.textContent = (firstIssue && SEO_ISSUE_LABELS[firstIssue.code])
      || firstIssue?.message
      || `HTTP ${target.httpStatus || '—'}`;
    const badge = document.createElement('span');
    badge.className = `mini-status ${target.status}`;
    badge.textContent = target.status === 'ok' ? 'Tốt' : target.status === 'warning' ? 'Cảnh báo' : 'Lỗi';
    row.append(label, message, badge);
    targetList.append(row);
  }
}

async function loadStatus(manageRefresh = true) {
  const refresh = document.getElementById('refresh-btn');
  const error = document.getElementById('global-error');
  if (manageRefresh) refresh.disabled = true;
  show(error, false);
  try {
    renderStatus(await api('/occupancy/outbox/status'));
  } catch (requestError) {
    state.status = null;
    for (const id of ['count-queued', 'count-processing', 'count-failed', 'count-sent', 'result-delivered']) {
      document.getElementById(id).textContent = '—';
    }
    document.getElementById('attention-heading').textContent = 'Không đọc được trạng thái luồng lead';
    document.getElementById('attention-detail').textContent = 'Dữ liệu cũ đã được ẩn để tránh nhầm trạng thái giữa các lần tải.';
    document.getElementById('retry-btn').disabled = true;
    error.textContent = requestError.message;
    show(error, true);
    const chip = document.getElementById('bridge-chip');
    chip.className = 'status-chip danger';
    chip.innerHTML = '<span class="status-dot"></span>Không đọc được trạng thái';
  } finally {
    if (manageRefresh) refresh.disabled = false;
  }
}

async function loadChannels() {
  const grid = document.getElementById('channel-grid');
  try {
    renderChannels(await api('/channels/connections'));
  } catch (error) {
    state.seo = null;
    grid.replaceChildren();
    const notice = document.createElement('p');
    notice.className = 'error-text';
    notice.textContent = `Không đọc được trạng thái kênh: ${error.message}`;
    grid.append(notice);
  }
}

async function loadSeoHealth() {
  if (state.user?.role !== 'superadmin') return;
  try {
    renderSeoHealth(await api('/seo-web/status'));
  } catch (error) {
    const overall = document.getElementById('seo-overall');
    overall.className = 'status-chip danger';
    const dot = document.createElement('span');
    dot.className = 'status-dot';
    overall.replaceChildren(dot, document.createTextNode('Không kiểm tra được SEO'));
    document.getElementById('seo-summary').textContent = error.message;
    document.getElementById('seo-targets').replaceChildren();
  }
}

async function refreshAll() {
  const refresh = document.getElementById('refresh-btn');
  refresh.disabled = true;
  const tasks = [loadStatus(false), loadChannels()];
  if (state.user?.role === 'superadmin') tasks.push(loadSeoHealth());
  try {
    await Promise.allSettled(tasks);
  } finally {
    refresh.disabled = false;
  }
}

async function retryDelivery() {
  const button = document.getElementById('retry-btn');
  button.disabled = true;
  try {
    await api('/occupancy/outbox/deliver', { method: 'POST', body: '{}' });
    await refreshAll();
  } catch (error) {
    const notice = document.getElementById('global-error');
    notice.textContent = error.message;
    show(notice, true);
  } finally {
    button.disabled = false;
  }
}

document.getElementById('login-tab-hotel').addEventListener('click', () => setLoginMode('hotel'));
document.getElementById('login-tab-admin').addEventListener('click', () => setLoginMode('admin'));
document.getElementById('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const mode = document.getElementById('login-mode').value;
  const error = document.getElementById('login-error');
  const submit = document.getElementById('login-submit');
  show(error, false);
  submit.disabled = true;
  try {
    const body = mode === 'admin'
      ? { password: document.getElementById('login-password').value }
      : {
          email: document.getElementById('login-email').value.trim(),
          password: document.getElementById('login-hotel-password').value,
        };
    await api('/auth/login', { method: 'POST', body: JSON.stringify(body) });
    await checkAuth();
  } catch (loginError) {
    error.textContent = loginError.message;
    show(error, true);
  } finally {
    submit.disabled = false;
  }
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  try { await api('/auth/logout', { method: 'POST', body: '{}' }); } catch {}
  state.user = null;
  resetDashboardData();
  showLogin();
});
document.getElementById('refresh-btn').addEventListener('click', refreshAll);
document.getElementById('retry-btn').addEventListener('click', retryDelivery);
document.querySelectorAll('[data-tab]').forEach((button) => {
  button.addEventListener('click', () => switchTab(button.dataset.tab));
});

setLoginMode('hotel');
checkAuth();
