const state = {
  user: null,
  status: null,
  channels: [],
  seo: null,
  activeTab: 'attention',
  sessionGeneration: 0,
  channelBusy: new Set(),
  oauthReturn: null,
};

// A historical success proves the integration worked once, not that the PMS
// endpoint is healthy now. Keep the green state bounded and label older
// evidence honestly until a fresh delivery or an explicit health check exists.
const BRIDGE_RECENT_SUCCESS_MS = 24 * 60 * 60 * 1000;

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    credentials: 'include',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) {
    state.user = null;
    resetDashboardData();
    showLogin();
  }
  if (!response.ok) {
    const apiError = new Error(body.error || body.message || `Yêu cầu thất bại (${response.status})`);
    Object.assign(apiError, body, { status: response.status });
    throw apiError;
  }
  return body;
}

function show(element, visible) {
  if (element) element.classList.toggle('hidden', !visible);
}

function setLoginMode(mode) {
  resetPropertySelection();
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
  resetPropertySelection();
  show(document.getElementById('login-view'), true);
  show(document.getElementById('app-view'), false);
}

function resetPropertySelection() {
  const wrapper = document.getElementById('login-property-fields');
  const select = document.getElementById('login-property');
  const credentials = document.getElementById('login-credentials-fields');
  const password = document.getElementById('login-hotel-password');
  const email = document.getElementById('login-email');
  const submit = document.getElementById('login-submit');
  if (select) {
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Chọn chi nhánh…';
    placeholder.disabled = true;
    placeholder.selected = true;
    select.replaceChildren(placeholder);
    select.required = false;
  }
  if (password) password.value = '';
  if (password) password.required = document.getElementById('login-mode').value === 'hotel';
  if (email) email.required = document.getElementById('login-mode').value === 'hotel';
  show(credentials, true);
  show(wrapper, false);
  if (submit) {
    submit.textContent = 'Xác thực tài khoản';
    submit.disabled = false;
  }
}

function showPropertySelection(properties) {
  const wrapper = document.getElementById('login-property-fields');
  const select = document.getElementById('login-property');
  const password = document.getElementById('login-hotel-password');
  const submit = document.getElementById('login-submit');
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Chọn chi nhánh…';
  placeholder.disabled = true;
  placeholder.selected = true;
  const validProperties = properties.filter((item) => Number.isSafeInteger(Number(item?.hotel_id))
    && Number(item.hotel_id) > 0
    && typeof item?.name === 'string'
    && item.name.trim());
  const options = validProperties.map((item) => {
    const option = document.createElement('option');
    option.value = String(item.hotel_id);
    option.textContent = item.name.trim();
    return option;
  });
  select.replaceChildren(placeholder, ...options);
  select.required = true;
  password.value = '';
  password.required = false;
  document.getElementById('login-email').required = false;
  show(document.getElementById('login-credentials-fields'), false);
  show(wrapper, true);
  submit.textContent = 'Vào chi nhánh';
  submit.disabled = true;
  select.focus();
  return options.length > 0;
}

function resetDashboardData() {
  state.sessionGeneration += 1;
  state.status = null;
  state.channels = [];
  state.seo = null;
  state.channelBusy.clear();
  for (const id of ['count-queued', 'count-processing', 'count-failed', 'count-sent', 'result-delivered']) {
    document.getElementById(id).textContent = '—';
  }
  document.getElementById('channel-grid').replaceChildren(
    Object.assign(document.createElement('p'), {
      className: 'muted',
      textContent: 'Đang kiểm tra khả năng kết nối các kênh…',
    }),
  );
  const channelFeedback = document.getElementById('channel-feedback');
  channelFeedback.textContent = '';
  channelFeedback.className = 'notice info hidden';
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
  const label = admin
    ? 'Quản trị hệ thống'
    : (state.user?.hotelName || state.user?.email || 'Cơ sở hiện tại');
  document.getElementById('sidebar-user').textContent = label;
  switchTab('attention');
  void refreshAll();
}

async function checkAuth() {
  try {
    const result = await api('/auth/me');
    if (!result.authenticated) {
      state.user = null;
      resetDashboardData();
      return showLogin();
    }
    state.user = {
      role: result.role || (result.admin ? 'superadmin' : 'owner'),
      email: result.email || '',
      hotelId: Number(result.hotelId) || null,
      hotelName: result.hotelName || '',
    };
    showApp();
  } catch {
    state.user = null;
    resetDashboardData();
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
  facebook: 'Tin nhắn Messenger từ Facebook Page',
  instagram: 'Tin nhắn của tài khoản Instagram Professional',
  zalo: 'Hội thoại từ Zalo Official Account',
  tiktok: 'Lead và hội thoại Business được nền tảng cấp quyền',
  whatsapp: 'WhatsApp Business Platform chính thức',
  google_business: 'Review, hồ sơ và nguồn liên hệ Google Business',
  youtube: 'Bình luận từ kênh YouTube của doanh nghiệp',
};

const META_CHANNELS = new Set(['facebook', 'instagram']);

function hasOfficialConnectionProof(account) {
  const verifiedAt = Number(account?.provider_verified_at ?? account?.verified_at);
  const connectedAt = Number(account?.connected_at);
  return account?.status === 'connected'
    && account?.credential_state === 'stored_encrypted'
    && Number.isFinite(verifiedAt)
    && verifiedAt > 0
    && Number.isFinite(connectedAt)
    && connectedAt > 0;
}

function isConnectionReady(item) {
  if (!item || item.configured !== true) return false;
  if (item.connect_available === true) return true;
  const readiness = item.readiness && typeof item.readiness === 'object' ? item.readiness : item;
  return readiness.configured !== false && readiness.oauth_implemented === true;
}

function canManageChannels() {
  return state.user?.role === 'owner' || state.user?.role === 'superadmin';
}

function approvedMetaAuthorizationUrl(provider, rawUrl) {
  if (!META_CHANNELS.has(provider) || typeof rawUrl !== 'string') return null;
  try {
    const url = new URL(rawUrl);
    const hostname = url.hostname.toLowerCase();
    const facebookOauth = new Set(['facebook.com', 'www.facebook.com']).has(hostname)
      && /^\/(?:v\d+\.\d+\/)?dialog\/oauth\/?$/u.test(url.pathname);
    const instagramOauth = new Set(['instagram.com', 'www.instagram.com']).has(hostname)
      && /^\/oauth\/authorize\/?$/u.test(url.pathname);
    // Instagram Professional may use either Instagram Login or the official
    // Facebook Login flow for a Page-linked account. Facebook itself may only
    // use Facebook's OAuth dialog.
    const officialTarget = provider === 'facebook' ? facebookOauth : facebookOauth || instagramOauth;
    const safeAuthority = !url.username && !url.password && (!url.port || url.port === '443');
    return url.protocol === 'https:' && officialTarget && safeAuthority ? url.href : null;
  } catch {
    return null;
  }
}

function validOauthStateExpiry(value) {
  const numeric = Number(value);
  let expiresAt = Number.isFinite(numeric) && numeric > 0
    ? numeric
    : Date.parse(String(value || ''));
  if (Number.isFinite(expiresAt) && expiresAt > 0 && expiresAt < 1_000_000_000_000) expiresAt *= 1000;
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

function setChannelFeedback(message, error = false) {
  const feedback = document.getElementById('channel-feedback');
  feedback.textContent = message;
  feedback.className = `notice ${error ? 'error' : 'info'}`;
  feedback.setAttribute('role', error ? 'alert' : 'status');
}

function consumeOauthReturn() {
  const params = new URLSearchParams(window.location.search);
  const outcome = params.get('channel_oauth');
  const provider = params.get('provider');
  const valid = ['connected', 'success', 'selection', 'denied', 'error'].includes(outcome) && META_CHANNELS.has(provider);
  const hasOauthData = params.has('channel_oauth')
    || (META_CHANNELS.has(provider) && ['code', 'state', 'error', 'error_description'].some((key) => params.has(key)));
  if (hasOauthData) {
    for (const key of ['channel_oauth', 'provider', 'code', 'state', 'error', 'error_description']) params.delete(key);
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  }
  state.oauthReturn = valid ? { outcome, provider } : null;
}

function showOauthReturnFeedback() {
  if (!state.oauthReturn) return;
  const { outcome, provider } = state.oauthReturn;
  state.oauthReturn = null;
  const label = provider === 'facebook' ? 'Facebook' : 'Instagram';
  const messages = {
    connected: `Đã hoàn tất xác thực ${label}. Đang kiểm tra tài khoản doanh nghiệp đã chọn…`,
    success: `Đã hoàn tất xác thực ${label}. Đang kiểm tra tài khoản doanh nghiệp đã chọn…`,
    selection: `${label} đã xác thực. Hãy chọn đúng tài khoản doanh nghiệp cho cơ sở này.`,
    error: `Không thể hoàn tất xác thực ${label}. Vui lòng thử lại hoặc kiểm tra quyền quản trị tài khoản.`,
    denied: `Anh đã hủy hoặc từ chối cấp quyền ${label}; Sonder chưa lưu kết nối mới.`,
  };
  setChannelFeedback(messages[outcome], outcome === 'error');
  return outcome;
}

async function loadMetaAssetSelection() {
  const generation = state.sessionGeneration;
  try {
    const result = await api('/channels/meta-selection');
    if (generation !== state.sessionGeneration) return;
    const candidates = Array.isArray(result.candidates) ? result.candidates : [];
    const feedback = document.getElementById('channel-feedback');
    feedback.replaceChildren();
    feedback.className = 'notice info';
    const heading = document.createElement('strong');
    heading.textContent = 'Chọn tài khoản doanh nghiệp đúng của cơ sở';
    const explanation = document.createElement('p');
    explanation.textContent = 'Sonder chỉ kết nối tài khoản anh chọn, không tự gắn tất cả Page/Instagram đang quản lý.';
    const choices = document.createElement('div');
    choices.className = 'topbar-actions';
    for (const candidate of candidates) {
      const id = typeof candidate?.id === 'string' ? candidate.id : '';
      if (!/^\d{1,40}$/u.test(id)) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary-button';
      button.textContent = String(candidate.name || `Tài khoản ${id}`).slice(0, 160);
      button.addEventListener('click', async () => {
        if (!window.confirm(`Kết nối “${button.textContent}” với cơ sở này?`)) return;
        for (const item of choices.querySelectorAll('button')) item.disabled = true;
        try {
          await api('/channels/meta-selection', {
            method: 'POST',
            body: JSON.stringify({ external_account_id: id }),
          });
          if (generation !== state.sessionGeneration) return;
          setChannelFeedback(`Đã kết nối ${button.textContent}.`);
          await loadChannels();
        } catch (error) {
          if (generation !== state.sessionGeneration) return;
          setChannelFeedback(error.message || 'Không thể lưu tài khoản đã chọn.', true);
        }
      });
      choices.append(button);
    }
    if (!choices.childElementCount) throw new Error('Meta không trả về tài khoản doanh nghiệp hợp lệ.');
    feedback.append(heading, explanation, choices);
  } catch (error) {
    if (generation === state.sessionGeneration) {
      setChannelFeedback(error.message || 'Phiên chọn tài khoản đã hết hạn.', true);
    }
  }
}

function channelActionHint(item) {
  if (!canManageChannels()) return 'Chỉ chủ sở hữu hoặc quản trị viên có thể kết nối kênh.';
  if (item.configured !== true) {
    const providerName = item.display_name || item.provider || 'Nền tảng';
    return `Ứng dụng ${providerName} chưa được cấu hình trên máy chủ.`;
  }
  if (!isConnectionReady(item)) return 'OAuth chính thức chưa sẵn sàng hoặc chưa được nền tảng phê duyệt.';
  return 'Sonder sẽ chuyển sang trang đăng nhập chính thức; không yêu cầu mật khẩu hoặc token.';
}

function safeDisconnectApiPath(item, account) {
  const supplied = account?.disconnect_url || item?.disconnect_url;
  if (typeof supplied === 'string' && supplied.trim()) {
    try {
      const url = new URL(supplied, window.location.origin);
      if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/channels/connections/')) {
        return null;
      }
      return `${url.pathname.slice(4)}${url.search}`;
    } catch {
      return null;
    }
  }
  const connectionId = Number(account?.connection_id);
  if (!Number.isSafeInteger(connectionId) || connectionId <= 0) return null;
  return `/channels/connections/${encodeURIComponent(item.provider)}/${connectionId}`;
}

async function connectChannel(provider) {
  const item = state.channels.find((candidate) => candidate.provider === provider);
  if (!META_CHANNELS.has(provider) || !item || !canManageChannels() || !isConnectionReady(item)) return;
  const generation = state.sessionGeneration;
  state.channelBusy.add(provider);
  renderChannels({ items: state.channels });
  setChannelFeedback(`Đang chuẩn bị trang đăng nhập chính thức của ${item.display_name || provider}…`);
  try {
    const result = await api(`/channels/connections/${encodeURIComponent(provider)}/connect-init`, {
      method: 'POST',
      body: '{}',
    });
    if (generation !== state.sessionGeneration) return;
    const authorizationUrl = approvedMetaAuthorizationUrl(provider, result.authorization_url);
    if (!authorizationUrl || !validOauthStateExpiry(result.state_expires_at)) {
      throw new Error('Máy chủ chưa trả về một phiên OAuth Meta hợp lệ.');
    }
    window.location.assign(authorizationUrl);
  } catch (error) {
    if (generation !== state.sessionGeneration) return;
    state.channelBusy.delete(provider);
    renderChannels({ items: state.channels });
    setChannelFeedback(error.message || 'Không thể bắt đầu kết nối Meta.', true);
  }
}

async function disconnectChannel(item, account) {
  if (!canManageChannels() || state.channelBusy.has(item.provider)) return;
  const path = safeDisconnectApiPath(item, account);
  if (!path) {
    setChannelFeedback('Không xác định được kết nối cần ngắt.', true);
    return;
  }
  const accountName = account.external_account?.name || account.external_account?.id || item.display_name;
  if (!window.confirm(`Ngắt kết nối “${accountName}” khỏi Sonder? Sonder sẽ ngừng đồng bộ kênh này.`)) return;

  const generation = state.sessionGeneration;
  state.channelBusy.add(item.provider);
  renderChannels({ items: state.channels });
  setChannelFeedback(`Đang ngắt kết nối ${accountName}…`);
  try {
    await api(path, { method: 'DELETE', body: '{}' });
    if (generation !== state.sessionGeneration) return;
    state.channelBusy.delete(item.provider);
    setChannelFeedback(`Đã ngắt kết nối ${accountName}.`);
    await loadChannels();
  } catch (error) {
    if (generation !== state.sessionGeneration) return;
    setChannelFeedback(error.message || 'Không thể ngắt kết nối.', true);
  } finally {
    if (generation === state.sessionGeneration && state.channelBusy.has(item.provider)) {
      state.channelBusy.delete(item.provider);
      renderChannels({ items: state.channels });
    }
  }
}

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
    const accounts = Array.isArray(item.accounts) ? item.accounts : [];
    const verifiedAccounts = accounts.filter(hasOfficialConnectionProof);
    const allAccountsProven = accounts.length > 0 && verifiedAccounts.length === accounts.length;
    const displayStatus = item.status === 'connected' && allAccountsProven
      ? 'connected'
      : item.status === 'connected'
        ? 'action_required'
        : item.status;
    const card = document.createElement('article');
    card.className = `channel-card channel-${displayStatus}`;

    const heading = document.createElement('div');
    heading.className = 'channel-card-heading';
    const name = document.createElement('strong');
    name.textContent = item.display_name || item.provider;
    const badge = document.createElement('span');
    badge.className = `mini-status ${displayStatus}`;
    badge.textContent = CHANNEL_STATUS_LABELS[displayStatus] || 'Chưa sẵn sàng';
    heading.append(name, badge);

    const description = document.createElement('p');
    description.className = 'muted';
    description.textContent = CHANNEL_DESCRIPTIONS[item.provider] || 'Kênh doanh nghiệp chính thức';

    const detail = document.createElement('small');
    detail.textContent = verifiedAccounts.length
      ? `${verifiedAccounts.length} tài khoản đã hoàn tất callback OAuth và có credential mã hóa`
      : accounts.length
        ? `${accounts.length} bản ghi cần hoàn tất hoặc xác thực lại OAuth chính thức`
        : channelActionHint(item);

    card.append(heading, description, detail);

    if (accounts.length) {
      const accountList = document.createElement('div');
      accountList.setAttribute('aria-label', `Tài khoản ${item.display_name || item.provider}`);
      for (const account of accounts) {
        const accountLine = document.createElement('small');
        const accountName = account.external_account?.name || account.external_account?.id || 'Tài khoản chưa xác định';
        const status = hasOfficialConnectionProof(account)
          ? 'Đã kết nối'
          : ['pending', 'disabled', 'revoked'].includes(account.status)
            ? CHANNEL_STATUS_LABELS[account.status]
            : 'Cần xác thực lại';
        accountLine.textContent = `${accountName} · ${status}`;
        accountList.append(accountLine);
      }
      card.append(accountList);
    }

    if (META_CHANNELS.has(item.provider)) {
      const actions = document.createElement('div');
      actions.className = 'topbar-actions';
      actions.style.marginTop = '12px';

      const connect = document.createElement('button');
      connect.type = 'button';
      connect.className = 'primary-button';
      connect.textContent = verifiedAccounts.length
        ? 'Kết nối thêm'
        : accounts.length ? 'Xác thực lại' : 'Kết nối';
      connect.disabled = !canManageChannels() || !isConnectionReady(item) || state.channelBusy.has(item.provider);
      connect.setAttribute('aria-busy', state.channelBusy.has(item.provider) ? 'true' : 'false');
      connect.setAttribute('aria-label', `${connect.textContent} ${item.display_name || item.provider} bằng OAuth chính thức`);
      connect.addEventListener('click', () => connectChannel(item.provider));
      actions.append(connect);

      for (const account of accounts) {
        if (!safeDisconnectApiPath(item, account)) continue;
        const disconnect = document.createElement('button');
        disconnect.type = 'button';
        disconnect.className = 'secondary-button';
        const accountName = account.external_account?.name || account.external_account?.id || item.display_name;
        disconnect.textContent = accounts.length > 1 ? `Ngắt ${accountName}` : 'Ngắt';
        disconnect.disabled = !canManageChannels() || state.channelBusy.has(item.provider);
        disconnect.setAttribute('aria-label', `Ngắt kết nối ${accountName}`);
        disconnect.addEventListener('click', () => disconnectChannel(item, account));
        actions.append(disconnect);
      }
      card.append(actions);
    }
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
  const generation = state.sessionGeneration;
  grid.setAttribute('aria-busy', 'true');
  grid.replaceChildren(Object.assign(document.createElement('p'), {
    className: 'muted',
    textContent: 'Đang đọc trạng thái xác thực mới nhất từ máy chủ…',
  }));
  try {
    const result = await api('/channels/connections');
    if (generation !== state.sessionGeneration) return;
    renderChannels(result);
    const oauthOutcome = showOauthReturnFeedback();
    if (oauthOutcome === 'selection') await loadMetaAssetSelection();
  } catch (error) {
    if (generation !== state.sessionGeneration) return;
    state.channels = [];
    grid.replaceChildren();
    const notice = document.createElement('p');
    notice.className = 'error-text';
    notice.textContent = `Không đọc được trạng thái kênh: ${error.message}`;
    grid.append(notice);
  } finally {
    if (generation === state.sessionGeneration) grid.setAttribute('aria-busy', 'false');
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
    const property = document.getElementById('login-property');
    const selectingProperty = mode === 'hotel'
      && !document.getElementById('login-property-fields').classList.contains('hidden');
    if (selectingProperty && !property.value) {
      error.className = 'error-text';
      error.textContent = 'Vui lòng chọn một chi nhánh để tiếp tục.';
      show(error, true);
      property.focus();
      return;
    }
    const body = mode === 'admin'
      ? { password: document.getElementById('login-password').value }
      : property && property.value
        ? { hotel_id: Number(property.value) }
        : {
            email: document.getElementById('login-email').value.trim(),
            password: document.getElementById('login-hotel-password').value,
          };
    await api('/auth/login', { method: 'POST', body: JSON.stringify(body) });
    await checkAuth();
  } catch (loginError) {
    if (['HOTEL_SELECTION_REQUIRED', 'PROPERTY_SELECTION_REQUIRED'].includes(loginError.code)
        && Array.isArray(loginError.properties)) {
      if (!showPropertySelection(loginError.properties)) {
        resetPropertySelection();
        error.textContent = 'Không tìm thấy chi nhánh hợp lệ. Vui lòng liên hệ quản trị Sonder.';
        show(error, true);
        return;
      }
      error.textContent = 'Tài khoản hợp lệ. Vui lòng chọn một chi nhánh để tiếp tục.';
      error.className = 'selection-text';
      return;
    }
    if (property && property.value && [
      'HOTEL_SELECTION_INVALID',
      'HOTEL_SELECTION_EXPIRED',
      'PROPERTY_NOT_ELIGIBLE',
      'HOTEL_SELECTION_FAILED',
    ].includes(loginError.code)) {
      resetPropertySelection();
      error.className = 'error-text';
      error.textContent = 'Phiên chọn chi nhánh không còn hiệu lực. Vui lòng xác thực lại tài khoản.';
      show(error, true);
      return;
    }
    error.className = 'error-text';
    error.textContent = loginError.message;
    show(error, true);
  } finally {
    const propertyFields = document.getElementById('login-property-fields');
    const property = document.getElementById('login-property');
    const awaitingProperty = mode === 'hotel' && !propertyFields.classList.contains('hidden');
    submit.disabled = awaitingProperty && !property.value;
  }
});

document.getElementById('login-email').addEventListener('input', resetPropertySelection);
document.getElementById('login-property').addEventListener('change', (event) => {
  document.getElementById('login-submit').disabled = !event.currentTarget.value;
});
document.getElementById('login-change-account').addEventListener('click', () => {
  resetPropertySelection();
  const error = document.getElementById('login-error');
  error.className = 'error-text hidden';
  const email = document.getElementById('login-email');
  email.value = '';
  email.focus();
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  try { await api('/auth/logout', { method: 'POST', body: '{}' }); } catch {}
  state.user = null;
  resetPropertySelection();
  resetDashboardData();
  showLogin();
});
document.getElementById('refresh-btn').addEventListener('click', refreshAll);
document.getElementById('retry-btn').addEventListener('click', retryDelivery);
document.querySelectorAll('[data-tab]').forEach((button) => {
  button.addEventListener('click', () => switchTab(button.dataset.tab));
});

setLoginMode('hotel');
consumeOauthReturn();
checkAuth();
