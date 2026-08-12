// ====== State ======
let state = {
  pages: [],
  composeMediaId: null,
};

// ====== API helper ======
async function api(path, opts = {}) {
  const resp = await fetch('/api' + path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Lỗi không xác định' }));
    throw new Error(err.error || 'Lỗi');
  }
  return resp.json();
}

// ====== Auth ======
let currentUser = { hotelId: 1, role: 'superadmin', email: '', admin: false };

async function checkAuth() {
  const r = await api('/auth/me');
  if (r.authenticated) {
    currentUser = { hotelId: r.hotelId || 1, role: r.role || 'superadmin', email: r.email || '', admin: r.admin || false };
    showApp();
  } else {
    showLogin();
  }
}

function showLogin() {
  document.getElementById('login-view').classList.remove('hidden');
  document.getElementById('app-view').classList.add('hidden');
}

function showApp() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-view').classList.remove('hidden');
  const isAdmin = currentUser.role === 'superadmin';
  if (isAdmin) loadPages().catch(() => {});
  switchTab('occupancy');

  // Show/hide admin-only elements
  document.querySelectorAll('.admin-only, .nav-admin').forEach(el => {
    el.classList.toggle('hidden', !isAdmin);
  });

  // Topbar user + plan
  const ub = document.getElementById('topbar-user');
  if (ub) ub.textContent = (isAdmin ? '👑 Admin' : '🏨 ') + (currentUser.email || '');
  if (isAdmin) {
    api('/settings/profile').then(p => {
      const pb = document.getElementById('topbar-plan');
      if (pb && p?.plan) { pb.textContent = String(p.plan).toUpperCase(); pb.classList.remove('hidden'); }
    }).catch(()=>{});
  }
}

// Login tab switcher
window.switchLoginTab = function(mode) {
  document.getElementById('login-mode').value = mode;
  document.getElementById('login-admin-fields').classList.toggle('hidden', mode !== 'admin');
  document.getElementById('login-hotel-fields').classList.toggle('hidden', mode !== 'hotel');
  document.getElementById('login-tab-admin').classList.toggle('border-blue-600', mode === 'admin');
  document.getElementById('login-tab-admin').classList.toggle('text-blue-600', mode === 'admin');
  document.getElementById('login-tab-admin').classList.toggle('text-slate-400', mode !== 'admin');
  document.getElementById('login-tab-hotel').classList.toggle('border-blue-600', mode === 'hotel');
  document.getElementById('login-tab-hotel').classList.toggle('text-blue-600', mode === 'hotel');
  document.getElementById('login-tab-hotel').classList.toggle('text-slate-400', mode !== 'hotel');
};

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mode = document.getElementById('login-mode').value;
  const errEl = document.getElementById('login-error');
  errEl.classList.add('hidden');

  try {
    let body;
    if (mode === 'admin') {
      body = { password: document.getElementById('login-password').value };
    } else {
      body = {
        email: document.getElementById('login-email').value,
        password: document.getElementById('login-hotel-password').value,
      };
    }
    const r = await api('/auth/login', { method: 'POST', body: JSON.stringify(body) });
    if (r.ok) {
      await checkAuth();
    }
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  await api('/auth/logout', { method: 'POST' });
  showLogin();
});

// ====== Tabs ======
function switchTab(tab) {
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.querySelectorAll('.panel').forEach((p) => {
    p.classList.toggle('hidden', p.dataset.panel !== tab);
  });
  if (tab === 'occupancy') loadOccupancyStatus();
  if (tab === 'dashboard') { loadDashboard(); loadStatusBanner && loadStatusBanner(); }
  if (tab === 'posts') loadPosts();
  if (tab === 'media') loadMedia();
  if (tab === 'settings') { loadSettings(); loadAllProviderKeys(); loadAiTier(); loadSysConfig(); }
  if (tab === 'campaigns') loadCampaigns();
  if (tab === 'autoreply') loadAutoReply();
  if (tab === 'templates') loadAgenticTemplates();
  // Video Studio tabs (mảng 3 của VP MKT)
  if (tab === 'vs-dashboard') vsLoadDashboard();
  if (tab === 'vs-create') vsInitCreate();
  if (tab === 'vs-ideas') vsLoadIdeas();
  if (tab === 'vs-projects') vsLoadProjects();
  if (tab === 'vs-tips') vsTipsLoadAll();
  if (tab === 'vs-weekend') vsWeekendLoadAll();
  if (tab === 'vs-anthology') vsAnthLoadAll();
  if (tab === 'vs-cinema') vsCinLoadAll();
  if (tab === 'vs-brand') vsLoadBrandKit();
  if (tab === 'vs-settings') vsLoadSettings();
  if (tab === 'wiki') loadWiki();
  if (tab === 'analytics') loadAnalytics();
  if (tab === 'autopilot') loadAutopilotStatus();
  if (tab === 'room-images') loadRoomImages();
  if (tab === 'monitoring') { loadMonitoring(7); loadLearningStats(); }
  if (tab === 'appointments') loadAppointments();
  if (tab === 'agent-audit') { loadAgentAudit(); loadAgentToggle(); }
  if (tab === 'bot-control') loadBotStatus();
  if (tab === 'funnel') loadFunnel();
  if (tab === 'funnel-admin') loadFunnelAnalytics();    // v24: split from 'funnel'
  if (tab === 'auto-post') loadAutoPost();               // v25 product daily
  if (tab === 'intents') loadIntents();
  if (tab === 'revenue') loadRevenue();
  if (tab === 'knowledge-sync') loadKnowledgeSync();
  if (tab === 'training') loadTraining();
  if (tab === 'news') loadNews();
  if (tab === 'series-story') loadStoriesUI();
  if (tab === 'playground') loadPlayground();
  if (tab === 'hotels') loadHotelsEditor();
  if (tab === 'conversations') loadConversations();
  if (tab === 'botmonitor') loadBotMonitor();
  if (tab === 'contentintel') loadContentIntel();
  if (tab === 'channels') loadChannels();
  if (tab === 'otadb') loadOtaConfig();
  if (tab === 'otapipeline') loadOtaPipeline();
  // v26 menu audit: 3 tabs được wire handler (trước đó broken — panel hiển thị nhưng không load data)
  if (tab === 'feedback') loadFeedbackList();
  if (tab === 'guests') loadGuests();
  if (tab === 'referral') loadReferral();
  // Note: 'compose' tab không cần loader (chỉ form input, không fetch data)

  // v24: Auto-expand the group containing active tab (for collapsed groups)
  const activeBtn = document.querySelector(`.nav-btn[data-tab="${tab}"]`);
  if (activeBtn) {
    const group = activeBtn.closest('.nav-group');
    if (group && group.classList.contains('collapsed')) {
      toggleNavGroup(group, false);
    }
  }
}
document.querySelectorAll('.nav-btn').forEach((b) => {
  b.addEventListener('click', () => switchTab(b.dataset.tab));
});

// ====== Occupancy Desk / Revenue Inbox (Phase 0) ======
// This surface intentionally renders aggregate tenant-scoped outbox counts only.
function setOccupancyCount(status, value) {
  const el = document.getElementById(`occupancy-count-${status}`);
  if (!el) return;
  const parsed = Number(value);
  el.textContent = Number.isFinite(parsed) && parsed >= 0 ? String(Math.trunc(parsed)) : '0';
}

function setOccupancyBridgeState(state, detail) {
  const label = document.getElementById('occupancy-bridge-label');
  const dot = document.getElementById('occupancy-bridge-dot');
  const detailEl = document.getElementById('occupancy-bridge-detail');
  const topbar = document.getElementById('topbar-bridge');
  const states = {
    ready: {
      label: 'Sẵn sàng',
      topbar: 'Kết nối PMS sẵn sàng',
      pill: 'pill-ok',
      dot: 'bg-emerald-500',
      topbarClass: 'is-ok',
    },
    unavailable: {
      label: 'Chưa cấu hình',
      topbar: 'Bridge PMS chưa cấu hình',
      pill: 'pill-warn',
      dot: 'bg-amber-500',
      topbarClass: 'is-warn',
    },
    error: {
      label: 'Không tải được',
      topbar: 'Không đọc được trạng thái PMS',
      pill: 'pill-err',
      dot: 'bg-rose-500',
      topbarClass: 'is-error',
    },
  };
  const view = states[state] || states.error;
  if (label) {
    label.textContent = view.label;
    label.classList.remove('pill-ok', 'pill-warn', 'pill-err', 'pill-info');
    label.classList.add(view.pill);
  }
  if (dot) {
    dot.classList.remove('bg-slate-300', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500');
    dot.classList.add(view.dot);
  }
  if (detailEl) detailEl.textContent = detail;
  if (topbar) {
    topbar.textContent = view.topbar;
    topbar.classList.remove('is-ok', 'is-warn', 'is-error');
    topbar.classList.add(view.topbarClass);
  }
}

async function loadOccupancyStatus() {
  const refresh = document.getElementById('occupancy-refresh');
  if (refresh) refresh.disabled = true;
  try {
    const status = await api('/occupancy/outbox/status');
    const counts = status?.counts || {};
    ['queued', 'processing', 'sent', 'failed'].forEach(key => setOccupancyCount(key, counts[key]));
    setOccupancyBridgeState(
      status?.configured ? 'ready' : 'unavailable',
      status?.configured
        ? 'Sự kiện của cơ sở hiện tại được ký và chuyển qua outbox tenant-safe.'
        : 'Cần quản trị viên cấu hình kết nối PMS trước khi tiếp nhận lead.',
    );
    const updatedAt = document.getElementById('occupancy-updated-at');
    if (updatedAt) updatedAt.textContent = new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).format(new Date());
  } catch (error) {
    ['queued', 'processing', 'sent', 'failed'].forEach(key => {
      const el = document.getElementById(`occupancy-count-${key}`);
      if (el) el.textContent = '—';
    });
    setOccupancyBridgeState('error', error?.message || 'Không thể tải trạng thái bridge.');
  } finally {
    if (refresh) refresh.disabled = false;
  }
}

document.getElementById('occupancy-refresh')?.addEventListener('click', loadOccupancyStatus);

// ══════════════════════════════════════════════════
// v24 Sidebar IA — collapsible groups + localStorage persist
// ══════════════════════════════════════════════════
const NAV_STATE_KEY = 'vp-nav-collapsed-groups';

function getCollapsedGroups() {
  try { return JSON.parse(localStorage.getItem(NAV_STATE_KEY) || '[]'); }
  catch { return []; }
}
function setCollapsedGroups(arr) {
  try { localStorage.setItem(NAV_STATE_KEY, JSON.stringify(arr)); } catch {}
}
function toggleNavGroup(group, forceCollapse) {
  const id = group.dataset.group;
  const collapsed = typeof forceCollapse === 'boolean'
    ? forceCollapse
    : !group.classList.contains('collapsed');
  group.classList.toggle('collapsed', collapsed);
  const arr = getCollapsedGroups().filter(x => x !== id);
  if (collapsed) arr.push(id);
  setCollapsedGroups(arr);
}
function initNavGroups() {
  const collapsed = new Set(getCollapsedGroups());
  document.querySelectorAll('.nav-group').forEach(group => {
    const id = group.dataset.group;
    if (collapsed.has(id)) group.classList.add('collapsed');
    const header = group.querySelector('.nav-group-header');
    if (header) {
      header.addEventListener('click', () => toggleNavGroup(group));
    }
  });

  // v24: propagate badge state to group header — show dot if any child has active badge
  const updateGroupBadges = () => {
    document.querySelectorAll('.nav-group').forEach(group => {
      const anyBadge = Array.from(group.querySelectorAll('.nav-btn [class*="badge"]'))
        .some(b => !b.classList.contains('hidden'));
      group.classList.toggle('has-badge', anyBadge);
    });
  };
  updateGroupBadges();
  // Re-check every 30s (badges update from pollBadges)
  setInterval(updateGroupBadges, 30_000);
}
// Initialize after DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initNavGroups);
} else {
  initNavGroups();
}

// ====== v25 Auto Post Daily ======
async function loadAutoPost() {
  try {
    const [plan, cand, hist] = await Promise.all([
      api('/auto-post/plan?days=7'),
      api('/auto-post/candidates'),
      api('/auto-post/history?limit=30'),
    ]);

    // Plan
    const planHtml = (plan.items && plan.items.length) ? `
      <table class="w-full text-sm border-collapse">
        <thead><tr class="border-b text-xs text-slate-500">
          <th class="text-left py-2">Ngày</th><th class="text-left">Hotel</th>
          <th class="text-left">Angle</th><th class="text-left">Status</th>
          <th class="text-left">Caption preview</th>
        </tr></thead><tbody>
        ${plan.items.map(p => `<tr class="border-b">
          <td class="py-2 font-mono text-xs">${p.scheduled_date}</td>
          <td>${p.hotel_id}</td>
          <td><span class="px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 text-xs">${p.angle}</span></td>
          <td><span class="px-2 py-0.5 rounded ${p.status === 'published' ? 'bg-emerald-100 text-emerald-700' : p.status === 'skipped' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700'} text-xs">${p.status}</span></td>
          <td class="text-xs text-slate-600">${(p.caption_draft || '').slice(0, 100)}...</td>
        </tr>`).join('')}
      </tbody></table>
    ` : '<p class="text-slate-400">Chưa có plan. Click "Generate Today" để tạo.</p>';
    document.getElementById('auto-post-plan').innerHTML = planHtml;

    // Candidates
    const eligHtml = (cand.eligible || []).slice(0, 10).map(c => `
      <div class="flex justify-between py-1 border-b border-slate-100 text-xs">
        <span><strong>#${c.hotel_id}</strong> ${c.name}</span>
        <span class="font-mono">
          score=<strong class="text-emerald-600">${c.score}</strong>
          ⭐${c.rating?.toFixed(1) || '?'} 📸${c.image_count}
          ${c.last_posted_days_ago === Infinity ? '(chưa post)' : `(${Math.floor(c.last_posted_days_ago)}d ago)`}
        </span>
      </div>`).join('');
    const rejHtml = (cand.rejected || []).map(c => `
      <div class="text-xs text-red-500 py-1">✗ #${c.hotel_id} ${c.name}: ${c.reject_reason}</div>
    `).join('');
    document.getElementById('auto-post-candidates').innerHTML = `
      <div class="mb-3"><strong>Eligible (${(cand.eligible || []).length})</strong>${eligHtml}</div>
      <div><strong class="text-red-500">Rejected (${(cand.rejected || []).length})</strong>${rejHtml}</div>
    `;

    // History
    const histHtml = (hist.items && hist.items.length) ? `
      <table class="w-full text-sm border-collapse">
        <thead><tr class="border-b text-xs text-slate-500">
          <th class="text-left py-2">Ngày</th><th class="text-left">Hotel</th>
          <th class="text-left">Angle</th><th class="text-left">FB Post</th><th class="text-left">Status</th>
        </tr></thead><tbody>
        ${hist.items.map(h => `<tr class="border-b">
          <td class="py-2 font-mono text-xs">${h.scheduled_date}</td>
          <td class="text-xs">${h.hotel_name || h.hotel_id}</td>
          <td><span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-xs">${h.angle_used}</span></td>
          <td class="text-xs font-mono">${h.fb_post_id ? '<a target="_blank" class="text-blue-600" href="https://facebook.com/' + h.fb_post_id + '">' + h.fb_post_id.slice(-10) + '</a>' : '-'}</td>
          <td><span class="px-1.5 py-0.5 rounded ${h.status === 'published' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100'} text-xs">${h.status}</span></td>
        </tr>`).join('')}
      </tbody></table>
    ` : '<p class="text-slate-400">Chưa có history.</p>';
    document.getElementById('auto-post-history').innerHTML = histHtml;

    // v26 Phase B: Load engagement stats
    loadEngagementStats();
  } catch (e) {
    console.error('loadAutoPost:', e);
  }
}

window.autoPostGenerate = async () => {
  if (!confirm('Generate plan cho hôm nay? Sẽ pick hotel + image + AI caption.')) return;
  const r = await api('/auto-post/generate', { method: 'POST' });
  alert(r.ok ? `✅ Generated plan #${r.plan_id}\nHotel: ${r.hotel?.name}\nAngle: ${r.angle}` : `❌ ${r.reason}`);
  loadAutoPost();
};

window.autoPostPublish = async () => {
  if (!confirm('PUBLISH plan hôm nay lên FB + IG + Zalo NGAY?')) return;
  const r = await api('/auto-post/publish', { method: 'POST' });
  alert(r.ok ? `✅ Published post #${r.post_id}\nFB: ${r.fb_post_id}` : `❌ ${r.reason}`);
  loadAutoPost();
};

window.autoPostVectorize = async () => {
  if (!confirm('Compute vector embeddings cho tất cả hotels? Mất ~30s (Gemini API).')) return;
  const r = await api('/auto-post/vectorize', { method: 'POST' });
  alert(`Total=${r.total} computed=${r.computed} cached=${r.cached} failed=${r.failed}`);
};

window.autoPostRefreshEngagement = async () => {
  const r = await api('/auto-post/engagement/refresh', { method: 'POST' });
  alert(`Scanned ${r.scanned}, updated ${r.updated}. High: ${r.high_perform.length}, Low: ${r.low_perform.length}`);
  loadEngagementStats();
};

async function loadEngagementStats() {
  try {
    const s = await api('/auto-post/engagement/stats?days=30');
    const byHotel = (s.by_hotel || []).map(h => `
      <tr class="border-b text-xs"><td class="py-1">#${h.hotel_id}</td>
        <td class="text-right">${h.posts}</td>
        <td class="text-right font-mono ${h.avg_score >= 30 ? 'text-emerald-600' : h.avg_score >= 10 ? 'text-amber-600' : 'text-red-500'}">${h.avg_score}</td>
        <td><span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-xs">${h.best_angle}</span></td>
      </tr>`).join('');
    const byAngle = (s.by_angle || []).map(a => `
      <tr class="border-b text-xs"><td class="py-1"><span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-xs">${a.angle}</span></td>
        <td class="text-right">${a.posts}</td>
        <td class="text-right font-mono ${a.avg_score >= 30 ? 'text-emerald-600' : a.avg_score >= 10 ? 'text-amber-600' : 'text-red-500'}">${a.avg_score}</td>
        <td class="text-right">${a.avg_reactions}</td>
        <td class="text-right">${a.avg_comments}</td>
      </tr>`).join('');
    const topPosts = (s.top_posts || []).map((p, i) => `
      <div class="flex justify-between border-b py-1 text-xs">
        <span>${i+1}. Post #${p.post_id} (hotel ${p.hotel_id}, ${p.angle})</span>
        <span class="font-mono text-emerald-600">${p.score}</span>
      </div>`).join('');

    document.getElementById('auto-post-engagement').innerHTML = `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div><strong class="text-xs">By Hotel</strong>
          <table class="w-full mt-2"><thead><tr class="border-b text-xs text-slate-500">
            <th class="text-left">Hotel</th><th class="text-right">Posts</th><th class="text-right">Avg score</th><th>Best angle</th>
          </tr></thead><tbody>${byHotel || '<tr><td colspan="4" class="text-slate-400 py-2">Chưa có data</td></tr>'}</tbody></table>
        </div>
        <div><strong class="text-xs">By Angle (A/B)</strong>
          <table class="w-full mt-2"><thead><tr class="border-b text-xs text-slate-500">
            <th class="text-left">Angle</th><th class="text-right">Posts</th><th class="text-right">Score</th>
            <th class="text-right">👍</th><th class="text-right">💬</th>
          </tr></thead><tbody>${byAngle || '<tr><td colspan="5" class="text-slate-400 py-2">Chưa có data</td></tr>'}</tbody></table>
        </div>
      </div>
      <div class="mt-4"><strong class="text-xs">🏆 Top 10 posts</strong><div class="mt-2">${topPosts || '<p class="text-slate-400">Chưa có</p>'}</div></div>
    `;
  } catch (e) { console.warn('loadEngagementStats:', e); }
}

window.autoPostSemSearch = async () => {
  const q = document.getElementById('auto-post-semq').value.trim();
  if (!q) return;
  const r = await api('/auto-post/semantic-search?q=' + encodeURIComponent(q));
  const html = (r.results || []).map((x, i) => `
    <div class="border-b py-2">
      <strong>${i + 1}. ${x.name}</strong> (hotel #${x.hotel_id})
      <span class="ml-2 text-xs text-slate-500">similarity: <span class="font-mono text-emerald-600">${(x.similarity * 100).toFixed(1)}%</span></span>
    </div>
  `).join('');
  document.getElementById('auto-post-semresults').innerHTML = html || '<p class="text-slate-400">Không tìm thấy hotel nào match.</p>';
};

// ====== Pages (select dropdown) ======
async function loadPages() {
  state.pages = await api('/settings/pages');
  const sel = document.getElementById('compose-page');
  sel.innerHTML = '';
  if (state.pages.length === 0) {
    sel.innerHTML = '<option>Chưa có Fanpage - vào Cấu hình để thêm</option>';
  } else {
    state.pages.forEach((p) => {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = `${p.name} (${p.fb_page_id})`;
      sel.appendChild(o);
    });
  }
}

// ====== Compose ======
const statusEl = () => document.getElementById('compose-status');
function setStatus(msg, type = 'info') {
  const colors = { info: 'text-blue-600', ok: 'text-green-600', err: 'text-red-600' };
  statusEl().className = `mt-4 text-sm ${colors[type] || ''}`;
  statusEl().textContent = msg;
}

document.getElementById('btn-gen-caption').addEventListener('click', async () => {
  const topic = document.getElementById('compose-topic').value.trim();
  if (!topic) return setStatus('Nhập chủ đề trước đã', 'err');
  setStatus('⏳ Claude đang viết caption...');
  try {
    const r = await api('/ai/caption', { method: 'POST', body: JSON.stringify({ topic }) });
    document.getElementById('compose-caption').value = r.caption;
    setStatus('✅ Đã tạo caption', 'ok');
  } catch (e) {
    setStatus('❌ ' + e.message, 'err');
  }
});

function setMediaPreview(mediaId, mime, filename) {
  state.composeMediaId = mediaId;
  const box = document.getElementById('compose-media-preview');
  if (!mediaId) { box.innerHTML = ''; return; }
  const url = `/api/media/file/${filename}`;
  if (mime.startsWith('video/')) {
    box.innerHTML = `<video src="${url}" controls class="max-h-64 rounded-lg border"></video>
      <button onclick="clearMedia()" class="block mt-1 text-xs text-red-600">✕ Xóa media</button>`;
  } else {
    box.innerHTML = `<img src="${url}" class="max-h-64 rounded-lg border" />
      <button onclick="clearMedia()" class="block mt-1 text-xs text-red-600">✕ Xóa media</button>`;
  }
}
window.clearMedia = () => {
  state.composeMediaId = null;
  document.getElementById('compose-media-preview').innerHTML = '';
};

document.getElementById('btn-gen-image').addEventListener('click', async () => {
  const caption = document.getElementById('compose-caption').value.trim();
  if (!caption) return setStatus('Viết caption trước (hoặc bấm AI viết caption)', 'err');
  setStatus('⏳ Đang tạo ảnh AI (Flux)... ~15s');
  try {
    const r = await api('/ai/image', { method: 'POST', body: JSON.stringify({ caption }) });
    // Lấy thông tin media vừa tạo
    const list = await api('/media');
    const m = list.find((x) => x.id === r.mediaId);
    if (m) setMediaPreview(m.id, m.mime_type, m.filename);
    setStatus('✅ Đã tạo ảnh', 'ok');
  } catch (e) {
    setStatus('❌ ' + e.message, 'err');
  }
});

// ═══ Video gen modal (3 tiers + image-to-video) ═══
let _vidSelectedImageId = null;

async function openVideoModal() {
  const caption = document.getElementById('compose-caption').value.trim();
  if (!caption) return setStatus('Viết caption trước đã', 'err');
  _vidSelectedImageId = null;
  document.getElementById('vid-image-sel').textContent = '—';
  document.getElementById('video-modal').classList.remove('hidden');

  // Load ảnh gần đây
  const grid = document.getElementById('vid-image-grid');
  grid.innerHTML = '<div class="col-span-4 text-xs text-slate-500 text-center py-4">Đang tải...</div>';
  try {
    const list = await api('/media');
    const imgs = list.filter(m => (m.mime_type || '').startsWith('image/')).slice(0, 40);
    if (imgs.length === 0) {
      grid.innerHTML = '<div class="col-span-4 text-xs text-slate-500 text-center py-4">Chưa có ảnh. Upload hoặc tạo ảnh AI trước.</div>';
      return;
    }
    grid.innerHTML = imgs.map(m =>
      `<img data-id="${m.id}" data-name="${m.filename}" src="/media/${m.filename}" class="vid-pick w-full h-20 object-cover rounded cursor-pointer border-2 border-transparent hover:border-indigo-400"/>`
    ).join('');
    grid.querySelectorAll('.vid-pick').forEach(el => {
      el.addEventListener('click', () => {
        grid.querySelectorAll('.vid-pick').forEach(x => x.classList.remove('border-indigo-500'));
        el.classList.add('border-indigo-500');
        _vidSelectedImageId = Number(el.dataset.id);
        document.getElementById('vid-image-sel').textContent = el.dataset.name;
      });
    });
  } catch (e) {
    grid.innerHTML = `<div class="col-span-4 text-xs text-red-600 text-center py-4">Lỗi: ${e.message}</div>`;
  }
}

function closeVideoModal() {
  document.getElementById('video-modal').classList.add('hidden');
}

document.getElementById('btn-gen-video').addEventListener('click', openVideoModal);
document.getElementById('video-modal-close').addEventListener('click', closeVideoModal);
document.getElementById('video-modal-cancel').addEventListener('click', closeVideoModal);

// Ẩn/hiện khung chọn ảnh theo mode
document.querySelectorAll('input[name="vid-mode"]').forEach(r => {
  r.addEventListener('change', () => {
    const isI2v = document.querySelector('input[name="vid-mode"]:checked').value === 'i2v';
    document.getElementById('vid-image-picker').style.display = isI2v ? '' : 'none';
  });
});

document.getElementById('video-modal-submit').addEventListener('click', async () => {
  const caption = document.getElementById('compose-caption').value.trim();
  const mode = document.querySelector('input[name="vid-mode"]:checked').value;
  const tier = document.querySelector('input[name="vid-tier"]:checked').value;
  const tierLabel = { standard: 'Kling Std $0.35', pro: 'Kling Pro $0.95', veo3: 'Veo 3 $2.50' }[tier];

  if (mode === 'i2v' && !_vidSelectedImageId) {
    return alert('Chọn 1 ảnh làm frame đầu (hoặc đổi sang mode Text-only)');
  }
  if (!confirm(`Tạo video bằng ${tierLabel}. Mất 2-4 phút. Tiếp tục?`)) return;

  closeVideoModal();
  setStatus(`⏳ Đang tạo video ${tierLabel}... 2-4 phút, đừng đóng tab`);
  try {
    const body = { caption, tier };
    if (mode === 'i2v') body.imageMediaId = _vidSelectedImageId;
    const r = await api('/ai/video', { method: 'POST', body: JSON.stringify(body) });
    const list = await api('/media');
    const m = list.find((x) => x.id === r.mediaId);
    if (m) setMediaPreview(m.id, m.mime_type, m.filename);
    setStatus('✅ Đã tạo video', 'ok');
  } catch (e) {
    setStatus('❌ ' + e.message, 'err');
  }
});

document.getElementById('compose-upload').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  setStatus('⏳ Đang upload...');
  const fd = new FormData();
  fd.append('file', file);
  try {
    const resp = await fetch('/api/media/upload', { method: 'POST', body: fd, credentials: 'include' });
    const r = await resp.json();
    if (!resp.ok) throw new Error(r.error);
    setMediaPreview(r.id, file.type, r.filename);
    setStatus('✅ Upload xong', 'ok');
  } catch (err) {
    setStatus('❌ ' + err.message, 'err');
  }
});

async function createPost(mode) {
  const page_id = parseInt(document.getElementById('compose-page').value, 10);
  const caption = document.getElementById('compose-caption').value.trim();
  const schedInput = document.getElementById('compose-schedule').value;

  if (!page_id) return setStatus('Chọn Fanpage', 'err');
  if (!caption) return setStatus('Thiếu caption', 'err');

  const body = {
    page_id,
    caption,
    media_id: state.composeMediaId,
  };

  if (mode === 'now') body.publish_now = true;
  else if (mode === 'schedule') {
    if (!schedInput) return setStatus('Chọn thời gian lên lịch', 'err');
    body.scheduled_at = new Date(schedInput).getTime();
  }

  setStatus('⏳ Đang xử lý...');
  try {
    const r = await api('/posts', { method: 'POST', body: JSON.stringify(body) });
    if (mode === 'now') {
      setStatus('⏳ Đang đăng lên Facebook...');
      await api(`/posts/${r.id}/publish-now`, { method: 'POST' });
      setStatus('✅ Đã đăng lên Facebook!', 'ok');
    } else if (mode === 'schedule') {
      setStatus('✅ Đã lên lịch - scheduler sẽ đăng đúng giờ', 'ok');
    } else {
      setStatus('✅ Đã lưu nháp', 'ok');
    }
    // Reset form
    state.composeMediaId = null;
    document.getElementById('compose-media-preview').innerHTML = '';
    document.getElementById('compose-caption').value = '';
    document.getElementById('compose-topic').value = '';
    document.getElementById('compose-schedule').value = '';
  } catch (e) {
    setStatus('❌ ' + e.message, 'err');
  }
}

document.getElementById('btn-publish-now').addEventListener('click', () => createPost('now'));
document.getElementById('btn-schedule').addEventListener('click', () => createPost('schedule'));
document.getElementById('btn-draft').addEventListener('click', () => createPost('draft'));

// ====== Posts list ======
async function loadPosts() {
  const items = await api('/posts');
  const el = document.getElementById('posts-list');
  if (items.length === 0) {
    el.innerHTML = '<p class="text-slate-500">Chưa có bài đăng nào</p>';
    return;
  }
  el.innerHTML = items.map((p) => {
    const statusColors = {
      draft: 'bg-slate-200 text-slate-700',
      scheduled: 'bg-blue-100 text-blue-700',
      publishing: 'bg-yellow-100 text-yellow-700',
      published: 'bg-green-100 text-green-700',
      failed: 'bg-red-100 text-red-700',
    };
    const statusLabel = {
      draft: 'Nháp', scheduled: 'Đã lên lịch', publishing: 'Đang đăng',
      published: 'Đã đăng', failed: 'Thất bại',
    };
    const sched = p.scheduled_at ? new Date(p.scheduled_at).toLocaleString('vi-VN') : '-';
    const pub = p.published_at ? new Date(p.published_at).toLocaleString('vi-VN') : '';
    return `
      <div class="bg-white rounded-xl shadow p-4">
        <div class="flex justify-between mb-2">
          <div>
            <span class="font-semibold">${p.page_name || 'N/A'}</span>
            <span class="ml-2 text-xs px-2 py-1 rounded ${statusColors[p.status] || ''}">${statusLabel[p.status] || p.status}</span>
          </div>
          <button onclick="delPost(${p.id})" class="text-red-500 text-sm">Xóa</button>
        </div>
        <p class="text-sm whitespace-pre-wrap">${p.caption.slice(0, 300)}${p.caption.length > 300 ? '...' : ''}</p>
        ${p.media_filename ? `<p class="text-xs text-slate-500 mt-1">📎 ${p.media_filename}</p>` : ''}
        <div class="text-xs text-slate-500 mt-2">
          Lên lịch: ${sched} ${pub ? `• Đã đăng: ${pub}` : ''}
          ${p.error_message ? `<div class="text-red-600 mt-1">Lỗi: ${p.error_message}</div>` : ''}
        </div>
      </div>
    `;
  }).join('');
}
window.delPost = async (id) => {
  if (!confirm('Xóa bài này?')) return;
  await api(`/posts/${id}`, { method: 'DELETE' });
  loadPosts();
};

// ====== Media library ======
async function loadMedia() {
  const items = await api('/media');
  const el = document.getElementById('media-grid');
  if (items.length === 0) {
    el.innerHTML = '<p class="text-slate-500 col-span-4">Thư viện trống</p>';
    return;
  }
  el.innerHTML = items.map((m) => {
    const url = `/api/media/file/${m.filename}`;
    const isVideo = m.mime_type.startsWith('video/');
    return `
      <div class="bg-white rounded-xl shadow p-2">
        ${isVideo
          ? `<video src="${url}" class="media-thumb" controls></video>`
          : `<img src="${url}" class="media-thumb" />`}
        <div class="text-xs p-2">
          <div class="truncate">${m.filename}</div>
          <div class="text-slate-500">${m.source} • ${(m.size/1024).toFixed(0)}KB</div>
          <button onclick="delMedia(${m.id})" class="text-red-500 mt-1">Xóa</button>
        </div>
      </div>
    `;
  }).join('');
}
window.delMedia = async (id) => {
  if (!confirm('Xóa media này?')) return;
  await api(`/media/${id}`, { method: 'DELETE' });
  loadMedia();
};

// ====== Settings ======
async function loadSettings() {
  const s = await api('/settings');
  const render = (elId, summary) => {
    const el = document.getElementById(elId);
    if (!el) return;
    const c = summary?.count || 0;
    el.textContent = c > 0
      ? `(${c} key: ${summary.masked.replace(/\n/g, ', ')})`
      : '(chưa có)';
    el.className = 'ml-2 text-xs font-normal ' + (c > 0 ? 'text-green-600' : 'text-slate-400');
  };
  render('anthropic-count', s.anthropic);
  render('google-count', s.google);
  render('groq-count', s.groq);
  render('fal-count', s.fal);

  ['key-anthropic', 'key-google', 'key-groq', 'key-fal'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  loadRouterStatus();
  loadTelegramStatus();
  loadPagesInSettings();
  loadBookingConfig();
  loadPendingBookings();
}

async function loadRouterStatus() {
  const el = document.getElementById('router-status');
  if (!el) return;
  try {
    const r = await api('/settings/router');
    const PROVIDER_COLOR = {
      anthropic: 'bg-purple-100 text-purple-700',
      google:    'bg-blue-100 text-blue-700',
      groq:      'bg-green-100 text-green-700',
    };
    const TASK_LABEL = {
      caption:       '✍️ Viết caption chính',
      image_prompt:  '🎨 Tạo prompt ảnh (EN)',
      classify:      '🏷️ Phân loại comment/intent',
      reply_simple:  '💬 Reply comment đơn giản',
      reply_complex: '💭 Reply inbox/khiếu nại phức tạp',
    };
    const rows = Object.entries(r.tasks).map(([task, info]) => {
      if (info.error) {
        return `<div class="flex justify-between border-b pb-1"><span>${TASK_LABEL[task] || task}</span><span class="text-red-500 text-xs">${info.error}</span></div>`;
      }
      const badge = PROVIDER_COLOR[info.provider] || 'bg-slate-100';
      const note = info.default ? '' : '<span class="text-orange-500 text-xs ml-1">(fallback)</span>';
      return `<div class="flex justify-between items-center border-b pb-1">
        <span>${TASK_LABEL[task] || task}</span>
        <span><span class="${badge} px-2 py-0.5 rounded text-xs font-mono">${info.provider} / ${info.model}</span>${note}</span>
      </div>`;
    }).join('');
    const prov = r.providers;
    const availRow = `<div class="text-xs text-slate-500 mt-3 pt-3 border-t">
      Providers:
      <span class="${prov.anthropic.configured ? 'text-green-600' : 'text-slate-400'}">Anthropic (${prov.anthropic.count})</span> •
      <span class="${prov.google.configured ? 'text-green-600' : 'text-slate-400'}">Google (${prov.google.count})</span> •
      <span class="${prov.groq.configured ? 'text-green-600' : 'text-slate-400'}">Groq (${prov.groq.count})</span>
    </div>`;
    el.innerHTML = rows + availRow;
  } catch (e) {
    el.innerHTML = `<div class="text-red-500 text-xs">${e.message}</div>`;
  }
}

async function loadPagesInSettings() {
  const pages = await api('/settings/pages');
  const el = document.getElementById('pages-list');
  if (pages.length === 0) {
    el.innerHTML = '<p class="text-sm text-slate-500">Chưa có Fanpage nào</p>';
    return;
  }
  el.innerHTML = pages.map((p) => `
    <div class="flex justify-between items-center border rounded-lg p-3">
      <div>
        <div class="font-semibold">${p.name}</div>
        <div class="text-xs text-slate-500">ID: ${p.fb_page_id}</div>
      </div>
      <button onclick="delPage(${p.id})" class="text-red-500 text-sm">Xóa</button>
    </div>
  `).join('');
}
window.delPage = async (id) => {
  if (!confirm('Xóa Fanpage này?')) return;
  await api(`/settings/pages/${id}`, { method: 'DELETE' });
  loadPagesInSettings();
  loadPages();
};

// ═══════════════════════════════════════════════════════════════
// AI Providers — redesigned settings UI
// Per-card handlers: Save / Test / Wipe / Toggle visibility
// Plus: AI tier selector (free/balanced/premium)
// ═══════════════════════════════════════════════════════════════

const PROVIDER_SETTING_KEY = {
  google: 'google_api_key',
  anthropic: 'anthropic_api_key',
  deepseek: 'deepseek_api_key',
  openai: 'openai_api_key',
};

function setProviderMsg(provider, text, kind) {
  const el = document.querySelector(`[data-msg="${provider}"]`);
  if (!el) return;
  el.textContent = text || '';
  el.className = 'provider-msg text-xs mt-2' + (kind ? ' ' + kind : '');
  if (text && kind === 'ok') setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 4000);
}

function updateBadge(provider, count) {
  const el = document.querySelector(`[data-badge="${provider}"]`);
  if (!el) return;
  if (count > 0) {
    el.textContent = `✓ ${count} key${count > 1 ? 's' : ''}`;
    el.className = 'provider-badge text-xs px-2 py-1 rounded ok';
  } else {
    el.textContent = '⚠ Chưa có';
    el.className = 'provider-badge text-xs px-2 py-1 rounded muted';
  }
}

async function loadAllProviderKeys() {
  try {
    const r = await api('/settings');
    for (const p of ['google','anthropic','deepseek','openai','groq','fal']) {
      const info = r[p];
      if (!info) continue;
      const ta = document.querySelector(`[data-key="${p}"]`);
      if (ta) ta.value = info.masked || '';
      updateBadge(p, info.count || 0);
    }
  } catch (e) { console.warn('loadAllProviderKeys:', e); }
}

// Save one provider's key (APPEND mode — preserves existing keys)
document.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('.btn-save-key');
  if (!btn) return;
  const provider = btn.dataset.provider;
  const ta = document.querySelector(`[data-key="${provider}"]`);
  const val = ta ? ta.value.trim() : '';
  if (!val) { setProviderMsg(provider, 'Chưa nhập key', 'err'); return; }

  try {
    const body = {};
    body[`${provider}_api_key`] = val;
    const r = await api('/settings/keys', { method: 'POST', body: JSON.stringify(body) });
    setProviderMsg(provider, `✅ Đã lưu · tổng ${r[`${provider}_count`] || '?'} key`, 'ok');
    // Clear input & reload masked view
    ta.value = '';
    await loadAllProviderKeys();
  } catch (e) {
    setProviderMsg(provider, '❌ ' + e.message, 'err');
  }
});

// Test key (live API call)
document.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('.btn-test-key');
  if (!btn) return;
  const provider = btn.dataset.provider;
  const ta = document.querySelector(`[data-key="${provider}"]`);
  const rawKey = ta ? ta.value.trim() : '';
  // If user typed a new key that isn't masked, test that one; else test stored
  const payload = { provider };
  if (rawKey && !rawKey.startsWith('***')) payload.key = rawKey;

  setProviderMsg(provider, '⏳ Đang test...', 'info');
  btn.disabled = true;
  try {
    const r = await api('/settings/test-key', { method: 'POST', body: JSON.stringify(payload) });
    if (r.ok) {
      const extra = r.info ? ` · ${r.info}` : (r.models ? ` · ${r.models.length} model` : '');
      setProviderMsg(provider, `✅ Key sống${extra}`, 'ok');
    } else {
      setProviderMsg(provider, '❌ ' + (r.error || 'Key không hợp lệ'), 'err');
    }
  } catch (e) {
    setProviderMsg(provider, '❌ ' + e.message, 'err');
  } finally {
    btn.disabled = false;
  }
});

// Wipe all keys of a provider
document.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('.btn-wipe-key');
  if (!btn) return;
  const provider = btn.dataset.provider;
  if (!confirm(`Xoá TẤT CẢ key của ${provider}?`)) return;
  try {
    await api(`/settings/keys/${provider}`, { method: 'DELETE' });
    setProviderMsg(provider, '🗑 Đã xoá', 'ok');
    const ta = document.querySelector(`[data-key="${provider}"]`);
    if (ta) ta.value = '';
    await loadAllProviderKeys();
  } catch (e) {
    setProviderMsg(provider, '❌ ' + e.message, 'err');
  }
});

// Toggle show/hide key
document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('.btn-toggle-vis');
  if (!btn) return;
  const ta = document.querySelector(`[data-key="${btn.dataset.key}"]`);
  if (!ta) return;
  ta.classList.toggle('visible');
  btn.textContent = ta.classList.contains('visible') ? '🙈 Ẩn' : '👁 Hiện';
});

// AI Tier selector
async function loadAiTier() {
  try {
    const r = await api('/settings/ai-tier');
    const tier = r.tier || 'balanced';
    document.querySelectorAll('#ai-tier-selector .tier-card').forEach(card => {
      const isSel = card.dataset.tier === tier;
      card.classList.toggle('selected', isSel);
      const radio = card.querySelector('input[type="radio"]');
      if (radio) radio.checked = isSel;
    });
  } catch (e) { console.warn('loadAiTier:', e); }
}
document.addEventListener('click', async (ev) => {
  const card = ev.target.closest('#ai-tier-selector .tier-card');
  if (!card) return;
  const tier = card.dataset.tier;
  try {
    await api('/settings/ai-tier', { method: 'POST', body: JSON.stringify({ tier }) });
    document.querySelectorAll('#ai-tier-selector .tier-card').forEach(c => c.classList.toggle('selected', c === card));
    const st = document.getElementById('ai-tier-status');
    st.textContent = `✅ Đã chuyển sang chế độ "${tier}"`;
    st.className = 'text-xs mt-2 text-green-600';
    setTimeout(() => { st.textContent = ''; }, 3000);
    // Refresh router status to reflect new tier
    setTimeout(() => { if (window.loadRouterStatus) window.loadRouterStatus(); }, 300);
  } catch (e) {
    const st = document.getElementById('ai-tier-status');
    st.textContent = '❌ ' + e.message;
    st.className = 'text-xs mt-2 text-red-600';
  }
});

// Load on settings tab open
window.addEventListener('DOMContentLoaded', () => {
  loadAiTier();
  loadAllProviderKeys();
});

// Load + save image provider
(async () => {
  try {
    const r = await api('/settings/image-provider');
    const sel = document.getElementById('image-provider');
    if (sel && r.provider) sel.value = r.provider;
  } catch {}
})();
document.getElementById('btn-save-image-provider')?.addEventListener('click', async () => {
  const provider = document.getElementById('image-provider').value;
  try {
    await api('/settings/image-provider', { method: 'POST', body: JSON.stringify({ provider }) });
    const el = document.getElementById('image-provider-status');
    el.textContent = '✅ Đã lưu';
    setTimeout(() => (el.textContent = ''), 3000);
  } catch (e) {
    alert(e.message);
  }
});

// ====== Autopilot ======
const DAY_NAMES = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const DAY_FULL = ['Chu Nhat', 'Thu Hai', 'Thu Ba', 'Thu Tu', 'Thu Nam', 'Thu Sau', 'Thu Bay'];
const SOURCE_ICONS = { gdrive: '📁', ai: '🤖', web: '🌐', unsplash: '📷' };
const HOOK_LABELS = { question: '❓ Cau hoi', fomo: '🔥 FOMO', story: '📖 Ke chuyen', stats: '📊 So lieu', tips: '💡 Meo', controversial: '⚡ Tranh cai' };

async function loadAutopilotStatus() {
  try {
    const r = await api('/autopilot/status');
    const badge = document.getElementById('autopilot-status-badge');
    badge.innerHTML = r.enabled
      ? '<span class="text-green-600">🟢 DANG CHAY</span>'
      : '<span class="text-slate-500">⚪ TAT</span>';
    const info = document.getElementById('autopilot-info');
    const p = r.currentPillar;
    info.innerHTML = `
      <div>📋 Hom nay: <b>${p.emoji} ${p.name}</b> — ${p.description}</div>
      <div>📝 Noi dung: <b>${p.content_type}</b> | Anh: <b>${SOURCE_ICONS[p.image_source] || '🤖'} ${p.image_source}</b> | Hook: <b>${HOOK_LABELS[p.hook_style] || p.hook_style}</b></div>
      <div>⏰ Gio dang: <b>${r.postTimes.join(', ')}</b> | Bai/ngay: <b>${r.postsPerDay}</b></div>
      ${r.gdriveFolder ? `<div>📁 GDrive: <b>${r.gdriveImageCount} anh</b> da sync</div>` : '<div class="text-amber-600">⚠️ Chua ket noi Google Drive — anh khach san se dung AI gen</div>'}
    `;

    // Render calendar
    renderCalendar(r.calendar || []);

    // Load GDrive settings
    const gd = await api('/autopilot/gdrive').catch(() => ({}));
    if (gd.folderId) document.getElementById('gdrive-folder-id').value = gd.folderId;
    const gdKeyEl = document.getElementById('gdrive-api-key');
    if (gd.apiKey && gdKeyEl) gdKeyEl.placeholder = `✅ Da co key (${gd.keySource || ''})`;
    const keyStatus = document.getElementById('gdrive-key-status');
    if (keyStatus) {
      if (gd.apiKey) {
        keyStatus.innerHTML = `✅ <b>API Key:</b> <span class="text-green-600">${gd.keySource || 'configured'}</span>`;
      } else {
        keyStatus.innerHTML = `⚠️ Nhap Google API Key (phai bat Drive API tren Cloud Console)`;
      }
    }
  } catch {}
}
loadAutopilotStatus();

function renderCalendar(calendar) {
  const grid = document.getElementById('calendar-grid');
  if (!grid) return;
  const today = new Date().getDay();
  grid.innerHTML = calendar.map((day, i) => {
    const isToday = day.day_of_week === today;
    const src = SOURCE_ICONS[day.image_source] || '🤖';
    return `
      <div class="p-3 rounded-lg border ${isToday ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-300' : 'border-slate-200 bg-slate-50'} cursor-pointer hover:shadow-md transition" onclick="editCalendarDay(${day.day_of_week})">
        <div class="font-bold ${isToday ? 'text-indigo-700' : 'text-slate-700'}">${DAY_NAMES[day.day_of_week]}</div>
        <div class="text-lg my-1">${day.pillar_emoji}</div>
        <div class="font-semibold text-[11px]">${day.pillar_name}</div>
        <div class="text-[10px] text-slate-500 mt-1">${src} ${day.image_source}</div>
        <div class="text-[10px] text-slate-400">${day.hook_style}</div>
      </div>`;
  }).join('');
}

window.editCalendarDay = function(dow) {
  const types = ['product','news_brand','tips','behind_scenes','lifestyle','community'];
  const sources = ['gdrive','ai','web','unsplash'];
  const hooks = ['question','fomo','story','stats','tips','controversial'];
  const html = `
    <div class="fixed inset-0 bg-black/40 flex items-center justify-center z-50" id="cal-modal">
      <div class="bg-white rounded-xl p-6 w-96 shadow-2xl">
        <h3 class="font-bold text-lg mb-4">📅 ${DAY_FULL[dow]}</h3>
        <label class="block text-xs font-semibold mb-1">Loai noi dung</label>
        <select id="cal-type" class="w-full border rounded px-3 py-2 text-sm mb-3">
          ${types.map(t => `<option value="${t}">${t}</option>`).join('')}
        </select>
        <label class="block text-xs font-semibold mb-1">Nguon anh</label>
        <select id="cal-source" class="w-full border rounded px-3 py-2 text-sm mb-3">
          ${sources.map(s => `<option value="${s}">${SOURCE_ICONS[s]||''} ${s}</option>`).join('')}
        </select>
        <label class="block text-xs font-semibold mb-1">Hook style</label>
        <select id="cal-hook" class="w-full border rounded px-3 py-2 text-sm mb-3">
          ${hooks.map(h => `<option value="${h}">${HOOK_LABELS[h]||h}</option>`).join('')}
        </select>
        <label class="block text-xs font-semibold mb-1">Ten pillar</label>
        <input id="cal-name" class="w-full border rounded px-3 py-2 text-sm mb-3" placeholder="VD: Product" />
        <label class="block text-xs font-semibold mb-1">Emoji</label>
        <input id="cal-emoji" class="w-full border rounded px-3 py-2 text-sm mb-3" placeholder="🏨" maxlength="4" />
        <label class="block text-xs font-semibold mb-1">Mo ta</label>
        <input id="cal-desc" class="w-full border rounded px-3 py-2 text-sm mb-4" placeholder="Gioi thieu phong..." />
        <div class="flex gap-2">
          <button onclick="saveCalendarDay(${dow})" class="flex-1 bg-indigo-600 text-white py-2 rounded-lg text-sm font-semibold">Luu</button>
          <button onclick="document.getElementById('cal-modal').remove()" class="flex-1 bg-slate-200 py-2 rounded-lg text-sm">Huy</button>
        </div>
      </div>
    </div>`;
  document.body.insertAdjacentHTML('beforeend', html);
};

window.saveCalendarDay = async function(dow) {
  try {
    await api('/autopilot/calendar', { method: 'POST', body: JSON.stringify({
      day_of_week: dow,
      content_type: document.getElementById('cal-type').value,
      image_source: document.getElementById('cal-source').value,
      hook_style: document.getElementById('cal-hook').value,
      pillar_name: document.getElementById('cal-name').value || 'Custom',
      pillar_emoji: document.getElementById('cal-emoji').value || '📝',
      pillar_desc: document.getElementById('cal-desc').value || '',
    })});
    document.getElementById('cal-modal')?.remove();
    loadAutopilotStatus();
  } catch (e) { alert('Loi: ' + e.message); }
};

document.getElementById('btn-autopilot-on')?.addEventListener('click', async () => {
  await api('/autopilot/enable', { method: 'POST' });
  loadAutopilotStatus();
});
document.getElementById('btn-autopilot-off')?.addEventListener('click', async () => {
  await api('/autopilot/disable', { method: 'POST' });
  loadAutopilotStatus();
});
document.getElementById('btn-autopilot-run')?.addEventListener('click', async () => {
  const pre = document.getElementById('autopilot-report');
  pre.classList.remove('hidden');
  pre.textContent = '⏳ Dang chay autopilot (nghien cuu → viet caption → tao anh)...';
  try {
    const pageId = state.pages?.[0]?.id;
    if (!pageId) { pre.textContent = '❌ Chua co Fanpage nao. Them Fanpage truoc.'; return; }
    const r = await api('/autopilot/run-now', { method: 'POST', body: JSON.stringify({ pageId }) });
    if (!r.ok) { pre.textContent = '❌ ' + (r.error || 'Khong tao duoc bai'); return; }
    pre.textContent = `✅ Da tao post #${r.postId}\n📝 Chu de: ${r.topic}\n🖼️ Anh: ${r.mediaId ? 'Co (ID ' + r.mediaId + ')' : 'Khong'} [${r.imageSource || 'ai'}]\n🎯 Hook: ${r.hookStyle || '?'} | Content: ${r.contentType || '?'}\n⏰ Len lich: ${new Date(r.scheduledAt).toLocaleString('vi-VN')}\n\n${r.caption}`;
  } catch (e) {
    pre.textContent = '❌ Loi: ' + e.message;
  }
});
document.getElementById('btn-autopilot-morning')?.addEventListener('click', async () => {
  const pre = document.getElementById('autopilot-report');
  pre.classList.remove('hidden');
  pre.textContent = '⏳ Dang nghien cuu chu de...';
  try {
    const r = await api('/autopilot/morning-report');
    pre.textContent = r.report;
  } catch (e) { pre.textContent = '❌ ' + e.message; }
});
document.getElementById('btn-autopilot-evening')?.addEventListener('click', async () => {
  const pre = document.getElementById('autopilot-report');
  pre.classList.remove('hidden');
  pre.textContent = '⏳ Dang tong hop...';
  try {
    const r = await api('/autopilot/evening-report');
    pre.textContent = r.report;
  } catch (e) { pre.textContent = '❌ ' + e.message; }
});

// Google Drive
document.getElementById('btn-gdrive-save')?.addEventListener('click', async () => {
  const st = document.getElementById('gdrive-status');
  try {
    const apiKeyVal = document.getElementById('gdrive-api-key').value.trim();
    await api('/autopilot/gdrive', { method: 'POST', body: JSON.stringify({
      folderId: document.getElementById('gdrive-folder-id').value,
      apiKey: apiKeyVal || undefined,
      clearKey: !apiKeyVal, // Clear bad key if field is empty
    })});
    st.textContent = '✅ Da luu';
    st.className = 'text-sm text-green-600';
    loadAutopilotStatus();
  } catch (e) { st.textContent = '❌ ' + e.message; st.className = 'text-sm text-red-600'; }
});
document.getElementById('btn-gdrive-sync')?.addEventListener('click', async () => {
  const st = document.getElementById('gdrive-status');
  st.textContent = '⏳ Dang sync...';
  st.className = 'text-sm text-blue-600';
  try {
    const r = await api('/autopilot/gdrive/sync', { method: 'POST' });
    st.textContent = `✅ Sync xong: ${r.count} anh`;
    st.className = 'text-sm text-green-600';
    loadAutopilotStatus();
  } catch (e) { st.textContent = '❌ ' + e.message; st.className = 'text-sm text-red-600'; }
});

// Nút 🗑️ xoá toàn bộ key của 1 provider
document.querySelectorAll('.btn-wipe').forEach((btn) => {
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    const provider = btn.getAttribute('data-wipe');
    if (!confirm(`Xoá TẤT CẢ key của ${provider}? Hành động không thể hoàn tác.`)) return;
    try {
      await api(`/settings/keys/${provider}`, { method: 'DELETE' });
      document.getElementById('keys-status').textContent = `🗑️ Đã xoá toàn bộ key ${provider}`;
      await loadSettings();
      setTimeout(() => document.getElementById('keys-status').textContent = '', 4000);
    } catch (err) {
      alert(err.message);
    }
  });
});

document.getElementById('btn-add-page').addEventListener('click', async () => {
  const body = {
    fb_page_id: document.getElementById('page-fbid').value.trim(),
    access_token: document.getElementById('page-token').value.trim(),
    name: document.getElementById('page-name').value.trim(),
  };
  const el = document.getElementById('page-status');
  el.className = 'text-sm mt-2 text-blue-600';
  el.textContent = '⏳ Đang verify token...';
  try {
    const r = await api('/settings/pages', { method: 'POST', body: JSON.stringify(body) });
    el.className = 'text-sm mt-2 text-green-600';
    el.textContent = `✅ Đã thêm: ${r.name}`;
    document.getElementById('page-fbid').value = '';
    document.getElementById('page-token').value = '';
    document.getElementById('page-name').value = '';
    loadPagesInSettings();
    loadPages();
  } catch (e) {
    el.className = 'text-sm mt-2 text-red-600';
    el.textContent = '❌ ' + e.message;
  }
});

// ====== Facebook Connect ======
let fbConnectPages = []; // Pages returned from FB

// CÁCH 1: Paste User Token → Lấy Pages
document.getElementById('btn-fb-fetch-pages').addEventListener('click', async () => {
  const userToken = document.getElementById('fb-user-token').value.trim();
  const statusEl = document.getElementById('fb-connect-status');
  if (!userToken) {
    statusEl.className = 'text-sm mt-2 text-red-600';
    statusEl.textContent = '❌ Paste User Access Token vào ô trên';
    return;
  }
  statusEl.className = 'text-sm mt-2 text-blue-600';
  statusEl.textContent = '⏳ Đang lấy danh sách Pages...';
  await fetchFBPages(userToken);
});

// CÁCH 2: FB SDK Login (backup)
document.getElementById('btn-fb-connect').addEventListener('click', async () => {
  const statusEl = document.getElementById('fb-connect-status');
  statusEl.className = 'text-sm mt-2 text-blue-600';
  statusEl.textContent = '⏳ Đang kết nối Facebook...';

  // Get FB App ID from server
  let appId = '';
  try {
    const r = await api('/settings/fb-app-id');
    appId = r.app_id;
  } catch {}

  if (!appId) {
    statusEl.className = 'text-sm mt-2 text-red-600';
    statusEl.textContent = '❌ Chưa cấu hình FB App ID. Admin vào Hệ thống → Facebook App để nhập.';
    return;
  }

  // Load FB SDK dynamically
  if (!window.FB) {
    await new Promise((resolve) => {
      window.fbAsyncInit = function() {
        FB.init({ appId, cookie: true, xfbml: false, version: 'v21.0' });
        resolve();
      };
      const s = document.createElement('script');
      s.src = 'https://connect.facebook.net/vi_VN/sdk.js';
      s.async = true;
      document.head.appendChild(s);
    });
  }

  // Login with required permissions
  FB.login(function(response) {
    if (response.authResponse) {
      const userToken = response.authResponse.accessToken;
      statusEl.textContent = '⏳ Đang lấy danh sách Pages...';
      fetchFBPages(userToken);
    } else {
      statusEl.className = 'text-sm mt-2 text-red-600';
      statusEl.textContent = '❌ Bạn đã huỷ đăng nhập Facebook';
    }
  }, {
    scope: 'pages_show_list,pages_manage_posts,pages_read_engagement,pages_messaging,pages_read_user_content',
    auth_type: 'rerequest'
  });
});

async function fetchFBPages(userToken) {
  const statusEl = document.getElementById('fb-connect-status');
  try {
    const r = await api('/settings/fb-connect', {
      method: 'POST',
      body: JSON.stringify({ user_access_token: userToken }),
    });
    fbConnectPages = r.pages || [];

    if (fbConnectPages.length === 0) {
      statusEl.className = 'text-sm mt-2 text-orange-600';
      statusEl.textContent = '⚠️ Không tìm thấy Page nào. Bạn cần là Admin của Page.';
      return;
    }

    // Show page picker
    const pickerEl = document.getElementById('fb-pages-picker');
    const listEl = document.getElementById('fb-pages-list');
    pickerEl.classList.remove('hidden');

    listEl.innerHTML = fbConnectPages.map((p, i) => `
      <label class="flex items-center gap-3 border rounded-lg p-3 cursor-pointer hover:bg-blue-50">
        <input type="checkbox" class="fb-page-check" data-idx="${i}" checked class="w-4 h-4" />
        ${p.picture ? `<img src="${p.picture}" class="w-10 h-10 rounded-full" />` : ''}
        <div>
          <div class="font-semibold text-sm">${p.name}</div>
          <div class="text-xs text-slate-500">ID: ${p.fb_page_id} ${p.category ? '• ' + p.category : ''} ${p.fan_count ? '• ' + p.fan_count.toLocaleString() + ' likes' : ''}</div>
        </div>
      </label>
    `).join('');

    statusEl.className = 'text-sm mt-2 text-green-600';
    statusEl.textContent = `✅ Tìm thấy ${fbConnectPages.length} Page. Chọn và bấm "Thêm Pages đã chọn"`;
  } catch (e) {
    statusEl.className = 'text-sm mt-2 text-red-600';
    statusEl.textContent = '❌ ' + e.message;
  }
}

document.getElementById('btn-fb-add-selected')?.addEventListener('click', async () => {
  const statusEl = document.getElementById('fb-connect-status');
  const checks = document.querySelectorAll('.fb-page-check:checked');
  const selected = Array.from(checks).map(cb => fbConnectPages[parseInt(cb.dataset.idx)]);

  if (selected.length === 0) {
    statusEl.className = 'text-sm mt-2 text-orange-600';
    statusEl.textContent = '⚠️ Chọn ít nhất 1 Page';
    return;
  }

  statusEl.className = 'text-sm mt-2 text-blue-600';
  statusEl.textContent = `⏳ Đang thêm ${selected.length} Page...`;

  try {
    const r = await api('/settings/pages/bulk-add', {
      method: 'POST',
      body: JSON.stringify({ pages: selected }),
    });
    const added = r.results.filter(x => x.status === 'added').length;
    const updated = r.results.filter(x => x.status === 'updated').length;
    const errors = r.results.filter(x => x.status === 'error');

    let msg = `✅ Thành công! ${added} page mới`;
    if (updated > 0) msg += `, ${updated} page cập nhật token`;
    if (errors.length > 0) msg += `, ${errors.length} lỗi`;

    statusEl.className = 'text-sm mt-2 text-green-600';
    statusEl.textContent = msg;
    document.getElementById('fb-pages-picker').classList.add('hidden');
    loadPagesInSettings();
    loadPages();
  } catch (e) {
    statusEl.className = 'text-sm mt-2 text-red-600';
    statusEl.textContent = '❌ ' + e.message;
  }
});

// ====== Campaigns ======
async function loadCampaigns() {
  // Populate page dropdown
  if (state.pages.length === 0) await loadPages();
  const sel = document.getElementById('camp-page');
  sel.innerHTML = '';
  state.pages.forEach((p) => {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = p.name;
    sel.appendChild(o);
  });

  const items = await api('/campaigns');
  const el = document.getElementById('campaigns-list');
  if (items.length === 0) {
    el.innerHTML = '<p class="text-slate-500 text-sm">Chưa có chiến dịch nào</p>';
    return;
  }
  el.innerHTML = items.map((c) => `
    <div class="bg-white rounded-xl shadow p-4">
      <div class="flex justify-between items-start mb-2">
        <div>
          <div class="font-bold text-lg">${c.name}</div>
          <div class="text-sm text-slate-500">Fanpage: ${c.page_name || 'N/A'}</div>
        </div>
        <div class="flex items-center gap-2">
          <label class="flex items-center gap-1 text-sm">
            <input type="checkbox" ${c.active ? 'checked' : ''} onchange="toggleCampaign(${c.id}, this.checked)" class="w-4 h-4" />
            ${c.active ? 'Đang chạy' : 'Tạm dừng'}
          </label>
          <button onclick="delCampaign(${c.id})" class="text-red-500 text-sm ml-2">Xóa</button>
        </div>
      </div>
      <div class="text-sm">
        <div><span class="font-semibold">Giờ đăng:</span> ${c.times.join(', ')}</div>
        <div class="mt-1"><span class="font-semibold">Chủ đề (${c.topics.length}):</span></div>
        <ul class="list-disc ml-5 text-slate-600 text-xs mt-1">
          ${c.topics.slice(0, 5).map((t) => `<li>${t}</li>`).join('')}
          ${c.topics.length > 5 ? `<li class="italic">...và ${c.topics.length - 5} chủ đề khác</li>` : ''}
        </ul>
        <div class="text-xs text-slate-500 mt-2">
          ${c.with_image ? '🎨 Có ảnh AI' : '📝 Chỉ text'}
        </div>
      </div>
    </div>
  `).join('');
}

window.toggleCampaign = async (id, active) => {
  await api(`/campaigns/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) });
  loadCampaigns();
};
window.delCampaign = async (id) => {
  if (!confirm('Xóa chiến dịch này?')) return;
  await api(`/campaigns/${id}`, { method: 'DELETE' });
  loadCampaigns();
};

document.getElementById('btn-create-campaign').addEventListener('click', async () => {
  const name = document.getElementById('camp-name').value.trim();
  const page_id = parseInt(document.getElementById('camp-page').value, 10);
  const topics = document.getElementById('camp-topics').value.split('\n').map((s) => s.trim()).filter(Boolean);
  const times = document.getElementById('camp-times').value.split(',').map((s) => s.trim()).filter(Boolean);
  const with_image = document.getElementById('camp-with-image').checked;

  const statusEl = document.getElementById('camp-status');
  if (!name) { statusEl.className = 'text-sm mt-3 text-red-600'; statusEl.textContent = 'Thiếu tên chiến dịch'; return; }
  if (topics.length === 0) { statusEl.className = 'text-sm mt-3 text-red-600'; statusEl.textContent = 'Thiếu chủ đề'; return; }
  if (times.length === 0) { statusEl.className = 'text-sm mt-3 text-red-600'; statusEl.textContent = 'Thiếu giờ đăng'; return; }

  try {
    await api('/campaigns', {
      method: 'POST',
      body: JSON.stringify({ name, page_id, topics, times, with_image, active: true }),
    });
    statusEl.className = 'text-sm mt-3 text-green-600';
    statusEl.textContent = '✅ Đã tạo chiến dịch';
    document.getElementById('camp-name').value = '';
    document.getElementById('camp-topics').value = '';
    loadCampaigns();
  } catch (e) {
    statusEl.className = 'text-sm mt-3 text-red-600';
    statusEl.textContent = '❌ ' + e.message;
  }
});

// ====== Auto Reply ======
async function loadAutoReply() {
  const configs = await api('/auto-reply/config');
  const el = document.getElementById('autoreply-config');
  if (configs.length === 0) {
    el.innerHTML = '<p class="text-slate-500">Chưa có Fanpage nào. Thêm ở tab Cấu hình trước.</p>';
  } else {
    el.innerHTML = configs.map((c) => `
      <div class="bg-white rounded-xl shadow p-5">
        <h3 class="font-bold text-lg mb-3">${c.name}</h3>
        <div class="space-y-2 mb-3">
          <label class="flex items-center gap-2">
            <input type="checkbox" id="ar-comments-${c.page_id}" ${c.reply_comments ? 'checked' : ''} class="w-4 h-4" />
            <span>Tự trả lời <strong>comment</strong> (cần quyền pages_manage_engagement)</span>
          </label>
          <label class="flex items-center gap-2">
            <input type="checkbox" id="ar-messages-${c.page_id}" ${c.reply_messages ? 'checked' : ''} class="w-4 h-4" />
            <span>Tự trả lời <strong>tin nhắn inbox</strong> (cần quyền pages_messaging)</span>
          </label>
        </div>
        <label class="block text-sm font-semibold mb-1">Cá tính/giọng trả lời (để trống = mặc định CSKH du lịch)</label>
        <textarea id="ar-prompt-${c.page_id}" rows="4" class="w-full border rounded-lg px-3 py-2 text-sm">${c.system_prompt || ''}</textarea>
        <button onclick="saveAutoReply(${c.page_id})" class="mt-3 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold">
          💾 Lưu cho page này
        </button>
        <span id="ar-status-${c.page_id}" class="ml-3 text-sm"></span>
      </div>
    `).join('');
  }

  // Load log
  const logs = await api('/auto-reply/log');
  const logEl = document.getElementById('autoreply-log');
  if (logs.length === 0) {
    logEl.innerHTML = '<p class="text-slate-500 text-sm">Chưa có reply nào</p>';
  } else {
    logEl.innerHTML = logs.map((l) => {
      const time = new Date(l.created_at).toLocaleString('vi-VN');
      const kind = l.kind === 'comment' ? '💬 Comment' : '✉️ Inbox';
      const statusColor = l.status === 'sent' ? 'text-green-600' : 'text-red-600';
      return `
        <div class="bg-white rounded-lg shadow p-3 text-sm">
          <div class="flex justify-between">
            <span class="font-semibold">${kind} • ${l.page_name || 'N/A'}</span>
            <span class="${statusColor}">${l.status === 'sent' ? '✓ Đã gửi' : '✗ Lỗi'} • ${time}</span>
          </div>
          <div class="mt-1"><span class="text-slate-500">Khách:</span> "${(l.original_text || '').slice(0, 150)}"</div>
          <div class="mt-1"><span class="text-slate-500">Trả lời:</span> ${l.reply_text || ''}</div>
          ${l.error ? `<div class="text-red-600 text-xs mt-1">Lỗi: ${l.error}</div>` : ''}
        </div>
      `;
    }).join('');
  }
}

window.saveAutoReply = async (pageId) => {
  const body = {
    page_id: pageId,
    reply_comments: document.getElementById(`ar-comments-${pageId}`).checked,
    reply_messages: document.getElementById(`ar-messages-${pageId}`).checked,
    system_prompt: document.getElementById(`ar-prompt-${pageId}`).value,
  };
  const st = document.getElementById(`ar-status-${pageId}`);
  try {
    await api('/auto-reply/config', { method: 'POST', body: JSON.stringify(body) });
    st.className = 'ml-3 text-sm text-green-600';
    st.textContent = '✅ Đã lưu';
    setTimeout(() => st.textContent = '', 3000);
  } catch (e) {
    st.className = 'ml-3 text-sm text-red-600';
    st.textContent = '❌ ' + e.message;
  }
};

// ====== Wiki (Knowledge Base) ======
const WIKI_NS_LABELS = {
  business: '🏢 business',
  product: '🏨 product',
  campaign: '🎯 campaign',
  faq: '❓ faq',
  lesson: '📚 lesson',
};

async function loadWiki() {
  await loadWikiStats();
  await loadWikiList();
}

async function loadWikiStats() {
  const stats = await api('/wiki/stats');
  const counts = { business: 0, product: 0, campaign: 0, faq: 0, lesson: 0 };
  for (const s of stats) counts[s.namespace] = s.count;
  const el = document.getElementById('wiki-stats');
  el.innerHTML = Object.entries(WIKI_NS_LABELS).map(([ns, label]) => `
    <div class="bg-white border rounded-lg p-4 text-center">
      <div class="text-2xl font-bold text-blue-600">${counts[ns] || 0}</div>
      <div class="text-xs text-slate-600 mt-1">${label}</div>
    </div>
  `).join('');
}

async function loadWikiList() {
  const ns = document.getElementById('wiki-filter-ns').value;
  const url = ns ? `/wiki?namespace=${ns}` : '/wiki';
  const items = await api(url);
  const el = document.getElementById('wiki-list');
  if (items.length === 0) {
    el.innerHTML = '<p class="text-sm text-slate-500">Chưa có bài viết nào. Thêm bài đầu tiên ở form phía trên.</p>';
    return;
  }
  el.innerHTML = items.map((w) => {
    let tags = [];
    try { tags = JSON.parse(w.tags || '[]'); } catch {}
    const tagBadges = tags.map((t) => `<span class="bg-slate-200 text-xs px-2 py-0.5 rounded">${t}</span>`).join(' ');
    const star = w.always_inject ? '<span class="text-yellow-500" title="Luôn inject">⭐</span>' : '';
    return `
      <div class="bg-white border rounded-lg p-4 flex justify-between items-start gap-4">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <span class="bg-blue-100 text-blue-700 px-2 py-0.5 rounded">${WIKI_NS_LABELS[w.namespace] || w.namespace}</span>
            <span class="font-mono">${w.slug}</span>
            ${star}
          </div>
          <div class="font-semibold">${escapeHtml(w.title)}</div>
          <div class="text-sm text-slate-600 mt-1 line-clamp-2">${escapeHtml(w.content.slice(0, 200))}${w.content.length > 200 ? '...' : ''}</div>
          ${tagBadges ? `<div class="mt-2 flex flex-wrap gap-1">${tagBadges}</div>` : ''}
        </div>
        <div class="flex flex-col gap-1">
          <button onclick="editWiki(${w.id})" class="text-blue-600 text-sm hover:underline">Sửa</button>
          <button onclick="delWiki(${w.id})" class="text-red-500 text-sm hover:underline">Xóa</button>
        </div>
      </div>
    `;
  }).join('');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function resetWikiForm() {
  document.getElementById('wiki-id').value = '';
  document.getElementById('wiki-namespace').value = 'hotel_info';
  document.getElementById('wiki-title').value = '';
  document.getElementById('wiki-content').value = '';
  document.getElementById('wiki-tags').value = '';
  document.getElementById('wiki-always-inject').checked = false;
  document.getElementById('wiki-status').textContent = '';
  updateWikiPlaceholders();
}

// Placeholder gợi ý theo namespace được chọn
const WIKI_PLACEHOLDERS = {
  hotel_info: {
    title: 'VD: Sonder Airport — Căn hộ dịch vụ gần Tân Sơn Nhất',
    content: 'VD:\n- Tên: Sonder Airport\n- Địa chỉ: 123 Trường Sơn, P.2, Tân Bình\n- Hotline: 0909...\n- Lễ tân: 24/7\n- Số phòng: 30\n- Khoảng cách sân bay: 800m (đi bộ 10p, taxi 5p)',
    tags: 'địa chỉ, hotline, overview',
    alwaysInject: true,
  },
  room: {
    title: 'VD: Studio Deluxe 25m² — giường queen',
    content: 'VD:\n- Diện tích: 25m²\n- Giường: 1 queen (1.6m)\n- Giá: 650k/đêm (T2-T5), 780k (T6-CN)\n- Tiện nghi: máy lạnh, TV, bếp mini, tủ lạnh, bồn tắm đứng\n- Sức chứa: 2 người lớn + 1 trẻ <6t\n- View: hướng sân bay (ngắm máy bay cất cánh)',
    tags: 'studio, queen, 2 người',
    alwaysInject: false,
  },
  amenity: {
    title: 'VD: Wifi & Internet',
    content: 'VD:\n- Wifi miễn phí tốc độ 200Mbps phủ toàn khu\n- Có router riêng mỗi tầng\n- Hỗ trợ work-from-hotel\n- Mật khẩu ghi trong phòng',
    tags: 'wifi, internet',
    alwaysInject: false,
  },
  directions: {
    title: 'VD: Hướng dẫn đi từ sân bay Tân Sơn Nhất',
    content: 'VD:\n- **Đi bộ**: ra khỏi ga đến, rẽ phải đi Trường Sơn ~800m (10 phút)\n- **Taxi/Grab**: 5 phút, 30-50k\n- **Xe buýt 109**: xuống trạm Công viên Hoàng Văn Thụ, đi bộ 5p\n- **Shuttle miễn phí**: hotel có xe đưa đón, báo trước 1h qua hotline',
    tags: 'sân bay, grab, taxi, shuttle',
    alwaysInject: false,
  },
  policy: {
    title: 'VD: Chính sách check-in / check-out',
    content: 'VD:\n- **Check-in**: 14:00\n- **Check-out**: 12:00\n- **Early check-in**: trước 12:00 tính 50% đêm\n- **Late check-out**: sau 14:00 tính 50% đêm\n- **Giấy tờ**: CCCD/passport bản gốc\n- **Đặt cọc**: 200k, hoàn khi trả phòng',
    tags: 'check-in, check-out, cọc',
    alwaysInject: false,
  },
  nearby: {
    title: 'VD: Ăn uống xung quanh',
    content: 'VD:\n- **Phở Hoàng** (đối diện): phở bò truyền thống, 55k, mở 6-22h\n- **Cơm tấm Ba Ghiền** (300m): cơm sườn nướng 70k, rất đông giờ trưa\n- **Trà sữa Gong Cha** (500m): trong AEON Tân Phú\n- **The Coffee House** (200m): wifi mạnh, ổ cắm nhiều',
    tags: 'ăn uống, cafe, quanh đây',
    alwaysInject: false,
  },
  promotion: {
    title: 'VD: Combo cuối tuần T10/2026',
    content: 'VD:\n- **Tên**: "2 đêm 1 đêm FREE"\n- **Điều kiện**: đặt từ T6 đến CN\n- **Hiệu lực**: 01/10 - 31/10/2026\n- **Code**: WEEKEND24\n- **Giảm**: đêm thứ 2 miễn phí (áp dụng Studio Deluxe trở lên)\n- **Lưu ý**: không cộng dồn với KM khác',
    tags: 'cuối tuần, combo, code',
    alwaysInject: false,
  },
  brand_voice: {
    title: 'VD: Giọng văn Sonder Airport',
    content: 'VD:\n- Xưng "mình" với khách, không dùng "chúng tôi"\n- Tone: trẻ trung, kể chuyện như bạn bè, pha chút hài\n- Tránh: sáo rỗng ("tuyệt vời", "đỉnh cao"), sales-y ("book ngay")\n- Hashtag ưu tiên: #SonderAirport #NgủGầnSânBay',
    tags: 'tone, brand',
    alwaysInject: true,
  },
  faq: {
    title: 'VD: Có cho phép mang thú cưng không?',
    content: '**Câu hỏi:** Mang chó/mèo được không?\n\n**Trả lời:** Mình chưa nhận pet nhé ạ — có bạn khách dị ứng lông nên hotel giữ policy no-pet. Rất tiếc!',
    tags: 'pet, thú cưng',
    alwaysInject: false,
  },
};

function updateWikiPlaceholders() {
  const ns = document.getElementById('wiki-namespace').value;
  const tpl = WIKI_PLACEHOLDERS[ns];
  if (!tpl) return;
  const titleEl = document.getElementById('wiki-title');
  const contentEl = document.getElementById('wiki-content');
  const tagsEl = document.getElementById('wiki-tags');
  if (!titleEl.value) titleEl.placeholder = tpl.title;
  if (!contentEl.value) contentEl.placeholder = tpl.content;
  if (!tagsEl.value) tagsEl.placeholder = tpl.tags;
}

document.addEventListener('DOMContentLoaded', () => {
  const nsSel = document.getElementById('wiki-namespace');
  if (nsSel) nsSel.addEventListener('change', updateWikiPlaceholders);
});

window.editWiki = async (id) => {
  const items = await api('/wiki');
  const w = items.find((x) => x.id === id);
  if (!w) return;
  document.getElementById('wiki-id').value = w.id;
  document.getElementById('wiki-namespace').value = w.namespace;
  document.getElementById('wiki-title').value = w.title;
  document.getElementById('wiki-content').value = w.content;
  let tags = [];
  try { tags = JSON.parse(w.tags || '[]'); } catch {}
  document.getElementById('wiki-tags').value = tags.join(', ');
  document.getElementById('wiki-always-inject').checked = !!w.always_inject;
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.delWiki = async (id) => {
  if (!confirm('Xóa bài Wiki này?')) return;
  await api(`/wiki/${id}`, { method: 'DELETE' });
  loadWiki();
};

document.getElementById('btn-wiki-save').addEventListener('click', async () => {
  const id = document.getElementById('wiki-id').value;
  const body = {
    namespace: document.getElementById('wiki-namespace').value,
    title: document.getElementById('wiki-title').value.trim(),
    content: document.getElementById('wiki-content').value.trim(),
    tags: document.getElementById('wiki-tags').value.split(',').map((s) => s.trim()).filter(Boolean),
    always_inject: document.getElementById('wiki-always-inject').checked,
  };
  if (!body.title || !body.content) {
    document.getElementById('wiki-status').textContent = '❌ Thiếu tiêu đề hoặc nội dung';
    return;
  }
  try {
    if (id) {
      await api(`/wiki/${id}`, { method: 'PUT', body: JSON.stringify(body) });
    } else {
      await api('/wiki', { method: 'POST', body: JSON.stringify(body) });
    }
    document.getElementById('wiki-status').textContent = '✅ Đã lưu';
    resetWikiForm();
    loadWiki();
    setTimeout(() => document.getElementById('wiki-status').textContent = '', 3000);
  } catch (e) {
    document.getElementById('wiki-status').textContent = '❌ ' + e.message;
  }
});

document.getElementById('btn-wiki-reset').addEventListener('click', resetWikiForm);
document.getElementById('wiki-filter-ns').addEventListener('change', loadWikiList);

document.getElementById('btn-wiki-preview').addEventListener('click', async () => {
  const topic = document.getElementById('wiki-preview-topic').value.trim();
  if (!topic) return;
  const el = document.getElementById('wiki-preview-result');
  el.classList.remove('hidden');
  el.textContent = 'Đang tra cứu...';
  try {
    const r = await api('/wiki/preview', { method: 'POST', body: JSON.stringify({ topic }) });
    el.textContent = r.context
      ? `[${r.length} ký tự sẽ inject vào prompt của Claude]\n\n${r.context}`
      : '(Không có Wiki entry nào match — AI sẽ viết caption chung chung. Hãy thêm Wiki entries.)';
  } catch (e) {
    el.textContent = '❌ ' + e.message;
  }
});

// ====== Analytics ======
async function loadAnalytics() {
  await loadOverview();
  await loadTopPosts();
  await loadABList();
  await loadBestTime();
  await loadBookingLatest();
  await loadCostOverview();
  await loadContentCalendar();
  // Populate page dropdown
  const sel = document.getElementById('ab-page');
  sel.innerHTML = state.pages.map((p) => `<option value="${p.id}">${p.name}</option>`).join('');
}

async function loadBestTime() {
  const el = document.getElementById('best-time');
  if (!el) return;
  try {
    const r = await api('/analytics/best-time?days=60');
    if (!r.total_samples) {
      el.innerHTML = '<div class="text-slate-500">Chưa đủ dữ liệu (cần ít nhất 5-10 post có metric).</div>';
      return;
    }
    const dowNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const bh = r.best_hour;
    const bd = r.best_dow;
    const topHours = [...r.hours].sort((a, b) => b.avg_score - a.avg_score).slice(0, 3)
      .map(h => `${String(h.hour).padStart(2, '0')}:00 (${(h.avg_score * 100).toFixed(2)}%)`).join(', ');
    const topDows = [...r.dows].sort((a, b) => b.avg_score - a.avg_score).slice(0, 3)
      .map(d => `${dowNames[d.dow]} (${(d.avg_score * 100).toFixed(2)}%)`).join(', ');
    el.innerHTML = `
      <div class="mb-2"><b>Khung giờ vàng:</b> ${String(bh.hour).padStart(2, '0')}:00 — engagement ${(bh.avg_score * 100).toFixed(2)}%</div>
      <div class="mb-2"><b>Ngày vàng:</b> ${dowNames[bd.dow]} — engagement ${(bd.avg_score * 100).toFixed(2)}%</div>
      <div class="text-xs text-slate-500 mt-3">Top 3 giờ: ${topHours}</div>
      <div class="text-xs text-slate-500">Top 3 ngày: ${topDows}</div>
      <div class="text-xs text-slate-400 mt-2">Dựa trên ${r.total_samples} bài đăng.</div>
    `;
  } catch (e) {
    el.innerHTML = `<div class="text-red-500 text-xs">Lỗi: ${e.message}</div>`;
  }
}

async function loadBookingLatest() {
  const el = document.getElementById('booking-latest');
  if (!el) return;
  try {
    const r = await api('/analytics/booking');
    if (!r) {
      el.innerHTML = '<div class="text-slate-500">Chưa có dữ liệu booking.</div>';
      return;
    }
    el.innerHTML = `
      <div class="border-t pt-3 mt-3">
        <b>Snapshot hiện tại</b> (cập nhật ${new Date(r.updated_at).toLocaleString('vi-VN')}):
        <pre class="bg-slate-50 p-2 rounded mt-1 whitespace-pre-wrap">${escapeHtml(r.content)}</pre>
      </div>
    `;
  } catch {}
}

async function loadOverview() {
  const r = await api('/analytics/overview?days=30');
  const el = document.getElementById('analytics-overview');
  const rate = ((r.avg_engagement_rate || 0) * 100).toFixed(2);
  const reachZero = (r.total_reach || 0) === 0 && (r.total_posts || 0) > 0;
  const engZero = (r.total_engagement || 0) === 0 && (r.total_posts || 0) > 0;

  el.innerHTML = `
    <div class="bg-white border rounded-lg p-4">
      <div class="text-xs text-slate-500">Tổng bài (30d)</div>
      <div class="text-2xl font-bold text-blue-600 mt-1">${r.total_posts || 0}</div>
    </div>
    <div class="bg-white border rounded-lg p-4 ${reachZero ? 'border-amber-300 bg-amber-50' : ''}">
      <div class="text-xs text-slate-500 flex items-center gap-1">
        Tổng Reach
        ${reachZero ? '<span title="FB Insights API bị chặn — Page cần verify với Meta hoặc đủ 100 followers" class="text-amber-600 cursor-help">ⓘ</span>' : ''}
      </div>
      <div class="text-2xl font-bold text-green-600 mt-1">${(r.total_reach || 0).toLocaleString()}</div>
      ${reachZero ? '<div class="text-[10px] text-amber-700 mt-1">FB Insights API chưa unlock</div>' : ''}
    </div>
    <div class="bg-white border rounded-lg p-4 ${engZero ? 'border-amber-300 bg-amber-50' : ''}">
      <div class="text-xs text-slate-500 flex items-center gap-1">
        Tổng tương tác
        ${engZero ? '<span title="Posts chưa có reaction/comment/share. Có thể do Page bị Meta suppress AI content." class="text-amber-600 cursor-help">ⓘ</span>' : ''}
      </div>
      <div class="text-2xl font-bold text-purple-600 mt-1">${(r.total_engagement || 0).toLocaleString()}</div>
    </div>
    <div class="bg-white border rounded-lg p-4">
      <div class="text-xs text-slate-500">Engagement rate TB</div>
      <div class="text-2xl font-bold text-orange-600 mt-1">${rate}%</div>
    </div>
    ${reachZero ? `
    <div class="col-span-full bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
      <strong>⚠️ Reach hiển thị 0 do FB Insights API bị chặn:</strong>
      <ul class="mt-1 ml-4 list-disc space-y-0.5">
        <li>Token có scope <code>read_insights</code> đầy đủ ✅</li>
        <li>Nhưng FB requires: Page verified với Meta + ≥100 followers + activity ≥7 ngày</li>
        <li><strong>Action</strong>: vào <a href="https://business.facebook.com/settings" target="_blank" class="underline">Meta Business Suite</a> → Settings → submit Page verification</li>
        <li>Trong khi đó, engagement counts (reactions/comments/shares) vẫn được lưu — bot vẫn hoạt động bình thường</li>
      </ul>
    </div>
    ` : ''}
  `;
}

async function loadTopPosts() {
  const r = await api('/analytics/overview?days=30');
  const el = document.getElementById('top-posts');
  const list = r.top_posts || [];
  if (list.length === 0) {
    el.innerHTML = '<p class="text-sm text-slate-500">Chưa có data. Bấm "Pull metrics ngay" sau khi đã đăng bài.</p>';
    return;
  }
  // All scores zero? Probably Insights API blocked. Show explanatory note instead of misleading "Top 5".
  const allZero = list.every(p => (p.engagement || 0) === 0 && (p.reach || 0) === 0);
  if (allZero) {
    el.innerHTML = `
      <div class="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900">
        Tất cả ${list.length} posts có engagement = 0 trong 30 ngày qua.
        Khả năng: (a) Page chưa unlock FB Insights API, hoặc (b) Meta đang suppress reach do hard-sell pattern.
        Khi V5T post mới bắt đầu engagement, danh sách này sẽ tự cập nhật.
      </div>
    `;
    return;
  }
  el.innerHTML = list.map((p, i) => `
    <div class="bg-white border rounded-lg p-4 flex justify-between items-start gap-4">
      <div class="flex-1 min-w-0">
        <div class="text-xs text-slate-500 mb-1">#${i + 1} • Post ${p.id}</div>
        <div class="text-sm line-clamp-2">${escapeHtml(p.caption.slice(0, 200))}</div>
      </div>
      <div class="text-right text-sm whitespace-nowrap">
        <div>👁️ ${(p.reach || 0).toLocaleString()}</div>
        <div>❤️ ${p.reactions || 0} • 💬 ${p.comments || 0} • 🔁 ${p.shares || 0}</div>
        <div class="font-bold text-blue-600 mt-1">Score: ${p.engagement || 0}</div>
      </div>
    </div>
  `).join('');
}

document.getElementById('btn-refresh-metrics').addEventListener('click', async () => {
  const st = document.getElementById('refresh-status');
  st.textContent = 'Đang pull từ Facebook...';
  st.className = 'ml-3 text-sm text-slate-500';
  try {
    const r = await api('/analytics/refresh', { method: 'POST' });
    st.textContent = `✅ OK: ${r.ok}, lỗi: ${r.fail}`;
    st.className = 'ml-3 text-sm text-green-600';
    loadOverview();
    loadTopPosts();
  } catch (e) {
    st.textContent = '❌ ' + e.message;
    st.className = 'ml-3 text-sm text-red-600';
  }
});

// ===== A/B =====
async function loadABList() {
  const list = await api('/analytics/ab');
  const el = document.getElementById('ab-list');
  if (list.length === 0) {
    el.innerHTML = '<p class="text-xs text-slate-500">Chưa có experiment nào.</p>';
    return;
  }
  el.innerHTML = list.map((e) => {
    const status = e.winner
      ? `<span class="bg-green-100 text-green-700 px-2 py-0.5 rounded text-xs">Winner: ${e.winner} (${(e.winner_score || 0).toFixed(3)})</span>`
      : `<span class="bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded text-xs">Đang chờ data...</span>`;
    return `
      <div class="border rounded-lg p-3 text-sm">
        <div class="flex justify-between items-start">
          <div class="font-semibold">${escapeHtml(e.topic)}</div>
          ${status}
        </div>
        <div class="text-xs text-slate-500 mt-1">${e.page_name || ''} • ${new Date(e.created_at).toLocaleString('vi-VN')}</div>
      </div>
    `;
  }).join('');
}

document.getElementById('btn-ab-create').addEventListener('click', async () => {
  const topic = document.getElementById('ab-topic').value.trim();
  const pageId = parseInt(document.getElementById('ab-page').value, 10);
  if (!topic || !pageId) return alert('Điền chủ đề và chọn page');
  const preview = document.getElementById('ab-preview');
  preview.classList.remove('hidden');
  preview.innerHTML = '<p class="text-sm text-slate-500">Đang gen 2 variant...</p>';
  try {
    const r = await api('/analytics/ab/create', { method: 'POST', body: JSON.stringify({ topic, page_id: pageId }) });
    preview.innerHTML = `
      <div class="grid grid-cols-2 gap-3">
        <div class="border rounded-lg p-3 bg-blue-50">
          <div class="text-xs font-bold text-blue-700 mb-2">VARIANT A — Hook: Câu hỏi</div>
          <pre class="text-xs whitespace-pre-wrap font-sans">${escapeHtml(r.variantA)}</pre>
        </div>
        <div class="border rounded-lg p-3 bg-purple-50">
          <div class="text-xs font-bold text-purple-700 mb-2">VARIANT B — Hook: Con số/Insight</div>
          <pre class="text-xs whitespace-pre-wrap font-sans">${escapeHtml(r.variantB)}</pre>
        </div>
      </div>
      <p class="text-xs text-slate-500 mt-3">Experiment #${r.experimentId} đã lưu. Tạo 2 post từ 2 variant trong tab Tạo bài đăng, app sẽ tự quyết định winner sau 24h.</p>
    `;
    loadABList();
  } catch (e) {
    preview.innerHTML = `<p class="text-red-500 text-sm">❌ ${e.message}</p>`;
  }
});

// ===== FAQ auto-learn =====
document.getElementById('btn-faq-analyze').addEventListener('click', async () => {
  const el = document.getElementById('faq-suggestions');
  el.innerHTML = '<p class="text-sm text-slate-500">Đang phân tích comment...</p>';
  try {
    const r = await api('/analytics/faq/analyze', { method: 'POST' });
    if (!r.suggestions || r.suggestions.length === 0) {
      el.innerHTML = `<p class="text-sm text-slate-500">Không tìm thấy nhóm câu hỏi lặp lại (đã scan ${r.analyzed} comment).</p>`;
      return;
    }
    el.innerHTML = `<p class="text-xs text-slate-500 mb-3">Đã scan ${r.analyzed} comment, tìm thấy ${r.suggestions.length} nhóm câu hỏi:</p>` +
      r.suggestions.map((s, i) => `
        <div class="border rounded-lg p-3 mb-2">
          <div class="flex justify-between items-start gap-3">
            <div class="flex-1">
              <div class="font-semibold text-sm">${escapeHtml(s.question)}</div>
              <div class="text-xs text-slate-500 mt-1">Gặp ${s.count} lần</div>
              ${s.examples.map((ex) => `<div class="text-xs text-slate-600 mt-1 italic">"${escapeHtml(ex)}"</div>`).join('')}
            </div>
            <button onclick="addFaqFromSuggestion(${i}, '${encodeURIComponent(s.question)}')" class="bg-green-600 text-white text-xs px-3 py-1 rounded whitespace-nowrap">+ Thêm FAQ</button>
          </div>
        </div>
      `).join('');
  } catch (e) {
    el.innerHTML = `<p class="text-red-500 text-sm">❌ ${e.message}</p>`;
  }
});

window.addFaqFromSuggestion = (i, encodedQ) => {
  const q = decodeURIComponent(encodedQ);
  switchTab('wiki');
  setTimeout(() => {
    document.getElementById('wiki-namespace').value = 'faq';
    document.getElementById('wiki-title').value = q;
    document.getElementById('wiki-content').value = `**Câu hỏi:** ${q}\n\n**Trả lời:** (bạn điền câu trả lời chuẩn ở đây)`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, 100);
};

async function loadCostOverview() {
  const el = document.getElementById('cost-overview');
  if (!el) return;
  try {
    const r = await api('/analytics/cost?days=30');
    if (!r.calls) {
      el.innerHTML = '<div class="text-slate-500">Chưa có AI call nào trong 30 ngày.</div>';
      return;
    }
    const provRows = (r.by_provider || []).map(p =>
      `<tr><td class="py-1 pr-4">${p.provider}</td><td class="text-right">${p.calls}</td><td class="text-right">${(p.tokens || 0).toLocaleString()}</td><td class="text-right text-green-700">$${(p.cost_usd || 0).toFixed(4)}</td></tr>`
    ).join('');
    const taskRows = (r.by_task || []).map(t =>
      `<tr><td class="py-1 pr-4">${t.task}</td><td class="text-right">${t.calls}</td><td class="text-right text-green-700">$${(t.cost_usd || 0).toFixed(4)}</td></tr>`
    ).join('');
    el.innerHTML = `
      <div class="grid grid-cols-4 gap-3 mb-4">
        <div class="border rounded-lg p-3"><div class="text-xs text-slate-500">Tổng call</div><div class="text-xl font-bold">${r.calls}</div></div>
        <div class="border rounded-lg p-3"><div class="text-xs text-slate-500">Fail</div><div class="text-xl font-bold text-red-600">${r.fails}</div></div>
        <div class="border rounded-lg p-3"><div class="text-xs text-slate-500">Tokens (in+out)</div><div class="text-xl font-bold">${(r.input_tokens + r.output_tokens).toLocaleString()}</div></div>
        <div class="border rounded-lg p-3"><div class="text-xs text-slate-500">Tổng chi phí</div><div class="text-xl font-bold text-green-700">$${(r.total_usd || 0).toFixed(4)}</div></div>
      </div>
      <div class="grid grid-cols-2 gap-6">
        <div>
          <div class="font-semibold mb-1">Theo provider</div>
          <table class="w-full text-xs"><thead><tr class="border-b"><th class="text-left">Provider</th><th class="text-right">Calls</th><th class="text-right">Tokens</th><th class="text-right">USD</th></tr></thead><tbody>${provRows}</tbody></table>
        </div>
        <div>
          <div class="font-semibold mb-1">Theo task</div>
          <table class="w-full text-xs"><thead><tr class="border-b"><th class="text-left">Task</th><th class="text-right">Calls</th><th class="text-right">USD</th></tr></thead><tbody>${taskRows}</tbody></table>
        </div>
      </div>
    `;
  } catch (e) {
    el.innerHTML = `<div class="text-red-500 text-xs">Lỗi: ${e.message}</div>`;
  }
}

async function loadContentCalendar() {
  const el = document.getElementById('content-calendar');
  if (!el) return;
  try {
    const posts = await api('/posts');
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const days = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(now);
      d.setDate(d.getDate() + i);
      days.push(d);
    }
    const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const byDay = {};
    for (const p of posts) {
      const t = p.scheduled_at || p.published_at;
      if (!t) continue;
      const d = new Date(t);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (!byDay[key]) byDay[key] = [];
      byDay[key].push(p);
    }
    const statusColor = {
      scheduled: 'bg-blue-100 text-blue-700',
      published: 'bg-green-100 text-green-700',
      publishing: 'bg-yellow-100 text-yellow-700',
      failed: 'bg-red-100 text-red-700',
      draft: 'bg-slate-100 text-slate-600',
    };
    el.innerHTML = days.map(d => {
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const dayPosts = byDay[key] || [];
      const isToday = d.toDateString() === new Date().toDateString();
      const items = dayPosts.slice(0, 3).map(p => {
        const hhmm = new Date(p.scheduled_at || p.published_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        const cls = statusColor[p.status] || 'bg-slate-100';
        return `<div class="${cls} rounded px-1 py-0.5 mb-1 truncate" title="${escapeHtml(p.caption || '')}">${hhmm} ${escapeHtml((p.caption || '').slice(0, 20))}</div>`;
      }).join('');
      const more = dayPosts.length > 3 ? `<div class="text-slate-400">+${dayPosts.length - 3} khác</div>` : '';
      return `
        <div class="border rounded-lg p-2 min-h-24 ${isToday ? 'ring-2 ring-blue-500' : ''}">
          <div class="font-semibold text-slate-600">${dayNames[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}</div>
          ${items}${more}
        </div>
      `;
    }).join('');
  } catch (e) {
    el.innerHTML = `<div class="text-red-500 text-xs col-span-7">Lỗi: ${e.message}</div>`;
  }
}

// Smart schedule button
const btnSmartSlot = document.getElementById('btn-smart-slot');
if (btnSmartSlot) {
  btnSmartSlot.addEventListener('click', async () => {
    const hint = document.getElementById('smart-slot-hint');
    hint.textContent = 'Đang tính...';
    try {
      const r = await api('/analytics/smart-slot');
      const d = new Date(r.slot_epoch);
      // Format to datetime-local: YYYY-MM-DDTHH:MM
      const pad = (n) => String(n).padStart(2, '0');
      const val = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      document.getElementById('compose-schedule').value = val;
      hint.textContent = r.reason;
    } catch (e) {
      hint.innerHTML = `<span class="text-red-500">${e.message}</span>`;
    }
  });
}

// ===== Sprint 6: Telegram =====
async function loadTelegramStatus() {
  const statusEl = document.getElementById('tg-status');
  const chatsEl = document.getElementById('tg-chats');
  if (!statusEl) return;
  try {
    const r = await api('/settings/telegram');
    const dot = r.running ? '🟢' : (r.configured ? '🟡' : '⚪');
    statusEl.innerHTML = `
      <div class="border rounded p-3 bg-slate-50 text-xs">
        <div>${dot} <b>Bot:</b> ${r.running ? 'đang chạy' : (r.configured ? 'đã cấu hình, chưa chạy' : 'chưa có token')}</div>
        ${r.token_masked ? `<div>Token: <code>${r.token_masked}</code></div>` : ''}
        <div>Unlock code: ${r.unlock_code ? `<code>${escapeHtml(r.unlock_code)}</code>` : '<i>(chưa set)</i>'}</div>
      </div>
    `;
    if (r.unlock_code) document.getElementById('tg-unlock').value = r.unlock_code;

    if (r.chats && r.chats.length) {
      chatsEl.innerHTML = `
        <div class="text-sm font-semibold mt-3 mb-2">Chats đã tương tác (${r.chats.length}):</div>
        ${r.chats.map(c => `
          <div class="flex items-center justify-between border rounded p-2 mb-1 text-xs">
            <div>
              <b>${escapeHtml(c.first_name || '(ẩn)')}</b>
              ${c.username ? `<span class="text-slate-500">@${escapeHtml(c.username)}</span>` : ''}
              <span class="text-slate-400">ID: ${c.chat_id}</span>
              ${c.authorized ? '<span class="text-green-600 ml-2">✅ authorized</span>' : '<span class="text-slate-400 ml-2">🔒 locked</span>'}
            </div>
            <div>
              ${c.authorized
                ? `<button onclick="tgRevoke('${c.chat_id}')" class="bg-red-500 text-white px-2 py-1 rounded text-xs">Revoke</button>`
                : `<button onclick="tgAuthorize('${c.chat_id}')" class="bg-green-600 text-white px-2 py-1 rounded text-xs">Authorize</button>`}
            </div>
          </div>
        `).join('')}
      `;
    } else {
      chatsEl.innerHTML = '<div class="text-xs text-slate-500 mt-3">Chưa có chat nào. Chat với bot và gõ /start.</div>';
    }
  } catch (e) {
    statusEl.innerHTML = `<div class="text-red-500 text-xs">Lỗi: ${e.message}</div>`;
  }
}

window.tgAuthorize = async (id) => {
  await api(`/settings/telegram/authorize/${id}`, { method: 'POST' });
  loadTelegramStatus();
};
window.tgRevoke = async (id) => {
  await api(`/settings/telegram/revoke/${id}`, { method: 'POST' });
  loadTelegramStatus();
};

const btnTgSave = document.getElementById('btn-tg-save');
if (btnTgSave) {
  btnTgSave.addEventListener('click', async () => {
    const bot_token = document.getElementById('tg-token').value.trim();
    const unlock_code = document.getElementById('tg-unlock').value.trim();
    try {
      await api('/settings/telegram', {
        method: 'POST',
        body: JSON.stringify({ bot_token: bot_token || undefined, unlock_code }),
      });
      document.getElementById('tg-token').value = '';
      alert('Đã lưu. Bot đang khởi động lại (xem status sau vài giây).');
      setTimeout(loadTelegramStatus, 2000);
    } catch (e) {
      alert('Lỗi: ' + e.message);
    }
  });
}

const btnTgTest = document.getElementById('btn-tg-test');
if (btnTgTest) {
  btnTgTest.addEventListener('click', async () => {
    try {
      await api('/settings/telegram/test', { method: 'POST' });
      alert('Đã gửi test message tới các chat đã authorized.');
    } catch (e) {
      alert('Lỗi: ' + e.message);
    }
  });
}

// Booking sync button
const btnBookingSync = document.getElementById('btn-booking-sync');
if (btnBookingSync) {
  btnBookingSync.addEventListener('click', async () => {
    const content = document.getElementById('booking-content').value.trim();
    const status = document.getElementById('booking-status');
    if (!content) {
      status.innerHTML = '<span class="text-red-500">Nhập nội dung trước</span>';
      return;
    }
    status.innerHTML = '<span class="text-slate-500">Đang lưu...</span>';
    try {
      const r = await api('/analytics/booking/sync', {
        method: 'POST',
        body: JSON.stringify({ content, source: 'manual' }),
      });
      status.innerHTML = `<span class="text-green-600">✓ Đã lưu (${r.content_length} ký tự)</span>`;
      await loadBookingLatest();
    } catch (e) {
      status.innerHTML = `<span class="text-red-500">❌ ${e.message}</span>`;
    }
  });
}

// ====== Sprint 8: Booking Config ======
async function loadBookingConfig() {
  try {
    const cfg = await api('/booking/config');
    document.getElementById('bk-hotel-name').value = cfg.hotel_name || '';
    document.getElementById('bk-hotline').value = cfg.hotline || '';
    document.getElementById('bk-address').value = cfg.address || '';
    document.getElementById('bk-maps').value = cfg.google_maps_link || '';
    document.getElementById('bk-checkin-time').value = cfg.checkin_time || '14:00';
    document.getElementById('bk-checkout-time').value = cfg.checkout_time || '12:00';
    document.getElementById('bk-deposit').value = cfg.deposit_percent || 50;
    document.getElementById('bk-cancel-policy').value = cfg.cancellation_policy || '';
    document.getElementById('bk-room-types').value = JSON.stringify(cfg.room_types || {}, null, 2);
    const qrStatus = document.getElementById('bk-qr-status');
    if (cfg.bank_qr_image_id) {
      qrStatus.textContent = `Media ID: ${cfg.bank_qr_image_id}`;
    }
  } catch {}
}

async function loadPendingBookings() {
  const el = document.getElementById('bk-pending-list');
  if (!el) return;
  try {
    const list = await api('/booking/pending');
    if (list.length === 0) {
      el.innerHTML = '<p class="text-slate-500 text-xs">Không có booking nào đang chờ.</p>';
      return;
    }
    const statusLabels = {
      collecting: '📝 Thu thập',
      quoting: '💰 Báo giá',
      awaiting_transfer: '⏳ Chờ CK',
      awaiting_confirm: '🔔 Chờ xác nhận',
    };
    el.innerHTML = list.map((b) => `
      <div class="border rounded-lg p-3">
        <div class="flex justify-between items-start">
          <div>
            <span class="font-semibold">#${b.id}</span>
            <span class="ml-2 text-xs px-2 py-0.5 rounded bg-yellow-100 text-yellow-700">${statusLabels[b.status] || b.status}</span>
          </div>
          <div class="flex gap-1">
            ${b.status === 'awaiting_confirm' ? `
              <button onclick="confirmBookingUI(${b.id})" class="bg-green-600 text-white text-xs px-2 py-1 rounded">Confirm</button>
              <button onclick="rejectBookingUI(${b.id})" class="bg-red-500 text-white text-xs px-2 py-1 rounded">Reject</button>
            ` : ''}
          </div>
        </div>
        <div class="text-xs text-slate-600 mt-1">
          Khách: ${escapeHtml(b.fb_sender_name || b.fb_sender_id)} |
          Phòng: ${b.room_type || '?'} |
          ${b.checkin_date || '?'} → ${b.checkout_date || '?'} |
          ${b.nights} đêm |
          ${(b.total_price || 0).toLocaleString()}₫
        </div>
      </div>
    `).join('');
  } catch {}
}

window.confirmBookingUI = async (id) => {
  const room = prompt('Số phòng:');
  if (room === null) return;
  try {
    await api(`/booking/${id}/confirm`, { method: 'POST', body: JSON.stringify({ room: room || 'N/A' }) });
    alert('Đã xác nhận!');
    loadPendingBookings();
  } catch (e) {
    alert('Lỗi: ' + e.message);
  }
};

window.rejectBookingUI = async (id) => {
  const reason = prompt('Lý do từ chối (tùy chọn):');
  if (reason === null) return;
  try {
    await api(`/booking/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });
    alert('Đã từ chối.');
    loadPendingBookings();
  } catch (e) {
    alert('Lỗi: ' + e.message);
  }
};

const btnBkSave = document.getElementById('btn-bk-save');
if (btnBkSave) {
  btnBkSave.addEventListener('click', async () => {
    const st = document.getElementById('bk-save-status');
    let room_types;
    try {
      room_types = JSON.parse(document.getElementById('bk-room-types').value);
    } catch {
      st.textContent = '❌ JSON loại phòng không hợp lệ';
      st.className = 'text-sm text-red-600';
      return;
    }
    const body = {
      hotel_name: document.getElementById('bk-hotel-name').value.trim(),
      hotline: document.getElementById('bk-hotline').value.trim(),
      address: document.getElementById('bk-address').value.trim(),
      google_maps_link: document.getElementById('bk-maps').value.trim(),
      checkin_time: document.getElementById('bk-checkin-time').value.trim(),
      checkout_time: document.getElementById('bk-checkout-time').value.trim(),
      deposit_percent: parseInt(document.getElementById('bk-deposit').value, 10) || 50,
      cancellation_policy: document.getElementById('bk-cancel-policy').value.trim(),
      room_types,
    };
    try {
      await api('/booking/config', { method: 'POST', body: JSON.stringify(body) });
      st.textContent = '✅ Đã lưu';
      st.className = 'text-sm text-green-600';
      setTimeout(() => (st.textContent = ''), 3000);
    } catch (e) {
      st.textContent = '❌ ' + e.message;
      st.className = 'text-sm text-red-600';
    }
  });
}

const bkQrUpload = document.getElementById('bk-qr-upload');
if (bkQrUpload) {
  bkQrUpload.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    const st = document.getElementById('bk-qr-status');
    st.textContent = 'Đang upload...';
    try {
      const resp = await fetch('/api/booking/bank-image', { method: 'POST', body: fd, credentials: 'include' });
      const r = await resp.json();
      if (!resp.ok) throw new Error(r.error);
      st.textContent = `✅ Media ID: ${r.mediaId}`;
    } catch (err) {
      st.textContent = '❌ ' + err.message;
    }
  });
}

// ====== FB Token Status ======
async function checkTokenStatus() {
  const el = document.getElementById('token-status-list');
  el.innerHTML = '<p class="text-slate-400">Dang kiem tra...</p>';
  try {
    const r = await api('/api/settings/pages/token-status');
    const data = await r.json();
    el.innerHTML = data.length === 0 ? '<p class="text-slate-400">Chua co page nao</p>' :
      data.map(p => `
        <div class="flex justify-between items-center bg-slate-50 rounded p-2">
          <span class="font-semibold">${p.name}</span>
          <span>${p.status}</span>
          <span class="text-xs text-slate-400">${p.days_left >= 0 ? p.days_left + ' ngay' : 'N/A'}</span>
          ${p.is_valid ? `<button onclick="refreshPageToken(${p.page_id})" class="text-xs bg-blue-500 text-white px-2 py-1 rounded">Gia han</button>` : ''}
        </div>`).join('');
  } catch(e) {
    el.innerHTML = '<p class="text-red-500">Loi kiem tra. Kiem tra FB_APP_ID va FB_APP_SECRET.</p>';
  }
}

async function refreshPageToken(pageId) {
  const r = await api('/api/settings/pages/' + pageId + '/refresh-token', 'POST');
  const d = await r.json();
  alert(d.ok ? d.message : 'Loi: ' + d.error);
  checkTokenStatus();
}

async function refreshAllTokens() {
  const r = await api('/api/settings/pages/refresh-all', 'POST');
  const d = await r.json();
  alert(`Gia han: ${d.refreshed} ok, ${d.failed} loi`);
  if (d.errors?.length) alert('Loi:\n' + d.errors.join('\n'));
  checkTokenStatus();
}

// ====== API Keys — All Providers ======
const API_KEY_MAP = {
  'key-anthropic': 'anthropic_api_key',
  'key-deepseek': 'deepseek_api_key',
  'key-openai': 'openai_api_key',
  'key-google': 'google_api_key',
  'key-groq': 'groq_api_key',
  'key-mistral': 'mistral_api_key',
  'key-fal': 'fal_api_key',
  'key-unsplash': 'unsplash_access_key',
};

// Legacy functions kept as no-op shims for backward compat (removed UI)
async function loadAllApiKeys() { /* replaced by loadAllProviderKeys */ }
async function saveAllApiKeys() { /* replaced by per-card btn-save-key handlers */ }

// ====== Sprint 9: OTA Database Config ======
async function loadOtaConfig() {
  try {
    const cfg = await api('/ota/config');
    if (cfg.configured) {
      document.getElementById('ota-host').value = cfg.host || '';
      document.getElementById('ota-port').value = cfg.port || 5432;
      document.getElementById('ota-database').value = cfg.database || '';
      document.getElementById('ota-user').value = cfg.user || '';
      document.getElementById('ota-password').placeholder = '(đã lưu)';
      document.getElementById('ota-ssl').checked = cfg.ssl !== false;
      document.getElementById('ota-status').innerHTML = '🟢 Đã cấu hình';
    }
  } catch (e) { console.warn('loadOtaConfig:', e); }
}

document.getElementById('btn-ota-save')?.addEventListener('click', async () => {
  const st = document.getElementById('ota-status');
  const pw = document.getElementById('ota-password').value;
  if (!pw && !document.getElementById('ota-password').placeholder.includes('đã lưu')) {
    st.textContent = '❌ Cần nhập password'; return;
  }
  st.textContent = '⏳ Đang lưu...';
  try {
    const body = {
      host: document.getElementById('ota-host').value,
      port: document.getElementById('ota-port').value,
      database: document.getElementById('ota-database').value,
      user: document.getElementById('ota-user').value,
      password: pw || undefined,
      ssl: document.getElementById('ota-ssl').checked,
    };
    // Only send password if user typed one
    if (!pw) delete body.password;
    await api('/ota/config', { method: 'POST', body: JSON.stringify(body) });
    st.innerHTML = '✅ Đã lưu!';
  } catch (e) { st.textContent = '❌ ' + e.message; }
});

document.getElementById('btn-ota-test')?.addEventListener('click', async () => {
  const st = document.getElementById('ota-status');
  st.textContent = '⏳ Đang test kết nối...';
  try {
    const r = await api('/ota/test', { method: 'POST' });
    st.innerHTML = r.ok ? `✅ ${r.message} <span class="text-xs text-slate-500">(${escapeHtml((r.version || '').slice(0, 50))})</span>` : `❌ ${r.message}`;
  } catch (e) { st.textContent = '❌ ' + e.message; }
});

// Đợt 4: Enumerate schema
document.getElementById('btn-ota-enum')?.addEventListener('click', async () => {
  const st = document.getElementById('ota-status');
  st.textContent = '⏳ Đang liệt kê schema...';
  try {
    const r = await api('/ota/schema');
    if (!r.ok) { st.textContent = '❌ ' + (r.error || 'lỗi'); return; }
    renderOtaSchema(r.tables, r.views);
    st.innerHTML = `✅ ${r.tables.length} tables + ${r.views.length} views`;
  } catch (e) { st.textContent = '❌ ' + e.message; }
});

function isLikelyBotView(name, cols) {
  const n = (name || '').toLowerCase();
  const colJoin = (cols || []).join(' ').toLowerCase();
  if (/bot|marketing|mkt|sonder|public|v_|preview/.test(n)) return true;
  if (/summary|description|usp|brand|ai_|profile/.test(colJoin)) return true;
  return false;
}

function renderOtaSchema(tables, views) {
  document.getElementById('ota-tables-count').textContent = '(' + tables.length + ')';
  document.getElementById('ota-views-count').textContent = '(' + views.length + ')';

  // Views rendered FIRST with highlighting for marketing candidates
  const vBox = document.getElementById('ota-views');
  if (!views.length) {
    vBox.innerHTML = '<div class="text-slate-400">Không có view nào.</div>';
  } else {
    vBox.innerHTML = views.map(v => {
      const botLike = isLikelyBotView(v.name, v.columns);
      const bg = botLike ? 'bg-emerald-50 border-emerald-300' : 'bg-slate-50 border-slate-200';
      const badge = botLike ? '<span class="text-[10px] bg-emerald-600 text-white px-1 rounded">BOT?</span>' : '';
      return `<div class="${bg} border rounded p-2 cursor-pointer hover:shadow-sm ota-view-item" data-schema="${escapeHtml(v.schema)}" data-name="${escapeHtml(v.name)}">
        <div class="flex items-center gap-1 font-semibold text-slate-800">${badge} ${escapeHtml(v.schema)}.${escapeHtml(v.name)}</div>
        <div class="text-[10px] text-slate-500 mt-0.5">${(v.columns || []).length} cols: ${escapeHtml((v.columns || []).slice(0, 8).join(', '))}${(v.columns || []).length > 8 ? '...' : ''}</div>
      </div>`;
    }).join('');
  }

  const tBox = document.getElementById('ota-tables');
  if (!tables.length) {
    tBox.innerHTML = '<div class="text-slate-400">Không có table nào.</div>';
  } else {
    tBox.innerHTML = tables.map(t => `<div class="bg-slate-50 border border-slate-200 rounded p-2 cursor-pointer hover:shadow-sm ota-view-item" data-schema="${escapeHtml(t.schema)}" data-name="${escapeHtml(t.name)}">
      <div class="font-semibold text-slate-800">${escapeHtml(t.schema)}.${escapeHtml(t.name)} <span class="text-slate-500 text-[10px] font-normal">${t.row_count ? (+t.row_count).toLocaleString() + ' rows' : ''}</span></div>
      <div class="text-[10px] text-slate-500 mt-0.5">${(t.columns || []).length} cols: ${escapeHtml((t.columns || []).slice(0, 6).join(', '))}${(t.columns || []).length > 6 ? '...' : ''}</div>
    </div>`).join('');
  }

  // Wire click to sample
  document.querySelectorAll('.ota-view-item').forEach(el => {
    el.addEventListener('click', () => otaSample(el.dataset.schema, el.dataset.name));
  });
}

async function otaSample(schema, name) {
  const box = document.getElementById('ota-sample');
  const nameEl = document.getElementById('ota-sample-name');
  const dataEl = document.getElementById('ota-sample-data');
  box.classList.remove('hidden');
  nameEl.textContent = schema + '.' + name;
  dataEl.textContent = '⏳ Đang lấy mẫu...';
  try {
    const r = await api('/ota/sample', { method: 'POST', body: JSON.stringify({ schema, name, limit: 3 }) });
    if (r.ok) dataEl.textContent = JSON.stringify(r.rows, null, 2);
    else dataEl.textContent = '❌ ' + (r.error || 'lỗi');
  } catch (e) { dataEl.textContent = '❌ ' + e.message; }
}

document.getElementById('ota-sample-close')?.addEventListener('click', () => {
  document.getElementById('ota-sample').classList.add('hidden');
});

// ═══════════════════════════════════════════════════════════
// Bot Monitor dashboard
// ═══════════════════════════════════════════════════════════
async function loadBotMonitor() {
  const days = document.getElementById('bm-days')?.value || '7';
  await Promise.all([
    bmLoadOverview(days),
    bmLoadIntents(days),
    bmLoadProblems(days),
    bmLoadProviders(days),
    bmLoadHeatmap(days),
    bmLoadLowConfidence(days),
  ]);
}

// v12: Intent confidence heatmap
async function bmLoadHeatmap(days) {
  try {
    const r = await api('/bot-monitor/confidence-heatmap?days=' + days);
    document.getElementById('bm-heatmap-total').textContent = r.total_classifications + ' classifications';
    const box = document.getElementById('bm-heatmap');
    if (!r.heatmap?.length) {
      box.innerHTML = '<div class="text-slate-400 text-xs p-4">Chưa có data.</div>';
      return;
    }
    // Find max count for color scaling
    let maxCount = 1;
    r.heatmap.forEach(row => row.buckets.forEach(b => { if (b.count > maxCount) maxCount = b.count; }));

    // Render table
    box.innerHTML = `<table class="w-full text-xs border-collapse">
      <thead>
        <tr class="border-b border-slate-300">
          <th class="text-left py-2 pr-2 font-semibold">Intent</th>
          <th class="text-right py-2 px-2 font-semibold text-slate-600">Total</th>
          <th class="text-right py-2 px-2 font-semibold text-slate-600">LLM / Rule</th>
          <th class="text-right py-2 px-2 font-semibold text-slate-600">Avg conf</th>
          ${r.buckets.map(b => `<th class="text-center py-2 px-1 font-semibold text-slate-600" style="min-width: 70px;">${b.label}<br><span class="text-[9px] font-mono font-normal text-slate-400">${b.key}</span></th>`).join('')}
        </tr>
      </thead>
      <tbody>${r.heatmap.map(row => {
        const lowConf = (row.buckets[0].count + row.buckets[1].count) / row.total;
        const warnBadge = lowConf > 0.3 ? ' <span class="text-rose-600 text-[10px]">⚠ lowconf</span>' : '';
        return `<tr class="border-b border-slate-100">
          <td class="py-1 pr-2 font-mono font-medium">${escapeHtml(row.intent)}${warnBadge}</td>
          <td class="py-1 px-2 text-right">${row.total}</td>
          <td class="py-1 px-2 text-right text-slate-500">${row.llm_count}/${row.rule_count}</td>
          <td class="py-1 px-2 text-right font-semibold ${row.avg_confidence < 0.5 ? 'text-rose-600' : row.avg_confidence < 0.7 ? 'text-amber-600' : 'text-emerald-600'}">${row.avg_confidence.toFixed(2)}</td>
          ${row.buckets.map(b => {
            if (b.count === 0) return '<td class="py-1 px-1 text-center text-slate-300">·</td>';
            const intensity = Math.min(1, b.count / maxCount);
            // Color gradient by bucket (red→orange→yellow→green→emerald)
            const bg = b.key === '0.00-0.30' ? `rgba(244, 63, 94, ${0.2 + intensity * 0.7})`   // rose
              : b.key === '0.30-0.50' ? `rgba(251, 146, 60, ${0.2 + intensity * 0.7})`        // orange
              : b.key === '0.50-0.70' ? `rgba(250, 204, 21, ${0.2 + intensity * 0.7})`        // yellow
              : b.key === '0.70-0.90' ? `rgba(134, 239, 172, ${0.2 + intensity * 0.7})`       // green-300
              : `rgba(16, 185, 129, ${0.2 + intensity * 0.7})`;                                // emerald
            return `<td class="py-1 px-1 text-center font-bold" style="background-color: ${bg};">${b.count}</td>`;
          }).join('')}
        </tr>`;
      }).join('')}</tbody>
    </table>`;
  } catch (e) { console.warn('bm heatmap:', e.message); }
}

async function bmLoadLowConfidence(days) {
  const maxConf = document.getElementById('bm-lowconf-max')?.value || '0.6';
  document.getElementById('bm-lowconf-threshold-label').textContent = maxConf;
  try {
    const r = await api(`/bot-monitor/low-confidence?days=${days}&max_conf=${maxConf}&limit=30`);
    const box = document.getElementById('bm-lowconf');
    if (!r.items?.length) {
      box.innerHTML = '<div class="text-emerald-600 text-xs py-2">✓ Không có tin nhắn nào có confidence thấp.</div>';
      return;
    }
    box.innerHTML = r.items.map(it => {
      const confColor = it.confidence < 0.4 ? 'bg-rose-100 text-rose-700'
        : it.confidence < 0.55 ? 'bg-amber-100 text-amber-700'
        : 'bg-yellow-100 text-yellow-700';
      return `<div class="border border-slate-200 rounded p-2 bg-slate-50">
        <div class="flex items-center gap-2 flex-wrap mb-1">
          <span class="${confColor} px-2 py-0.5 rounded font-mono text-[10px] font-bold">conf ${it.confidence.toFixed(2)}</span>
          <span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 rounded">${escapeHtml(it.intent)}</span>
          <span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 rounded">src=${escapeHtml(it.source)}</span>
          <span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 rounded">handler=${escapeHtml(it.handler)}</span>
          <span class="text-[10px] text-slate-400">${formatRelTime(it.ts)}</span>
        </div>
        ${it.user_msg ? `<div class="text-xs text-slate-800 mb-1">👤 <b>${escapeHtml(it.user_msg.slice(0, 200))}</b></div>` : ''}
        ${it.bot_reply ? `<div class="text-xs text-blue-600">🤖 ${escapeHtml(it.bot_reply.slice(0, 200))}</div>` : ''}
        ${it.user_msg ? `<button class="lowconf-add bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] px-2 py-0.5 rounded mt-1" data-q="${escapeHtml(it.user_msg)}" data-intent="${escapeHtml(it.intent)}">➕ Thêm training</button>` : ''}
      </div>`;
    }).join('');
    // Wire add buttons
    box.querySelectorAll('.lowconf-add').forEach(btn => {
      btn.addEventListener('click', async () => {
        const q = btn.dataset.q;
        const intent = btn.dataset.intent;
        const response = prompt(`Soạn câu trả lời chuẩn cho:\n"${q}"\n\n(Admin nhập để bot học trả lời tốt hơn lần sau)`);
        if (!response || response.trim().length < 3) return;
        try {
          await api('/training/discover-faqs/add', {
            method: 'POST',
            body: JSON.stringify({
              question: q,
              response: response.trim(),
              intent_category: intent,
              notes: 'From low-confidence classification',
            }),
          });
          alert('✓ Đã thêm vào training (tier=approved).');
          bmLoadLowConfidence(days);
        } catch (e) { alert('Lỗi: ' + e.message); }
      });
    });
  } catch (e) { console.warn('bm lowconf:', e.message); }
}

document.getElementById('bm-lowconf-max')?.addEventListener('change', () => {
  const days = document.getElementById('bm-days')?.value || '7';
  bmLoadLowConfidence(days);
});

async function bmLoadOverview(days) {
  try {
    const r = await api('/bot-monitor/overview?days=' + days);
    const kpi = document.getElementById('bm-kpi');
    kpi.innerHTML = [
      bmCard('💬 Tin nhắn', r.messages.total.toLocaleString(), `${r.messages.unique_users} users · ${r.messages.last_24h} in 24h`, 'bg-blue-50 text-blue-700'),
      bmCard('💾 Cache hit rate', (r.cache.hit_rate * 100).toFixed(1) + '%', `${r.cache.hits} hits (saved LLM)`, 'bg-emerald-50 text-emerald-700'),
      bmCard('📞 SĐT thu', r.conversions.phones, 'conversions', 'bg-amber-50 text-amber-700'),
      bmCard('💰 AI cost', '$' + r.ai_cost.cost_usd.toFixed(4), `${r.ai_cost.calls} calls · ${r.ai_cost.tokens.toLocaleString()} tok`, 'bg-indigo-50 text-indigo-700'),
      bmCard('🎓 Training pending', r.training.pending, `${r.training.approved_or_trusted} approved`, 'bg-purple-50 text-purple-700'),
    ].join('');
  } catch (e) { console.warn('bm overview:', e.message); }
}

function bmCard(label, value, sub, bg) {
  return `<div class="${bg || 'bg-white'} rounded-lg p-3 border">
    <div class="text-[10px] uppercase opacity-70">${label}</div>
    <div class="text-2xl font-bold">${value}</div>
    <div class="text-[10px] opacity-60 mt-1">${sub || ''}</div>
  </div>`;
}

async function bmLoadIntents(days) {
  try {
    const r = await api('/bot-monitor/intents?days=' + days);
    const box = document.getElementById('bm-intents');
    if (!r.intents?.length) {
      box.innerHTML = '<div class="text-slate-400">Chưa có dữ liệu.</div>';
      return;
    }
    const max = Math.max(...r.intents.map(i => i.n));
    box.innerHTML = r.intents.map(i => {
      const pct = (i.n / max) * 100;
      const bad = ['negative_phone_request', 'auto_handoff', 'bot_paused'].includes(i.intent);
      const barColor = bad ? 'bg-rose-400' : 'bg-emerald-500';
      return `<div class="flex items-center gap-2">
        <span class="w-32 truncate font-mono ${bad ? 'text-rose-700' : 'text-slate-700'}">${escapeHtml(i.intent)}</span>
        <div class="flex-1 bg-slate-100 rounded-full h-4 relative">
          <div class="${barColor} h-4 rounded-full" style="width: ${pct}%"></div>
          <span class="absolute left-2 top-0 text-[10px] leading-4 font-semibold">${i.n}</span>
        </div>
      </div>`;
    }).join('');
  } catch (e) { console.warn('bm intents:', e.message); }
}

async function bmLoadProblems(days) {
  try {
    const r = await api('/bot-monitor/problems?days=' + days);
    // Problem intents summary
    const pBox = document.getElementById('bm-problems');
    pBox.innerHTML = r.problem_intents?.length
      ? r.problem_intents.map(p => `<div class="flex justify-between bg-rose-50 border border-rose-200 px-2 py-1 rounded">
          <span class="font-mono text-rose-700">${escapeHtml(p.intent)}</span>
          <span class="font-bold text-rose-700">${p.n}</span>
        </div>`).join('')
      : '<div class="text-emerald-600">✓ Không có vấn đề nào!</div>';

    // Repeater users
    const rBox = document.getElementById('bm-repeaters');
    rBox.innerHTML = r.confused_users?.length
      ? r.confused_users.map(u => `<div class="bg-amber-50 border border-amber-200 px-2 py-1 rounded">
          <div class="font-mono text-amber-800">${escapeHtml(u.sender_id.slice(-10))}</div>
          <div class="text-amber-700">${u.total_msgs} msgs · ${u.unique_msgs} unique (${Math.round(u.unique_msgs/u.total_msgs*100)}% diversity)</div>
        </div>`).join('')
      : '<div class="text-emerald-600">✓ Không có user nào hỏi lặp bất thường.</div>';

    // Recent examples
    const eBox = document.getElementById('bm-examples');
    eBox.innerHTML = r.recent_examples?.length
      ? r.recent_examples.map(e => `<div class="bg-slate-50 border border-slate-200 p-2 rounded">
          <div class="font-mono text-[10px] text-rose-600">${escapeHtml(e.intent)} · ${formatRelTime(e.created_at)}</div>
          ${e.user_msg ? `<div class="text-slate-700 mt-1">👤 ${escapeHtml(e.user_msg.slice(0, 100))}</div>` : ''}
          <div class="text-blue-700 mt-1">🤖 ${escapeHtml((e.bot_msg || '').slice(0, 100))}</div>
        </div>`).join('')
      : '<div class="text-slate-400">Không có ví dụ.</div>';
  } catch (e) { console.warn('bm problems:', e.message); }
}

async function bmLoadProviders(days) {
  try {
    const r = await api('/bot-monitor/providers?days=' + days);
    const box = document.getElementById('bm-providers');
    if (!r.providers?.length) {
      box.innerHTML = '<div class="text-slate-400 text-xs">Chưa có dữ liệu AI usage.</div>';
      return;
    }
    box.innerHTML = `<table class="w-full text-xs">
      <thead class="text-slate-500"><tr>
        <th class="text-left font-normal py-1">Provider</th>
        <th class="text-left font-normal py-1">Model</th>
        <th class="text-right font-normal py-1">Calls</th>
        <th class="text-right font-normal py-1">Fails</th>
        <th class="text-right font-normal py-1">In tok</th>
        <th class="text-right font-normal py-1">Out tok</th>
        <th class="text-right font-normal py-1">Cost</th>
      </tr></thead>
      <tbody>${r.providers.map(p => `<tr class="border-t border-slate-100">
        <td class="py-1 font-mono">${escapeHtml(p.provider || '-')}</td>
        <td class="py-1 font-mono text-[10px]">${escapeHtml(p.model || '-')}</td>
        <td class="py-1 text-right">${(p.calls || 0).toLocaleString()}</td>
        <td class="py-1 text-right ${p.failures > 0 ? 'text-rose-600' : ''}">${p.failures || 0}</td>
        <td class="py-1 text-right">${(p.in_tok || 0).toLocaleString()}</td>
        <td class="py-1 text-right">${(p.out_tok || 0).toLocaleString()}</td>
        <td class="py-1 text-right font-semibold">$${(p.cost_usd || 0).toFixed(4)}</td>
      </tr>`).join('')}</tbody>
    </table>`;
  } catch (e) { console.warn('bm providers:', e.message); }
}

document.getElementById('bm-days')?.addEventListener('change', loadBotMonitor);
document.getElementById('bm-refresh')?.addEventListener('click', loadBotMonitor);
setInterval(() => {
  if (document.visibilityState === 'visible' && !document.querySelector('[data-panel="botmonitor"].hidden')) {
    loadBotMonitor();  // Auto-refresh mỗi 60s khi đang xem tab
  }
}, 60_000);

// ───── OTA Push API admin ─────
async function loadOtaPushSecretStatus() {
  try {
    const r = await api('/ota/push/admin/secret');
    const el = document.getElementById('ota-push-secret-status');
    if (el) {
      el.innerHTML = r.configured
        ? `<span class="text-emerald-600">🟢 Đã cấu hình</span> <span class="font-mono">${escapeHtml(r.masked)}</span>`
        : `<span class="text-amber-600">⚠️ Chưa cấu hình — OTA sẽ được bot bypass HMAC check</span>`;
    }
  } catch (e) { console.warn('push secret fail:', e.message); }
}

document.getElementById('btn-ota-push-save')?.addEventListener('click', async () => {
  const secret = document.getElementById('ota-push-secret-input').value.trim();
  if (secret.length < 16) return alert('Secret phải ≥ 16 ký tự');
  try {
    const r = await api('/ota/push/admin/secret', { method: 'POST', body: JSON.stringify({ secret }) });
    alert('✓ Đã lưu secret. Masked: ' + r.masked);
    document.getElementById('ota-push-secret-input').value = '';
    loadOtaPushSecretStatus();
  } catch (e) { alert('Lỗi: ' + e.message); }
});

document.getElementById('btn-ota-push-generate')?.addEventListener('click', async () => {
  if (!confirm('Generate random secret mới? Secret cũ sẽ BỊ THAY — OTA dev phải update lại.')) return;
  try {
    const r = await api('/ota/push/admin/generate-secret', { method: 'POST' });
    document.getElementById('ota-push-secret-input').value = r.secret;
    alert('✓ Secret mới:\n\n' + r.secret + '\n\nCOPY + gửi cho OTA dev ngay! Sẽ bị che sau khi reload.');
    loadOtaPushSecretStatus();
  } catch (e) { alert('Lỗi: ' + e.message); }
});

document.getElementById('btn-ota-push-ping')?.addEventListener('click', async () => {
  const out = document.getElementById('ota-push-result');
  out.classList.remove('hidden');
  out.textContent = '⏳ Pinging...';
  try {
    const r = await fetch('/api/ota/push/ping');   // unauthenticated public endpoint
    const j = await r.json();
    out.textContent = JSON.stringify(j, null, 2);
  } catch (e) { out.textContent = '❌ ' + e.message; }
});

document.getElementById('btn-ota-push-log')?.addEventListener('click', async () => {
  const box = document.getElementById('ota-push-log-box');
  box.innerHTML = '<div class="text-slate-400">Đang tải...</div>';
  try {
    const r = await api('/ota/push/admin/log');
    if (!r.entries?.length) {
      box.innerHTML = '<div class="text-slate-400 py-2">Chưa có push request nào từ OTA.</div>';
      return;
    }
    box.innerHTML = `<table class="w-full text-xs">
      <thead class="text-slate-500"><tr>
        <th class="text-left font-normal py-1">Thời gian</th>
        <th class="text-left font-normal py-1">Status</th>
        <th class="text-right font-normal py-1">Total</th>
        <th class="text-right font-normal py-1">OK</th>
        <th class="text-right font-normal py-1">Fail</th>
        <th class="text-right font-normal py-1">Duration</th>
      </tr></thead>
      <tbody>${r.entries.map(e => `<tr class="border-t border-slate-100">
        <td class="py-1 font-mono">${formatRelTime(e.started_at)}</td>
        <td class="py-1">${e.status === 'completed' ? '<span class="text-emerald-600">✓ ' : e.status === 'partial' ? '<span class="text-amber-600">⚠ ' : '<span class="text-rose-600">✗ '}${e.status}</span></td>
        <td class="py-1 text-right">${e.hotels_total || 0}</td>
        <td class="py-1 text-right text-emerald-600">${e.hotels_ok || 0}</td>
        <td class="py-1 text-right text-rose-600">${e.hotels_failed || 0}</td>
        <td class="py-1 text-right">${e.duration_ms || 0}ms</td>
      </tr>`).join('')}</tbody>
    </table>`;
  } catch (e) { box.innerHTML = `<div class="text-rose-600">${escapeHtml(e.message)}</div>`; }
});

// Load secret status khi vào tab
const _origOtaLoad = window.loadOtaConfig;
window.loadOtaConfig = async function() {
  if (_origOtaLoad) await _origOtaLoad();
  loadOtaPushSecretStatus();
  // Auto-load push log
  setTimeout(() => document.getElementById('btn-ota-push-log')?.click(), 300);
};

document.getElementById('btn-ota-hotels')?.addEventListener('click', async () => {
  const container = document.getElementById('ota-hotels-list');
  container.textContent = '⏳ Đang tải...';
  try {
    const hotels = await api('/ota/hotels');
    if (!hotels.length) { container.textContent = 'Không có hotel nào.'; return; }
    container.innerHTML = `<table class="w-full text-xs border-collapse mt-2">
      <tr class="bg-slate-100"><th class="p-2 text-left">ID</th><th class="p-2 text-left">Tên</th><th class="p-2 text-left">Thành phố</th><th class="p-2 text-left">⭐</th><th class="p-2 text-left">SĐT</th><th class="p-2">Trạng thái</th></tr>
      ${hotels.map(h => `<tr class="border-t">
        <td class="p-2 font-mono">${h.id}</td>
        <td class="p-2 font-semibold">${h.name}</td>
        <td class="p-2">${h.city || '-'}</td>
        <td class="p-2">${h.star_rating || '-'}</td>
        <td class="p-2">${h.phone || '-'}</td>
        <td class="p-2 text-center"><span class="px-2 py-0.5 rounded text-xs ${h.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-slate-100'}">${h.status}</span></td>
      </tr>`).join('')}
    </table>`;
  } catch (e) { container.textContent = '❌ ' + e.message; }
});

// ====== Sprint 9: Hotel Telegram Config ======
async function loadHotelTelegramList() {
  try {
    const configs = await api('/hotel-telegram');
    const container = document.getElementById('hotel-tg-list');
    if (!container) return;
    if (!configs.length) {
      container.innerHTML = '<p class="text-xs text-slate-400">Chưa có khách sạn nào setup Telegram riêng.</p>';
      return;
    }
    container.innerHTML = configs.map(c => `
      <div class="flex items-center justify-between bg-slate-50 rounded-lg p-3 border">
        <div>
          <span class="font-semibold text-sm">${c.page_name}</span>
          <span class="text-xs ml-2 ${c.enabled ? 'text-green-600' : 'text-red-500'}">${c.enabled ? '🟢 ON' : '🔴 OFF'}</span>
          ${c.bot_username ? `<span class="text-xs text-blue-600 ml-2">@${c.bot_username}</span>` : ''}
          ${c.telegram_group_id ? `<span class="text-xs text-slate-400 ml-2">Group: ${c.telegram_group_id}</span>` : ''}
        </div>
        <div class="flex gap-1">
          <button onclick="testHotelTg(${c.page_id})" class="text-xs bg-green-100 text-green-700 px-2 py-1 rounded">🧪 Test</button>
          <button onclick="toggleHotelTg(${c.page_id}, ${c.enabled ? 0 : 1})" class="text-xs ${c.enabled ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'} px-2 py-1 rounded">${c.enabled ? 'Tắt' : 'Bật'}</button>
          <button onclick="deleteHotelTg(${c.page_id})" class="text-xs bg-red-100 text-red-700 px-2 py-1 rounded">🗑️</button>
        </div>
      </div>
    `).join('');
  } catch (e) { console.warn('loadHotelTelegramList:', e); }
}

async function loadHotelTgPageSelect() {
  const sel = document.getElementById('htg-page-select');
  if (!sel || !state.pages.length) return;
  sel.innerHTML = state.pages.map(p => `<option value="${p.id}">${p.name} (ID: ${p.id})</option>`).join('');
}

document.getElementById('btn-htg-save')?.addEventListener('click', async () => {
  const st = document.getElementById('htg-status');
  const pageId = document.getElementById('htg-page-select')?.value;
  const token = document.getElementById('htg-token')?.value?.trim();
  const groupId = document.getElementById('htg-group-id')?.value?.trim();
  if (!pageId || !token) { st.textContent = '❌ Cần chọn page và nhập token'; return; }
  st.textContent = '⏳ Đang kết nối...';
  try {
    const r = await api(`/hotel-telegram/${pageId}`, {
      method: 'POST',
      body: JSON.stringify({ telegram_bot_token: token, telegram_group_id: groupId }),
    });
    st.innerHTML = `✅ Kết nối @${r.bot_username}` + (r.warning ? ` ⚠️ ${r.warning}` : '');
    document.getElementById('htg-token').value = '';
    document.getElementById('htg-group-id').value = '';
    loadHotelTelegramList();
  } catch (e) { st.textContent = '❌ ' + e.message; }
});

document.getElementById('btn-htg-test')?.addEventListener('click', async () => {
  const pageId = document.getElementById('htg-page-select')?.value;
  if (!pageId) return;
  const st = document.getElementById('htg-status');
  try {
    const r = await api(`/hotel-telegram/${pageId}/test`, { method: 'POST' });
    st.textContent = r.ok ? '✅ Đã gửi test!' : '❌ ' + r.message;
  } catch (e) { st.textContent = '❌ ' + e.message; }
});

async function testHotelTg(pageId) {
  try {
    const r = await api(`/hotel-telegram/${pageId}/test`, { method: 'POST' });
    alert(r.ok ? 'Đã gửi test!' : r.message);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function toggleHotelTg(pageId, enabled) {
  try {
    await api(`/hotel-telegram/${pageId}/toggle`, { method: 'POST', body: JSON.stringify({ enabled }) });
    loadHotelTelegramList();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function deleteHotelTg(pageId) {
  if (!confirm('Xoá cấu hình Telegram cho page này?')) return;
  try {
    await api(`/hotel-telegram/${pageId}`, { method: 'DELETE' });
    loadHotelTelegramList();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

// Load hotel telegram when settings tab opens
const origShowTab = window.showTab;
if (typeof origShowTab === 'function') {
  window.showTab = function(tab) {
    origShowTab(tab);
    if (tab === 'settings') { loadHotelTelegramList(); loadHotelTgPageSelect(); }
  };
} else {
  // Hook into tab switching via nav buttons
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.tab === 'settings') {
        setTimeout(() => { loadOtaConfig(); loadHotelTelegramList(); loadHotelTgPageSelect(); loadAllApiKeys(); }, 100);
      }
    });
  });
}

// ====== DASHBOARD ======
async function loadDashboard() {
  try {
    // Load stats, onboarding, plan in parallel
    const [statsRes, obRes, planRes] = await Promise.all([
      api('/api/monitoring/overview?days=7').catch(() => null),
      api('/api/onboarding/status').catch(() => null),
      api('/api/subscription/current').catch(() => null),
    ]);

    // Stats cards
    if (statsRes) {
      const s = await statsRes.json();
      document.getElementById('dash-stats').innerHTML = `
        <div class="bg-white rounded-xl shadow p-4 text-center">
          <div class="text-2xl font-bold">${s.posts?.published || 0}</div>
          <div class="text-xs text-slate-500">Bai da dang</div>
        </div>
        <div class="bg-white rounded-xl shadow p-4 text-center">
          <div class="text-2xl font-bold">${s.replies?.total || 0}</div>
          <div class="text-xs text-slate-500">Tin da tra loi</div>
        </div>
        <div class="bg-white rounded-xl shadow p-4 text-center">
          <div class="text-2xl font-bold">${s.ai?.total_calls || 0}</div>
          <div class="text-xs text-slate-500">AI calls</div>
        </div>
        <div class="bg-white rounded-xl shadow p-4 text-center">
          <div class="text-2xl font-bold">$${s.ai?.estimated_cost_usd || 0}</div>
          <div class="text-xs text-slate-500">Chi phi AI</div>
        </div>`;
    }

    // Onboarding
    if (obRes) {
      const ob = await obRes.json();
      const obEl = document.getElementById('dash-onboarding');
      if (ob.progress >= 100) {
        obEl.classList.add('hidden');
      } else {
        obEl.classList.remove('hidden');
        document.getElementById('dash-ob-pct').textContent = ob.progress + '%';
        document.getElementById('dash-ob-bar').style.width = ob.progress + '%';
        const labels = { hotel_info: '🏨 Hotel', fb_page: '📘 FB Page', telegram: '📱 Telegram', chatbot: '🤖 Chatbot', autopilot: '🚀 Autopilot', wiki: '📚 Wiki' };
        document.getElementById('dash-ob-steps').innerHTML = Object.entries(ob.steps).map(([k, v]) =>
          `<span class="${v ? 'text-green-600' : 'text-slate-400'}">${v ? '✅' : '⬜'} ${labels[k] || k}</span>`
        ).join('');
      }
    }

    // Plan
    if (planRes) {
      const p = await planRes.json();
      document.getElementById('dash-plan').innerHTML = `
        <div class="flex justify-between items-center">
          <div>
            <span class="text-sm text-slate-500">Goi hien tai</span>
            <span class="ml-2 font-bold text-blue-600 uppercase">${p.plan}</span>
          </div>
          <div class="text-sm text-right text-slate-500">
            Bai: ${p.usage?.posts_today || 0}/${p.limits?.max_posts_per_day || 0} |
            AI: ${p.usage?.ai_calls_today || 0}/${p.limits?.ai_calls_per_day || 0} |
            Pages: ${p.usage?.pages || 0}/${p.limits?.max_pages || 0}
          </div>
        </div>`;
    }

    // Recent posts
    try {
      const postsRes = await api('/api/posts');
      const posts = await postsRes.json();
      document.getElementById('dash-recent-posts').innerHTML = posts.slice(0, 8).map(p =>
        `<div class="flex justify-between border-b pb-1">
          <span class="truncate flex-1">${(p.content || '').slice(0, 50)}...</span>
          <span class="${p.status === 'published' ? 'text-green-600' : p.status === 'failed' ? 'text-red-500' : 'text-yellow-600'} text-xs">${p.status}</span>
        </div>`).join('') || '<p class="text-slate-400">Chua co bai dang</p>';
    } catch(e) {}

    // Recent replies
    try {
      const repliesRes = await api('/api/auto-reply/log');
      const replies = await repliesRes.json();
      document.getElementById('dash-recent-replies').innerHTML = replies.slice(0, 8).map(r =>
        `<div class="border-b pb-1 truncate">${r.sender_name || 'User'}: ${(r.message || '').slice(0, 40)}</div>`
      ).join('') || '<p class="text-slate-400">Chua co tin nhan</p>';
    } catch(e) {}

    // Errors (admin)
    try {
      const errRes = await api('/api/monitoring/errors?limit=5');
      const errs = await errRes.json();
      if (errs.length > 0) {
        document.getElementById('dash-errors').classList.remove('hidden');
        document.getElementById('dash-error-list').innerHTML = errs.map(e =>
          `<div class="text-red-600">${new Date(e.created_at).toLocaleDateString()}: ${e.error || 'Unknown'}</div>`
        ).join('');
      }
    } catch(e) {}
  } catch(e) {
    console.error('Dashboard load error:', e);
  }
}

// ====== ONBOARDING ======
async function loadOnboarding() {
  try {
    const res = await api('/api/onboarding/status');
    const data = await res.json();
    document.getElementById('ob-progress-text').textContent = data.progress + '%';
    document.getElementById('ob-progress-bar').style.width = data.progress + '%';

    const stepLabels = {
      hotel_info: '🏨 Thong tin khach san',
      fb_page: '📘 Ket noi Facebook Page',
      telegram: '📱 Thiet lap Telegram',
      chatbot: '🤖 Cau hinh Chatbot',
      autopilot: '🚀 Bat Autopilot',
      wiki: '📚 Tao kien thuc AI',
      room_images: '📸 Import anh phong tu OTA',
    };

    const stepsHtml = Object.entries(data.steps).map(([key, done]) => `
      <div class="bg-white rounded-xl shadow p-4 flex items-center justify-between cursor-pointer hover:bg-slate-50"
           onclick="showObStep('${key}', ${done})">
        <span>${stepLabels[key] || key}</span>
        <span class="${done ? 'text-green-600' : 'text-slate-400'}">${done ? '✅' : '⬜'}</span>
      </div>
    `).join('');
    document.getElementById('ob-steps').innerHTML = stepsHtml;

    if (data.progress === 100) {
      document.getElementById('ob-steps').innerHTML += `
        <button onclick="completeOnboarding()" class="w-full bg-green-600 text-white py-3 rounded-xl font-bold text-lg mt-4">
          ✅ Kich hoat khach san
        </button>`;
    }
  } catch(e) {
    document.getElementById('ob-steps').innerHTML = '<p class="text-red-500">Loi tai onboarding</p>';
  }
}

function showObStep(step, done) {
  const container = document.getElementById('ob-actions');
  const title = document.getElementById('ob-action-title');
  const form = document.getElementById('ob-action-form');
  container.classList.remove('hidden');

  const forms = {
    fb_page: `
      <input id="ob-fb-page-id" placeholder="Page ID" class="w-full border rounded px-3 py-2 mb-2 text-sm" />
      <input id="ob-fb-token" type="password" placeholder="Access Token" class="w-full border rounded px-3 py-2 mb-2 text-sm" />
      <input id="ob-fb-name" placeholder="Ten Page (tuy chon)" class="w-full border rounded px-3 py-2 mb-2 text-sm" />
      <button onclick="obConnectFB()" class="bg-blue-600 text-white px-4 py-2 rounded text-sm">Ket noi</button>
      <span id="ob-fb-status" class="text-sm ml-2"></span>`,
    telegram: `
      <input id="ob-tg-token" placeholder="Bot Token (tu @BotFather)" class="w-full border rounded px-3 py-2 mb-2 text-sm" />
      <input id="ob-tg-group" placeholder="Group ID (tuy chon)" class="w-full border rounded px-3 py-2 mb-2 text-sm" />
      <button onclick="obConnectTG()" class="bg-blue-600 text-white px-4 py-2 rounded text-sm">Ket noi</button>
      <span id="ob-tg-status" class="text-sm ml-2"></span>`,
    chatbot: `
      <label class="flex items-center gap-2">
        <input type="checkbox" id="ob-chatbot-on" ${done ? 'checked' : ''} />
        <span>Bat tu dong tra loi tin nhan</span>
      </label>
      <button onclick="obSetChatbot()" class="mt-3 bg-blue-600 text-white px-4 py-2 rounded text-sm">Luu</button>`,
    autopilot: `
      <label class="flex items-center gap-2 mb-2">
        <input type="checkbox" id="ob-autopilot-on" ${done ? 'checked' : ''} />
        <span>Bat autopilot dang bai tu dong</span>
      </label>
      <input id="ob-ap-times" placeholder="Gio dang (VD: 08:00,12:00,18:00)" class="w-full border rounded px-3 py-2 mb-2 text-sm" />
      <button onclick="obSetAutopilot()" class="bg-blue-600 text-white px-4 py-2 rounded text-sm">Luu</button>`,
    wiki: `
      <p class="text-sm mb-3">Tu dong tao kien thuc AI tu du lieu OTA (phong, gia, tien ich...)</p>
      <button onclick="obInitWiki()" class="bg-blue-600 text-white px-4 py-2 rounded text-sm">Tao kien thuc</button>
      <span id="ob-wiki-status" class="text-sm ml-2"></span>`,
    hotel_info: `<p class="text-green-600">Thong tin khach san da duoc tu dong lay tu OTA.</p>`,
    room_images: `
      <p class="text-sm mb-3">Tu dong tai ve toan bo anh phong tu OTA DB → luu vao Media → bot gui khach khi can.</p>
      <button onclick="obImportRoomImages()" class="bg-blue-600 text-white px-4 py-2 rounded text-sm">📥 Import ngay</button>
      <span id="ob-rooms-status" class="text-sm ml-2"></span>`,
  };

  title.textContent = step;
  form.innerHTML = forms[step] || '<p>Khong co form cho buoc nay</p>';
}

async function obConnectFB() {
  const r = await api('/api/onboarding/step/fb-page', 'POST', {
    fb_page_id: document.getElementById('ob-fb-page-id').value,
    access_token: document.getElementById('ob-fb-token').value,
    name: document.getElementById('ob-fb-name').value,
  });
  const d = await r.json();
  document.getElementById('ob-fb-status').textContent = d.ok ? '✅ ' + d.pageName : '❌ ' + d.error;
  if (d.ok) loadOnboarding();
}

async function obConnectTG() {
  const r = await api('/api/onboarding/step/telegram', 'POST', {
    telegram_bot_token: document.getElementById('ob-tg-token').value,
    telegram_group_id: document.getElementById('ob-tg-group').value,
  });
  const d = await r.json();
  document.getElementById('ob-tg-status').textContent = d.ok ? '✅ @' + d.bot_username : '❌ ' + d.error;
  if (d.ok) loadOnboarding();
}

async function obSetChatbot() {
  await api('/api/onboarding/step/chatbot', 'POST', { enabled: document.getElementById('ob-chatbot-on').checked });
  loadOnboarding();
}

async function obSetAutopilot() {
  const times = document.getElementById('ob-ap-times').value.split(',').map(t => t.trim()).filter(Boolean);
  await api('/api/onboarding/step/autopilot', 'POST', {
    enabled: document.getElementById('ob-autopilot-on').checked,
    post_times: times,
  });
  loadOnboarding();
}

async function obInitWiki() {
  document.getElementById('ob-wiki-status').textContent = 'Dang tao...';
  const r = await api('/api/onboarding/step/wiki-init', 'POST');
  const d = await r.json();
  document.getElementById('ob-wiki-status').textContent = d.ok ? `✅ Tao ${d.wiki_entries} muc` : '❌ ' + d.error;
  if (d.ok) loadOnboarding();
}

async function obImportRoomImages() {
  const el = document.getElementById('ob-rooms-status');
  el.textContent = 'Dang tai anh...';
  const r = await api('/api/onboarding/step/import-room-images', 'POST');
  const d = await r.json();
  el.textContent = d.ok
    ? `✅ Import ${d.imported} anh (bo qua ${d.skipped}, loi ${d.failed})`
    : '❌ ' + (d.error || 'Loi');
  if (d.ok) loadOnboarding();
}

async function completeOnboarding() {
  await api('/api/onboarding/complete', 'POST');
  alert('Khach san da duoc kich hoat!');
  loadOnboarding();
}

// ====== MONITORING ======
async function loadMonitoring(days = 7) {
  try {
    const [overviewRes, dailyRes, errorsRes] = await Promise.all([
      api('/api/monitoring/overview?days=' + days),
      api('/api/monitoring/ai-daily?days=' + days),
      api('/api/monitoring/errors?limit=20'),
    ]);
    const overview = await overviewRes.json();
    const daily = await dailyRes.json();
    const errors = await errorsRes.json();

    document.getElementById('monitoring-cards').innerHTML = `
      <div class="bg-white rounded-xl shadow p-5">
        <div class="text-sm text-slate-500">AI Calls</div>
        <div class="text-2xl font-bold">${overview.ai.total_calls}</div>
        <div class="text-xs text-slate-400">${overview.ai.total_tokens.toLocaleString()} tokens | $${overview.ai.estimated_cost_usd}</div>
      </div>
      <div class="bg-white rounded-xl shadow p-5">
        <div class="text-sm text-slate-500">Bai dang</div>
        <div class="text-2xl font-bold">${overview.posts.published} / ${overview.posts.total}</div>
        <div class="text-xs text-slate-400">Thanh cong ${overview.posts.success_rate}%</div>
      </div>
      <div class="bg-white rounded-xl shadow p-5">
        <div class="text-sm text-slate-500">Auto Reply</div>
        <div class="text-2xl font-bold">${overview.replies.total}</div>
        <div class="text-xs text-slate-400">Tin nhan: ${overview.replies.messages} | Comment: ${overview.replies.comments}</div>
      </div>
    `;

    document.getElementById('ai-daily-chart').innerHTML = daily.length === 0
      ? '<p class="text-slate-400">Chua co du lieu</p>'
      : daily.map(d => `
        <div class="flex items-center gap-2">
          <span class="w-24">${d.day}</span>
          <div class="flex-1 bg-slate-100 rounded h-4">
            <div class="bg-blue-500 h-4 rounded" style="width:${Math.min(100, (d.calls / Math.max(...daily.map(x=>x.calls))) * 100)}%"></div>
          </div>
          <span class="w-20 text-right">${d.calls} calls</span>
        </div>`).join('');

    document.getElementById('errors-list').innerHTML = errors.length === 0
      ? '<p class="text-green-600">Khong co loi!</p>'
      : errors.map(e => `
        <div class="bg-red-50 border border-red-200 rounded p-2">
          <span class="text-xs text-slate-400">${new Date(e.created_at).toLocaleString()}</span>
          ${e.hotel_name ? ' | ' + e.hotel_name : ''}
          <div class="text-red-700">${e.error || 'Unknown error'}</div>
        </div>`).join('');
  } catch(e) {
    document.getElementById('monitoring-cards').innerHTML = '<p class="text-red-500">Loi tai monitoring</p>';
  }
}

// ====== SUBSCRIPTION ======
async function loadSubscription() {
  try {
    const [plansRes, currentRes] = await Promise.all([
      api('/api/subscription/plans'),
      api('/api/subscription/current'),
    ]);
    const plans = await plansRes.json();
    const current = await currentRes.json();

    document.getElementById('current-plan-card').innerHTML = `
      <div class="flex items-center justify-between">
        <div>
          <h3 class="font-bold text-lg">${current.hotel_name}</h3>
          <p class="text-sm text-slate-500">Plan hien tai: <span class="font-bold text-blue-600 uppercase">${current.plan}</span></p>
        </div>
        <div class="text-right text-sm">
          <div>Bai dang hom nay: ${current.usage.posts_today} / ${current.limits.max_posts_per_day}</div>
          <div>AI calls: ${current.usage.ai_calls_today} / ${current.limits.ai_calls_per_day}</div>
          <div>Pages: ${current.usage.pages} / ${current.limits.max_pages}</div>
        </div>
      </div>
    `;

    // Payment history
    try {
      const histRes = await api('/api/payment/history');
      const history = await histRes.json();
      document.getElementById('payment-history').innerHTML = history.length === 0
        ? '<p class="text-slate-400">Chua co giao dich</p>'
        : history.map(h => `
          <div class="flex justify-between items-center border-b pb-1">
            <span>${h.plan.toUpperCase()} - ${h.method}</span>
            <span>${h.amount.toLocaleString()}d</span>
            <span class="${h.status === 'success' ? 'text-green-600' : h.status === 'failed' ? 'text-red-500' : 'text-yellow-600'}">${h.status}</span>
            <span class="text-xs text-slate-400">${new Date(h.created_at).toLocaleDateString()}</span>
          </div>`).join('');
    } catch(e) {}

    document.getElementById('plans-grid').innerHTML = plans.plans.map(p => `
      <div class="bg-white rounded-xl shadow p-6 ${p.id === current.plan ? 'ring-2 ring-blue-600' : ''}">
        <h3 class="font-bold text-lg">${p.name}</h3>
        <div class="text-2xl font-bold my-2">${p.price_vnd === 0 ? 'Mien phi' : p.price_vnd.toLocaleString() + 'đ/thang'}</div>
        <ul class="text-sm space-y-1 mb-4">
          <li>📝 ${p.max_posts_per_day} bai/ngay</li>
          <li>📘 ${p.max_pages} FB Page</li>
          <li>${p.autopilot ? '✅' : '❌'} Autopilot</li>
          <li>🔁 ${p.campaigns} campaigns</li>
          <li>📚 ${p.wiki} wiki entries</li>
          <li>🤖 ${p.ai_calls_per_day} AI calls/ngay</li>
        </ul>
        ${p.id === current.plan
          ? '<span class="text-green-600 font-semibold">Dang su dung</span>'
          : `<button onclick="requestUpgrade('${p.id}')" class="w-full bg-blue-600 text-white py-2 rounded font-semibold">Nang cap</button>`
        }
      </div>
    `).join('');
  } catch(e) {
    document.getElementById('current-plan-card').innerHTML = '<p class="text-red-500">Loi tai subscription</p>';
  }
}

async function requestUpgrade(plan) {
  if (!confirm('Ban muon nang cap len plan ' + plan.toUpperCase() + '?')) return;

  if (plan === 'free') {
    const r = await api('/api/subscription/upgrade', 'POST', { plan });
    const d = await r.json();
    if (d.ok) { alert('Da chuyen plan thanh cong!'); loadSubscription(); }
    else alert(d.error);
    return;
  }

  // Cho chon phuong thuc thanh toan
  const method = prompt('Chon phuong thuc thanh toan:\n1 = VNPay\n2 = MoMo\n3 = Chuyen khoan ngan hang');
  if (!method) return;

  let endpoint = '';
  if (method === '1') endpoint = '/api/payment/create-vnpay';
  else if (method === '2') endpoint = '/api/payment/create-momo';
  else if (method === '3') endpoint = '/api/payment/bank-transfer';
  else { alert('Lua chon khong hop le'); return; }

  const r = await api(endpoint, 'POST', { plan });
  const d = await r.json();

  if (d.paymentUrl) {
    window.open(d.paymentUrl, '_blank');
  } else if (d.payUrl) {
    window.open(d.payUrl, '_blank');
  } else if (d.bank_info) {
    alert(`Chuyen khoan:\nNgan hang: ${d.bank_info.bank}\nSTK: ${d.bank_info.account}\nTen: ${d.bank_info.name}\nSo tien: ${d.bank_info.amount.toLocaleString()}d\nNoi dung: ${d.bank_info.content}`);
  } else if (d.error) {
    alert(d.error);
  }
  loadSubscription();
}

// ====== ADMIN: Email & Payments ======
async function adminInviteAll() {
  if (!confirm('Gui email moi toi TAT CA khach san chua duoc moi?')) return;
  const r = await api('/api/admin/invite-all', 'POST');
  const d = await r.json();
  alert(`Da gui: ${d.sent}, That bai: ${d.failed}`);
  adminLoadEmails();
}

async function adminInviteSingle() {
  const hotel_id = document.getElementById('invite-hotel-id').value;
  const email = document.getElementById('invite-email').value;
  if (!hotel_id || !email) return alert('Nhap Hotel ID va Email');
  const r = await api('/api/admin/invite-hotel', 'POST', { hotel_id: parseInt(hotel_id), email });
  const d = await r.json();
  alert(d.ok ? 'Da gui!' : 'Loi: ' + (d.error || 'unknown'));
  adminLoadEmails();
}

async function adminTestAlert() {
  await api('/api/admin/test-alert', 'POST');
  alert('Da gui test alert');
}

async function adminLoadEmails() {
  const r = await api('/api/admin/email-log');
  const data = await r.json();
  document.getElementById('email-log-list').innerHTML = data.length === 0
    ? '<p class="text-slate-400">Chua co email</p>'
    : data.slice(0, 50).map(e => `
      <div class="flex justify-between border-b pb-1">
        <span class="truncate flex-1">${e.to_email}</span>
        <span class="truncate flex-1 mx-2">${e.subject}</span>
        <span class="${e.status === 'sent' ? 'text-green-600' : 'text-red-500'}">${e.status}</span>
        <span class="text-xs text-slate-400 ml-2">${new Date(e.created_at).toLocaleDateString()}</span>
      </div>`).join('');
}

async function adminLoadPayments() {
  const r = await api('/api/admin/payments');
  const data = await r.json();
  document.getElementById('admin-payments-list').innerHTML = data.length === 0
    ? '<p class="text-slate-400">Chua co giao dich</p>'
    : data.map(p => `
      <div class="flex justify-between items-center border-b pb-2">
        <div>
          <span class="font-semibold">${p.hotel_name || 'Hotel #' + p.hotel_id}</span>
          <span class="text-xs ml-2">${p.plan.toUpperCase()} - ${p.method}</span>
        </div>
        <span>${p.amount.toLocaleString()}d</span>
        <span class="${p.status === 'success' ? 'text-green-600' : p.status === 'pending_verify' ? 'text-yellow-600' : p.status === 'failed' ? 'text-red-500' : 'text-slate-500'}">${p.status}</span>
        ${p.status === 'pending_verify' ? `<button onclick="adminConfirmPayment('${p.order_id}')" class="bg-green-600 text-white px-2 py-1 rounded text-xs">Xac nhan</button>` : ''}
      </div>`).join('');
}

async function adminConfirmPayment(orderId) {
  if (!confirm('Xac nhan thanh toan cho order: ' + orderId + '?')) return;
  const r = await api('/api/admin/confirm-bank-transfer', 'POST', { order_id: orderId });
  const d = await r.json();
  alert(d.ok ? 'Da xac nhan! Plan: ' + d.plan : 'Loi: ' + d.error);
  adminLoadPayments();
}

// ====== SYSTEM CONFIG (Admin only) ======
const SYS_KEYS = [
  'fb_app_id', 'fb_app_secret',
  'anthropic_api_key', 'deepseek_api_key', 'openai_api_key',
  'google_api_key', 'groq_api_key', 'mistral_api_key', 'fal_api_key',
  'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from',
  'vnp_tmn_code', 'vnp_hash_secret', 'vnp_return_url',
  'momo_partner_code', 'momo_access_key', 'momo_secret_key', 'momo_return_url',
  'bank_bin', 'bank_account', 'bank_holder', 'bank_name',
  'admin_zalo', 'admin_hotline', 'admin_telegram_chat_id',
  'price_starter', 'price_pro', 'price_enterprise',
];

async function loadSysConfig() {
  try {
    const r = await api('/api/admin/system-config');
    const data = await r.json();
    for (const key of SYS_KEYS) {
      const el = document.getElementById('sys-' + key);
      if (!el) continue;
      const info = data[key];
      if (info && info.has_value) {
        el.value = info.value; // masked for secrets
      }
    }
    document.getElementById('sys-config-status').textContent = '✅ Da tai cau hinh';
  } catch(e) {
    document.getElementById('sys-config-status').textContent = '❌ Loi tai config (chi admin moi xem duoc)';
  }
}

async function saveSysConfig() {
  const updates = {};
  let count = 0;
  for (const key of SYS_KEYS) {
    const el = document.getElementById('sys-' + key);
    if (!el) continue;
    const val = el.value.trim();
    if (val && !val.startsWith('***')) {
      updates[key] = val;
      count++;
    }
  }
  if (count === 0) { alert('Khong co gi de luu'); return; }
  const r = await api('/api/admin/system-config', 'POST', updates);
  const d = await r.json();
  document.getElementById('sys-config-status').textContent = d.ok
    ? `✅ Da luu ${d.saved} cau hinh. Co hieu luc ngay, khong can restart!`
    : '❌ Loi luu';
}

// ====== SUBSCRIPTION REQUESTS (Admin duyet don) ======
async function loadSubRequests() {
  const box = document.getElementById('sub-requests-list');
  if (!box) return;
  box.innerHTML = '<div class="text-slate-500">Dang tai...</div>';
  try {
    const r = await api('/api/subscription/admin/requests');
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      box.innerHTML = '<div class="text-slate-500">Chua co don nao</div>';
      return;
    }
    box.innerHTML = rows.map(r => {
      const d = new Date(r.created_at).toLocaleString('vi-VN');
      const amt = (r.amount || 0).toLocaleString('vi');
      const statusColor = {
        awaiting_proof: 'bg-yellow-100 text-yellow-800',
        proof_submitted: 'bg-blue-100 text-blue-800',
        approved: 'bg-green-100 text-green-800',
        rejected: 'bg-red-100 text-red-800',
        pending: 'bg-slate-100 text-slate-700',
      }[r.status] || 'bg-slate-100';
      const proofLink = r.proof_url ? `<a href="${r.proof_url}" target="_blank" class="text-blue-600 underline">Xem bill</a>` : '<span class="text-slate-400">chua co bill</span>';
      const actions = (r.status === 'proof_submitted' || r.status === 'awaiting_proof') ? `
        <button onclick="approveSubRequest(${r.id})" class="bg-green-600 text-white px-3 py-1 rounded text-xs">✓ Duyet</button>
        <button onclick="rejectSubRequest(${r.id})" class="bg-red-600 text-white px-3 py-1 rounded text-xs">✗ Tu choi</button>
      ` : '';
      return `
        <div class="border rounded p-3">
          <div class="flex justify-between items-start">
            <div>
              <div class="font-semibold">#${r.id} · ${r.hotel_name || 'Hotel #' + r.hotel_id}</div>
              <div class="text-xs text-slate-500">${d} · ${r.current_plan || '—'} → <b>${r.requested_plan}</b> · ${amt}đ</div>
              <div class="text-xs mt-1">${proofLink} ${r.admin_note ? '· <i>' + r.admin_note + '</i>' : ''}</div>
            </div>
            <div class="flex flex-col gap-1 items-end">
              <span class="px-2 py-0.5 rounded text-xs ${statusColor}">${r.status}</span>
              <div class="flex gap-1 mt-1">${actions}</div>
            </div>
          </div>
        </div>`;
    }).join('');
  } catch(e) {
    box.innerHTML = '<div class="text-red-600">Loi tai don (chi admin xem duoc)</div>';
  }
}

async function approveSubRequest(id) {
  const note = prompt('Ghi chu duyet (tuy chon):') || '';
  const r = await api('/api/subscription/admin/approve', 'POST', { request_id: id, note });
  const d = await r.json();
  if (d.ok) { alert('✅ Da duyet. Plan active, het han: ' + new Date(d.expires_at).toLocaleDateString('vi-VN')); loadSubRequests(); }
  else alert('❌ ' + (d.error || 'Loi'));
}

async function rejectSubRequest(id) {
  const reason = prompt('Ly do tu choi:') || 'Tu choi';
  const r = await api('/api/subscription/admin/reject', 'POST', { request_id: id, reason });
  const d = await r.json();
  if (d.ok) { alert('Da tu choi'); loadSubRequests(); }
  else alert('❌ ' + (d.error || 'Loi'));
}

// ====== STATUS BANNER (dashboard) ======
async function loadStatusBanner() {
  const el = document.getElementById('dash-banner');
  if (!el) return;
  try {
    const r = await api('/api/subscription/current');
    const d = await r.json();
    if (!d || d.error) { el.classList.add('hidden'); return; }

    let html = '', cls = '';
    if (d.banner === 'expired') {
      cls = 'bg-red-50 border-red-400 text-red-800';
      html = `⚠️ <b>Goi ${d.plan} da het han</b> (${new Date(d.plan_expires_at).toLocaleDateString('vi-VN')}). <a href="/pricing.html" class="underline font-bold">Gia han ngay</a>`;
    } else if (d.banner === 'trial_expired') {
      cls = 'bg-orange-50 border-orange-400 text-orange-800';
      html = `⏰ <b>Thoi gian dung thu da ket thuc.</b> <a href="/pricing.html" class="underline font-bold">Chon goi de tiep tuc</a>`;
    } else if (d.pending_request) {
      const pr = d.pending_request;
      cls = 'bg-blue-50 border-blue-400 text-blue-800';
      const statusTxt = { awaiting_proof: 'Cho ban chuyen khoan + gui bill', proof_submitted: 'Da nhan bill, admin dang duyet', pending: 'Dang cho xu ly' }[pr.status] || pr.status;
      html = `⏳ Don nang cap len <b>${pr.requested_plan}</b>: ${statusTxt}. ${pr.status === 'awaiting_proof' ? '<a href="/pricing.html" class="underline font-bold">Hoan tat thanh toan</a>' : ''}`;
    } else if (d.plan_expires_at) {
      const days = Math.ceil((d.plan_expires_at - Date.now()) / 86400000);
      if (days <= 7) {
        cls = 'bg-yellow-50 border-yellow-400 text-yellow-800';
        html = `🔔 Goi <b>${d.plan}</b> con ${days} ngay. <a href="/pricing.html" class="underline font-bold">Gia han</a>`;
      }
    }

    if (html) {
      el.className = 'rounded-xl p-4 border-2 ' + cls;
      el.innerHTML = html;
    } else {
      el.classList.add('hidden');
    }
  } catch {
    el.classList.add('hidden');
  }
}

// ====== FEEDBACK (staff cham bot) ======
async function loadFeedbackList() {
  const box = document.getElementById('feedback-list');
  if (!box) return;
  box.innerHTML = '<div class="text-slate-500">Dang tai...</div>';
  try {
    const [lst, st] = await Promise.all([
      api('/api/feedback/recent-replies').then(r => r.json()),
      api('/api/feedback/stats').then(r => r.json()),
    ]);
    document.getElementById('feedback-stats').textContent =
      `Tong: ${st.total||0} · 👍 ${st.good||0} · 👎 ${st.bad||0} · Sua: ${st.corrected||0}`;
    if (!lst.length) { box.innerHTML = '<div class="text-slate-500">Chua co tin nhan nao</div>'; return; }
    box.innerHTML = lst.map(r => {
      const d = new Date(r.created_at).toLocaleString('vi-VN');
      const rated = r.existing_rating;
      const goodCls = rated === 1 ? 'bg-green-600 text-white' : 'bg-white border';
      const badCls  = rated === -1 ? 'bg-red-600 text-white' : 'bg-white border';
      return `
        <div class="bg-white rounded-xl shadow p-4">
          <div class="text-xs text-slate-400">${d} · ${r.kind || ''} · fb_id: ${r.fb_id || '—'}</div>
          <div class="mt-2"><b>Khach:</b> ${escapeHtml(r.user_message || '').slice(0, 300)}</div>
          <div class="mt-1 text-blue-900"><b>Bot:</b> ${escapeHtml(r.bot_reply || '').slice(0, 500)}</div>
          <div class="flex items-center gap-2 mt-3">
            <button onclick="rateReply(${r.id}, 1, \`${encodeURIComponent(r.user_message||'')}\`, \`${encodeURIComponent(r.bot_reply||'')}\`)" class="${goodCls} px-3 py-1 rounded text-sm">👍 Dung</button>
            <button onclick="openCorrect(${r.id}, \`${encodeURIComponent(r.user_message||'')}\`, \`${encodeURIComponent(r.bot_reply||'')}\`)" class="${badCls} px-3 py-1 rounded text-sm">👎 Sai / Sua</button>
            <span class="text-xs text-slate-400">${rated === 1 ? '(da cham: dung)' : rated === -1 ? '(da cham: sai)' : ''}</span>
          </div>
        </div>`;
    }).join('');
  } catch(e) {
    box.innerHTML = '<div class="text-red-600">Loi: ' + e.message + '</div>';
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

async function rateReply(msgId, rating, uq, ba) {
  const r = await api('/api/feedback/rate', 'POST', {
    message_id: msgId, rating,
    user_question: decodeURIComponent(uq), bot_answer: decodeURIComponent(ba),
  });
  const d = await r.json();
  if (d.ok) loadFeedbackList(); else alert(d.error || 'Loi');
}

async function openCorrect(msgId, uq, ba) {
  const userQ = decodeURIComponent(uq);
  const botA = decodeURIComponent(ba);
  const corrected = prompt(`Cau tra loi DUNG cho: "${userQ.slice(0,100)}"\n\n(Bo trong de chi cham 👎 ma khong sua):`, '');
  if (corrected === null) return;
  const r = await api('/api/feedback/rate', 'POST', {
    message_id: msgId, rating: -1,
    user_question: userQ, bot_answer: botA,
    corrected_answer: corrected.trim() || null,
  });
  const d = await r.json();
  if (d.ok) {
    alert(corrected.trim() ? '✅ Da luu. Bot se hoc cau dung cho lan sau.' : '✅ Da cham 👎');
    loadFeedbackList();
  }
  else alert(d.error || 'Loi');
}

// ====== GUESTS (khach quen) ======
async function loadGuests() {
  const box = document.getElementById('guests-list');
  if (!box) return;
  box.innerHTML = '<div class="p-4 text-slate-500">Dang tai...</div>';
  try {
    const rows = await api('/api/feedback/guests').then(r => r.json());
    if (!rows.length) { box.innerHTML = '<div class="p-4 text-slate-500">Chua co khach nao</div>'; return; }
    box.innerHTML = `
      <table class="w-full text-sm">
        <thead class="bg-slate-100 text-xs uppercase"><tr>
          <th class="p-3 text-left">Ten</th><th class="p-3 text-left">SDT</th>
          <th class="p-3 text-right">Lan chat</th><th class="p-3 text-right">Da dat</th>
          <th class="p-3 text-left">Lan cuoi</th><th class="p-3 text-left">So thich</th>
        </tr></thead>
        <tbody>${rows.map(g => {
          let prefs = ''; try { prefs = Object.entries(JSON.parse(g.preferences||'{}')).map(([k,v])=>`${k}:${v}`).join(', '); } catch {}
          return `<tr class="border-t">
            <td class="p-3">${escapeHtml(g.name||'—')}</td>
            <td class="p-3 font-mono text-xs">${escapeHtml(g.phone||'—')}</td>
            <td class="p-3 text-right">${g.total_conversations}</td>
            <td class="p-3 text-right">${g.booked_count}</td>
            <td class="p-3 text-xs">${new Date(g.last_seen).toLocaleString('vi-VN')}</td>
            <td class="p-3 text-xs text-slate-500">${escapeHtml(prefs)}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>`;
  } catch(e) {
    box.innerHTML = '<div class="p-4 text-red-600">Loi: ' + e.message + '</div>';
  }
}

// ====== REFERRAL ======
async function loadReferral() {
  try {
    const d = await api('/api/referral/my').then(r => r.json());
    document.getElementById('ref-code').textContent = d.code;
    document.getElementById('ref-link').value = location.origin + d.link;
    const s = d.stats || {};
    document.getElementById('ref-total').textContent = s.total || 0;
    document.getElementById('ref-pending').textContent = ((s.pending_amount || 0)).toLocaleString('vi') + 'đ';
    document.getElementById('ref-paid').textContent = ((s.paid_amount || 0)).toLocaleString('vi') + 'đ';
    const hist = d.recent || [];
    document.getElementById('ref-history').innerHTML = hist.length ? `
      <table class="w-full">
        <thead class="bg-slate-100 text-xs uppercase"><tr>
          <th class="p-2 text-left">Ngày</th><th class="p-2 text-left">KS được giới thiệu</th>
          <th class="p-2 text-left">Gói</th><th class="p-2 text-right">Số tiền</th>
          <th class="p-2 text-right">Hoa hồng</th><th class="p-2 text-center">Trạng thái</th>
        </tr></thead>
        <tbody>${hist.map(h => `<tr class="border-t">
          <td class="p-2 text-xs">${new Date(h.created_at).toLocaleDateString('vi-VN')}</td>
          <td class="p-2">${escapeHtml(h.referred_name||'Hotel #'+h.referred_hotel_id)}</td>
          <td class="p-2">${h.plan}</td>
          <td class="p-2 text-right font-mono">${(h.amount||0).toLocaleString('vi')}đ</td>
          <td class="p-2 text-right font-mono text-green-700">${(h.commission||0).toLocaleString('vi')}đ</td>
          <td class="p-2 text-center"><span class="${h.status==='paid'?'text-green-600':'text-orange-600'}">${h.status==='paid'?'✅ Đã trả':'⏳ Chờ'}</span></td>
        </tr>`).join('')}</tbody>
      </table>` : '<div class="text-slate-500">Chưa có giao dịch nào. Bắt đầu chia sẻ link để nhận hoa hồng!</div>';
  } catch(e) { console.warn('ref load fail', e); }
}

function copyRefCode() { navigator.clipboard.writeText(document.getElementById('ref-code').textContent); alert('Đã copy mã'); }
function copyRefLink() { navigator.clipboard.writeText(document.getElementById('ref-link').value); alert('Đã copy link'); }

// ====== Tab hooks for new tabs ======
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.dataset.tab === 'dashboard') { setTimeout(loadDashboard, 100); setTimeout(loadStatusBanner, 150); }
    if (btn.dataset.tab === 'sysconfig') { setTimeout(loadSubRequests, 200); }
    if (btn.dataset.tab === 'feedback') { setTimeout(loadFeedbackList, 100); }
    if (btn.dataset.tab === 'guests') { setTimeout(loadGuests, 100); }
    if (btn.dataset.tab === 'referral') { setTimeout(loadReferral, 100); }
  });
});

// ====== ROOM IMAGES ======
async function loadRoomImages() {
  try {
    const resp = await fetch('/api/media/room-images', { credentials: 'include' });
    const images = await resp.json();
    const list = document.getElementById('room-images-list');
    if (!Array.isArray(images) || images.length === 0) {
      list.innerHTML = '<p class="text-slate-400 col-span-full">Chua co anh nao. Upload o tren de bat dau.</p>';
      return;
    }
    list.innerHTML = images.map(img => `
      <div class="border rounded overflow-hidden bg-slate-50">
        <img src="${escapeHtml(img.image_url)}" alt="${escapeHtml(img.room_type_name)}" class="w-full h-40 object-cover" onerror="this.style.background='#ddd';this.alt='Loi tai anh'" />
        <div class="p-2">
          <div class="text-sm font-medium truncate">${escapeHtml(img.room_type_name)}</div>
          ${img.caption ? `<div class="text-xs text-slate-500 truncate">${escapeHtml(img.caption)}</div>` : ''}
          <button onclick="deleteRoomImage(${Number(img.id) || 0})" class="mt-1 text-xs text-red-600 hover:underline">Xoa</button>
        </div>
      </div>
    `).join('');
  } catch (e) {
    document.getElementById('room-images-list').innerHTML = `<p class="text-red-500 col-span-full">Loi: ${escapeHtml(e.message)}</p>`;
  }
}

async function deleteRoomImage(id) {
  if (!confirm('Xoa anh nay?')) return;
  try {
    const resp = await fetch('/api/media/room-images/' + id, { method: 'DELETE', credentials: 'include' });
    if (!resp.ok) throw new Error('Xoa that bai');
    loadRoomImages();
  } catch (e) {
    alert(e.message);
  }
}

document.getElementById('room-images-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = document.getElementById('ri-status');
  const roomType = document.getElementById('ri-room-type').value.trim();
  const caption = document.getElementById('ri-caption').value.trim();
  const files = document.getElementById('ri-files').files;
  if (!roomType || !files.length) { status.textContent = 'Thieu thong tin'; status.className = 'text-sm ml-3 text-red-600'; return; }

  const fd = new FormData();
  fd.append('room_type_name', roomType);
  if (caption) fd.append('caption', caption);
  for (const f of files) fd.append('files', f);

  status.textContent = '⏳ Dang upload...'; status.className = 'text-sm ml-3 text-slate-500';
  try {
    const resp = await fetch('/api/media/room-images/upload', {
      method: 'POST', credentials: 'include', body: fd,
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Upload that bai');
    status.textContent = `✅ Upload ${data.count} anh OK`; status.className = 'text-sm ml-3 text-green-600';
    document.getElementById('room-images-form').reset();
    loadRoomImages();
  } catch (err) {
    status.textContent = '❌ ' + err.message; status.className = 'text-sm ml-3 text-red-600';
  }
});

// ====== LEARNING CACHE STATS ======
async function loadLearningStats() {
  const box = document.getElementById('learning-stats');
  if (!box) return;
  try {
    const resp = await fetch('/api/monitoring/learning', { credentials: 'include' });
    const s = await resp.json();
    box.innerHTML = `
      <div class="flex gap-6">
        <div><span class="text-slate-500">Total:</span> <b>${s.total}</b></div>
        <div><span class="text-slate-500">Promoted (&ge;${s.min_hits} hits):</span> <b class="text-green-600">${s.promoted}</b></div>
        <div><span class="text-slate-500">Threshold:</span> sim &ge; ${s.serve_threshold}</div>
      </div>
      ${s.top && s.top.length ? `
        <div class="mt-3">
          <div class="text-xs font-semibold text-slate-500 mb-1">Top cau hoi hoc duoc:</div>
          <div class="space-y-1">
            ${s.top.map(t => `
              <div class="flex justify-between border-b py-1">
                <span class="truncate mr-2">"${t.question}"</span>
                <span class="text-xs whitespace-nowrap"><b>${t.hits}</b> hits · ${t.intent || '—'}</span>
              </div>`).join('')}
          </div>
        </div>` : '<p class="text-slate-400 mt-2">Chua co cau nao duoc hoc.</p>'}
    `;
  } catch (e) {
    box.innerHTML = `<p class="text-red-500">Loi: ${e.message}</p>`;
  }
}

// ====== WEEKLY REPORT ======
async function loadWeeklyReport() {
  const box = document.getElementById('weekly-report');
  if (!box) return;
  box.textContent = 'Loading...';
  try {
    const resp = await fetch('/api/monitoring/weekly-report', { credentials: 'include' });
    const data = await resp.json();
    box.textContent = data.preview || JSON.stringify(data, null, 2);
  } catch (e) {
    box.textContent = 'Loi: ' + e.message;
  }
}

async function sendWeeklyReport() {
  if (!confirm('Gui bao cao tuan qua Telegram ngay?')) return;
  try {
    const resp = await fetch('/api/monitoring/weekly-report/send', {
      method: 'POST', credentials: 'include',
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Gui that bai');
    alert('✅ Da gui Telegram');
  } catch (e) {
    alert('❌ ' + e.message);
  }
}

// ══════ Appointments / Agent audit / Bot control / Funnel ══════
const _esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const _fmtTs = (ms) => ms ? new Date(Number(ms)).toLocaleString('vi-VN') : '';

async function loadAppointments() {
  const box = document.getElementById('appt-list');
  if (!box) return;
  const status = (document.getElementById('appt-status')?.value || '').trim();
  box.innerHTML = '<div class="text-slate-500 text-sm">Đang tải...</div>';
  try {
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    const r = await api('/agent/appointments' + q);
    const items = r.items || [];
    if (!items.length) { box.innerHTML = '<div class="text-slate-500 text-sm">Chưa có lịch hẹn.</div>'; return; }
    box.innerHTML = `<table class="w-full text-sm border">
      <thead class="bg-slate-100"><tr>
        <th class="p-2 text-left">ID</th><th class="p-2 text-left">Khách</th>
        <th class="p-2 text-left">SĐT</th><th class="p-2 text-left">Dịch vụ</th>
        <th class="p-2 text-left">Thời gian</th><th class="p-2 text-left">Trạng thái</th>
        <th class="p-2 text-left">Hành động</th></tr></thead>
      <tbody>${items.map(a => `<tr class="border-t">
        <td class="p-2">${a.id}</td>
        <td class="p-2">${_esc(a.customer_name || a.sender_id || '')}</td>
        <td class="p-2">${_esc(a.phone || '')}</td>
        <td class="p-2">${_esc(a.service || '')}</td>
        <td class="p-2">${_fmtTs(a.scheduled_at)}</td>
        <td class="p-2"><span class="px-2 py-0.5 rounded text-xs bg-slate-200">${_esc(a.status)}</span></td>
        <td class="p-2 space-x-1">
          <button onclick="setApptStatus(${a.id},'confirmed')" class="text-xs px-2 py-1 bg-green-100 rounded">✓</button>
          <button onclick="setApptStatus(${a.id},'done')" class="text-xs px-2 py-1 bg-blue-100 rounded">Done</button>
          <button onclick="setApptStatus(${a.id},'cancelled')" class="text-xs px-2 py-1 bg-red-100 rounded">✕</button>
        </td></tr>`).join('')}</tbody></table>`;
  } catch (e) { box.innerHTML = `<div class="text-red-600 text-sm">Lỗi: ${_esc(e.message)}</div>`; }
}
window.setApptStatus = async (id, status) => {
  try {
    await api(`/agent/appointments/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
    loadAppointments();
  } catch (e) { alert('Lỗi: ' + e.message); }
};
document.getElementById('appt-status')?.addEventListener('change', loadAppointments);
document.getElementById('appt-refresh')?.addEventListener('click', loadAppointments);

async function loadAgentToggle() {
  try {
    const s = await api('/settings/profile').catch(() => null);
    const feat = s?.features ? (typeof s.features === 'string' ? JSON.parse(s.features) : s.features) : {};
    const cb = document.getElementById('agent-toggle');
    if (cb) cb.checked = !!feat.agent_tools;
  } catch {}
}
window.toggleAgent = async () => {
  const cb = document.getElementById('agent-toggle');
  try {
    await api('/agent/toggle', { method: 'POST', body: JSON.stringify({ enabled: cb.checked }) });
  } catch (e) { alert('Lỗi: ' + e.message); cb.checked = !cb.checked; }
};
document.getElementById('agent-toggle')?.addEventListener('change', window.toggleAgent);

async function loadAgentAudit() {
  const log = document.getElementById('agent-log');
  const stats = document.getElementById('agent-stats');
  if (!log) return;
  log.innerHTML = '<div class="text-slate-500 text-sm">Đang tải...</div>';
  try {
    const [calls, st] = await Promise.all([
      api('/agent/tool-calls?limit=50'),
      api('/agent/tool-calls/stats?days=7'),
    ]);
    if (stats) {
      const grouped = {};
      (st.stats || []).forEach(r => {
        grouped[r.tool] = grouped[r.tool] || { ok: 0, err: 0 };
        if (r.status === 'success') grouped[r.tool].ok += r.n; else grouped[r.tool].err += r.n;
      });
      const keys = Object.keys(grouped);
      stats.innerHTML = keys.length ? keys.map(k => `
        <div class="p-3 bg-white border rounded">
          <div class="text-xs text-slate-500">${_esc(k)}</div>
          <div class="text-lg font-semibold">${grouped[k].ok} <span class="text-xs text-green-600">ok</span>
          <span class="text-sm text-red-600 ml-2">${grouped[k].err} lỗi</span></div>
        </div>`).join('') : '<div class="text-slate-500 text-sm col-span-4">Chưa có dữ liệu 7 ngày qua.</div>';
    }
    const items = calls.items || [];
    log.innerHTML = items.length ? `<table class="w-full text-xs border">
      <thead class="bg-slate-100"><tr>
        <th class="p-2 text-left">Time</th><th class="p-2 text-left">Sender</th>
        <th class="p-2 text-left">Tool</th><th class="p-2 text-left">Status</th>
        <th class="p-2 text-left">Latency</th><th class="p-2 text-left">Params</th></tr></thead>
      <tbody>${items.map(c => `<tr class="border-t">
        <td class="p-2">${_fmtTs(c.created_at)}</td>
        <td class="p-2">${_esc(c.sender_id || '')}</td>
        <td class="p-2 font-mono">${_esc(c.tool)}</td>
        <td class="p-2">${c.status === 'success' ? '✅' : '❌'} ${_esc(c.status)}</td>
        <td class="p-2">${c.latency_ms || 0}ms</td>
        <td class="p-2 text-slate-600 font-mono" style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${_esc(c.params || '')}</td>
        </tr>`).join('')}</tbody></table>` : '<div class="text-slate-500 text-sm">Chưa có tool call nào.</div>';
  } catch (e) { log.innerHTML = `<div class="text-red-600 text-sm">Lỗi: ${_esc(e.message)}</div>`; }
}
document.getElementById('agent-refresh')?.addEventListener('click', loadAgentAudit);

async function loadBotStatus() {
  const box = document.getElementById('bot-status');
  if (!box) return;
  box.innerHTML = 'Đang tải...';
  try {
    const r = await api('/auto-reply/pause-status');
    if (r.paused) {
      const until = r.until ? ` đến ${_fmtTs(r.until)}` : ' (vô thời hạn)';
      box.innerHTML = `<div class="p-3 bg-amber-50 border border-amber-300 rounded">
        ⏸️ Bot đang TẠM DỪNG${until}. ${r.reason ? 'Lý do: ' + _esc(r.reason) : ''}</div>`;
    } else {
      box.innerHTML = '<div class="p-3 bg-green-50 border border-green-300 rounded">✅ Bot đang HOẠT ĐỘNG.</div>';
    }
  } catch (e) { box.innerHTML = `<div class="text-red-600 text-sm">Lỗi: ${_esc(e.message)}</div>`; }
}
window.pauseBot = async (minutes) => {
  let mins = minutes;
  if (minutes === 'morning') {
    const now = new Date(); const tmr = new Date(now); tmr.setDate(tmr.getDate() + 1); tmr.setHours(8, 0, 0, 0);
    mins = Math.ceil((tmr.getTime() - now.getTime()) / 60000);
  }
  const reason = prompt('Lý do tạm dừng? (tuỳ chọn)') || '';
  try {
    await api('/auto-reply/pause', { method: 'POST', body: JSON.stringify({ minutes: mins, reason }) });
    loadBotStatus();
  } catch (e) { alert('Lỗi: ' + e.message); }
};
window.resumeBot = async () => {
  try { await api('/auto-reply/resume', { method: 'POST' }); loadBotStatus(); }
  catch (e) { alert('Lỗi: ' + e.message); }
};

async function loadFunnel() {
  const chart = document.getElementById('funnel-chart');
  const top = document.getElementById('funnel-top');
  if (!chart) return;
  const days = parseInt(document.getElementById('funnel-days')?.value || '30', 10);
  chart.innerHTML = 'Đang tải...';
  try {
    const steps = ['signup_view', 'signup_success', 'plan_selected', 'proof_submitted', 'plan_approved'];
    const q = `steps=${encodeURIComponent(steps.join(','))}&days=${days}`;
    const [f, t] = await Promise.all([
      api('/admin/funnel?' + q),
      api('/admin/events/top?days=' + days),
    ]);
    const rows = f.steps || f.funnel || [];
    const max = Math.max(1, ...rows.map(r => r.count || 0));
    chart.innerHTML = rows.map((r, i) => {
      const pct = Math.round((r.count || 0) / max * 100);
      const prev = i > 0 ? rows[i - 1].count : null;
      const drop = prev ? Math.round((1 - (r.count || 0) / prev) * 100) : null;
      return `<div class="mb-2">
        <div class="flex justify-between text-xs mb-1">
          <span class="font-mono">${_esc(r.step || r.event || r.name)}</span>
          <span>${r.count || 0}${drop !== null ? ` <span class="text-red-600">(-${drop}%)</span>` : ''}</span>
        </div>
        <div class="h-6 bg-slate-100 rounded overflow-hidden"><div class="h-full bg-indigo-500" style="width:${pct}%"></div></div>
      </div>`;
    }).join('') || '<div class="text-slate-500 text-sm">Chưa có sự kiện nào.</div>';
    if (top) {
      const items = t.top || t.items || t.events || [];
      top.innerHTML = items.length ? `<table class="w-full text-xs border">
        <thead class="bg-slate-100"><tr><th class="p-2 text-left">Event</th><th class="p-2 text-left">Count</th></tr></thead>
        <tbody>${items.map(e => `<tr class="border-t"><td class="p-2 font-mono">${_esc(e.event || e.name)}</td><td class="p-2">${e.count || e.n || 0}</td></tr>`).join('')}</tbody></table>`
        : '<div class="text-slate-500 text-sm">Không có dữ liệu.</div>';
    }
  } catch (e) { chart.innerHTML = `<div class="text-red-600 text-sm">Lỗi: ${_esc(e.message)}</div>`; }
}
document.getElementById('funnel-days')?.addEventListener('change', loadFunnel);
document.getElementById('funnel-refresh')?.addEventListener('click', loadFunnel);

// ── Intent Router analytics ──
const INTENT_LABELS = {
  booking_action: '📝 Đặt phòng', booking_info: '📋 Cung cấp info',
  price_objection: '💰 Than đắt', price_q: '💵 Hỏi giá',
  location_q: '📍 Hỏi vị trí', amenity_q: '🛋️ Hỏi tiện nghi',
  policy_q: '📜 Hỏi chính sách', small_talk: '💬 Nói chuyện',
  complaint: '😤 Phàn nàn', goodbye: '👋 Tạm biệt',
  handoff_request: '🆘 Gặp NV', unclear: '❓ Không rõ',
};
async function loadIntents() {
  const days = parseInt(document.getElementById('intents-days')?.value || '7', 10);
  const kpi = document.getElementById('intents-kpis');
  const chart = document.getElementById('intents-chart');
  const handlers = document.getElementById('intents-handlers');
  const healthEl = document.getElementById('intents-health');
  if (!chart) return;
  chart.innerHTML = 'Đang tải...';
  handlers.innerHTML = '';
  try {
    const [r, h] = await Promise.all([
      api('/analytics/intents?days=' + days),
      api('/analytics/router-health'),
    ]);
    kpi.innerHTML = [
      { label: 'Tổng lượt', val: r.total, sub: `${days} ngày` },
      { label: 'Avg Confidence', val: (r.avg_confidence * 100).toFixed(0) + '%', sub: r.avg_confidence >= 0.7 ? '✅ Tốt' : '⚠️ Thấp' },
      { label: 'LLM vs Rule', val: `${r.sources?.llm || 0} / ${r.sources?.rule || 0}`, sub: 'LLM / fallback' },
      { label: 'High confidence', val: r.confidence_buckets?.high || 0, sub: `>= 75%` },
    ].map(k => `<div class="bg-white rounded-xl shadow p-4">
      <div class="text-xs text-slate-500">${k.label}</div>
      <div class="text-2xl font-bold mt-1">${k.val}</div>
      <div class="text-xs text-slate-400 mt-1">${k.sub}</div>
    </div>`).join('');

    const maxCount = Math.max(1, ...r.intents.map(i => i.count));
    chart.innerHTML = r.intents.length === 0 ? '<div class="text-slate-500 text-sm">Chưa có dữ liệu intent.</div>'
      : r.intents.map(i => {
        const label = INTENT_LABELS[i.intent] || i.intent;
        const w = Math.round(i.count / maxCount * 100);
        return `<div class="mb-2">
          <div class="flex justify-between text-xs mb-1">
            <span>${label}</span>
            <span class="font-mono">${i.count} <span class="text-slate-400">(${i.pct}%)</span></span>
          </div>
          <div class="h-5 bg-slate-100 rounded overflow-hidden"><div class="h-full bg-indigo-500" style="width:${w}%"></div></div>
        </div>`;
      }).join('');

    handlers.innerHTML = r.handlers.length === 0 ? '<div class="text-slate-500 text-sm">Chưa có dữ liệu.</div>'
      : `<table class="w-full text-sm">
        <thead><tr class="text-xs text-slate-500 border-b"><th class="text-left py-2">Handler</th><th class="text-right py-2">Lượt</th></tr></thead>
        <tbody>${r.handlers.map(x => `<tr class="border-b"><td class="py-2 font-mono">${x.handler}</td><td class="py-2 text-right font-semibold">${x.count}</td></tr>`).join('')}</tbody>
      </table>`;

    if (healthEl) {
      const st = h.status || 'no-data';
      const color = st === 'healthy' ? 'bg-green-100 text-green-700' : st === 'degraded' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500';
      healthEl.innerHTML = `<span class="px-3 py-1 rounded-full text-xs font-semibold ${color}">${st === 'healthy' ? '✅ Healthy' : st === 'degraded' ? '⚠️ Degraded' : '· No data'} (rule=${h.rule_fallback_pct}%, lowConf=${h.low_confidence_pct}%)</span>`;
    }
  } catch (e) {
    chart.innerHTML = `<div class="text-red-600 text-sm">Lỗi: ${_esc(e.message)}</div>`;
  }
}
document.getElementById('intents-days')?.addEventListener('change', loadIntents);
document.getElementById('intents-refresh')?.addEventListener('click', loadIntents);

// ── Revenue & Funnel (Sprint 7) ──
const STAGE_LABELS = {
  inbox: '📥 Inbox đầu tiên',
  qualified: '🎯 Có ý định đặt',
  booking_created: '📋 Tạo báo giá',
  deposit: '💰 Chuyển cọc',
  confirmed: '✅ Xác nhận',
};
function fmtVnd(n) {
  if (!n || isNaN(n)) return '0₫';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B₫';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M₫';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K₫';
  return Math.round(n) + '₫';
}
async function loadRevenue() {
  const days = parseInt(document.getElementById('rev-days')?.value || '30', 10);
  const kpi = document.getElementById('rev-kpis');
  const funnel = document.getElementById('rev-funnel');
  const spam = document.getElementById('rev-spam');
  if (!funnel) return;
  funnel.innerHTML = 'Đang tải...';
  try {
    const [r, s] = await Promise.all([
      api('/analytics/revenue?days=' + days),
      api('/analytics/spam').catch(() => ({ items: [] })),
    ]);
    const inbox = r.stages?.find(x => x.stage === 'inbox')?.count || 0;
    const qualified = r.stages?.find(x => x.stage === 'qualified')?.count || 0;
    const confirmed = r.stages?.find(x => x.stage === 'confirmed')?.count || 0;
    const finalConv = inbox > 0 ? ((confirmed / inbox) * 100).toFixed(1) : '0';
    const qualifyRate = inbox > 0 ? ((qualified / inbox) * 100).toFixed(1) : '0';

    kpi.innerHTML = [
      { label: 'Inbox', val: inbox, sub: days + ' ngày qua' },
      { label: 'Tỉ lệ qualified', val: qualifyRate + '%', sub: `${qualified} có ý định đặt` },
      { label: 'Inbox → Đặt thành công', val: finalConv + '%', sub: `${confirmed} booking xác nhận` },
      { label: 'Doanh thu từ bot', val: fmtVnd(r.revenue?.total_booking_vnd), sub: `TB: ${fmtVnd(r.revenue?.avg_booking_vnd)}/booking` },
    ].map(k => `<div class="bg-white rounded-xl shadow p-4">
      <div class="text-xs text-slate-500">${k.label}</div>
      <div class="text-2xl font-bold mt-1">${k.val}</div>
      <div class="text-xs text-slate-400 mt-1">${k.sub}</div>
    </div>`).join('');

    const maxCount = Math.max(1, ...(r.stages || []).map(x => x.count));
    funnel.innerHTML = (r.stages || []).map((st, i) => {
      const label = STAGE_LABELS[st.stage] || st.stage;
      const w = Math.round(st.count / maxCount * 100);
      const drop = i > 0 ? `<span class="text-xs text-red-500 ml-2">−${(100 - st.conversion_pct).toFixed(0)}%</span>` : '';
      return `<div class="mb-3">
        <div class="flex justify-between text-sm mb-1">
          <span class="font-semibold">${label}</span>
          <span class="font-mono">${st.count} ${drop}</span>
        </div>
        <div class="h-7 bg-slate-100 rounded overflow-hidden relative">
          <div class="h-full bg-gradient-to-r from-indigo-500 to-green-500" style="width:${w}%"></div>
          <span class="absolute right-3 top-1 text-xs font-semibold text-slate-700">${st.total_pct}%</span>
        </div>
      </div>`;
    }).join('');

    const blocked = s.items || [];
    spam.innerHTML = blocked.length === 0
      ? '<div class="text-sm text-slate-500">Không có sender nào bị block. 👍</div>'
      : `<table class="w-full text-sm"><thead class="bg-slate-50"><tr>
          <th class="text-left p-2 text-xs">Sender</th>
          <th class="text-left p-2 text-xs">Lý do</th>
          <th class="text-left p-2 text-xs">Block lúc</th>
          <th class="p-2"></th>
        </tr></thead><tbody>${blocked.map(b => `<tr class="border-t">
          <td class="p-2 font-mono text-xs">${_esc(b.sender_id)}</td>
          <td class="p-2">${_esc(b.reason)}</td>
          <td class="p-2 text-xs text-slate-500">${_fmtTs(b.blocked_at)}</td>
          <td class="p-2"><button onclick="unblockSender('${_esc(b.sender_id)}')" class="text-xs px-2 py-1 bg-red-100 rounded">Unblock</button></td>
        </tr>`).join('')}</tbody></table>`;
  } catch (e) {
    funnel.innerHTML = `<div class="text-red-600 text-sm">Lỗi: ${_esc(e.message)}</div>`;
  }
}
window.unblockSender = async (sid) => {
  if (!confirm('Gỡ block sender ' + sid + '?')) return;
  try { await api('/analytics/spam/unblock', { method: 'POST', body: JSON.stringify({ sender_id: sid }) }); loadRevenue(); }
  catch (e) { alert('Lỗi: ' + e.message); }
};
document.getElementById('rev-days')?.addEventListener('change', loadRevenue);
document.getElementById('rev-refresh')?.addEventListener('click', loadRevenue);

// ── Knowledge Sync (v7) ──
async function loadKnowledgeSync() {
  const kpis = document.getElementById('ks-kpis');
  const runs = document.getElementById('ks-runs');
  if (!kpis) return;
  runs.innerHTML = 'Đang tải...';
  try {
    const s = await api('/admin/etl/stats?days=30');
    const agg = s.agg || {};
    const last = s.last_run;
    kpis.innerHTML = [
      { label: 'Total runs (30d)', val: agg.total_runs || 0, sub: last ? `last ${_fmtTs(last.started_at)}` : 'chưa chạy' },
      { label: 'Hotels synced', val: agg.hotels_synced || 0, sub: `Gemini ${agg.gemini_calls || 0} / fallback ${agg.fallback_calls || 0}` },
      { label: 'Failures', val: agg.failures || 0, sub: agg.failures > 0 ? '⚠️ review below' : '✅ all ok' },
      { label: 'Total time', val: Math.round((agg.total_duration_ms || 0) / 60000) + ' phút', sub: 'cho 30 ngày' },
    ].map(k => `<div class="bg-white rounded-xl shadow p-4">
      <div class="text-xs text-slate-500">${k.label}</div>
      <div class="text-2xl font-bold mt-1">${k.val}</div>
      <div class="text-xs text-slate-400 mt-1">${k.sub}</div>
    </div>`).join('');

    const recent = s.recent_runs || [];
    runs.innerHTML = recent.length === 0
      ? '<div class="text-sm text-slate-500">Chưa có run nào. Bấm "Run sync ngay" để thử.</div>'
      : `<table class="w-full text-sm"><thead class="bg-slate-50"><tr>
          <th class="p-2 text-left text-xs">Run #</th>
          <th class="p-2 text-left text-xs">Started</th>
          <th class="p-2 text-left text-xs">Status</th>
          <th class="p-2 text-left text-xs">Hotels</th>
          <th class="p-2 text-left text-xs">Providers</th>
          <th class="p-2 text-left text-xs">Duration</th>
          <th class="p-2 text-left text-xs">Trigger</th>
        </tr></thead><tbody>${recent.map(r => `<tr class="border-t">
          <td class="p-2">#${r.id}</td>
          <td class="p-2 text-xs">${_fmtTs(r.started_at)}</td>
          <td class="p-2"><span class="px-2 py-0.5 rounded text-xs ${r.status === 'completed' ? 'bg-green-100 text-green-700' : r.status === 'partial' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'}">${r.status}</span></td>
          <td class="p-2 text-xs">${r.hotels_ok || 0}/${r.hotels_total || 0}${r.hotels_failed > 0 ? ` <span class="text-red-600">(${r.hotels_failed} fail)</span>` : ''}</td>
          <td class="p-2 text-xs">G:${r.provider_gemini || 0} / F:${r.provider_fallback || 0}</td>
          <td class="p-2 text-xs">${r.duration_ms ? Math.round(r.duration_ms / 1000) + 's' : '-'}</td>
          <td class="p-2 text-xs font-mono">${r.trigger_source || '-'}</td>
        </tr>`).join('')}</tbody></table>`;
  } catch (e) {
    runs.innerHTML = `<div class="text-red-600 text-sm">Lỗi: ${_esc(e.message)}</div>`;
  }
}

document.getElementById('ks-refresh')?.addEventListener('click', loadKnowledgeSync);

document.getElementById('ks-run-btn')?.addEventListener('click', async () => {
  if (!confirm('Chạy ETL sync ngay? (incremental)')) return;
  const btn = document.getElementById('ks-run-btn');
  btn.disabled = true; btn.textContent = '⏳ Đang chạy...';
  try {
    const r = await api('/admin/etl/run', { method: 'POST', body: JSON.stringify({}) });
    alert(`ETL ${r.result.status}\n${r.result.hotels_ok} ok / ${r.result.hotels_failed} failed\n${Math.round(r.result.duration_ms / 1000)}s`);
    loadKnowledgeSync();
  } catch (e) { alert('Lỗi: ' + e.message); }
  finally { btn.disabled = false; btn.textContent = '▶ Run sync ngay'; }
});

document.getElementById('ks-force-btn')?.addEventListener('click', async () => {
  if (!confirm('Force re-sync TẤT CẢ hotels? (có thể mất nhiều phút)')) return;
  const btn = document.getElementById('ks-force-btn');
  btn.disabled = true; btn.textContent = '⏳ Forcing...';
  try {
    const r = await api('/admin/etl/run', { method: 'POST', body: JSON.stringify({ force: true }) });
    alert(`Force ETL ${r.result.status}\n${r.result.hotels_ok} ok / ${r.result.hotels_failed} failed`);
    loadKnowledgeSync();
  } catch (e) { alert('Lỗi: ' + e.message); }
  finally { btn.disabled = false; btn.textContent = '↻ Force re-sync all'; }
});

document.getElementById('ks-preview-btn')?.addEventListener('click', async () => {
  const hid = document.getElementById('ks-preview-id').value;
  const pre = document.getElementById('ks-preview');
  if (!hid) return;
  pre.textContent = 'Đang tải...';
  try {
    const r = await api('/admin/etl/knowledge/' + encodeURIComponent(hid));
    pre.textContent = JSON.stringify(r, null, 2);
  } catch (e) { pre.textContent = 'Lỗi: ' + e.message; }
});

// ====== Training Review ======
const trainingState = { tier: 'pending', provider: '', intent: '', offset: 0, limit: 20, total: 0 };

function escapeHtml(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatRelTime(ts) {
  if (!ts) return '-';
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'vừa xong';
  if (diff < 3600_000) return Math.floor(diff / 60_000) + ' phút trước';
  if (diff < 86400_000) return Math.floor(diff / 3600_000) + ' giờ trước';
  return Math.floor(diff / 86400_000) + ' ngày trước';
}

async function loadTraining() {
  trainingState.offset = 0;
  await Promise.all([loadTrainingStats(), loadTrainingDistinct(), loadTrainingList()]);
}

async function loadTrainingStats() {
  try {
    const s = await api('/training/stats');
    const byTier = {};
    (s.by_tier || []).forEach(r => byTier[r.tier] = r.n);
    document.getElementById('stat-pending').textContent = byTier.pending || 0;
    document.getElementById('stat-approved').textContent = byTier.approved || 0;
    document.getElementById('stat-trusted').textContent = byTier.trusted || 0;
    document.getElementById('stat-rejected').textContent = (byTier.rejected || 0) + (byTier.blacklisted || 0);
    document.getElementById('stat-hits').textContent = s.cache_hits_7d || 0;
    // Update sidebar badge
    const badge = document.getElementById('training-badge');
    if (badge) {
      const pendingCount = byTier.pending || 0;
      if (pendingCount > 0) { badge.textContent = pendingCount > 99 ? '99+' : pendingCount; badge.classList.remove('hidden'); }
      else badge.classList.add('hidden');
    }
  } catch (e) { console.warn('training stats fail:', e.message); }
}

async function loadTrainingDistinct() {
  try {
    const d = await api('/training/meta/distinct');
    const provSel = document.getElementById('training-provider');
    const intSel = document.getElementById('training-intent');
    if (provSel.options.length <= 1) {
      (d.providers || []).forEach(p => {
        const o = document.createElement('option'); o.value = p; o.textContent = p; provSel.appendChild(o);
      });
    }
    if (intSel.options.length <= 1) {
      (d.intents || []).forEach(i => {
        const o = document.createElement('option'); o.value = i; o.textContent = i; intSel.appendChild(o);
      });
    }
  } catch (e) { /* non-fatal */ }
}

async function loadTrainingList() {
  const container = document.getElementById('training-list');
  container.innerHTML = '<div class="text-slate-400 text-sm p-4">Đang tải...</div>';
  try {
    const qs = new URLSearchParams({
      tier: trainingState.tier,
      provider: trainingState.provider,
      intent: trainingState.intent,
      limit: trainingState.limit,
      offset: trainingState.offset,
    }).toString();
    const r = await api('/training/list?' + qs);
    trainingState.total = r.total;
    if (r.items.length === 0) {
      container.innerHTML = '<div class="bg-white rounded-lg shadow-sm p-8 text-center text-slate-500 border border-slate-200">Chưa có entry nào ở tier <b>' + trainingState.tier + '</b>.</div>';
    } else {
      container.innerHTML = r.items.map(renderTrainingRow).join('');
    }
    // Pager
    const info = document.getElementById('training-pager-info');
    const start = trainingState.offset + 1;
    const end = Math.min(trainingState.offset + trainingState.limit, r.total);
    info.textContent = r.total > 0 ? `Hiển thị ${start}-${end} / ${r.total} entries` : '';
    document.getElementById('training-prev').disabled = trainingState.offset <= 0;
    document.getElementById('training-next').disabled = end >= r.total;
    if (window.lucide) window.lucide.createIcons();
  } catch (e) {
    container.innerHTML = '<div class="text-rose-600 text-sm p-4">Lỗi: ' + escapeHtml(e.message) + '</div>';
  }
}

function tierBadge(tier) {
  const map = {
    pending: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Pending' },
    approved: { bg: 'bg-emerald-100', text: 'text-emerald-800', label: 'Approved' },
    trusted: { bg: 'bg-blue-100', text: 'text-blue-800', label: 'Trusted' },
    rejected: { bg: 'bg-rose-100', text: 'text-rose-800', label: 'Rejected' },
    blacklisted: { bg: 'bg-slate-300', text: 'text-slate-800', label: 'Blacklisted' },
  };
  const m = map[tier] || { bg: 'bg-slate-100', text: 'text-slate-700', label: tier };
  return `<span class="text-xs font-medium ${m.bg} ${m.text} px-2 py-0.5 rounded">${m.label}</span>`;
}

function renderTrainingRow(row) {
  const tags = (row.context_tags || []).map(t => `<span class="inline-block text-xs bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded mr-1">${escapeHtml(t)}</span>`).join('');
  const displayedResponse = row.admin_edited_response || row.ai_response;
  const editedBadge = row.admin_edited_response ? '<span class="text-xs bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded ml-1">đã sửa</span>' : '';
  const isActionable = row.tier === 'pending';
  const scoreClass = row.feedback_score > 0 ? 'text-emerald-600' : row.feedback_score < 0 ? 'text-rose-600' : 'text-slate-400';
  const feedbackSummary = (row.positive_feedback || row.negative_feedback)
    ? `<span class="text-xs ${scoreClass} font-semibold">★${row.feedback_score || 0} (<span class="text-emerald-600">+${row.positive_feedback}</span>/<span class="text-rose-600">-${row.negative_feedback}</span>)</span>`
    : '';
  const checkbox = row.tier === 'pending'
    ? `<input type="checkbox" class="bulk-checkbox mr-2" data-bulk-id="${row.id}" title="Chọn để bulk action"/>`
    : '';
  return `
    <div class="bg-white rounded-lg shadow-sm p-4 border border-slate-200" data-id="${row.id}">
      <div class="flex items-start justify-between mb-2 gap-2">
        <div class="flex items-center gap-2 flex-wrap">
          ${checkbox}
          ${tierBadge(row.tier)}
          <span class="text-xs text-slate-500">#${row.id}</span>
          <span class="text-xs text-slate-500">${escapeHtml(row.ai_provider || 'unknown')}</span>
          ${row.intent_category ? `<span class="text-xs bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded">${escapeHtml(row.intent_category)}</span>` : ''}
          <span class="text-xs text-slate-400">hits=${row.hits_count}</span>
          ${feedbackSummary}
          <span class="text-xs text-slate-400">${formatRelTime(row.created_at)}</span>
        </div>
        <div class="flex gap-1 flex-wrap">
          ${isActionable ? `
            <button class="training-approve bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-3 py-1 rounded font-medium">✓ Duyệt</button>
            <button class="training-edit bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 py-1 rounded font-medium">✎ Sửa</button>
            <button class="training-reject bg-rose-600 hover:bg-rose-700 text-white text-xs px-3 py-1 rounded">✗ Từ chối</button>
            <button class="training-blacklist bg-slate-700 hover:bg-slate-800 text-white text-xs px-3 py-1 rounded">🚫 Chặn</button>
          ` : row.tier === 'approved' || row.tier === 'trusted' ? `
            <button class="training-edit bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 py-1 rounded">✎ Sửa</button>
            <button class="training-reject bg-rose-600 hover:bg-rose-700 text-white text-xs px-3 py-1 rounded">Hủy</button>
          ` : ''}
          <button class="training-feedback-up bg-white border border-emerald-500 text-emerald-600 hover:bg-emerald-50 text-xs px-2 py-1 rounded" title="Đánh giá tốt">👍</button>
          <button class="training-feedback-down bg-white border border-rose-500 text-rose-600 hover:bg-rose-50 text-xs px-2 py-1 rounded" title="Đánh giá không ổn">👎</button>
          <button class="training-feedback-history bg-white border text-slate-600 hover:bg-slate-50 text-xs px-2 py-1 rounded" title="Lịch sử feedback">📊</button>
        </div>
      </div>
      <div class="mb-2">
        <div class="text-xs font-semibold text-slate-500 uppercase mb-1">Khách hỏi</div>
        <div class="text-sm text-slate-800 bg-slate-50 p-2 rounded border border-slate-200">${escapeHtml(row.customer_question)}</div>
      </div>
      <div>
        <div class="text-xs font-semibold text-slate-500 uppercase mb-1">Bot trả lời ${editedBadge}</div>
        <div class="training-response text-sm text-slate-800 bg-emerald-50 p-2 rounded border border-emerald-200 whitespace-pre-wrap">${escapeHtml(displayedResponse)}</div>
      </div>
      ${tags ? `<div class="mt-2">${tags}</div>` : ''}
      ${row.admin_notes ? `<div class="mt-2 text-xs text-slate-600 italic">Ghi chú: ${escapeHtml(row.admin_notes)}</div>` : ''}
      <div class="training-feedback-panel hidden mt-3 pt-3 border-t border-slate-200" data-feedback-for="${row.id}"></div>
    </div>`;
}

async function trainingApprove(id, editedResponse) {
  try {
    await api(`/training/${id}/approve`, { method: 'POST', body: JSON.stringify({ edited_response: editedResponse || undefined }) });
    await Promise.all([loadTrainingStats(), loadTrainingList()]);
  } catch (e) { alert('Lỗi duyệt: ' + e.message); }
}

async function trainingReject(id) {
  const reason = prompt('Lý do từ chối (bắt buộc, ≥3 ký tự):');
  if (!reason || reason.trim().length < 3) return;
  try {
    await api(`/training/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
    await Promise.all([loadTrainingStats(), loadTrainingList()]);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function trainingBlacklist(id) {
  if (!confirm('Blacklist entry này? Pattern tương tự sẽ bị chặn tự động.')) return;
  const reason = prompt('Lý do blacklist (tùy chọn):') || 'spam/troll pattern';
  try {
    await api(`/training/${id}/blacklist`, { method: 'POST', body: JSON.stringify({ reason }) });
    await Promise.all([loadTrainingStats(), loadTrainingList()]);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

function trainingEdit(id, currentResponse) {
  const edited = prompt('Sửa câu trả lời (bot sẽ dùng phiên bản này khi match):', currentResponse);
  if (edited === null) return;
  if (edited.trim().length < 3) { alert('Phản hồi quá ngắn'); return; }
  trainingApprove(id, edited.trim());
}

// Phase 3: feedback helpers
const SIGNAL_LABEL = {
  positive_thanks: '🙏 Cảm ơn',
  positive_phone_given: '📞 Cho SĐT',
  positive_booking_progress: '📅 Tiếp tục đặt',
  positive_different_topic: '✅ Chuyển chủ đề',
  negative_explicit: '❌ Nói sai',
  negative_repeated_question: '🔁 Hỏi lại',
  negative_handoff_request: '🆘 Xin gặp người',
  negative_complaint: '😠 Khiếu nại',
  admin_manual: '👤 Admin',
  neutral: '• neutral',
};

async function trainingFeedbackGrade(id, sentiment) {
  const note = sentiment === 'negative' ? prompt('Ghi chú (tùy chọn):') : null;
  try {
    await api(`/training/${id}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ sentiment, note: note || undefined }),
    });
    await loadTrainingList();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function trainingFeedbackHistory(id, panel) {
  if (!panel.classList.contains('hidden')) { panel.classList.add('hidden'); return; }
  panel.innerHTML = '<div class="text-sm text-slate-400">Đang tải...</div>';
  panel.classList.remove('hidden');
  try {
    const r = await api(`/training/${id}/feedback`);
    if (r.items.length === 0) {
      panel.innerHTML = '<div class="text-sm text-slate-500">Chưa có feedback.</div>';
      return;
    }
    panel.innerHTML = `
      <div class="text-xs font-semibold text-slate-600 mb-2">Lịch sử feedback (${r.items.length} mục gần nhất):</div>
      <div class="space-y-1 max-h-48 overflow-y-auto">
        ${r.items.map(f => {
          const sentClass = f.sentiment === 'positive' ? 'bg-emerald-50 border-emerald-200' : f.sentiment === 'negative' ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200';
          return `<div class="${sentClass} border rounded p-2 text-xs">
            <div class="flex justify-between items-center">
              <span class="font-medium">${SIGNAL_LABEL[f.signal] || f.signal}</span>
              <span class="text-slate-500">${formatRelTime(f.created_at)}</span>
            </div>
            ${f.follow_up_message ? `<div class="mt-1 text-slate-700 italic">"${escapeHtml(f.follow_up_message)}"</div>` : ''}
          </div>`;
        }).join('')}
      </div>`;
  } catch (e) {
    panel.innerHTML = '<div class="text-sm text-rose-600">Lỗi: ' + escapeHtml(e.message) + '</div>';
  }
}

// Event delegation cho list
document.getElementById('training-list')?.addEventListener('click', (ev) => {
  const row = ev.target.closest('[data-id]');
  if (!row) return;
  const id = parseInt(row.dataset.id, 10);
  const responseEl = row.querySelector('.training-response');
  const currentResponse = responseEl ? responseEl.textContent : '';
  const panel = row.querySelector('.training-feedback-panel');
  if (ev.target.classList.contains('training-approve')) trainingApprove(id);
  else if (ev.target.classList.contains('training-reject')) trainingReject(id);
  else if (ev.target.classList.contains('training-blacklist')) trainingBlacklist(id);
  else if (ev.target.classList.contains('training-edit')) trainingEdit(id, currentResponse);
  else if (ev.target.classList.contains('training-feedback-up')) trainingFeedbackGrade(id, 'positive');
  else if (ev.target.classList.contains('training-feedback-down')) trainingFeedbackGrade(id, 'negative');
  else if (ev.target.classList.contains('training-feedback-history') && panel) trainingFeedbackHistory(id, panel);
});

// v11: bulk checkbox events
document.getElementById('training-list')?.addEventListener('change', (ev) => {
  if (!ev.target.classList.contains('bulk-checkbox')) return;
  const id = parseInt(ev.target.dataset.bulkId, 10);
  if (ev.target.checked) bulkSelected.add(id);
  else bulkSelected.delete(id);
  toggleBulkToolbar();
});

// Filter changes
document.getElementById('training-tier')?.addEventListener('change', (e) => {
  trainingState.tier = e.target.value; trainingState.offset = 0; loadTrainingList();
});
document.getElementById('training-provider')?.addEventListener('change', (e) => {
  trainingState.provider = e.target.value; trainingState.offset = 0; loadTrainingList();
});
document.getElementById('training-intent')?.addEventListener('change', (e) => {
  trainingState.intent = e.target.value; trainingState.offset = 0; loadTrainingList();
});
document.getElementById('training-refresh')?.addEventListener('click', loadTraining);
document.getElementById('training-prev')?.addEventListener('click', () => {
  trainingState.offset = Math.max(0, trainingState.offset - trainingState.limit);
  loadTrainingList();
});
document.getElementById('training-next')?.addEventListener('click', () => {
  trainingState.offset += trainingState.limit;
  loadTrainingList();
});
document.getElementById('training-promote')?.addEventListener('click', async () => {
  try {
    const r = await api('/training/promote-trusted', { method: 'POST' });
    alert(`Promoted ${r.promoted} → trusted. Demoted ${r.demoted} → pending.`);
    await loadTraining();
  } catch (e) { alert('Lỗi: ' + e.message); }
});

document.getElementById('training-seed-btn')?.addEventListener('click', async () => {
  const question = prompt('Câu hỏi của khách (VD: "Có wifi không?"):');
  if (!question || question.trim().length < 3) return;
  const response = prompt('Câu trả lời mẫu (bot sẽ dùng nguyên văn khi match):');
  if (!response || response.trim().length < 3) return;
  const intent_category = prompt('Intent category (tùy chọn, VD: amenity_q, price_q, location_q):') || 'manual_seed';
  try {
    const r = await api('/training/seed', {
      method: 'POST',
      body: JSON.stringify({ question: question.trim(), response: response.trim(), intent_category, notes: 'manual seed' }),
    });
    alert(r.is_new ? `Đã thêm Q&A #${r.qa_cache_id}` : 'Q&A này đã tồn tại (merge hits)');
    await loadTraining();
  } catch (e) { alert('Lỗi: ' + e.message); }
});

// ═══════════════════════════════════════════════════════════
// v11: FAQ Discovery + Bulk actions + Similar detection
// ═══════════════════════════════════════════════════════════
const bulkSelected = new Set();

function toggleBulkToolbar() {
  const toolbar = document.getElementById('bulk-toolbar');
  const count = document.getElementById('bulk-count');
  if (bulkSelected.size > 0) {
    toolbar.classList.remove('hidden');
    count.textContent = bulkSelected.size;
  } else {
    toolbar.classList.add('hidden');
  }
}

function toggleFaqPanel() {
  const panel = document.getElementById('faq-discover-panel');
  if (panel.classList.contains('hidden')) {
    panel.classList.remove('hidden');
    loadFaqDiscovery();
  } else panel.classList.add('hidden');
}

function toggleSimilarPanel() {
  const panel = document.getElementById('similar-panel');
  if (panel.classList.contains('hidden')) {
    panel.classList.remove('hidden');
    loadSimilar();
  } else panel.classList.add('hidden');
}

async function loadFaqDiscovery() {
  const days = document.getElementById('faq-days').value;
  const minFreq = document.getElementById('faq-min-freq').value;
  const stats = document.getElementById('faq-stats');
  const list = document.getElementById('faq-clusters');
  stats.textContent = '⏳ Đang quét...';
  list.innerHTML = '';
  try {
    const r = await api(`/training/discover-faqs?days=${days}&min_frequency=${minFreq}`);
    stats.innerHTML = `<b>${r.total_user_questions}</b> câu hỏi / <b>${r.total_clusters}</b> clusters / ` +
      `<span class="text-amber-600"><b>${r.uncached_clusters}</b> CHƯA có trong cache</span> / ` +
      `<span class="text-blue-600"><b>${r.cached_but_pending_clusters}</b> đang pending</span>`;
    if (!r.suggestions?.length) {
      list.innerHTML = '<div class="text-slate-500 p-4 text-center">Chưa có FAQ nào với frequency ≥ ' + minFreq + '.</div>';
      return;
    }
    list.innerHTML = r.suggestions.map(renderFaqCluster).join('');
    wireFaqClusterActions();
  } catch (e) {
    stats.innerHTML = `<span class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</span>`;
  }
}

function renderFaqCluster(c) {
  const statusBadge = c.in_cache
    ? `<span class="text-xs bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">✓ Đã có (${c.cache_match.tier})</span>`
    : c.cache_match?.tier === 'pending'
    ? `<span class="text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">⏳ Pending #${c.cache_match.qa_cache_id}</span>`
    : `<span class="text-xs bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded font-bold">⚠ CHƯA CÓ</span>`;

  const freqColor = c.frequency >= 10 ? 'text-rose-600' : c.frequency >= 5 ? 'text-amber-600' : 'text-slate-600';

  return `<div class="bg-slate-50 border border-slate-200 rounded p-3" data-faq-id="${c.id}">
    <div class="flex items-start justify-between gap-2 mb-2">
      <div class="flex-1">
        <div class="flex items-center gap-2 flex-wrap mb-1">
          ${statusBadge}
          <span class="text-xs font-bold ${freqColor}">× ${c.frequency} lần</span>
          <span class="text-xs text-slate-500">${c.unique_users} users</span>
          <span class="text-xs bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded">${escapeHtml(c.suggested_intent)}</span>
          <span class="text-xs text-slate-400">${formatRelTime(c.last_asked_at)}</span>
        </div>
        <div class="text-sm font-medium text-slate-800">"${escapeHtml(c.representative_question)}"</div>
        ${c.variants.length > 1 ? `<details class="text-xs text-slate-500 mt-1">
          <summary class="cursor-pointer">${c.variants.length} biến thể</summary>
          <ul class="list-disc list-inside mt-1 space-y-0.5">
            ${c.variants.map(v => `<li>${escapeHtml(v.slice(0, 120))}</li>`).join('')}
          </ul>
        </details>` : ''}
      </div>
      ${!c.in_cache ? `<button class="faq-add bg-blue-600 hover:bg-blue-700 text-white text-xs px-3 py-1 rounded font-medium" data-q="${escapeHtml(c.representative_question)}" data-intent="${escapeHtml(c.suggested_intent)}">➕ Thêm training</button>` : ''}
    </div>
  </div>`;
}

function wireFaqClusterActions() {
  document.querySelectorAll('.faq-add').forEach(btn => {
    btn.addEventListener('click', async () => {
      const q = btn.dataset.q;
      const intent = btn.dataset.intent;
      const response = prompt(`Soạn câu trả lời cho:\n"${q}"\n\nAdmin nhập câu trả lời chuẩn để bot học:`);
      if (!response || response.trim().length < 3) return;
      try {
        await api('/training/discover-faqs/add', {
          method: 'POST',
          body: JSON.stringify({
            question: q,
            response: response.trim(),
            intent_category: intent,
            notes: 'Added from FAQ Discovery',
          }),
        });
        alert('✓ Đã thêm vào training (tier=approved). Bot sẽ dùng ngay.');
        loadFaqDiscovery();
        loadTrainingStats();
      } catch (e) { alert('Lỗi: ' + e.message); }
    });
  });
}

async function loadSimilar() {
  const list = document.getElementById('similar-pairs');
  list.innerHTML = '<div class="text-slate-400 p-4">⏳ Đang quét...</div>';
  try {
    const r = await api('/training/similar?threshold=0.9');
    if (!r.pairs?.length) {
      list.innerHTML = '<div class="text-emerald-600 p-4">✓ Không có cặp nào trùng ≥ 90%.</div>';
      return;
    }
    list.innerHTML = r.pairs.map(p => `
      <div class="bg-amber-50 border border-amber-200 rounded p-3">
        <div class="text-xs text-amber-700 mb-2">Độ tương tự: <b>${(p.similarity * 100).toFixed(1)}%</b></div>
        <div class="grid grid-cols-2 gap-3">
          <div class="bg-white p-2 rounded border">
            <div class="text-xs text-slate-500">Entry #${p.a.id} · tier ${p.a.tier}</div>
            <div class="text-sm">${escapeHtml(p.a.question)}</div>
            <button class="merge-btn bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-2 py-1 rounded mt-2" data-keep="${p.a.id}" data-remove="${p.b.id}">Giữ này, xoá #${p.b.id}</button>
          </div>
          <div class="bg-white p-2 rounded border">
            <div class="text-xs text-slate-500">Entry #${p.b.id} · tier ${p.b.tier}</div>
            <div class="text-sm">${escapeHtml(p.b.question)}</div>
            <button class="merge-btn bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-2 py-1 rounded mt-2" data-keep="${p.b.id}" data-remove="${p.a.id}">Giữ này, xoá #${p.a.id}</button>
          </div>
        </div>
      </div>
    `).join('');
    list.querySelectorAll('.merge-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm(`Merge: giữ #${btn.dataset.keep}, xoá #${btn.dataset.remove}?`)) return;
        try {
          await api('/training/merge', { method: 'POST', body: JSON.stringify({ keep_id: +btn.dataset.keep, remove_id: +btn.dataset.remove }) });
          loadSimilar();
          loadTrainingStats();
          loadTrainingList();
        } catch (e) { alert('Lỗi: ' + e.message); }
      });
    });
  } catch (e) {
    list.innerHTML = `<div class="text-rose-600 p-4">${escapeHtml(e.message)}</div>`;
  }
}

document.getElementById('training-toggle-discover')?.addEventListener('click', toggleFaqPanel);
document.getElementById('training-toggle-similar')?.addEventListener('click', toggleSimilarPanel);
document.getElementById('faq-refresh')?.addEventListener('click', loadFaqDiscovery);
document.getElementById('faq-days')?.addEventListener('change', loadFaqDiscovery);
document.getElementById('faq-min-freq')?.addEventListener('change', loadFaqDiscovery);
document.getElementById('similar-refresh')?.addEventListener('click', loadSimilar);

document.getElementById('bulk-approve')?.addEventListener('click', async () => {
  if (bulkSelected.size === 0) return;
  const notes = prompt(`Ghi chú cho ${bulkSelected.size} entries (tùy chọn):`);
  try {
    const r = await api('/training/bulk/approve', { method: 'POST', body: JSON.stringify({ ids: [...bulkSelected], notes: notes || 'bulk approve' }) });
    alert(`✓ Duyệt ${r.approved}/${r.requested} entries`);
    bulkSelected.clear();
    toggleBulkToolbar();
    loadTrainingList();
    loadTrainingStats();
  } catch (e) { alert('Lỗi: ' + e.message); }
});

document.getElementById('bulk-reject')?.addEventListener('click', async () => {
  if (bulkSelected.size === 0) return;
  const reason = prompt(`Lý do từ chối ${bulkSelected.size} entries (bắt buộc):`);
  if (!reason || reason.trim().length < 3) return;
  try {
    const r = await api('/training/bulk/reject', { method: 'POST', body: JSON.stringify({ ids: [...bulkSelected], reason: reason.trim() }) });
    alert(`✗ Từ chối ${r.rejected}/${r.requested} entries`);
    bulkSelected.clear();
    toggleBulkToolbar();
    loadTrainingList();
    loadTrainingStats();
  } catch (e) { alert('Lỗi: ' + e.message); }
});

document.getElementById('bulk-clear')?.addEventListener('click', () => {
  bulkSelected.clear();
  document.querySelectorAll('.bulk-checkbox').forEach(cb => cb.checked = false);
  toggleBulkToolbar();
});

// ─── Phase 4: Cost Dashboard + Threshold Tuning ──────────────────
async function loadTrainingCost() {
  const days = parseInt(document.getElementById('training-cost-days').value || '7', 10);
  try {
    const c = await api('/training/cost-stats?days=' + days);
    document.getElementById('cost-total-tokens').textContent = (c.total_tokens_est || 0).toLocaleString();
    document.getElementById('cost-total-usd').textContent = '$' + (c.total_cost_usd_est || 0).toFixed(4);
    document.getElementById('cost-hit-rate').textContent = ((c.hit_rate || 0) * 100).toFixed(1) + '%';
    document.getElementById('cost-cache-served').textContent = (c.cache_hits_served || 0).toLocaleString();
    document.getElementById('cost-savings-usd').textContent = '$' + (c.savings_usd_est || 0).toFixed(4);

    // By provider breakdown table
    const byProv = document.getElementById('cost-by-provider');
    if ((c.by_provider || []).length === 0) {
      byProv.innerHTML = '<div class="text-slate-400">Chưa có data trong khoảng này.</div>';
    } else {
      const rows = c.by_provider.map(p => `
        <tr class="border-b border-slate-100">
          <td class="py-1 pr-3 font-mono">${escapeHtml(p.ai_provider || 'unknown')}</td>
          <td class="py-1 pr-3 text-slate-500">${escapeHtml(p.ai_model || '-')}</td>
          <td class="py-1 pr-3 text-right">${(p.calls || 0).toLocaleString()}</td>
          <td class="py-1 pr-3 text-right">${(p.tokens_out || 0).toLocaleString()}</td>
          <td class="py-1 pr-3 text-right text-slate-600">$${(p.cost_usd_est || 0).toFixed(4)}</td>
          <td class="py-1 pr-3 text-right text-emerald-600 font-medium">${(p.total_hits || 0).toLocaleString()} hits</td>
        </tr>`).join('');
      byProv.innerHTML = `<table class="w-full">
        <thead><tr class="text-slate-500"><th class="text-left font-normal py-1 pr-3">Provider</th><th class="text-left font-normal py-1 pr-3">Model</th><th class="text-right font-normal py-1 pr-3">Calls</th><th class="text-right font-normal py-1 pr-3">Out tok</th><th class="text-right font-normal py-1 pr-3">Cost</th><th class="text-right font-normal py-1 pr-3">Cache hits</th></tr></thead>
        <tbody>${rows}</tbody></table>`;
    }
  } catch (e) { console.warn('cost stats fail:', e.message); }
}

async function loadConfidenceDist() {
  const days = parseInt(document.getElementById('training-cost-days').value || '7', 10);
  try {
    const d = await api('/training/confidence-dist?days=' + days);
    document.getElementById('conf-dist-samples').textContent = d.total_samples + ' samples';
    const buckets = d.buckets || {};
    const max = Math.max(1, ...Object.values(buckets));
    const chart = document.getElementById('conf-dist-chart');
    chart.innerHTML = Object.entries(buckets).map(([label, count]) => {
      const hPct = (count / max) * 100;
      const inDangerZone = label < '0.70';
      const color = inDangerZone ? 'bg-amber-400' : 'bg-emerald-500';
      return `<div class="flex-1 flex flex-col items-center gap-1" title="${label}: ${count} hits">
        <div class="${color} w-full rounded-t" style="height: ${hPct}%; min-height: 2px;"></div>
        <div class="text-[10px] text-slate-500 rotate-45 origin-top-left mt-1">${label}</div>
      </div>`;
    }).join('');
  } catch (e) { console.warn('conf dist fail:', e.message); }
}

async function loadThreshold() {
  try {
    const t = await api('/training/threshold');
    const slider = document.getElementById('threshold-slider');
    slider.value = t.threshold;
    document.getElementById('threshold-current').textContent = 'Hiện tại: ' + t.threshold.toFixed(2);
  } catch (e) { console.warn('threshold fail:', e.message); }
}

document.getElementById('threshold-slider')?.addEventListener('input', (e) => {
  document.getElementById('threshold-current').textContent = 'Sẽ đặt: ' + parseFloat(e.target.value).toFixed(2);
});

document.getElementById('threshold-save')?.addEventListener('click', async () => {
  const v = parseFloat(document.getElementById('threshold-slider').value);
  try {
    const r = await api('/training/threshold', { method: 'POST', body: JSON.stringify({ value: v }) });
    document.getElementById('threshold-current').textContent = 'Hiện tại: ' + r.threshold.toFixed(2);
    alert('Đã lưu threshold = ' + r.threshold + '. Có hiệu lực cho request tiếp theo.');
  } catch (e) { alert('Lỗi: ' + e.message); }
});

document.getElementById('training-cost-days')?.addEventListener('change', () => {
  loadTrainingCost(); loadConfidenceDist();
});

document.getElementById('training-toggle-cost')?.addEventListener('click', () => {
  const panel = document.getElementById('training-cost-panel');
  const btn = document.getElementById('training-toggle-cost');
  if (panel.classList.contains('hidden')) {
    panel.classList.remove('hidden');
    btn.textContent = '📊 Ẩn Cost';
    loadTrainingCost();
    loadConfidenceDist();
    loadThreshold();
  } else {
    panel.classList.add('hidden');
    btn.textContent = '📊 Cost & Tuning';
  }
});

// Auto-refresh badge mỗi 60s khi đang ở tab khác (nhắc có pending mới)
setInterval(() => { if (document.visibilityState === 'visible') loadTrainingStats().catch(() => {}); }, 60_000);

// ====== News → Post ======
const newsState = { status: 'pending', offset: 0, limit: 20, total: 0 };

async function loadNews() {
  newsState.offset = 0;
  await Promise.all([loadNewsStats(), loadNewsList()]);
}

async function loadNewsStats() {
  try {
    const s = await api('/news/stats');
    const byStatus = {};
    (s.drafts_by_status || []).forEach(r => byStatus[r.status] = r.n);
    document.getElementById('news-stat-articles24h').textContent = s.articles_24h || 0;
    document.getElementById('news-stat-pending').textContent = byStatus.pending || 0;
    document.getElementById('news-stat-approved').textContent = byStatus.approved || 0;
    document.getElementById('news-stat-published').textContent = s.published_7d || 0;
    document.getElementById('news-stat-rejected').textContent = s.auto_rejected_7d || 0;
    document.getElementById('news-stat-sources').textContent = s.sources_enabled || 0;
    const badge = document.getElementById('news-badge');
    if (badge) {
      const p = byStatus.pending || 0;
      if (p > 0) { badge.textContent = p > 99 ? '99+' : p; badge.classList.remove('hidden'); }
      else badge.classList.add('hidden');
    }
  } catch (e) { console.warn('news stats:', e.message); }
}

async function loadNewsList() {
  const container = document.getElementById('news-list');
  container.innerHTML = '<div class="text-slate-400 text-sm p-4">Đang tải...</div>';
  try {
    const qs = new URLSearchParams({
      status: newsState.status, limit: newsState.limit, offset: newsState.offset,
    }).toString();
    const r = await api('/news/list?' + qs);
    newsState.total = r.total;
    if (r.items.length === 0) {
      container.innerHTML = '<div class="bg-white rounded-lg shadow-sm p-8 text-center text-slate-500 border border-slate-200">Chưa có draft ở trạng thái <b>' + newsState.status + '</b>.</div>';
    } else {
      container.innerHTML = r.items.map(renderNewsCard).join('');
    }
    const info = document.getElementById('news-pager-info');
    const start = newsState.offset + 1;
    const end = Math.min(newsState.offset + newsState.limit, r.total);
    info.textContent = r.total > 0 ? `Hiển thị ${start}-${end} / ${r.total} drafts` : '';
    document.getElementById('news-prev').disabled = newsState.offset <= 0;
    document.getElementById('news-next').disabled = end >= r.total;
    if (window.lucide) window.lucide.createIcons();
  } catch (e) {
    container.innerHTML = '<div class="text-rose-600 text-sm p-4">Lỗi: ' + escapeHtml(e.message) + '</div>';
  }
}

function newsStatusBadge(status) {
  const m = {
    pending: { bg: 'bg-amber-100', text: 'text-amber-800', label: 'Pending' },
    approved: { bg: 'bg-emerald-100', text: 'text-emerald-800', label: 'Approved' },
    published: { bg: 'bg-blue-100', text: 'text-blue-800', label: 'Published' },
    rejected: { bg: 'bg-rose-100', text: 'text-rose-800', label: 'Rejected' },
  };
  const v = m[status] || { bg: 'bg-slate-100', text: 'text-slate-700', label: status };
  return `<span class="text-xs font-medium ${v.bg} ${v.text} px-2 py-0.5 rounded">${v.label}</span>`;
}

function renderNewsCard(d) {
  const actions = [];
  const message = d.edited_post || d.draft_post;

  if (d.status === 'pending') {
    actions.push(`<button class="news-approve bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-3 py-1 rounded font-medium">✓ Duyệt (lên lịch)</button>`);
    actions.push(`<button class="news-publish-now bg-blue-600 hover:bg-blue-700 text-white text-xs px-3 py-1 rounded">▶️ Đăng ngay</button>`);
    actions.push(`<button class="news-edit bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 py-1 rounded">✎ Sửa</button>`);
    actions.push(`<button class="news-regen bg-slate-600 hover:bg-slate-700 text-white text-xs px-3 py-1 rounded">🔁 Viết lại</button>`);
    actions.push(`<button class="news-reject bg-rose-600 hover:bg-rose-700 text-white text-xs px-3 py-1 rounded">✗ Từ chối</button>`);
  } else if (d.status === 'approved') {
    actions.push(`<button class="news-publish-now bg-blue-600 hover:bg-blue-700 text-white text-xs px-3 py-1 rounded">▶️ Đăng ngay</button>`);
    actions.push(`<button class="news-edit bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 py-1 rounded">✎ Sửa</button>`);
    actions.push(`<button class="news-reject bg-rose-600 hover:bg-rose-700 text-white text-xs px-3 py-1 rounded">✗ Hủy</button>`);
  } else if (d.status === 'rejected') {
    actions.push(`<button class="news-regen bg-slate-600 hover:bg-slate-700 text-white text-xs px-3 py-1 rounded">🔁 Viết lại</button>`);
  }

  const schLabel = d.scheduled_at ? new Date(d.scheduled_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '';
  const pubLabel = d.published_at ? new Date(d.published_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '';
  const fbLink = d.fb_post_id ? `<a href="https://facebook.com/${escapeHtml(d.fb_post_id)}" target="_blank" class="text-blue-600 hover:underline text-xs">Xem FB post ↗</a>` : '';

  const safety = d.safety_flags || {};
  const safetyBadge = safety.failure_reason
    ? `<span class="text-xs bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded" title="${escapeHtml(safety.failure_reason)}">🛡️ ${escapeHtml(safety.failure_reason)}</span>`
    : (safety.tone
      ? `<span class="text-xs bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">🛡️ tone=${escapeHtml(safety.tone)}${safety.fact_source ? ' + ✓ source' : ''}</span>`
      : '');

  const imagePreview = d.image_url
    ? `<img src="${escapeHtml(d.image_url)}" alt="" class="w-full max-h-48 object-cover rounded mt-2 border border-slate-200" onerror="this.style.display='none'">`
    : '';

  return `
    <div class="bg-white rounded-lg shadow-sm p-4 border border-slate-200" data-id="${d.id}">
      <div class="flex items-start justify-between mb-2 gap-2 flex-wrap">
        <div class="flex items-center gap-2 flex-wrap">
          ${newsStatusBadge(d.status)}
          <span class="text-xs text-slate-500">#${d.id}</span>
          <span class="text-xs bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">${escapeHtml(d.article_source || 'unknown')}</span>
          ${d.region ? `<span class="text-xs bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded">${escapeHtml(d.region)}</span>` : ''}
          ${typeof d.impact_score === 'number' ? `<span class="text-xs text-slate-500">impact=${d.impact_score}</span>` : ''}
          ${safetyBadge}
          <span class="text-xs text-slate-400">${formatRelTime(d.created_at)}</span>
        </div>
        <div class="flex gap-1 flex-wrap">${actions.join('')}</div>
      </div>
      <div class="mb-2 text-xs text-slate-500">
        <a href="${escapeHtml(d.article_url || '#')}" target="_blank" class="hover:underline">📰 ${escapeHtml((d.article_title || '').slice(0, 120))}</a>
      </div>
      <div class="text-sm text-slate-800 bg-emerald-50 p-3 rounded border border-emerald-200 whitespace-pre-wrap news-message">${escapeHtml(message || '')}</div>
      ${imagePreview}
      ${schLabel && d.status === 'approved' ? `<div class="mt-2 text-xs text-blue-700 font-medium">📅 Đã lên lịch: ${schLabel}</div>` : ''}
      ${pubLabel && d.status === 'published' ? `<div class="mt-2 text-xs text-blue-700 font-medium">✅ Đã đăng: ${pubLabel} ${fbLink}</div>` : ''}
      ${d.rejection_reason ? `<div class="mt-2 text-xs text-rose-700 italic">Lý do từ chối: ${escapeHtml(d.rejection_reason)}</div>` : ''}
    </div>`;
}

async function newsApprove(id) {
  const custom = prompt('Giờ đăng (để trống = tự chọn khung T2/T4/T6 20h VN). Format: YYYY-MM-DD HH:MM', '');
  let scheduled_at;
  if (custom && custom.trim()) {
    const t = Date.parse(custom.trim());
    if (!isNaN(t)) scheduled_at = t;
  }
  try {
    await api(`/news/draft/${id}/approve`, { method: 'POST', body: JSON.stringify({ scheduled_at }) });
    await Promise.all([loadNewsStats(), loadNewsList()]);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function newsReject(id) {
  const reason = prompt('Lý do từ chối:');
  if (!reason) return;
  try {
    await api(`/news/draft/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });
    await Promise.all([loadNewsStats(), loadNewsList()]);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function newsEdit(id, currentText) {
  const edited = prompt('Sửa nội dung bài đăng:', currentText);
  if (edited === null) return;
  if (edited.trim().length < 20) { alert('Bài quá ngắn'); return; }
  try {
    await api(`/news/draft/${id}/edit`, { method: 'POST', body: JSON.stringify({ edited_post: edited.trim() }) });
    await loadNewsList();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function newsPublishNow(id) {
  if (!confirm('Đăng BÀI NÀY ngay lập tức lên fanpage?')) return;
  try {
    const r = await api(`/news/draft/${id}/publish-now`, { method: 'POST' });
    alert('Đã đăng thành công! FB post: ' + r.fb_post_id);
    await Promise.all([loadNewsStats(), loadNewsList()]);
  } catch (e) { alert('Lỗi đăng: ' + e.message); }
}

async function newsRegen(id) {
  if (!confirm('Viết lại bài này với angle mới? (draft cũ sẽ bị xóa)')) return;
  try {
    const r = await api(`/news/draft/${id}/regen`, { method: 'POST' });
    alert('Đã tạo draft mới. Status: ' + r.result?.status);
    await Promise.all([loadNewsStats(), loadNewsList()]);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

// Event delegation
document.getElementById('news-list')?.addEventListener('click', (ev) => {
  const row = ev.target.closest('[data-id]');
  if (!row) return;
  const id = parseInt(row.dataset.id, 10);
  const msgEl = row.querySelector('.news-message');
  const currentText = msgEl ? msgEl.textContent : '';
  if (ev.target.classList.contains('news-approve')) newsApprove(id);
  else if (ev.target.classList.contains('news-reject')) newsReject(id);
  else if (ev.target.classList.contains('news-edit')) newsEdit(id, currentText);
  else if (ev.target.classList.contains('news-publish-now')) newsPublishNow(id);
  else if (ev.target.classList.contains('news-regen')) newsRegen(id);
});

// Filters
document.getElementById('news-status')?.addEventListener('change', (e) => {
  newsState.status = e.target.value; newsState.offset = 0; loadNewsList();
});
document.getElementById('news-refresh')?.addEventListener('click', loadNews);
document.getElementById('news-prev')?.addEventListener('click', () => {
  newsState.offset = Math.max(0, newsState.offset - newsState.limit); loadNewsList();
});
document.getElementById('news-next')?.addEventListener('click', () => {
  newsState.offset += newsState.limit; loadNewsList();
});

// Manual trigger buttons
document.getElementById('news-ingest-now')?.addEventListener('click', async (e) => {
  const btn = e.target; btn.disabled = true; btn.textContent = '⏳ Đang fetch...';
  try { const r = await api('/news/ingest-now', { method: 'POST' });
    alert(`Ingested: ${r.new} articles mới / ${r.fetched} fetched (${r.elapsed_ms}ms).`);
    await loadNewsStats();
  } catch (err) { alert('Lỗi: ' + err.message); }
  finally { btn.disabled = false; btn.textContent = '🔄 Ingest ngay'; }
});
document.getElementById('news-classify-now')?.addEventListener('click', async (e) => {
  const btn = e.target; btn.disabled = true; btn.textContent = '⏳ Đang classify...';
  try { const r = await api('/news/classify-now', { method: 'POST', body: JSON.stringify({ limit: 20 }) });
    alert(`Classified ${r.processed}: ${r.passed} passed, ${r.political_filtered} political, ${r.keyword_filtered} no-kw.`);
    await loadNewsStats();
  } catch (err) { alert('Lỗi: ' + err.message); }
  finally { btn.disabled = false; btn.textContent = '⚡ Classify'; }
});
document.getElementById('news-gen-drafts-now')?.addEventListener('click', async (e) => {
  const btn = e.target; btn.disabled = true; btn.textContent = '⏳ Đang viết...';
  try { const r = await api('/news/generate-drafts-now', { method: 'POST', body: JSON.stringify({ limit: 5 }) });
    alert(`Gen drafts: ${r.created} created, ${r.safety_rejected} safety-rejected, ${r.already_exists} dup.`);
    await Promise.all([loadNewsStats(), loadNewsList()]);
  } catch (err) { alert('Lỗi: ' + err.message); }
  finally { btn.disabled = false; btn.textContent = '✍️ Gen drafts'; }
});

// Auto-refresh stats 60s
setInterval(() => { if (document.visibilityState === 'visible') loadNewsStats().catch(() => {}); }, 60_000);

// ═══════════════════════════════════════════════════════════
// Channels tab — FB + Zalo + Website + Google Business
// ═══════════════════════════════════════════════════════════
async function loadChannels() {
  await Promise.all([loadFbStatus(), loadZaloList(), loadZaloStats()]);
  // ZNS + Simulator + Articles (guarded — functions defined later, may not exist in older cache)
  try { if (typeof loadZnsTemplates === 'function') await loadZnsTemplates(); } catch {}
  try { if (typeof loadZnsLog === 'function') await loadZnsLog(); } catch {}
  try { if (typeof zsimRender === 'function') { zsimRender(); zsimRenderDebug(null); } } catch {}
  try { if (typeof loadZaloArticles === 'function') await loadZaloArticles(); } catch {}
}

async function loadFbStatus() {
  try {
    const r = await api('/settings/pages');
    const count = Array.isArray(r) ? r.length : 0;
    document.getElementById('ch-fb-status').innerHTML = count > 0
      ? `<span class="text-emerald-600 font-semibold">🟢 ${count} pages active</span>`
      : `<span class="text-amber-600">⚠️ Chưa config page</span>`;
  } catch (e) {
    document.getElementById('ch-fb-status').innerHTML = '<span class="text-rose-600">Error</span>';
  }
}

async function loadZaloList() {
  try {
    const r = await api('/zalo/list');
    const list = document.getElementById('zalo-list');
    const testSelect = document.getElementById('zalo-test-oa');
    const status = document.getElementById('ch-zalo-status');

    if (!r.items?.length) {
      list.innerHTML = '<div class="text-slate-500 text-xs p-2">Chưa có OA nào. Điền form ở trên để config.</div>';
      testSelect.innerHTML = '<option value="">(chưa có)</option>';
      status.innerHTML = '<span class="text-amber-600">⚠️ Chưa config OA</span>';
      return;
    }

    status.innerHTML = `<span class="text-emerald-600 font-semibold">🟢 ${r.items.length} OA active</span>`;

    list.innerHTML = r.items.map(oa => `<div class="bg-slate-50 border border-slate-200 rounded p-2 flex items-center justify-between gap-2">
      <div class="flex-1">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-mono text-xs bg-white px-2 py-0.5 rounded border">${escapeHtml(oa.oa_id)}</span>
          ${oa.oa_name ? `<span class="text-sm font-semibold">${escapeHtml(oa.oa_name)}</span>` : ''}
          ${oa.enabled ? '<span class="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 rounded">enabled</span>' : '<span class="text-[10px] bg-slate-200 px-1.5 rounded">disabled</span>'}
          <span class="text-[10px] text-slate-400">token: ${escapeHtml(oa.access_token || '-')}</span>
          ${oa.app_secret === '***' ? '<span class="text-[10px] bg-blue-100 text-blue-700 px-1.5 rounded">✓ signature verified</span>' : ''}
        </div>
      </div>
      <div class="flex gap-1">
        <button class="zalo-test bg-blue-600 hover:bg-blue-700 text-white text-xs px-2 py-1 rounded" data-id="${escapeHtml(oa.oa_id)}">🔌 Test</button>
        <button class="zalo-disable bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs px-2 py-1 rounded" data-id="${escapeHtml(oa.oa_id)}">Disable</button>
      </div>
    </div>`).join('');

    testSelect.innerHTML = r.items.map(oa => `<option value="${escapeHtml(oa.oa_id)}">${escapeHtml(oa.oa_name || oa.oa_id)}</option>`).join('');

    list.querySelectorAll('.zalo-test').forEach(btn => btn.addEventListener('click', () => testZalo(btn.dataset.id)));
    list.querySelectorAll('.zalo-disable').forEach(btn => btn.addEventListener('click', () => disableZalo(btn.dataset.id)));
  } catch (e) {
    document.getElementById('zalo-list').innerHTML = `<div class="text-rose-600 text-xs">${escapeHtml(e.message)}</div>`;
  }
}

async function loadZaloStats() {
  try {
    const r = await api('/bot-monitor/zalo-stats?days=7');
    const box = document.getElementById('zalo-stats');
    if (!r.total_msgs) {
      box.innerHTML = '<div class="text-slate-400">Chưa có tin nhắn Zalo nào.</div>';
      return;
    }
    box.innerHTML = `<div class="grid grid-cols-4 gap-2">
      <div class="bg-emerald-50 rounded p-2 border border-emerald-200">
        <div class="text-[10px] text-emerald-600 uppercase">Tin nhắn</div>
        <div class="text-lg font-bold text-emerald-700">${r.total_msgs}</div>
      </div>
      <div class="bg-blue-50 rounded p-2 border border-blue-200">
        <div class="text-[10px] text-blue-600 uppercase">Users</div>
        <div class="text-lg font-bold text-blue-700">${r.unique_users}</div>
      </div>
      <div class="bg-purple-50 rounded p-2 border border-purple-200">
        <div class="text-[10px] text-purple-600 uppercase">Bot replied</div>
        <div class="text-lg font-bold text-purple-700">${r.bot_replies}</div>
      </div>
      <div class="bg-amber-50 rounded p-2 border border-amber-200">
        <div class="text-[10px] text-amber-600 uppercase">Avg latency</div>
        <div class="text-lg font-bold text-amber-700">${r.avg_latency_ms}ms</div>
      </div>
    </div>`;
  } catch (e) {
    // Endpoint may not exist yet — silent fail
  }
}

document.getElementById('btn-zalo-save')?.addEventListener('click', async () => {
  const status = document.getElementById('zalo-save-status');
  const oaId = document.getElementById('zalo-oa-id').value.trim();
  const token = document.getElementById('zalo-access-token').value.trim();
  if (!oaId || !token) { status.innerHTML = '<span class="text-rose-600">❌ Cần OA ID + Access Token</span>'; return; }
  status.innerHTML = '⏳ Đang lưu...';
  try {
    await api('/zalo/save', {
      method: 'POST',
      body: JSON.stringify({
        oa_id: oaId,
        oa_name: document.getElementById('zalo-oa-name').value.trim() || null,
        access_token: token,
        refresh_token: document.getElementById('zalo-refresh-token').value.trim() || null,
        app_secret: document.getElementById('zalo-app-secret').value.trim() || null,
      }),
    });
    status.innerHTML = '<span class="text-emerald-600">✅ Đã lưu!</span>';
    // Clear form
    ['zalo-oa-id', 'zalo-oa-name', 'zalo-access-token', 'zalo-refresh-token', 'zalo-app-secret'].forEach(id => {
      document.getElementById(id).value = '';
    });
    loadZaloList();
  } catch (e) { status.innerHTML = `<span class="text-rose-600">❌ ${escapeHtml(e.message)}</span>`; }
});

async function testZalo(oaId) {
  try {
    const r = await api('/zalo/test', { method: 'POST', body: JSON.stringify({ oa_id: oaId }) });
    const lines = [];

    // Connection status
    if (r.ok) {
      lines.push('✅ Kết nối OA: OK');
      lines.push(`  Name: ${r.oa_info?.name || oaId}`);
      lines.push(`  Category: ${r.oa_info?.cate_name || '-'}`);
      lines.push(`  Followers: ${r.oa_info?.num_follower ?? '-'}`);
    } else {
      lines.push(`❌ Kết nối fail: ${r.error || 'unknown'}${r.error_code ? ' (code ' + r.error_code + ')' : ''}`);
      if (r.error_hint) lines.push(`   💡 ${r.error_hint}`);
    }

    // App approval
    if (r.app_approved === true) lines.push('✅ App đã được Zalo approve');
    else if (r.app_approved === false) lines.push('❌ App chưa approved');

    // Tier + send capability
    if (r.tier === 'free') {
      lines.push('');
      lines.push('⚠️  OA đang ở tier MIỄN PHÍ');
      lines.push('   → Bot KHÔNG thể gửi tin tự động qua API');
      lines.push('   → Cần upgrade Zalo OA Premium');
      lines.push('   → Link: https://zalo.cloud/oa/pricing');
    } else if (r.tier === 'paid') {
      lines.push('✅ OA tier paid — bot gửi tin được!');
    } else if (r.tier) {
      lines.push(`⚠️  OA tier: ${r.tier}`);
      if (r.send_error) lines.push(`   send error: ${r.send_error}`);
    }

    // Webhook status
    if (r.webhook_ready) lines.push('✅ Webhook endpoint sẵn sàng');

    alert(lines.join('\n'));
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function disableZalo(oaId) {
  if (!confirm(`Disable OA ${oaId}?`)) return;
  try {
    await api('/zalo/disable', { method: 'POST', body: JSON.stringify({ oa_id: oaId }) });
    loadZaloList();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

document.getElementById('btn-zalo-send-test')?.addEventListener('click', async () => {
  const oaId = document.getElementById('zalo-test-oa').value;
  const userId = document.getElementById('zalo-test-user-id').value.trim();
  const text = document.getElementById('zalo-test-text').value.trim() || 'Hello từ bot';
  if (!oaId || !userId) return alert('Cần chọn OA + nhập User ID');
  try {
    const r = await api('/zalo/send-test', { method: 'POST', body: JSON.stringify({ oa_id: oaId, user_id: userId, text }) });
    if (r.ok) alert('✓ Đã gửi!');
    else alert('❌ ' + r.error);
  } catch (e) { alert('Lỗi: ' + e.message); }
});

document.getElementById('zalo-show-guide')?.addEventListener('click', (e) => {
  e.preventDefault();
  const guide = document.getElementById('zalo-guide');
  guide.classList.toggle('hidden');
});

// ═══════════════════════════════════════════════════════════
// v12 Content Intelligence — "Standing on shoulders of giants"
// ═══════════════════════════════════════════════════════════
const ciState = { currentSubTab: 'internal' };

function loadContentIntel() {
  switchCiSubTab('internal');
}

function switchCiSubTab(tab) {
  ciState.currentSubTab = tab;
  document.querySelectorAll('.ci-tab-btn').forEach(b => {
    const active = b.dataset.ciTab === tab;
    b.classList.toggle('bg-indigo-600', active);
    b.classList.toggle('text-white', active);
    b.classList.toggle('bg-white', !active);
    b.classList.toggle('border', !active);
    b.classList.toggle('text-slate-700', !active);
  });
  document.querySelectorAll('.ci-section').forEach(s => {
    s.classList.toggle('hidden', s.dataset.ciSection !== tab);
  });
  if (tab === 'internal') ciLoadInternal();
  else if (tab === 'inspiration') ciLoadInspirationList();
  else if (tab === 'remix') ciLoadRemixList();
}

document.querySelectorAll('.ci-tab-btn').forEach(b => {
  b.addEventListener('click', () => switchCiSubTab(b.dataset.ciTab));
});

// ─── Module 1: Internal top posts ─────────────────────────────
async function ciLoadInternal() {
  const days = document.getElementById('ci-internal-days').value;
  const list = document.getElementById('ci-internal-list');
  const patterns = document.getElementById('ci-patterns');
  list.innerHTML = '<div class="text-slate-400 p-4">⏳ Đang load...</div>';
  try {
    const r = await api(`/content-intel/internal-top?days=${days}&limit=20`);
    if (!r.posts?.length) {
      list.innerHTML = '<div class="text-slate-500 p-4">Chưa có bài FB nào trong khoảng này.</div>';
      patterns.innerHTML = '';
      return;
    }
    patterns.innerHTML = `<h4 class="font-bold text-emerald-700 mb-1">💡 Công thức top 20%:</h4>
      <pre class="text-xs whitespace-pre-wrap text-emerald-800">${escapeHtml(r.patterns.insights_text)}</pre>`;
    list.innerHTML = r.posts.map(p => {
      const engStr = `👍 ${p.likes} · 💬 ${p.comments} · 🔁 ${p.shares} · 👁 ${p.reach.toLocaleString()} · ER ${(p.engagement_rate * 100).toFixed(2)}%`;
      const tags = [];
      if (p.has_emoji) tags.push('✨');
      if (p.has_question) tags.push('❓');
      if (p.has_number) tags.push('📊');
      if (p.has_cta_keyword) tags.push('🔗');
      return `<div class="bg-white rounded p-3 border border-slate-200">
        <div class="flex justify-between items-start mb-1">
          <div class="flex gap-2 items-center flex-wrap">
            <span class="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">#${p.post_id}</span>
            <span class="text-xs bg-indigo-100 text-indigo-700 px-1.5 rounded">${escapeHtml(p.page_name || '-')}</span>
            <span class="text-xs font-bold text-emerald-700">Score: ${p.engagement_score}</span>
            <span class="text-xs">${tags.join(' ')}</span>
          </div>
          <span class="text-xs text-slate-400">${formatRelTime(p.published_at)}</span>
        </div>
        <div class="text-sm text-slate-800 whitespace-pre-wrap">${escapeHtml((p.caption || '').slice(0, 300))}${p.caption && p.caption.length > 300 ? '…' : ''}</div>
        <div class="text-xs text-slate-500 mt-2 border-t pt-2">${engStr}</div>
      </div>`;
    }).join('');
  } catch (e) {
    list.innerHTML = `<div class="text-rose-600 p-4">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

document.getElementById('ci-internal-refresh')?.addEventListener('click', ciLoadInternal);
document.getElementById('ci-internal-days')?.addEventListener('change', ciLoadInternal);

// ─── Module 2: Inspiration analyzer ───────────────────────────
document.getElementById('ci-insp-analyze')?.addEventListener('click', async () => {
  const text = document.getElementById('ci-insp-text').value.trim();
  if (text.length < 30) return alert('Cần ít nhất 30 ký tự');
  const btn = document.getElementById('ci-insp-analyze');
  btn.disabled = true; btn.textContent = '⏳ Đang phân tích...';
  try {
    const r = await api('/content-intel/inspiration/analyze', {
      method: 'POST',
      body: JSON.stringify({
        text,
        source_name: document.getElementById('ci-insp-source-name').value.trim() || null,
        source_url: document.getElementById('ci-insp-source-url').value.trim() || null,
      }),
    });
    alert(`✓ Đã phân tích! ID #${r.id}\n\nHook: ${r.analysis.hook}\nEmotion: ${r.analysis.emotion}\n\nRemix angles:\n` +
      r.analysis.remix_angles.map((a, i) => `${i+1}. ${a}`).join('\n'));
    document.getElementById('ci-insp-text').value = '';
    document.getElementById('ci-insp-source-name').value = '';
    document.getElementById('ci-insp-source-url').value = '';
    ciLoadInspirationList();
  } catch (e) { alert('Lỗi: ' + e.message); }
  finally { btn.disabled = false; btn.textContent = '🔬 Phân tích'; }
});

async function ciLoadInspirationList() {
  const list = document.getElementById('ci-insp-list');
  list.innerHTML = '<div class="text-slate-400 p-4">⏳</div>';
  try {
    const r = await api('/content-intel/inspiration/list?limit=20');
    if (!r.items?.length) {
      list.innerHTML = '<div class="text-slate-500 p-4 bg-white rounded border">Chưa có inspiration nào. Paste bài từ competitor ở trên để bắt đầu.</div>';
      return;
    }
    list.innerHTML = r.items.map(it => `<div class="bg-white rounded p-3 border border-slate-200">
      <div class="flex justify-between items-start mb-1 gap-2 flex-wrap">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">#${it.id}</span>
          <span class="text-xs bg-purple-100 text-purple-700 px-1.5 rounded">${escapeHtml(it.source_name || it.source_type)}</span>
          <span class="text-xs bg-amber-100 text-amber-700 px-1.5 rounded">${escapeHtml(it.pattern_hook)}</span>
          <span class="text-xs bg-rose-100 text-rose-700 px-1.5 rounded">${escapeHtml(it.pattern_emotion)}</span>
          ${it.likes ? `<span class="text-xs">👍 ${it.likes} · 💬 ${it.comments}</span>` : ''}
        </div>
        <div class="flex gap-1">
          <button class="ci-remix-btn bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-2 py-1 rounded" data-id="${it.id}">✨ Remix</button>
          <button class="ci-insp-del bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs px-2 py-1 rounded" data-id="${it.id}">🗑</button>
        </div>
      </div>
      <div class="text-xs text-slate-600 italic mb-1">${escapeHtml(it.preview)}...</div>
      ${it.ai_insights ? `<div class="text-xs bg-emerald-50 border border-emerald-200 rounded p-2 mt-2">💡 ${escapeHtml(it.ai_insights)}</div>` : ''}
      ${it.remix_angle_suggestions?.length ? `<div class="mt-2 text-xs">
        <div class="font-semibold text-slate-700">Góc remix gợi ý:</div>
        <ul class="list-disc list-inside text-slate-600 mt-1">
          ${it.remix_angle_suggestions.slice(0, 5).map(a => `<li>${escapeHtml(a)}</li>`).join('')}
        </ul>
      </div>` : ''}
    </div>`).join('');

    list.querySelectorAll('.ci-remix-btn').forEach(btn => {
      btn.addEventListener('click', () => ciRemixFromInspiration(+btn.dataset.id));
    });
    list.querySelectorAll('.ci-insp-del').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Xoá inspiration này?')) return;
        await api(`/content-intel/inspiration/${btn.dataset.id}`, { method: 'DELETE' });
        ciLoadInspirationList();
      });
    });
  } catch (e) { list.innerHTML = `<div class="text-rose-600 p-4">${escapeHtml(e.message)}</div>`; }
}

async function ciRemixFromInspiration(inspirationId) {
  const insp = await api(`/content-intel/inspiration/${inspirationId}`);
  const angles = insp.remix_angle_suggestions ? JSON.parse(insp.remix_angle_suggestions) : [];
  const angleList = angles.map((a, i) => `${i+1}. ${a}`).join('\n');
  const angleNum = prompt(`Chọn angle để remix (1-${angles.length}) hoặc bấm OK để remix tự do:\n\n${angleList}`);
  const chosenAngle = angleNum && !isNaN(+angleNum) && +angleNum >= 1 && +angleNum <= angles.length
    ? angles[+angleNum - 1] : null;
  const custom = prompt('Thêm ghi chú tuỳ chỉnh (tuỳ chọn):') || '';

  try {
    const r = await api('/content-intel/remix', {
      method: 'POST',
      body: JSON.stringify({
        inspiration_id: inspirationId,
        target_angle: chosenAngle,
        custom_instruction: custom || null,
      }),
    });
    alert(`✓ Đã tạo remix draft #${r.draft_id}!\n\n${r.originality_rating} (${(r.originality_score * 100).toFixed(0)}% transform)\n\nXem Tab "Remix & Drafts" để review + publish.`);
    switchCiSubTab('remix');
  } catch (e) { alert('Lỗi remix: ' + e.message); }
}

// ─── Module 3: Remix drafts ───────────────────────────────────
async function ciLoadRemixList() {
  const status = document.getElementById('ci-remix-status').value;
  const list = document.getElementById('ci-remix-list');
  list.innerHTML = '<div class="text-slate-400 p-4">⏳</div>';
  try {
    const r = await api(`/content-intel/remix/drafts?status=${status}`);
    if (!r.drafts?.length) {
      list.innerHTML = '<div class="text-slate-500 p-4 bg-white rounded border">Chưa có draft nào ở status này.</div>';
      return;
    }
    list.innerHTML = r.drafts.map(d => {
      const hashtags = d.hashtags || [];
      return `<div class="bg-white rounded p-3 border border-slate-200" data-id="${d.id}">
        <div class="flex justify-between items-start mb-2 flex-wrap">
          <div class="flex gap-2 items-center flex-wrap">
            <span class="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">#${d.id}</span>
            <span class="text-xs bg-${d.status === 'draft' ? 'amber' : d.status === 'approved' ? 'emerald' : 'blue'}-100 px-1.5 rounded">${escapeHtml(d.status)}</span>
            ${d.inspiration_id ? `<span class="text-xs text-slate-500">từ inspiration #${d.inspiration_id}${d.source_name ? ' (' + escapeHtml(d.source_name) + ')' : ''}</span>` : ''}
            <span class="text-xs text-slate-400">${formatRelTime(d.created_at)}</span>
          </div>
          <div class="flex gap-1">
            ${d.status === 'draft' ? `<button class="ci-remix-approve bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-2 py-1 rounded" data-id="${d.id}">✓ Duyệt</button>` : ''}
            <button class="ci-remix-del bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs px-2 py-1 rounded" data-id="${d.id}">🗑</button>
          </div>
        </div>
        ${d.inspiration_preview ? `<div class="text-xs text-slate-400 italic mb-2">📝 Cảm hứng: "${escapeHtml(d.inspiration_preview)}..."</div>` : ''}
        <div class="text-sm bg-indigo-50 border border-indigo-200 rounded p-3 whitespace-pre-wrap">${escapeHtml(d.remix_text)}</div>
      </div>`;
    }).join('');
    list.querySelectorAll('.ci-remix-approve').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Duyệt remix này? Sau khi duyệt có thể đưa vào lịch đăng FB.')) return;
        await api(`/content-intel/remix/${btn.dataset.id}/approve`, { method: 'POST', body: JSON.stringify({}) });
        ciLoadRemixList();
      });
    });
    list.querySelectorAll('.ci-remix-del').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Xoá draft này?')) return;
        await api(`/content-intel/remix/${btn.dataset.id}`, { method: 'DELETE' });
        ciLoadRemixList();
      });
    });
  } catch (e) { list.innerHTML = `<div class="text-rose-600 p-4">${escapeHtml(e.message)}</div>`; }
}

document.getElementById('ci-remix-refresh')?.addEventListener('click', ciLoadRemixList);
document.getElementById('ci-remix-status')?.addEventListener('change', ciLoadRemixList);

// ═══════════════════════════════════════════════════════════
// Đợt 3.1: Bot Playground
// ═══════════════════════════════════════════════════════════
const pgState = { hotelId: 1, history: [] };

async function loadPlayground() {
  try {
    const r = await api('/playground/hotels');
    const sel = document.getElementById('pg-hotel');
    sel.innerHTML = r.hotels.map(h => `<option value="${h.mkt_hotel_id}">#${h.mkt_hotel_id} ${escapeHtml(h.name)} — ${escapeHtml(h.product_group || 'unknown')}</option>`).join('');
    if (r.hotels[0]) { pgState.hotelId = r.hotels[0].mkt_hotel_id; updatePgHotelInfo(r.hotels[0]); }
    sel.addEventListener('change', () => {
      const h = r.hotels.find(x => x.mkt_hotel_id == sel.value);
      pgState.hotelId = parseInt(sel.value, 10);
      if (h) updatePgHotelInfo(h);
    });
  } catch (e) { console.warn('playground hotels fail:', e.message); }
}

function updatePgHotelInfo(h) {
  const info = document.getElementById('pg-hotel-info');
  const bits = [];
  bits.push(h.brand_voice ? `🎭 ${h.brand_voice}` : '');
  bits.push(h.rooms_count ? `🛏️ ${h.rooms_count} phòng` : '');
  bits.push(h.amenities_count ? `✨ ${h.amenities_count} tiện nghi` : '');
  bits.push(h.has_policies ? '📋 có policy' : '');
  if (h.price_min_vnd) bits.push('💰 từ ' + (h.price_min_vnd/1000000).toFixed(1) + 'M');
  else if (h.monthly_price_from) bits.push('🏠 ' + (h.monthly_price_from/1000000).toFixed(1) + 'M/tháng');
  info.textContent = bits.filter(Boolean).join(' · ');
}

function pgAddMessage(role, text, meta) {
  const box = document.getElementById('pg-messages');
  const bubble = role === 'user'
    ? `<div class="flex justify-end"><div class="max-w-[75%] bg-blue-500 text-white px-3 py-2 rounded-lg"><div class="text-sm whitespace-pre-wrap">${escapeHtml(text)}</div></div></div>`
    : `<div class="flex justify-start"><div class="max-w-[75%] bg-white border border-slate-200 px-3 py-2 rounded-lg shadow-sm"><div class="text-sm text-slate-800 whitespace-pre-wrap">${escapeHtml(text)}</div>${meta ? `<div class="text-[10px] text-slate-400 mt-1">${meta}</div>` : ''}</div></div>`;
  box.insertAdjacentHTML('beforeend', bubble);
  box.scrollTop = box.scrollHeight;
}

function pgUpdateDebug(r) {
  const box = document.getElementById('pg-debug');
  const llm = r.debug?.llm_info;
  const cache = r.debug?.cache_match;
  const parts = [];
  parts.push(`<div class="bg-slate-50 p-2 rounded border"><div class="font-semibold mb-1">📊 Dispatch</div>
    <div>intent: <span class="font-mono text-blue-700">${escapeHtml(r.intent || '-')}</span></div>
    <div>tier: <span class="font-mono">${escapeHtml(r.tier || '-')}</span></div>
    <div>latency: ${r.latency_ms}ms (total ${r.total_latency_ms}ms)</div>
    ${typeof r.confidence === 'number' ? `<div>confidence: ${r.confidence.toFixed(3)}</div>` : ''}
  </div>`);
  if (llm) parts.push(`<div class="bg-emerald-50 p-2 rounded border border-emerald-200"><div class="font-semibold mb-1">🤖 LLM dùng</div>
    <div>provider: <span class="font-mono text-emerald-700">${escapeHtml(llm.provider)}</span></div>
    <div>model: <span class="font-mono text-xs">${escapeHtml(llm.model || '-')}</span></div>
    <div>tokens: in=${llm.tokens_in} out=${llm.tokens_out}</div>
    ${llm.hops ? `<div class="text-amber-700">hops=${llm.hops} (đã fallback)</div>` : ''}
  </div>`);
  if (cache) {
    const hitColor = cache.used_cached ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200';
    parts.push(`<div class="${hitColor} p-2 rounded border"><div class="font-semibold mb-1">💾 QA Cache</div>
      <div>matched: ${cache.matched ? '✓' : '✗'} — conf=${cache.confidence?.toFixed(3) || '0'}</div>
      <div>tier: <span class="font-mono">${escapeHtml(cache.tier || '-')}</span></div>
      <div>used: ${cache.used_cached ? '<span class="text-emerald-600">YES (cached served)</span>' : '<span class="text-slate-500">no (LLM called)</span>'}</div>
      ${cache.cached_question ? `<div class="mt-1 italic text-slate-600">match: "${escapeHtml(cache.cached_question.slice(0, 60))}"</div>` : ''}
    </div>`);
  }
  box.innerHTML = parts.join('');
}

async function pgSend() {
  const input = document.getElementById('pg-input');
  const msg = input.value.trim();
  if (!msg) return;
  input.value = '';
  pgAddMessage('user', msg);
  pgAddMessage('bot', '⏳ đang suy nghĩ...', null);
  try {
    const r = await api('/playground/test', {
      method: 'POST',
      body: JSON.stringify({
        hotel_id: pgState.hotelId,
        message: msg,
        sender_name: document.getElementById('pg-sender-name').value || 'PlaygroundAdmin',
      }),
    });
    // Replace "đang suy nghĩ" with real reply
    const box = document.getElementById('pg-messages');
    box.lastElementChild?.remove();
    const metaStr = `${r.intent || ''} · ${r.tier || ''} · ${r.latency_ms}ms`;
    pgAddMessage('bot', r.reply || '(empty)', metaStr);
    pgUpdateDebug(r);
  } catch (e) {
    const box = document.getElementById('pg-messages');
    box.lastElementChild?.remove();
    pgAddMessage('bot', '❌ Lỗi: ' + e.message);
  }
}

document.getElementById('pg-send')?.addEventListener('click', pgSend);
document.getElementById('pg-input')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); pgSend(); }
});
document.getElementById('pg-reset')?.addEventListener('click', async () => {
  if (!confirm('Xoá hết lịch sử playground?')) return;
  try {
    await api('/playground/reset', { method: 'POST', body: JSON.stringify({ hotel_id: pgState.hotelId }) });
    document.getElementById('pg-messages').innerHTML = '';
    document.getElementById('pg-debug').innerHTML = '<div class="text-slate-400">Đã reset. Gửi tin nhắn mới để xem debug.</div>';
  } catch (e) { alert('Lỗi reset: ' + e.message); }
});
document.querySelectorAll('.pg-quick').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('pg-input').value = btn.dataset.msg;
    pgSend();
  });
});

// ═══════════════════════════════════════════════════════════
// Đợt 3.2: Hotel Editor
// ═══════════════════════════════════════════════════════════
async function loadHotelsEditor() {
  const list = document.getElementById('hotels-list');
  list.innerHTML = '<div class="text-slate-400 text-sm p-4">Đang tải...</div>';
  try {
    const r = await api('/hotels-editor/list');
    if (!r.hotels?.length) {
      list.innerHTML = '<div class="bg-white p-6 rounded-lg border border-slate-200 text-slate-500">Chưa có khách sạn nào.</div>';
      return;
    }
    list.innerHTML = r.hotels.map(h => renderHotelRow(h)).join('');
    // Wire click to expand
    list.querySelectorAll('[data-hotel-id]').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('button, input, select, textarea, form')) return;
        const id = parseInt(row.dataset.hotelId, 10);
        toggleHotelDetail(id, row);
      });
    });
    if (window.lucide) window.lucide.createIcons();
  } catch (e) {
    list.innerHTML = `<div class="text-rose-600 p-4">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

function renderHotelRow(h) {
  const vBadge = h.brand_voice ? `<span class="text-xs bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded">${escapeHtml(h.brand_voice)}</span>` : '';
  const typeBadge = h.product_group ? `<span class="text-xs bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded">${escapeHtml(h.product_group)}</span>` : '';
  const priceStr = h.monthly_price_from
    ? `${(h.monthly_price_from/1000000).toFixed(1)}M - ${(h.monthly_price_to/1000000).toFixed(1)}M/tháng`
    : h.price_min_vnd ? `từ ${h.price_min_vnd.toLocaleString('vi-VN')}đ/đêm` : '-';
  return `
    <div class="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden" data-hotel-id="${h.mkt_hotel_id}">
      <div class="p-4 cursor-pointer hover:bg-slate-50">
        <div class="flex items-start justify-between gap-2">
          <div class="flex-1">
            <div class="flex items-center gap-2 flex-wrap mb-1">
              <span class="font-bold text-slate-800">#${h.mkt_hotel_id} ${escapeHtml(h.name)}</span>
              ${vBadge}${typeBadge}
            </div>
            <div class="text-xs text-slate-500">${escapeHtml(h.district || '')} ${escapeHtml(h.city || '')} · ${priceStr}</div>
            <div class="text-xs text-slate-400 mt-1">🛏️ ${h.rooms_count} phòng · ✨ ${h.amenities_count} tiện nghi · ${h.has_policies ? '📋 có policy' : '⚠ chưa có policy'}</div>
          </div>
          <div class="text-xs text-slate-400">▼ xem chi tiết</div>
        </div>
      </div>
      <div class="hotel-detail hidden border-t border-slate-200 p-4"></div>
    </div>`;
}

async function toggleHotelDetail(id, row) {
  const detail = row.querySelector('.hotel-detail');
  if (!detail.classList.contains('hidden')) {
    detail.classList.add('hidden');
    detail.innerHTML = '';
    return;
  }
  detail.innerHTML = '<div class="text-slate-400 text-sm">Đang tải chi tiết...</div>';
  detail.classList.remove('hidden');
  try {
    const r = await api(`/hotels-editor/${id}`);
    detail.innerHTML = renderHotelDetailForm(id, r);
    wireHotelDetailForm(id, detail);
  } catch (e) {
    detail.innerHTML = `<div class="text-rose-600 text-sm">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

function renderHotelDetailForm(id, data) {
  const p = data.profile;
  const rooms = data.rooms || [];
  const amenities = data.amenities || [];
  const policies = data.policies || {};
  return `
    <form class="hotel-form space-y-3">
      <div class="grid grid-cols-2 gap-3">
        <div><label class="block text-xs font-semibold mb-1">Tên khách sạn</label><input name="name_canonical" value="${escapeHtml(p.name_canonical || '')}" class="w-full border rounded px-2 py-1 text-sm"/></div>
        <div><label class="block text-xs font-semibold mb-1">Điện thoại</label><input name="phone" value="${escapeHtml(p.phone || '')}" class="w-full border rounded px-2 py-1 text-sm"/></div>
        <div><label class="block text-xs font-semibold mb-1">Tỉnh/Thành</label><input name="city" value="${escapeHtml(p.city || '')}" class="w-full border rounded px-2 py-1 text-sm"/></div>
        <div><label class="block text-xs font-semibold mb-1">Quận/Huyện</label><input name="district" value="${escapeHtml(p.district || '')}" class="w-full border rounded px-2 py-1 text-sm"/></div>
        <div class="col-span-2"><label class="block text-xs font-semibold mb-1">Địa chỉ</label><input name="address" value="${escapeHtml(p.address || '')}" class="w-full border rounded px-2 py-1 text-sm"/></div>
        <div><label class="block text-xs font-semibold mb-1">Brand voice</label>
          <select name="brand_voice" class="w-full border rounded px-2 py-1 text-sm">
            <option value="friendly" ${p.brand_voice === 'friendly' ? 'selected' : ''}>Friendly (thân thiện)</option>
            <option value="formal" ${p.brand_voice === 'formal' ? 'selected' : ''}>Formal (trang trọng)</option>
            <option value="luxury" ${p.brand_voice === 'luxury' ? 'selected' : ''}>Luxury (sang trọng)</option>
          </select>
        </div>
        <div><label class="block text-xs font-semibold mb-1">Product group</label>
          <select name="product_group" class="w-full border rounded px-2 py-1 text-sm">
            <option value="nightly_stay" ${p.product_group === 'nightly_stay' ? 'selected' : ''}>Nightly stay</option>
            <option value="monthly_apartment" ${p.product_group === 'monthly_apartment' ? 'selected' : ''}>Monthly apartment</option>
          </select>
        </div>
        <div class="col-span-2"><label class="block text-xs font-semibold mb-1">Tóm tắt (bot dùng khi tư vấn)</label>
          <textarea name="ai_summary_vi" rows="3" class="w-full border rounded px-2 py-1 text-sm">${escapeHtml(p.ai_summary_vi || '')}</textarea>
        </div>
        <div class="col-span-2"><label class="block text-xs font-semibold mb-1">USP (top 3, mỗi dòng 1 cái)</label>
          <textarea name="usp_top3_raw" rows="3" class="w-full border rounded px-2 py-1 text-sm">${escapeHtml((p.usp_top3 || []).join('\n'))}</textarea>
        </div>
        ${p.product_group === 'monthly_apartment' ? `
        <div><label class="block text-xs font-semibold mb-1">Giá thuê tháng TỪ (VND)</label><input name="monthly_price_from" type="number" value="${p.monthly_price_from || ''}" class="w-full border rounded px-2 py-1 text-sm"/></div>
        <div><label class="block text-xs font-semibold mb-1">Giá thuê tháng ĐẾN (VND)</label><input name="monthly_price_to" type="number" value="${p.monthly_price_to || ''}" class="w-full border rounded px-2 py-1 text-sm"/></div>
        <div><label class="block text-xs font-semibold mb-1">Thuê tối thiểu (tháng)</label><input name="min_stay_months" type="number" value="${p.min_stay_months || ''}" class="w-full border rounded px-2 py-1 text-sm"/></div>
        <div><label class="block text-xs font-semibold mb-1">Cọc (tháng)</label><input name="deposit_months" type="number" value="${p.deposit_months || ''}" class="w-full border rounded px-2 py-1 text-sm"/></div>
        ` : ''}
      </div>
      <div class="flex gap-2 items-center pt-2 border-t border-slate-200">
        <button type="button" class="hotel-save bg-emerald-600 hover:bg-emerald-700 text-white text-sm px-4 py-1.5 rounded font-medium">💾 Lưu</button>
        <label class="flex items-center gap-1 text-xs text-slate-600">
          <input type="checkbox" name="manual_override" ${p.manual_override ? 'checked' : ''} class="hotel-override"/>
          Manual override (ETL không ghi đè)
        </label>
      </div>

      <div class="pt-3 border-t border-slate-200">
        <h4 class="font-semibold text-sm mb-2">🛏️ Phòng (${rooms.length})</h4>
        <div class="space-y-1 text-xs">
          ${rooms.map(r => `<div class="flex items-center gap-2 bg-slate-50 p-2 rounded">
            <span class="flex-1"><b>${escapeHtml(r.display_name_vi)}</b> — ${r.price_weekday?.toLocaleString('vi-VN') || '?'}đ · ${r.max_guests} khách${r.price_hourly ? ' · giờ ' + r.price_hourly.toLocaleString('vi-VN') + 'đ' : ''}</span>
            <button type="button" class="room-delete text-rose-600 hover:underline" data-rid="${r.id}">xoá</button>
          </div>`).join('') || '<div class="text-slate-400">Chưa có phòng nào. Add bằng form bên dưới ↓</div>'}
        </div>
        <div class="mt-2 flex gap-1 items-end text-xs">
          <input class="room-new-name border rounded px-2 py-1 flex-1" placeholder="Tên phòng..."/>
          <input class="room-new-price border rounded px-2 py-1 w-28" type="number" placeholder="Giá/đêm"/>
          <input class="room-new-guests border rounded px-2 py-1 w-16" type="number" placeholder="Khách" value="2"/>
          <button type="button" class="room-add bg-blue-600 hover:bg-blue-700 text-white px-3 py-1 rounded">+ Thêm</button>
        </div>
      </div>

      <div class="pt-3 border-t border-slate-200">
        <h4 class="font-semibold text-sm mb-2">✨ Tiện nghi (${amenities.length})</h4>
        <div class="flex flex-wrap gap-1 text-xs">
          ${amenities.map(a => `<span class="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded">${escapeHtml(a.name_vi)}${a.free ? ' 🆓' : ''} <button type="button" class="amenity-delete ml-1 text-rose-600" data-aid="${a.id}">✗</button></span>`).join('') || '<span class="text-slate-400">Chưa có.</span>'}
        </div>
        <div class="mt-2 flex gap-1 text-xs">
          <input class="amenity-new-name border rounded px-2 py-1 flex-1" placeholder="Tên tiện nghi..."/>
          <select class="amenity-new-cat border rounded px-2 py-1">
            <option value="general">General</option>
            <option value="room">Phòng</option>
            <option value="pool">Hồ bơi</option>
            <option value="gym">Gym</option>
            <option value="spa">Spa</option>
            <option value="food">F&B</option>
          </select>
          <label class="flex items-center gap-1"><input type="checkbox" class="amenity-new-free" checked/>Miễn phí</label>
          <button type="button" class="amenity-add bg-blue-600 text-white px-3 py-1 rounded">+</button>
        </div>
      </div>

      <div class="pt-3 border-t border-slate-200">
        <h4 class="font-semibold text-sm mb-2">📋 Chính sách</h4>
        <div class="grid grid-cols-2 gap-2 text-xs">
          <input name="pol_checkin" value="${escapeHtml(policies.checkin_time || '')}" placeholder="Check-in (14:00)" class="border rounded px-2 py-1"/>
          <input name="pol_checkout" value="${escapeHtml(policies.checkout_time || '')}" placeholder="Check-out (12:00)" class="border rounded px-2 py-1"/>
          <input name="pol_deposit" type="number" value="${policies.deposit_percent || ''}" placeholder="Cọc %" class="border rounded px-2 py-1"/>
          <label class="flex items-center gap-1"><input name="pol_pet" type="checkbox" ${policies.pet_allowed ? 'checked' : ''}/>Cho phép thú cưng</label>
          <textarea name="pol_cancel" placeholder="Chính sách huỷ..." class="border rounded px-2 py-1 col-span-2" rows="2">${escapeHtml(policies.cancellation_text || '')}</textarea>
        </div>
        <button type="button" class="pol-save mt-2 bg-blue-600 hover:bg-blue-700 text-white text-sm px-3 py-1 rounded">Lưu policies</button>
      </div>
    </form>`;
}

function wireHotelDetailForm(hotelId, root) {
  const form = root.querySelector('.hotel-form');
  // Save profile
  root.querySelector('.hotel-save')?.addEventListener('click', async () => {
    const fd = new FormData(form);
    const body = Object.fromEntries(fd.entries());
    body.usp_top3 = (body.usp_top3_raw || '').split('\n').map(s => s.trim()).filter(Boolean);
    delete body.usp_top3_raw;
    ['monthly_price_from', 'monthly_price_to', 'min_stay_months', 'deposit_months'].forEach(k => {
      if (body[k]) body[k] = parseInt(body[k], 10);
    });
    try {
      await api(`/hotels-editor/${hotelId}`, { method: 'PUT', body: JSON.stringify(body) });
      alert('✓ Đã lưu + bật manual_override');
      loadHotelsEditor();
    } catch (e) { alert('Lỗi: ' + e.message); }
  });
  // Toggle override
  root.querySelector('.hotel-override')?.addEventListener('change', async (e) => {
    try {
      await api(`/hotels-editor/${hotelId}/toggle-override`, { method: 'POST', body: JSON.stringify({ enable: e.target.checked }) });
    } catch (err) { alert('Lỗi: ' + err.message); }
  });
  // Add room
  root.querySelector('.room-add')?.addEventListener('click', async () => {
    const name = root.querySelector('.room-new-name').value.trim();
    const price = parseInt(root.querySelector('.room-new-price').value || '0', 10);
    const guests = parseInt(root.querySelector('.room-new-guests').value || '2', 10);
    if (!name) return alert('Nhập tên phòng');
    try {
      await api(`/hotels-editor/${hotelId}/room`, { method: 'POST', body: JSON.stringify({ display_name_vi: name, price_weekday: price, price_weekend: price, max_guests: guests }) });
      toggleHotelDetail(hotelId, root.closest('[data-hotel-id]'));
      toggleHotelDetail(hotelId, root.closest('[data-hotel-id]'));
    } catch (e) { alert('Lỗi: ' + e.message); }
  });
  // Delete room
  root.querySelectorAll('.room-delete').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Xoá phòng này?')) return;
      try {
        await api(`/hotels-editor/${hotelId}/room/${btn.dataset.rid}`, { method: 'DELETE' });
        toggleHotelDetail(hotelId, root.closest('[data-hotel-id]'));
        toggleHotelDetail(hotelId, root.closest('[data-hotel-id]'));
      } catch (e) { alert('Lỗi: ' + e.message); }
    });
  });
  // Add amenity
  root.querySelector('.amenity-add')?.addEventListener('click', async () => {
    const name = root.querySelector('.amenity-new-name').value.trim();
    if (!name) return;
    const cat = root.querySelector('.amenity-new-cat').value;
    const free = root.querySelector('.amenity-new-free').checked;
    try {
      await api(`/hotels-editor/${hotelId}/amenity`, { method: 'POST', body: JSON.stringify({ name_vi: name, category: cat, free }) });
      toggleHotelDetail(hotelId, root.closest('[data-hotel-id]'));
      toggleHotelDetail(hotelId, root.closest('[data-hotel-id]'));
    } catch (e) { alert('Lỗi: ' + e.message); }
  });
  // Delete amenity
  root.querySelectorAll('.amenity-delete').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/hotels-editor/${hotelId}/amenity/${btn.dataset.aid}`, { method: 'DELETE' });
        toggleHotelDetail(hotelId, root.closest('[data-hotel-id]'));
        toggleHotelDetail(hotelId, root.closest('[data-hotel-id]'));
      } catch (e) { alert('Lỗi: ' + e.message); }
    });
  });
  // Save policies
  root.querySelector('.pol-save')?.addEventListener('click', async () => {
    const fd = new FormData(form);
    const body = {
      checkin_time: fd.get('pol_checkin') || null,
      checkout_time: fd.get('pol_checkout') || null,
      deposit_percent: fd.get('pol_deposit') ? parseInt(fd.get('pol_deposit'), 10) : null,
      pet_allowed: fd.get('pol_pet') === 'on',
      cancellation_text: fd.get('pol_cancel') || null,
    };
    try {
      await api(`/hotels-editor/${hotelId}/policies`, { method: 'PUT', body: JSON.stringify(body) });
      alert('✓ Đã lưu policies');
    } catch (e) { alert('Lỗi: ' + e.message); }
  });
}

// ═══════════════════════════════════════════════════════════
// Đợt 3.3: Conversations Viewer
// ═══════════════════════════════════════════════════════════
const convoState = { selected: null };

const convoFilterState = { channel: 'all' };

async function loadConversations() {
  const q = document.getElementById('convo-search')?.value || '';
  const ch = convoFilterState.channel;
  try {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (ch && ch !== 'all') qs.set('channel', ch);
    const url = '/conversations/senders' + (qs.toString() ? '?' + qs.toString() : '');
    const r = await api(url);
    renderConvoSenders(r.senders || []);
  } catch (e) {
    document.getElementById('convo-senders').innerHTML = `<div class="p-3 text-rose-600 text-xs">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

function renderConvoSenders(senders) {
  const list = document.getElementById('convo-senders');
  if (!senders.length) {
    list.innerHTML = '<div class="p-4 text-slate-400 text-xs">Chưa có hội thoại.</div>';
    return;
  }
  const chBadge = (c) => c === 'zalo' ? '<span class="text-[9px] bg-blue-100 text-blue-700 px-1 rounded">💬 Zalo</span>'
    : c === 'sim' ? '<span class="text-[9px] bg-amber-100 text-amber-700 px-1 rounded">🧪 Sim</span>'
    : '<span class="text-[9px] bg-indigo-100 text-indigo-700 px-1 rounded">📘 FB</span>';
  list.innerHTML = senders.map(s => `
    <div class="convo-item p-2 border-b border-slate-100 cursor-pointer hover:bg-slate-50" data-sender="${escapeHtml(s.sender_id)}">
      <div class="flex items-center justify-between mb-1 gap-1">
        <span class="text-xs font-semibold text-slate-700 truncate">${escapeHtml(s.guest_name || s.sender_id.slice(-10))}</span>
        <div class="flex items-center gap-1 flex-shrink-0">${chBadge(s.channel)}<span class="text-[10px] text-slate-400">${formatRelTime(s.last_ts)}</span></div>
      </div>
      <div class="text-[11px] text-slate-500 truncate">${s.last_role === 'bot' ? '🤖 ' : '👤 '}${escapeHtml((s.last_msg || '').slice(0, 80))}</div>
      <div class="text-[10px] text-slate-400">${s.user_msgs}u / ${s.bot_msgs}b${s.phone ? ' · 📞 ' + escapeHtml(s.phone) : ''}</div>
    </div>
  `).join('');
  list.querySelectorAll('.convo-item').forEach(el => {
    el.addEventListener('click', () => {
      list.querySelectorAll('.convo-item').forEach(x => x.classList.remove('bg-blue-50'));
      el.classList.add('bg-blue-50');
      loadConvoMessages(el.dataset.sender);
    });
  });
}

async function loadConvoMessages(senderId) {
  convoState.selected = senderId;
  const header = document.getElementById('convo-header');
  const box = document.getElementById('convo-messages');
  header.textContent = 'Đang tải...';
  box.innerHTML = '';
  try {
    const r = await api('/conversations/messages/' + encodeURIComponent(senderId));
    const guest = r.guest;
    const phone = r.phone;
    header.innerHTML = `
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <b>${escapeHtml(guest?.name || senderId)}</b>
          ${phone ? `<span class="ml-2 text-emerald-700 text-xs">📞 ${escapeHtml(phone.phone || phone)}</span>` : ''}
          <span class="text-xs text-slate-400 ml-2">${r.messages?.length || 0} tin nhắn</span>
        </div>
        <div class="flex gap-1">
          <button class="convo-pause bg-amber-500 hover:bg-amber-600 text-white text-xs px-2 py-1 rounded">⏸ Pause bot</button>
        </div>
      </div>`;
    box.innerHTML = r.messages.map(m => `
      <div class="flex ${m.role === 'user' ? 'justify-start' : 'justify-end'}">
        <div class="max-w-[75%] ${m.role === 'user' ? 'bg-white border border-slate-200' : 'bg-blue-500 text-white'} px-3 py-2 rounded-lg">
          <div class="text-sm whitespace-pre-wrap">${escapeHtml(m.message || '')}</div>
          <div class="text-[10px] ${m.role === 'user' ? 'text-slate-400' : 'text-blue-100'} mt-1">${m.intent || ''} · ${formatRelTime(m.created_at)}</div>
        </div>
      </div>
    `).join('');
    box.scrollTop = box.scrollHeight;
    header.querySelector('.convo-pause')?.addEventListener('click', async () => {
      try { await api('/conversations/' + encodeURIComponent(senderId) + '/pause', { method: 'POST' });
        alert('Bot đã pause cho sender này');
      } catch (e) { alert('Lỗi: ' + e.message); }
    });
  } catch (e) {
    header.innerHTML = `<span class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</span>`;
  }
}

document.getElementById('convo-search')?.addEventListener('input', debounce(loadConversations, 300));

// Channel filter buttons (FB / Zalo / Sim / All)
document.querySelectorAll('.convo-channel-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    convoFilterState.channel = btn.dataset.channel;
    document.querySelectorAll('.convo-channel-btn').forEach(b => {
      const active = b.dataset.channel === convoFilterState.channel;
      b.classList.toggle('bg-slate-800', active);
      b.classList.toggle('text-white', active);
      b.classList.toggle('bg-white', !active);
      b.classList.toggle('border', !active);
      b.classList.toggle('border-slate-200', !active);
      b.classList.toggle('text-slate-600', !active);
    });
    loadConversations();
  });
});

function debounce(fn, ms) {
  let t;
  return function(...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms); };
}

// ═══════════════════════════════════════════════════════════
// Zalo Simulator — chat widget offline để test bot Zalo mà
// không cần real OA (hiển thị tin + debug panel intent/tier/latency)
// ═══════════════════════════════════════════════════════════
const zsimState = { messages: [] };

function zsimAppend(role, text, meta) {
  zsimState.messages.push({ role, text, meta, ts: Date.now() });
  zsimRender();
}

function zsimRender() {
  const box = document.getElementById('zsim-messages');
  if (!box) return;
  if (!zsimState.messages.length) {
    box.innerHTML = '<div class="text-slate-400 text-xs text-center py-6">💬 Gõ tin nhắn để test bot...</div>';
    return;
  }
  box.innerHTML = zsimState.messages.map(m => {
    const side = m.role === 'user' ? 'justify-end' : 'justify-start';
    const bubble = m.role === 'user'
      ? 'bg-indigo-500 text-white'
      : 'bg-white border border-slate-200 text-slate-800';
    const metaLine = m.meta ? `<div class="text-[10px] ${m.role === 'user' ? 'text-indigo-100' : 'text-slate-400'} mt-1">${escapeHtml(m.meta)}</div>` : '';
    return `<div class="flex ${side}">
      <div class="max-w-[75%] ${bubble} px-3 py-2 rounded-lg">
        <div class="whitespace-pre-wrap text-sm">${escapeHtml(m.text || '')}</div>
        ${metaLine}
      </div>
    </div>`;
  }).join('');
  box.scrollTop = box.scrollHeight;
}

function zsimRenderDebug(resp) {
  const box = document.getElementById('zsim-debug');
  if (!box) return;
  if (!resp) {
    box.innerHTML = '<div class="text-slate-400 text-xs">Chưa có tin nào.</div>';
    return;
  }
  const latency = resp.total_latency_ms ?? resp.latency_ms ?? 0;
  const latencyColor = latency < 1500 ? 'text-emerald-600' : latency < 3000 ? 'text-amber-600' : 'text-rose-600';
  box.innerHTML = `
    <div class="bg-white rounded p-2 border border-slate-200">
      <div class="text-[10px] text-slate-400 uppercase">Intent</div>
      <div class="text-sm font-mono text-slate-800">${escapeHtml(resp.intent || '-')}</div>
    </div>
    <div class="bg-white rounded p-2 border border-slate-200">
      <div class="text-[10px] text-slate-400 uppercase">Tier</div>
      <div class="text-sm font-mono text-slate-800">${escapeHtml(resp.tier || '-')}</div>
    </div>
    <div class="bg-white rounded p-2 border border-slate-200">
      <div class="text-[10px] text-slate-400 uppercase">Latency</div>
      <div class="text-sm font-mono font-bold ${latencyColor}">${latency}ms</div>
    </div>
    <div class="bg-white rounded p-2 border border-slate-200">
      <div class="text-[10px] text-slate-400 uppercase">Sender key</div>
      <div class="text-[11px] font-mono text-slate-600 break-all">${escapeHtml(resp.sender_key || '')}</div>
    </div>`;
}

async function zsimSend() {
  const input = document.getElementById('zsim-input');
  const btn = document.getElementById('zsim-send');
  const text = (input?.value || '').trim();
  if (!text) return;
  input.value = '';
  btn.disabled = true;
  zsimAppend('user', text);
  try {
    const r = await api('/zalo/simulate', { method: 'POST', body: JSON.stringify({ text }) });
    if (r?.ok) {
      zsimAppend('bot', r.reply || '(bot không có reply)', `${r.intent || '?'} · ${r.tier || '?'} · ${r.total_latency_ms || 0}ms`);
      zsimRenderDebug(r);
    } else {
      zsimAppend('bot', '❌ Error: ' + (r?.error || 'unknown'), 'error');
    }
  } catch (e) {
    zsimAppend('bot', '❌ ' + e.message, 'network-error');
  } finally {
    btn.disabled = false;
    input.focus();
  }
}

document.getElementById('zsim-send')?.addEventListener('click', zsimSend);
document.getElementById('zsim-input')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); zsimSend(); }
});
document.getElementById('zsim-reset')?.addEventListener('click', async () => {
  if (!confirm('Reset memory của sim user? Bot sẽ quên toàn bộ context.')) return;
  try {
    const r = await api('/zalo/simulate/reset', { method: 'POST', body: JSON.stringify({}) });
    zsimState.messages = [];
    zsimRender();
    zsimRenderDebug(null);
    zsimAppend('bot', `🔄 Đã reset (deleted ${r.deleted || 0} messages)`, 'system');
  } catch (e) { alert('Lỗi: ' + e.message); }
});

// ═══════════════════════════════════════════════════════════
// ZNS Templates (Zalo Notification Service)
// ═══════════════════════════════════════════════════════════
async function loadZnsTemplates() {
  try {
    const r = await api('/zalo/zns/templates');
    const list = document.getElementById('zns-tpl-list');
    const sendSelect = document.getElementById('zns-send-tpl');
    if (!list) return;
    if (!r.items?.length) {
      list.innerHTML = '<div class="text-slate-400">Chưa có template. Lưu lần đầu phía trên.</div>';
      if (sendSelect) sendSelect.innerHTML = '<option value="">(chưa có template)</option>';
      return;
    }
    list.innerHTML = r.items.map(t => {
      const vars = Array.isArray(t.variables) ? t.variables : [];
      const typeBadge = {
        booking_confirm: 'bg-emerald-100 text-emerald-700',
        reminder: 'bg-amber-100 text-amber-700',
        promotion: 'bg-indigo-100 text-indigo-700',
        otp: 'bg-rose-100 text-rose-700',
        general: 'bg-slate-100 text-slate-700'
      }[t.template_type] || 'bg-slate-100 text-slate-700';
      return `<div class="flex items-center justify-between bg-white border border-slate-200 rounded px-2 py-1">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-1 flex-wrap">
            <span class="font-mono text-[10px] bg-slate-100 px-1 rounded">${escapeHtml(t.template_id)}</span>
            <span class="text-[10px] ${typeBadge} px-1 rounded">${escapeHtml(t.template_type)}</span>
            <span class="font-semibold">${escapeHtml(t.template_name)}</span>
          </div>
          <div class="text-[10px] text-slate-500">Vars: ${vars.length ? vars.map(v => `<code class="bg-slate-50 px-1">${escapeHtml(v)}</code>`).join(' ') : '(none)'}</div>
          ${t.description ? `<div class="text-[10px] text-slate-400">${escapeHtml(t.description)}</div>` : ''}
        </div>
        <button class="zns-tpl-del text-rose-500 hover:text-rose-700 text-xs ml-2" data-id="${t.id}">🗑</button>
      </div>`;
    }).join('');
    list.querySelectorAll('.zns-tpl-del').forEach(b => b.addEventListener('click', () => deleteZnsTemplate(b.dataset.id)));

    if (sendSelect) {
      sendSelect.innerHTML = r.items.map(t =>
        `<option value="${escapeHtml(t.template_id)}" data-vars='${escapeHtml(JSON.stringify(t.variables || []))}'>${escapeHtml(t.template_name)} (${escapeHtml(t.template_id)})</option>`
      ).join('');
      const upd = () => {
        const opt = sendSelect.options[sendSelect.selectedIndex];
        const vars = JSON.parse(opt?.dataset.vars || '[]');
        const dataArea = document.getElementById('zns-send-data');
        if (dataArea && !dataArea.value.trim()) {
          const sample = {}; vars.forEach(v => sample[v] = '');
          dataArea.placeholder = 'Data JSON: ' + JSON.stringify(sample);
        }
      };
      sendSelect.onchange = upd; upd();
    }
  } catch (e) {
    const list = document.getElementById('zns-tpl-list');
    if (list) list.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

async function deleteZnsTemplate(id) {
  if (!confirm('Xoá template này?')) return;
  try {
    await api('/zalo/zns/templates/' + id, { method: 'DELETE' });
    loadZnsTemplates();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

document.getElementById('zns-tpl-save')?.addEventListener('click', async () => {
  const templateId = document.getElementById('zns-tpl-id').value.trim();
  const name = document.getElementById('zns-tpl-name').value.trim();
  const type = document.getElementById('zns-tpl-type').value;
  const varsRaw = document.getElementById('zns-tpl-vars').value.trim();
  const desc = document.getElementById('zns-tpl-desc').value.trim();
  if (!templateId || !name) return alert('Cần Template ID + Tên');
  let vars = [];
  if (varsRaw) {
    try { vars = JSON.parse(varsRaw); if (!Array.isArray(vars)) throw 0; }
    catch { return alert('Variables phải là JSON array, vd: ["name","booking_id"]'); }
  }
  try {
    await api('/zalo/zns/templates', {
      method: 'POST',
      body: JSON.stringify({ template_id: templateId, template_name: name, template_type: type, variables: vars, description: desc || null })
    });
    ['zns-tpl-id', 'zns-tpl-name', 'zns-tpl-vars', 'zns-tpl-desc'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    loadZnsTemplates();
    alert('✓ Đã lưu template');
  } catch (e) { alert('Lỗi: ' + e.message); }
});

document.getElementById('zns-send-btn')?.addEventListener('click', async () => {
  const tpl = document.getElementById('zns-send-tpl').value;
  const phone = document.getElementById('zns-send-phone').value.trim();
  const dataRaw = document.getElementById('zns-send-data').value.trim();
  if (!tpl || !phone || !dataRaw) return alert('Cần chọn template + SĐT + data JSON');
  let data;
  try { data = JSON.parse(dataRaw); }
  catch { return alert('Data phải là JSON hợp lệ'); }
  try {
    const r = await api('/zalo/zns/send', { method: 'POST', body: JSON.stringify({ template_id: tpl, phone, data }) });
    if (r.ok) {
      alert(`✓ Đã gửi ZNS! Tracking: ${r.tracking_id}`);
      document.getElementById('zns-send-data').value = '';
      loadZnsLog();
    } else {
      alert('❌ ' + r.error);
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
});

async function loadZnsLog() {
  try {
    const r = await api('/zalo/zns/log?limit=30');
    const box = document.getElementById('zns-log');
    if (!box) return;
    if (!r.items?.length) {
      box.innerHTML = '<div class="text-slate-400">Chưa có log ZNS.</div>';
      return;
    }
    box.innerHTML = r.items.map(l => {
      const statusColor = l.status === 'sent' ? 'text-emerald-700 bg-emerald-50' : 'text-rose-700 bg-rose-50';
      return `<div class="bg-white border border-slate-200 rounded px-2 py-1">
        <div class="flex items-center justify-between flex-wrap gap-1">
          <div class="flex items-center gap-1">
            <span class="${statusColor} px-1 rounded text-[10px] uppercase font-bold">${escapeHtml(l.status)}</span>
            <span class="font-mono text-[10px] bg-slate-100 px-1 rounded">${escapeHtml(l.template_id)}</span>
            <span class="text-slate-600">📞 ${escapeHtml(l.phone)}</span>
          </div>
          <span class="text-[10px] text-slate-400">${formatRelTime(l.sent_at)}</span>
        </div>
        ${l.error ? `<div class="text-rose-600 text-[10px] mt-0.5">❌ ${escapeHtml(l.error)}</div>` : ''}
        ${l.zalo_msg_id ? `<div class="text-[10px] text-slate-400">msg_id: ${escapeHtml(l.zalo_msg_id)}</div>` : ''}
      </div>`;
    }).join('');
  } catch (e) {
    const box = document.getElementById('zns-log');
    if (box) box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

document.getElementById('zns-log-refresh')?.addEventListener('click', loadZnsLog);

// ═══════════════════════════════════════════════════════════
// Zalo OA Articles — đăng bài lên feed OA (như FB post)
// ═══════════════════════════════════════════════════════════

async function loadZaloArticles() {
  const box = document.getElementById('zalo-articles-list');
  if (!box) return;
  try {
    const r = await api('/zalo/articles?limit=30');
    const items = r.items || [];
    if (!items.length) {
      box.innerHTML = '<div class="text-slate-400 text-center py-4">Chưa có bài nào. Click "+ Soạn bài mới" để bắt đầu.</div>';
      return;
    }
    box.innerHTML = items.map(a => {
      const statusBadge = {
        draft: 'bg-slate-100 text-slate-700',
        scheduled: 'bg-amber-100 text-amber-700',
        publishing: 'bg-blue-100 text-blue-700 animate-pulse',
        published: 'bg-emerald-100 text-emerald-700',
        failed: 'bg-rose-100 text-rose-700',
      }[a.status] || 'bg-slate-100';
      const statusText = {
        draft: '📝 Draft', scheduled: '⏰ Lên lịch', publishing: '🔄 Đang đăng',
        published: '✅ Đã đăng', failed: '❌ Failed'
      }[a.status] || a.status;
      const meta = [];
      if (a.status === 'scheduled' && a.scheduled_at) meta.push(`🗓 ${new Date(a.scheduled_at).toLocaleString('vi-VN')}`);
      if (a.status === 'published' && a.published_at) meta.push(`✅ ${formatRelTime(a.published_at)}`);
      if (a.status === 'failed' && a.error) meta.push(`⚠️ ${a.error.slice(0, 100)}`);
      const actions = [];
      if (a.status !== 'published' && a.status !== 'publishing') {
        actions.push(`<button class="zalo-art-edit text-blue-600 hover:text-blue-800 text-xs" data-id="${a.id}">✏️ Sửa</button>`);
        actions.push(`<button class="zalo-art-publish text-emerald-600 hover:text-emerald-800 text-xs" data-id="${a.id}">🚀 Đăng ngay</button>`);
        actions.push(`<button class="zalo-art-del text-rose-600 hover:text-rose-800 text-xs" data-id="${a.id}">🗑</button>`);
      }
      if (a.zalo_article_url) actions.push(`<a href="${escapeHtml(a.zalo_article_url)}" target="_blank" class="text-indigo-600 hover:text-indigo-800 text-xs">🔗 Xem</a>`);
      return `<div class="bg-white border border-slate-200 rounded p-3 flex gap-3">
        ${a.cover_url ? `<img src="${escapeHtml(a.cover_url)}" class="w-20 h-20 object-cover rounded flex-shrink-0" onerror="this.style.display='none'"/>` : '<div class="w-20 h-20 bg-slate-100 rounded flex-shrink-0 flex items-center justify-center text-slate-400">📰</div>'}
        <div class="flex-1 min-w-0">
          <div class="flex items-start justify-between gap-2 mb-1">
            <h4 class="font-semibold text-sm truncate">${escapeHtml(a.title)}</h4>
            <span class="text-[10px] ${statusBadge} px-1.5 py-0.5 rounded whitespace-nowrap">${statusText}</span>
          </div>
          ${a.description ? `<div class="text-xs text-slate-500 line-clamp-2">${escapeHtml(a.description)}</div>` : ''}
          ${meta.length ? `<div class="text-[10px] text-slate-400 mt-1">${meta.join(' · ')}</div>` : ''}
          <div class="flex gap-3 mt-2">${actions.join('')}</div>
        </div>
      </div>`;
    }).join('');

    box.querySelectorAll('.zalo-art-edit').forEach(b => b.addEventListener('click', () => openZaloArticleModal(parseInt(b.dataset.id))));
    box.querySelectorAll('.zalo-art-del').forEach(b => b.addEventListener('click', () => deleteZaloArticle(parseInt(b.dataset.id))));
    box.querySelectorAll('.zalo-art-publish').forEach(b => b.addEventListener('click', () => publishZaloArticleNow(parseInt(b.dataset.id))));
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600 p-3">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

async function openZaloArticleModal(id) {
  const modal = document.getElementById('zalo-article-modal');
  const title = document.getElementById('zalo-article-modal-title');
  ['zalo-article-id', 'zalo-article-title', 'zalo-article-desc', 'zalo-article-cover', 'zalo-article-body', 'zalo-article-schedule'].forEach(f => {
    const el = document.getElementById(f);
    if (el) el.value = '';
  });
  document.getElementById('zalo-article-title-count').textContent = '0';
  document.getElementById('zalo-article-modal-status').textContent = '';
  document.getElementById('zalo-article-ai-status').textContent = '';

  if (id) {
    try {
      const a = await api('/zalo/articles/' + id);
      document.getElementById('zalo-article-id').value = a.id;
      document.getElementById('zalo-article-title').value = a.title || '';
      document.getElementById('zalo-article-desc').value = a.description || '';
      document.getElementById('zalo-article-cover').value = a.cover_url || '';
      document.getElementById('zalo-article-body').value = a.body_html || '';
      if (a.scheduled_at) {
        const dt = new Date(a.scheduled_at);
        const pad = n => String(n).padStart(2, '0');
        document.getElementById('zalo-article-schedule').value =
          `${dt.getFullYear()}-${pad(dt.getMonth()+1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
      }
      document.getElementById('zalo-article-title-count').textContent = (a.title || '').length;
      title.textContent = `✏️ Sửa bài #${a.id}`;
    } catch (e) { alert('Lỗi load: ' + e.message); return; }
  } else {
    title.textContent = '📝 Soạn bài Zalo OA mới';
  }
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeZaloArticleModal() {
  const modal = document.getElementById('zalo-article-modal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

document.getElementById('zalo-article-new')?.addEventListener('click', () => openZaloArticleModal(null));
document.getElementById('zalo-article-close')?.addEventListener('click', closeZaloArticleModal);
document.getElementById('zalo-article-title')?.addEventListener('input', (e) => {
  document.getElementById('zalo-article-title-count').textContent = e.target.value.length;
});

async function saveOrPublishZaloArticle(action) {
  const id = document.getElementById('zalo-article-id').value;
  const title = document.getElementById('zalo-article-title').value.trim();
  const description = document.getElementById('zalo-article-desc').value.trim();
  const cover_url = document.getElementById('zalo-article-cover').value.trim();
  const body_html = document.getElementById('zalo-article-body').value.trim();
  const scheduleVal = document.getElementById('zalo-article-schedule').value;
  const scheduled_at = scheduleVal ? new Date(scheduleVal).getTime() : null;
  const status = document.getElementById('zalo-article-modal-status');

  if (!title || !cover_url || !body_html) {
    status.textContent = '⚠️ Cần nhập tiêu đề + cover URL + nội dung';
    status.className = 'text-xs text-rose-600';
    return;
  }

  status.textContent = '⏳ Đang lưu...';
  status.className = 'text-xs text-slate-500';

  try {
    let articleId = id ? parseInt(id) : null;
    if (articleId) {
      await api('/zalo/articles/' + articleId, {
        method: 'PUT',
        body: JSON.stringify({ title, description, cover_url, body_html, scheduled_at: action === 'schedule' ? scheduled_at : null })
      });
    } else {
      const r = await api('/zalo/articles', {
        method: 'POST',
        body: JSON.stringify({ title, description, cover_url, body_html, scheduled_at: action === 'schedule' ? scheduled_at : null })
      });
      articleId = r.id;
    }

    if (action === 'publish_now') {
      status.textContent = '⏳ Đang đăng lên Zalo OA...';
      const r = await api('/zalo/articles/' + articleId + '/publish', { method: 'POST' });
      if (r.ok) {
        status.textContent = `✅ Đã đăng! ${r.url ? `Xem: ${r.url}` : ''}`;
        status.className = 'text-xs text-emerald-700';
        setTimeout(() => { closeZaloArticleModal(); loadZaloArticles(); }, 1500);
      } else {
        status.textContent = `❌ Publish fail: ${r.error}`;
        status.className = 'text-xs text-rose-600';
      }
    } else {
      status.textContent = action === 'schedule'
        ? `✅ Đã lên lịch ${scheduled_at ? new Date(scheduled_at).toLocaleString('vi-VN') : ''}`
        : '✅ Đã lưu draft';
      status.className = 'text-xs text-emerald-700';
      setTimeout(() => { closeZaloArticleModal(); loadZaloArticles(); }, 1200);
    }
  } catch (e) {
    status.textContent = '❌ ' + e.message;
    status.className = 'text-xs text-rose-600';
  }
}

document.getElementById('zalo-article-save-draft')?.addEventListener('click', () => saveOrPublishZaloArticle('draft'));
document.getElementById('zalo-article-schedule-save')?.addEventListener('click', () => {
  if (!document.getElementById('zalo-article-schedule').value) {
    alert('Vui lòng chọn thời gian lên lịch trước.');
    return;
  }
  saveOrPublishZaloArticle('schedule');
});
document.getElementById('zalo-article-publish-now')?.addEventListener('click', () => saveOrPublishZaloArticle('publish_now'));

// AI generate draft
document.getElementById('zalo-article-ai-go')?.addEventListener('click', async () => {
  const prompt = document.getElementById('zalo-article-ai-prompt').value.trim();
  if (!prompt) return alert('Nhập topic/prompt trước');
  const statusEl = document.getElementById('zalo-article-ai-status');
  const btn = document.getElementById('zalo-article-ai-go');
  btn.disabled = true;
  statusEl.textContent = '⏳ AI đang viết...';
  try {
    const r = await api('/zalo/articles/generate', {
      method: 'POST',
      body: JSON.stringify({ prompt, hotel_name: 'Sonder Airport' })
    });
    if (r.ok && r.content) {
      document.getElementById('zalo-article-title').value = r.content.title || '';
      document.getElementById('zalo-article-desc').value = r.content.description || '';
      document.getElementById('zalo-article-body').value = r.content.body || '';
      document.getElementById('zalo-article-title-count').textContent = (r.content.title || '').length;
      statusEl.textContent = `✅ AI viết xong (${r.provider || 'ai'}, ${r.latency_ms || 0}ms). Xem + chỉnh + nhập cover URL + publish!`;
    } else {
      statusEl.textContent = `❌ ${r.error || 'AI fail'}`;
    }
  } catch (e) {
    statusEl.textContent = '❌ ' + e.message;
  } finally {
    btn.disabled = false;
  }
});

async function deleteZaloArticle(id) {
  if (!confirm('Xoá bài này?')) return;
  try {
    await api('/zalo/articles/' + id, { method: 'DELETE' });
    loadZaloArticles();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function publishZaloArticleNow(id) {
  if (!confirm('Đăng bài này lên Zalo OA NGAY?')) return;
  try {
    const r = await api('/zalo/articles/' + id + '/publish', { method: 'POST' });
    if (r.ok) {
      alert(`✅ Đã đăng!${r.url ? '\nURL: ' + r.url : ''}`);
    } else {
      alert('❌ ' + r.error);
    }
    loadZaloArticles();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

// ═══════════════════════════════════════════════════════════
// OTA Pipeline — Layer 1 (raw) + Layer 2 (Qwen classify) monitoring
// ═══════════════════════════════════════════════════════════

async function loadOtaPipeline() {
  await Promise.all([
    loadOtaPipelineStats(),
    loadOtaPipelineBatches(),
    loadOtaPipelineSecret(),
    loadOtaPipelinePendingTypes(),
    loadOtaPipelineFailed(),
  ]);
}

async function loadOtaPipelineStats() {
  try {
    const s = await api('/ota-raw/stats');
    document.getElementById('otap-stat-hotels-classified').textContent = s.hotels?.classified ?? 0;
    document.getElementById('otap-stat-hotels-pending').textContent = s.hotels?.pending ?? 0;
    document.getElementById('otap-stat-rooms-classified').textContent = s.rooms?.classified ?? 0;
    document.getElementById('otap-stat-rooms-pending').textContent = s.rooms?.pending ?? 0;
    document.getElementById('otap-stat-avail-classified').textContent = s.availability?.classified ?? 0;
    document.getElementById('otap-stat-avail-pending').textContent = s.availability?.pending ?? 0;
    document.getElementById('otap-stat-images-classified').textContent = s.images?.classified ?? 0;
    document.getElementById('otap-stat-new-types').textContent = s.property_types_discovered ?? 0;

    // Badge trên nav
    const badge = document.getElementById('otapipeline-badge');
    const pendingTotal = (s.hotels?.pending ?? 0) + (s.rooms?.pending ?? 0) + (s.property_types_discovered ?? 0);
    if (badge) {
      if (pendingTotal > 0) {
        badge.textContent = pendingTotal;
        badge.classList.remove('hidden');
      } else badge.classList.add('hidden');
    }
  } catch (e) { console.warn('loadOtaPipelineStats:', e.message); }
}

async function loadOtaPipelineBatches() {
  const box = document.getElementById('otap-batches');
  if (!box) return;
  try {
    const r = await api('/ota-raw/batches');
    if (!r.items?.length) {
      box.innerHTML = '<div class="text-slate-400 text-center py-3">Chưa có batch nào. OTA team chưa push data.</div>';
      return;
    }
    box.innerHTML = r.items.map(b => {
      const statusIcon = b.failed_items > 0 ? '⚠️'
        : b.pending_items > 0 ? '⏳'
        : '✅';
      const progress = b.total_items ? Math.round((b.classified_items / b.total_items) * 100) : 0;
      return `<div class="flex items-center justify-between py-1.5 px-2 hover:bg-slate-50 rounded">
        <div class="flex items-center gap-2 flex-1 min-w-0">
          <span>${statusIcon}</span>
          <span class="font-mono text-[11px] text-slate-600 truncate">${escapeHtml(b.batch_id)}</span>
          <span class="text-[10px] bg-slate-100 px-1.5 rounded">${escapeHtml(b.type)}</span>
          <span class="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 rounded">${escapeHtml(b.source || '-')}</span>
        </div>
        <div class="flex items-center gap-3 text-[11px] text-slate-500">
          <span>${b.classified_items}/${b.total_items} (${progress}%)</span>
          ${b.failed_items > 0 ? `<span class="text-rose-600">❌${b.failed_items}</span>` : ''}
          <span>${formatRelTime(b.received_at)}</span>
        </div>
      </div>`;
    }).join('');
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

async function loadOtaPipelineSecret() {
  try {
    const info = await api('/ota-raw/secret-info');
    const el = document.getElementById('otap-secret-preview');
    if (el) {
      if (info.configured) {
        el.textContent = info.preview + ' (' + info.from + ')';
        el.className = 'text-emerald-700';
      } else {
        el.textContent = '⚠️ CHƯA CÓ SECRET — click "Rotate" để tạo';
        el.className = 'text-rose-600';
      }
    }
  } catch (e) { console.warn('loadOtaPipelineSecret:', e.message); }
}

async function loadOtaPipelinePendingTypes() {
  const box = document.getElementById('otap-pending-types');
  if (!box) return;
  try {
    const r = await api('/ota-raw/pending-types');
    if (!r.items?.length) {
      box.innerHTML = '<div class="text-slate-400 text-center py-3">(chưa có loại mới cần review)</div>';
      return;
    }
    box.innerHTML = r.items.map(t => `
      <div class="flex items-center justify-between py-2 px-2 border-b border-slate-100">
        <div class="flex-1 min-w-0">
          <span class="font-mono text-xs bg-slate-100 px-1.5 rounded mr-2">${escapeHtml(t.raw_type_name)}</span>
          <span class="text-[11px] text-slate-500">${t.occurrences} lần · ${formatRelTime(t.created_at)}</span>
        </div>
        <div class="flex items-center gap-2">
          <select class="otap-type-select text-xs border rounded px-2 py-1" data-id="${t.id}">
            <option value="">Map to...</option>
            <option value="hotel">Hotel</option>
            <option value="homestay">Homestay</option>
            <option value="villa">Villa</option>
            <option value="apartment">Apartment (CHDV)</option>
            <option value="resort">Resort</option>
            <option value="guesthouse">Guesthouse</option>
            <option value="hostel">Hostel</option>
          </select>
          <label class="text-[10px] flex items-center gap-1">
            <input type="checkbox" class="otap-type-greeting" data-id="${t.id}"/> greeting
          </label>
          <button class="otap-type-save bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-2 py-1 rounded" data-id="${t.id}">💾</button>
        </div>
      </div>
    `).join('');

    box.querySelectorAll('.otap-type-save').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.id;
      const sel = box.querySelector(`.otap-type-select[data-id="${id}"]`);
      const chk = box.querySelector(`.otap-type-greeting[data-id="${id}"]`);
      const mapped_to = sel.value;
      if (!mapped_to) return alert('Chọn loại map trước');
      try {
        await api('/ota-raw/map-type', { method: 'POST', body: JSON.stringify({ id: parseInt(id), mapped_to, add_to_greeting: chk.checked }) });
        loadOtaPipelinePendingTypes();
        loadOtaPipelineStats();
      } catch (e) { alert('Lỗi: ' + e.message); }
    }));
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

async function loadOtaPipelineFailed() {
  const box = document.getElementById('otap-failed');
  const typeSel = document.getElementById('otap-failed-type');
  if (!box || !typeSel) return;
  try {
    const type = typeSel.value;
    const r = await api('/ota-raw/failed?type=' + type + '&limit=50');
    if (!r.items?.length) {
      box.innerHTML = '<div class="text-slate-400 text-center py-3">(không có record fail)</div>';
      return;
    }
    box.innerHTML = r.items.map(rec => `
      <div class="bg-rose-50 border border-rose-200 rounded p-2">
        <div class="flex items-center justify-between mb-1">
          <span class="font-mono text-[10px] bg-white px-1.5 rounded">#${rec.id}</span>
          <span class="text-[10px] text-rose-700">${escapeHtml((rec.error_message || '').slice(0, 120))}</span>
          <button class="otap-reclassify text-[10px] bg-slate-700 hover:bg-slate-800 text-white px-2 py-0.5 rounded" data-table="${type}" data-id="${rec.id}">🔄 Re-classify</button>
        </div>
        <div class="text-[10px] text-slate-500">ota_id=${escapeHtml(rec.ota_id || rec.ota_room_id || '?')} · ${formatRelTime(rec.received_at)}</div>
        ${rec.payload ? `<details class="mt-1"><summary class="text-[10px] cursor-pointer text-slate-500">Show payload</summary><pre class="text-[10px] bg-white p-1 mt-1 rounded overflow-x-auto">${escapeHtml(JSON.stringify(rec.payload, null, 2).slice(0, 1500))}</pre></details>` : ''}
      </div>
    `).join('');

    box.querySelectorAll('.otap-reclassify').forEach(b => b.addEventListener('click', async () => {
      try {
        await api('/ota-raw/reclassify/' + b.dataset.table + '/' + b.dataset.id, { method: 'POST' });
        loadOtaPipelineFailed();
        loadOtaPipelineStats();
      } catch (e) { alert('Lỗi: ' + e.message); }
    }));
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

document.getElementById('otap-refresh')?.addEventListener('click', loadOtaPipeline);
document.getElementById('otap-run-classifier')?.addEventListener('click', async (ev) => {
  const btn = ev.currentTarget;
  btn.disabled = true;
  btn.textContent = '⏳ Đang classify...';
  try {
    const r = await api('/ota-raw/run-classifier', { method: 'POST', body: JSON.stringify({}) });
    if (r.ok) {
      const s = r.stats;
      alert(`✅ Xong trong ${s.total_ms}ms:\n` +
        `• Hotels: ${s.hotels.ok} OK, ${s.hotels.fail} fail\n` +
        `• Rooms: ${s.rooms.ok} OK, ${s.rooms.fail} fail\n` +
        `• Availability: ${s.availability.ok} OK, ${s.availability.fail} fail\n` +
        `• Images: ${s.images.ok} OK, ${s.images.fail} fail`);
      loadOtaPipeline();
    } else {
      alert('❌ ' + r.error);
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
  finally {
    btn.disabled = false;
    btn.textContent = '⚡ Chạy Qwen ngay';
  }
});
document.getElementById('otap-failed-type')?.addEventListener('change', loadOtaPipelineFailed);
document.getElementById('otap-rotate-secret')?.addEventListener('click', async () => {
  if (!confirm('Tạo secret MỚI? Secret cũ sẽ invalid. OTA team phải update secret.')) return;
  try {
    const r = await api('/ota-raw/secret-rotate', { method: 'POST', body: JSON.stringify({}) });
    if (r.ok) {
      prompt('✅ Secret mới (copy + gửi OTA team):', r.secret);
      loadOtaPipelineSecret();
    }
  } catch (e) { alert('Lỗi: ' + e.message + '\n(Superadmin only)'); }
});

// ═══════════════════════════════════════════════════════════
// Sales Funnel Analytics — FSM conversion dashboard
// ═══════════════════════════════════════════════════════════

async function loadFunnelAnalytics() {
  await Promise.all([
    loadFunnelStats(),
    loadFunnelStages(),
    loadFunnelBookings(),
    loadFunnelHandoffs(),
    loadFunnelDaily(),
    loadFunnelFlag(),
    loadFunnelStuck(),
    loadRetentionStats(),
  ]);
}

async function loadRetentionStats() {
  const box = document.getElementById('retention-stats');
  if (!box) return;
  try {
    const r = await api('/retention/stats');
    const rows = r.tables || [];
    const policy = r.policy || {};
    box.innerHTML = `<table class="w-full text-xs">
      <thead><tr class="border-b text-slate-500 text-left">
        <th class="py-1">Table</th><th class="text-right">Rows</th><th class="text-right">Retention</th>
      </tr></thead><tbody>
      ${rows.map(t => {
        const policyDays = t.table === 'conversation_memory' ? policy.messages_days
          : t.table === 'bot_conversation_state' ? policy.fsm_state_days
          : t.table === 'bot_booking_drafts' ? policy.booking_drafts_days
          : t.table === 'customer_memory' ? policy.customer_memory_days
          : t.table.startsWith('ota_raw') ? policy.ota_raw_days
          : t.table === 'events' ? policy.events_days
          : '-';
        const rowClass = t.rows > 10000 ? 'text-rose-700 font-semibold' : t.rows > 1000 ? 'text-amber-600' : 'text-slate-700';
        return `<tr class="border-b border-slate-100">
          <td class="py-0.5 font-mono">${escapeHtml(t.table)}</td>
          <td class="text-right ${rowClass}">${t.rows.toLocaleString('vi-VN')}</td>
          <td class="text-right text-slate-500">${policyDays === '-' ? '-' : policyDays + 'd'}</td>
        </tr>`;
      }).join('')}
      </tbody></table>`;
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

document.getElementById('retention-refresh')?.addEventListener('click', loadRetentionStats);
document.getElementById('retention-cleanup-now')?.addEventListener('click', async () => {
  if (!confirm('Chạy cleanup ngay? Xóa data cũ hơn policy (60d messages, 90d state, 2y bookings, 3y memory, 90d OTA raw...).')) return;
  const btn = document.getElementById('retention-cleanup-now');
  btn.disabled = true; btn.textContent = '⏳ Đang xóa...';
  try {
    const r = await api('/retention/cleanup', { method: 'POST', body: JSON.stringify({}) });
    alert(`✅ Xong trong ${r.duration_ms}ms\nDeleted: ${r.total_deleted} rows\n\n` +
      r.results.map(x => `${x.table}: ${x.deleted}`).join('\n'));
    loadRetentionStats();
  } catch (e) { alert('Lỗi: ' + e.message); }
  finally { btn.disabled = false; btn.textContent = '🧹 Cleanup ngay'; }
});
document.getElementById('retention-forget-btn')?.addEventListener('click', async () => {
  const sid = document.getElementById('retention-forget-sid').value.trim();
  if (!sid) return alert('Nhập sender_id');
  if (!confirm(`XÓA VĨNH VIỄN toàn bộ data của ${sid}? Không thể hoàn tác!`)) return;
  try {
    const r = await api('/retention/forget/' + encodeURIComponent(sid), { method: 'POST' });
    alert(`✅ Đã xóa ${r.deleted.total} rows:\n` +
      Object.entries(r.deleted).filter(([k]) => k !== 'total').map(([k, v]) => `${k}: ${v}`).join('\n'));
    document.getElementById('retention-forget-sid').value = '';
    loadRetentionStats();
  } catch (e) { alert('Lỗi: ' + e.message); }
});

async function loadFunnelStuck() {
  const box = document.getElementById('funnel-stuck');
  if (!box) return;
  try {
    const r = await api('/funnel/stuck-bookings');
    if (!r.items?.length) {
      box.innerHTML = '<div class="text-emerald-600 text-center py-3">✅ Không có booking nào stuck!</div>';
      return;
    }
    box.innerHTML = r.items.map(b => {
      const ageH = Math.round((Date.now() - b.created_at) / 3600000);
      return `<div class="flex items-center justify-between py-2 px-2 bg-rose-50 border border-rose-200 rounded">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2">
            <span class="text-rose-700 font-bold">⏰ ${ageH}h ago</span>
            <span class="font-semibold">${escapeHtml(b.name || '?')}</span>
            <span class="text-xs text-slate-600">📞 ${escapeHtml(b.phone || '?')}</span>
          </div>
          <div class="text-[10px] text-slate-500">${escapeHtml(b.property_type || '?')} · ${escapeHtml(b.area || '?')}${b.checkin_date ? ' · ' + b.checkin_date : ''}</div>
        </div>
        <div>
          <select class="booking-status-sel text-xs border rounded px-1 py-0.5" data-id="${b.id}">
            <option value="new">🆕 New</option><option value="contacted">📞 Đã gọi</option><option value="confirmed">✅</option>
            <option value="paid">💰</option><option value="no_response">⏸</option><option value="cancelled">❌</option>
          </select>
        </div>
      </div>`;
    }).join('');
    box.querySelectorAll('.booking-status-sel').forEach(sel => sel.addEventListener('change', async (ev) => {
      try {
        await api('/funnel/bookings/' + ev.target.dataset.id, { method: 'PUT', body: JSON.stringify({ status: ev.target.value }) });
        loadFunnelStuck();
      } catch (e) { alert('Lỗi: ' + e.message); }
    }));
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

async function loadFunnelStats() {
  try {
    const s = await api('/funnel/stats');
    document.getElementById('funnel-total').textContent = s.total_conversations ?? 0;
    document.getElementById('funnel-active24h').textContent = s.active_last_24h ?? 0;
    document.getElementById('funnel-bookings').textContent = s.bookings_created ?? 0;
    document.getElementById('funnel-convrate').textContent = (s.conversion_rate || 0) + '%';
    document.getElementById('funnel-handoffs').textContent = s.handed_off ?? 0;
    document.getElementById('funnel-handoffrate').textContent = (s.handoff_rate || 0) + '%';

    // Badge on nav nếu có handoff cần review
    const badge = document.getElementById('funnel-badge');
    if (badge) {
      if (s.handed_off > 0) {
        badge.textContent = s.handed_off;
        badge.classList.remove('hidden');
      } else badge.classList.add('hidden');
    }
  } catch (e) { console.warn('funnel stats:', e.message); }
}

async function loadFunnelFlag() {
  try {
    const f = await api('/funnel/feature-flag');
    const el = document.getElementById('funnel-flag-status');
    const small = document.getElementById('funnel-flag');
    if (f.USE_NEW_FUNNEL) {
      el.innerHTML = '<span class="text-emerald-600">✅ ENABLED</span>';
      small.innerHTML = '🟢 FSM live';
      small.className = 'text-xs px-2 py-1 rounded bg-emerald-50 text-emerald-700';
    } else {
      el.innerHTML = '<span class="text-rose-600">❌ DISABLED</span>';
      small.innerHTML = '🔴 Legacy mode';
      small.className = 'text-xs px-2 py-1 rounded bg-rose-50 text-rose-700';
    }
  } catch (e) { console.warn('flag:', e.message); }
}

async function loadFunnelStages() {
  const box = document.getElementById('funnel-stages');
  if (!box) return;
  try {
    const r = await api('/funnel/funnel');
    if (!r.funnel?.length) {
      box.innerHTML = '<div class="text-slate-400 text-center py-3">Chưa có data.</div>';
      return;
    }
    const total = r.total_conversations;
    const stageLabels = {
      INIT: '🚪 INIT',
      PROPERTY_TYPE_ASK: '❓ Loại hình',
      DATES_ASK: '📅 Ngày check-in',
      MONTHS_ASK: '📅 Số tháng (CHDV)',
      CHDV_STARTDATE_ASK: '📅 Ngày dọn vào',
      GUESTS_ASK: '👥 Số khách',
      BUDGET_ASK: '💰 Budget',
      AREA_ASK: '📍 Khu vực',
      CHDV_EXTRAS_ASK: '🍳 CHDV extras',
      SHOW_RESULTS: '📋 Show results',
      PROPERTY_PICKED: '🏨 Property picked',
      SHOW_ROOMS: '🛏 Show rooms',
      CONFIRMATION_BEFORE_CLOSE: '✏️ Confirm',
      CLOSING_CONTACT: '📞 Xin SĐT',
      BOOKING_DRAFT_CREATED: '✅ Booking tạo',
      UNCLEAR_FALLBACK: '⚠️ Unclear',
      HANDED_OFF: '🙋 Handed off',
    };
    box.innerHTML = r.funnel.map(s => {
      const label = stageLabels[s.stage] || s.stage;
      const pct = s.conversion_rate;
      const barWidth = Math.max(5, pct);
      const color = s.stage === 'BOOKING_DRAFT_CREATED' ? 'bg-emerald-500'
        : s.stage === 'HANDED_OFF' || s.stage === 'UNCLEAR_FALLBACK' ? 'bg-amber-500'
        : 'bg-indigo-500';
      return `<div class="flex items-center gap-2 py-1">
        <div class="w-48 text-xs text-slate-700 truncate">${escapeHtml(label)}</div>
        <div class="flex-1 bg-slate-100 rounded h-6 relative">
          <div class="${color} h-6 rounded flex items-center px-2 text-white text-[10px] font-bold" style="width: ${barWidth}%">${pct}%</div>
        </div>
        <div class="w-24 text-xs text-right text-slate-600">${s.reached} / ${total} (${s.current} active)</div>
      </div>`;
    }).join('');
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

async function loadFunnelBookings() {
  const box = document.getElementById('funnel-bookings-list');
  if (!box) return;
  try {
    const status = document.getElementById('funnel-booking-status')?.value || '';
    const url = '/funnel/bookings?limit=30' + (status ? '&status=' + status : '');
    const r = await api(url);
    if (!r.items?.length) {
      box.innerHTML = '<div class="text-slate-400 text-center py-3">Chưa có booking nào.</div>';
      return;
    }
    const statusIcon = { new: '🆕', contacted: '📞', confirmed: '✅', paid: '💰', cancelled: '❌', no_response: '⏸' };
    box.innerHTML = r.items.map(b => {
      const icon = statusIcon[b.status] || '❓';
      const propInfo = b.rental_mode === 'long_term'
        ? `${b.months || '?'} tháng, ${b.budget_max ? '<' + (b.budget_max/1000000).toFixed(1) + 'tr' : 'open'}`
        : `${b.nights || 1} đêm, ${b.budget_max ? '<' + (b.budget_max/1000).toFixed(0) + 'k' : 'open'}`;
      return `<div class="flex items-center justify-between py-2 px-2 border-b border-slate-100 hover:bg-slate-50">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2">
            <span>${icon}</span>
            <span class="font-semibold">${escapeHtml(b.name || '(chưa có tên)')}</span>
            <span class="text-xs text-slate-500">📞 ${escapeHtml(b.phone || '?')}</span>
          </div>
          <div class="text-[10px] text-slate-500">
            ${escapeHtml(b.property_type || '?')} · ${escapeHtml(b.area || '?')} · ${propInfo}
            ${b.checkin_date ? ` · ${b.checkin_date}` : ''}
          </div>
        </div>
        <div class="flex items-center gap-2">
          <select class="booking-status-sel text-xs border rounded px-1 py-0.5" data-id="${b.id}">
            ${Object.keys(statusIcon).map(s => `<option value="${s}" ${s === b.status ? 'selected' : ''}>${statusIcon[s]} ${s}</option>`).join('')}
          </select>
          <span class="text-[10px] text-slate-400">${formatRelTime(b.created_at)}</span>
        </div>
      </div>`;
    }).join('');

    box.querySelectorAll('.booking-status-sel').forEach(sel => sel.addEventListener('change', async (ev) => {
      const id = ev.target.dataset.id;
      const status = ev.target.value;
      try {
        await api('/funnel/bookings/' + id, { method: 'PUT', body: JSON.stringify({ status }) });
      } catch (e) { alert('Lỗi: ' + e.message); }
    }));
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

async function loadFunnelHandoffs() {
  const box = document.getElementById('funnel-handoffs-list');
  if (!box) return;
  try {
    const r = await api('/funnel/handoffs');
    if (!r.items?.length) {
      box.innerHTML = '<div class="text-slate-400 text-center py-3">Không có conversation nào cần can thiệp 🎉</div>';
      return;
    }
    box.innerHTML = r.items.map(h => {
      const hasPhone = h.slots?.phone;
      return `<div class="flex items-center justify-between py-2 px-2 bg-amber-50 border border-amber-200 rounded mb-1 cursor-pointer hover:bg-amber-100" data-sid="${escapeHtml(h.sender_id)}">
        <div class="flex-1 min-w-0 funnel-convo-open" data-sid="${escapeHtml(h.sender_id)}">
          <div class="flex items-center gap-2">
            <span class="text-xs bg-amber-200 text-amber-900 px-1.5 rounded">${escapeHtml(h.stage)}</span>
            <span class="font-mono text-[10px] text-slate-600">${escapeHtml(h.sender_id)}</span>
          </div>
          <div class="text-[10px] text-slate-600 truncate">
            Last msg: "${escapeHtml((h.last_user_msg || '').slice(0, 80))}"
          </div>
          ${hasPhone ? `<div class="text-[10px] text-emerald-600">📞 ${escapeHtml(h.slots.phone)}${h.slots.name ? ' - ' + escapeHtml(h.slots.name) : ''}</div>` : ''}
        </div>
        <div class="flex items-center gap-1 flex-shrink-0">
          <span class="text-[10px] text-slate-400">${formatRelTime(h.updated_at)}</span>
          <button class="funnel-resume bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] px-2 py-0.5 rounded" data-sid="${escapeHtml(h.sender_id)}">▶️ Resume</button>
        </div>
      </div>`;
    }).join('');

    box.querySelectorAll('.funnel-convo-open').forEach(el => el.addEventListener('click', () => openFunnelConversation(el.dataset.sid)));

    box.querySelectorAll('.funnel-resume').forEach(btn => btn.addEventListener('click', async (ev) => {
      const sid = ev.target.dataset.sid;
      if (!confirm('Resume bot cho sender này?')) return;
      try {
        await api('/funnel/resume/' + encodeURIComponent(sid), { method: 'POST' });
        loadFunnelHandoffs();
      } catch (e) { alert('Lỗi: ' + e.message); }
    }));
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

async function loadFunnelDaily() {
  const box = document.getElementById('funnel-daily');
  if (!box) return;
  try {
    const r = await api('/funnel/daily');
    if (!r.items?.length) {
      box.innerHTML = '<div class="text-slate-400 text-center py-3">Chưa có data 30 ngày.</div>';
      return;
    }
    box.innerHTML = `<table class="w-full text-xs">
      <thead><tr class="border-b text-left text-slate-500">
        <th class="py-1">Ngày</th><th class="text-right">Started</th><th class="text-right">Bookings</th><th class="text-right">Handoffs</th><th class="text-right">Conv rate</th>
      </tr></thead>
      <tbody>
        ${r.items.map(d => {
          const rate = d.total_started > 0 ? Math.round((d.bookings / d.total_started) * 100) : 0;
          return `<tr class="border-b border-slate-100">
            <td class="py-1">${d.day}</td>
            <td class="text-right text-slate-700">${d.total_started}</td>
            <td class="text-right text-emerald-600 font-semibold">${d.bookings}</td>
            <td class="text-right text-amber-600">${d.handoffs}</td>
            <td class="text-right ${rate >= 20 ? 'text-emerald-600' : rate >= 10 ? 'text-amber-600' : 'text-rose-600'}">${rate}%</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>`;
  } catch (e) {
    box.innerHTML = `<div class="text-rose-600">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

document.getElementById('funnel-refresh')?.addEventListener('click', loadFunnelAnalytics);
document.getElementById('funnel-booking-status')?.addEventListener('change', loadFunnelBookings);
document.getElementById('funnel-flag-on')?.addEventListener('click', async () => {
  if (!confirm('Enable FSM funnel cho tất cả khách?')) return;
  try {
    await api('/funnel/feature-flag', { method: 'POST', body: JSON.stringify({ enabled: true }) });
    loadFunnelFlag();
  } catch (e) { alert('Lỗi: ' + e.message); }
});
document.getElementById('funnel-flag-off')?.addEventListener('click', async () => {
  if (!confirm('⚠️ KILL switch — bot sẽ rollback về legacy flow ngay lập tức. OK?')) return;
  try {
    await api('/funnel/feature-flag', { method: 'POST', body: JSON.stringify({ enabled: false }) });
    loadFunnelFlag();
  } catch (e) { alert('Lỗi: ' + e.message); }
});

// ═══════════════════════════════════════════════════════════
// Conversation viewer modal
// ═══════════════════════════════════════════════════════════
let currentSidFc = null;

async function openFunnelConversation(sid) {
  currentSidFc = sid;
  const modal = document.getElementById('funnel-convo-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');

  try {
    const r = await api('/funnel/conversation/' + encodeURIComponent(sid));
    const stateEl = document.getElementById('fc-state');
    const slotsEl = document.getElementById('fc-slots');
    const msgsEl = document.getElementById('fc-messages');
    const bookingEl = document.getElementById('fc-booking');

    if (r.state) {
      const turns = r.state.turn_count || 0;
      const extractGap = r.state.turns_since_extract || 0;
      stateEl.innerHTML = `<div><b>${escapeHtml(r.state.stage)}</b></div>
        <div class="text-[10px] text-slate-500 mt-1">Sender: ${escapeHtml(sid)}</div>
        <div class="text-[10px] text-slate-500">Turns: ${turns} · No-extract: ${extractGap} · Handed off: ${r.state.handed_off ? '✅' : '❌'}</div>
        <div class="text-[10px] text-slate-500">Updated: ${formatRelTime(r.state.updated_at)}</div>`;
      slotsEl.textContent = JSON.stringify(r.state.slots, null, 2);
    } else {
      stateEl.textContent = '(no FSM state yet)';
      slotsEl.textContent = '';
    }

    if (r.messages?.length) {
      msgsEl.innerHTML = r.messages.map(m => {
        const align = m.role === 'user' ? 'flex justify-end' : 'flex justify-start';
        const bubble = m.role === 'user' ? 'bg-indigo-500 text-white' : 'bg-white border border-slate-200';
        return `<div class="${align}"><div class="max-w-[80%] ${bubble} rounded-lg px-3 py-2">
          <div class="whitespace-pre-wrap text-sm">${escapeHtml(m.message || '')}</div>
          <div class="text-[10px] ${m.role === 'user' ? 'text-indigo-100' : 'text-slate-400'} mt-1">${m.intent || '-'} · ${formatRelTime(m.created_at)}</div>
        </div></div>`;
      }).join('');
      msgsEl.scrollTop = msgsEl.scrollHeight;
    } else {
      msgsEl.innerHTML = '<div class="text-slate-400 text-center py-6">(no messages)</div>';
    }

    if (r.booking) {
      const b = r.booking;
      const total = b.slots_json ? (() => { try { const s = JSON.parse(b.slots_json); return ''; } catch { return ''; } })() : '';
      bookingEl.innerHTML = `<div class="bg-emerald-50 border border-emerald-200 rounded p-3">
        <div class="font-semibold text-emerald-800 text-sm mb-1">📋 Booking Draft #${b.id}</div>
        <div class="text-xs text-slate-700">
          <b>${escapeHtml(b.name || '?')}</b> · 📞 ${escapeHtml(b.phone || '?')} · status: <code>${escapeHtml(b.status)}</code><br/>
          ${b.property_type ? `${escapeHtml(b.property_type)} ` : ''}${b.area ? `@ ${escapeHtml(b.area)} ` : ''}
          ${b.checkin_date ? `📅 ${b.checkin_date}` : ''}${b.nights ? ' (' + b.nights + ' đêm)' : ''}${b.months ? ' (' + b.months + ' tháng)' : ''}
          ${b.guests_adults ? ` · 👥 ${b.guests_adults}` : ''}
          ${b.budget_max ? ` · 💰 ≤${b.budget_max.toLocaleString('vi-VN')}₫` : ''}
        </div>
      </div>`;
    } else {
      bookingEl.innerHTML = '';
    }
  } catch (e) {
    document.getElementById('fc-messages').innerHTML = `<div class="text-rose-600 p-3">Lỗi: ${escapeHtml(e.message)}</div>`;
  }
}

function closeFunnelConvo() {
  const modal = document.getElementById('funnel-convo-modal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  currentSidFc = null;
}

document.getElementById('funnel-convo-close')?.addEventListener('click', closeFunnelConvo);
document.getElementById('fc-takeover')?.addEventListener('click', async () => {
  if (!currentSidFc) return;
  if (!confirm('Takeover (pause bot cho sender này)?')) return;
  try {
    await api('/funnel/takeover/' + encodeURIComponent(currentSidFc), { method: 'POST' });
    alert('✅ Bot đã pause. Khách sẽ KHÔNG nhận auto-reply.');
    openFunnelConversation(currentSidFc);  // refresh
  } catch (e) { alert('Lỗi: ' + e.message); }
});
document.getElementById('fc-resume')?.addEventListener('click', async () => {
  if (!currentSidFc) return;
  try {
    await api('/funnel/resume/' + encodeURIComponent(currentSidFc), { method: 'POST' });
    alert('✅ Bot đã resume.');
    openFunnelConversation(currentSidFc);
  } catch (e) { alert('Lỗi: ' + e.message); }
});
document.getElementById('fc-reset')?.addEventListener('click', async () => {
  if (!currentSidFc) return;
  if (!confirm('Reset conversation state? Khách sẽ bắt đầu lại từ greeting.')) return;
  try {
    await api('/funnel/reset/' + encodeURIComponent(currentSidFc), { method: 'POST' });
    alert('✅ Đã reset.');
    closeFunnelConvo();
    loadFunnelAnalytics();
  } catch (e) { alert('Lỗi: ' + e.message); }
});

// ═══════════════════════════════════════════════════════════════
// AGENTIC TEMPLATES (v27)
// ═══════════════════════════════════════════════════════════════

let _tplList = [];
let _tplEditing = null;   // current editing template id (null = create new)

// ═══════════════════════════════════════════════════════════
// A/B VARIANTS (v27 Phase 5)
// ═══════════════════════════════════════════════════════════

let _varCurrentId = null;

async function openVariantsModal(templateId) {
  _varCurrentId = templateId;
  document.getElementById('var-template-id').textContent = templateId;
  document.getElementById('var-new-key').value = '';
  document.getElementById('var-new-content').value = '';
  document.getElementById('var-new-qr').value = '';
  document.getElementById('var-new-weight').value = '0.5';
  document.getElementById('tpl-variants-modal').classList.remove('hidden');
  await reloadVariants();
}

async function reloadVariants() {
  if (!_varCurrentId) return;
  try {
    const r = await api('/agentic-templates/' + encodeURIComponent(_varCurrentId) + '/variants');
    if (!r?.success) return;

    const variants = r.data || [];
    const analysis = r.analysis || {};

    // Winner banner
    const banner = document.getElementById('var-winner-banner');
    if (analysis.enough_data && analysis.winner && analysis.confidence !== 'low') {
      const color = analysis.confidence === 'high' ? 'emerald' : 'amber';
      banner.className = `p-3 rounded border border-${color}-300 bg-${color}-50`;
      banner.innerHTML = `
        <div class="flex items-center justify-between gap-3">
          <div>
            <div class="font-semibold text-${color}-800">🏆 Winner: variant <strong>${analysis.winner}</strong> (confidence: ${analysis.confidence})</div>
            <div class="text-xs text-${color}-700 mt-1">
              ${analysis.winner}: ${((analysis.winner_conv_rate || 0) * 100).toFixed(1)}% conv rate
              vs ${analysis.runner_up}: ${((analysis.runner_up_conv_rate || 0) * 100).toFixed(1)}%
            </div>
          </div>
          <button onclick="promoteVariant('${analysis.winner}')" class="px-3 py-1.5 bg-${color}-600 hover:bg-${color}-700 text-white rounded text-sm font-medium">👑 Promote winner</button>
        </div>`;
      banner.classList.remove('hidden');
    } else if (variants.length >= 2) {
      banner.className = 'p-3 rounded border border-sky-300 bg-sky-50';
      banner.innerHTML = `<div class="text-sm text-sky-800">
        ⏳ Đang thu thập data — cần ít nhất 50 impressions tổng để tin cậy.
        Hiện: ${variants.reduce((s, v) => s + v.impressions, 0)} impressions.
      </div>`;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }

    // Variant list
    document.getElementById('var-list').innerHTML = variants.length === 0
      ? '<div class="text-center text-slate-400 text-sm p-4">Chưa có variants. Tạo B / C / D để A/B test.</div>'
      : variants.map(v => {
        const convRate = v.impressions > 0 ? (v.conversions / v.impressions * 100).toFixed(1) : '—';
        const ctr = v.impressions > 0 ? (v.clicks / v.impressions * 100).toFixed(1) : '—';
        return `
        <div class="border border-slate-200 rounded-lg p-3 ${!v.active ? 'opacity-50' : ''}">
          <div class="flex items-start justify-between gap-3 mb-2">
            <div class="flex items-center gap-2">
              <span class="text-lg font-bold bg-violet-100 text-violet-700 px-3 py-1 rounded">${v.variant_key}</span>
              <span class="text-xs text-slate-500">weight ${v.weight}</span>
              ${!v.active ? '<span class="text-xs bg-slate-300 text-slate-700 px-1.5 py-0.5 rounded">INACTIVE</span>' : ''}
            </div>
            <div class="flex gap-1">
              <button onclick="toggleVariant('${v.variant_key}', ${v.active ? 0 : 1})" class="px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded text-xs">${v.active ? '🚫 Tắt' : '✓ Bật'}</button>
              <button onclick="deleteVariant('${v.variant_key}')" class="px-2 py-1 bg-rose-100 hover:bg-rose-200 text-rose-700 rounded text-xs">🗑</button>
            </div>
          </div>
          <div class="grid grid-cols-4 gap-2 text-center mb-2">
            <div class="bg-sky-50 rounded p-2"><div class="text-xs text-sky-600">Impressions</div><div class="font-bold text-sky-700">${v.impressions}</div></div>
            <div class="bg-violet-50 rounded p-2"><div class="text-xs text-violet-600">Clicks</div><div class="font-bold text-violet-700">${v.clicks} (${ctr}%)</div></div>
            <div class="bg-emerald-50 rounded p-2"><div class="text-xs text-emerald-600">Conversions</div><div class="font-bold text-emerald-700">${v.conversions}</div></div>
            <div class="bg-amber-50 rounded p-2"><div class="text-xs text-amber-600">Conv rate</div><div class="font-bold text-amber-700">${convRate}%</div></div>
          </div>
          <details>
            <summary class="cursor-pointer text-xs text-slate-500">Xem content</summary>
            <pre class="bg-slate-50 p-2 mt-1 rounded whitespace-pre-wrap text-sm font-normal">${escapeHtml(v.content)}</pre>
          </details>
        </div>
      `;}).join('');
  } catch (e) { console.error('[variants] load fail', e); }
}

async function createVariant() {
  if (!_varCurrentId) return;
  try {
    const key = document.getElementById('var-new-key').value.trim().toUpperCase();
    const content = document.getElementById('var-new-content').value;
    const weight = Number(document.getElementById('var-new-weight').value) || 0.5;
    if (!key || !content) return alert('Key + content bắt buộc');
    if (!/^[A-Z0-9_]+$/.test(key)) return alert('Key chỉ chứa A-Z 0-9 _');

    const body = { variant_key: key, content, weight };
    const qrRaw = document.getElementById('var-new-qr').value.trim();
    if (qrRaw) {
      try { body.quick_replies = JSON.parse(qrRaw); } catch { return alert('QR JSON invalid'); }
    }

    const r = await api('/agentic-templates/' + encodeURIComponent(_varCurrentId) + '/variants', {
      method: 'POST', body: JSON.stringify(body),
    });
    if (r?.success) {
      alert('✅ Đã tạo variant ' + key);
      document.getElementById('var-new-key').value = '';
      document.getElementById('var-new-content').value = '';
      document.getElementById('var-new-qr').value = '';
      await reloadVariants();
    } else {
      alert('Lỗi: ' + (r?.error || 'unknown'));
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function toggleVariant(key, active) {
  try {
    await api(`/agentic-templates/${encodeURIComponent(_varCurrentId)}/variants/${key}`, {
      method: 'PUT', body: JSON.stringify({ active }),
    });
    await reloadVariants();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function deleteVariant(key) {
  if (!confirm('Xoá variant ' + key + '? Stats sẽ mất.')) return;
  try {
    await api(`/agentic-templates/${encodeURIComponent(_varCurrentId)}/variants/${key}`, { method: 'DELETE' });
    await reloadVariants();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function promoteVariant(key) {
  if (!confirm(`Promote variant ${key} → parent template? Content sẽ được copy vào parent, các variants khác sẽ bị archive.`)) return;
  try {
    const r = await api(`/agentic-templates/${encodeURIComponent(_varCurrentId)}/variants/${key}/promote`, { method: 'POST' });
    if (r?.success) {
      alert(`🏆 Đã promote variant ${key} → parent template`);
      document.getElementById('tpl-variants-modal').classList.add('hidden');
      await loadAgenticTemplates();
    } else {
      alert('Lỗi: ' + (r?.error || 'unknown'));
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function cloneTpl(id) {
  const newId = prompt('ID mới (a-z, 0-9, _):', id + '_copy');
  if (!newId) return;
  try {
    const r = await api('/agentic-templates/' + encodeURIComponent(id) + '/clone', {
      method: 'POST', body: JSON.stringify({ new_id: newId.toLowerCase().replace(/[^a-z0-9_]/g, '_') }),
    });
    if (r?.success) {
      alert(`✅ Đã clone → ${r.new_id}`);
      await loadAgenticTemplates();
    } else {
      alert('Lỗi: ' + (r?.error || 'unknown'));
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function exportTemplates() {
  try {
    const r = await fetch('/api/agentic-templates/export?include_inactive=true', {
      headers: { 'Authorization': 'Bearer ' + (document.cookie.match(/auth=([^;]+)/)?.[1] || '') },
      credentials: 'include',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agentic-templates-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (e) { alert('Export lỗi: ' + e.message); }
}

async function importTemplates(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const templates = Array.isArray(data) ? data : data.templates;
    if (!Array.isArray(templates)) return alert('File JSON không đúng format');

    const overwrite = confirm(`Import ${templates.length} templates?\n\n✓ OK = OVERWRITE (ghi đè, lưu history)\n✗ Cancel = SKIP existing`);
    const r = await api('/agentic-templates/import', {
      method: 'POST', body: JSON.stringify({ templates, overwrite }),
    });
    if (r?.success) {
      alert(`✅ Import xong!\nInserted: ${r.inserted}\nUpdated: ${r.updated}\nSkipped: ${r.skipped}\nErrors: ${r.errors?.length || 0}`);
      if (r.errors?.length > 0) console.warn('Import errors:', r.errors);
      await loadAgenticTemplates();
    } else {
      alert('Lỗi: ' + (r?.error || 'unknown'));
    }
  } catch (e) { alert('Import lỗi: ' + e.message); }
}

async function loadTplChart(days) {
  try {
    const r = await api('/agentic-templates/analytics/timeseries?days=' + (days || 7));
    if (!r?.success) return;
    const { dates, categories, series } = r.data;

    const canvas = document.getElementById('tpl-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    // Simple custom chart (no Chart.js dep)
    const W = canvas.width = canvas.offsetWidth;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Find max value for scale
    let maxVal = 1;
    for (const cat of categories) {
      for (const v of series[cat]) if (v > maxVal) maxVal = v;
    }

    const padL = 30, padR = 10, padT = 10, padB = 20;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;

    // Axes
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT); ctx.lineTo(padL, H - padB); ctx.lineTo(W - padR, H - padB);
    ctx.stroke();

    // Y labels
    ctx.fillStyle = '#64748b';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const val = Math.round(maxVal * i / 4);
      const y = H - padB - (chartH * i / 4);
      ctx.fillText(val, padL - 3, y + 3);
      if (i > 0) {
        ctx.strokeStyle = '#f1f5f9';
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      }
    }

    // X labels (every 2nd date)
    ctx.textAlign = 'center';
    dates.forEach((d, i) => {
      if (i % Math.max(1, Math.floor(dates.length / 7)) === 0) {
        const x = padL + (chartW * i / Math.max(1, dates.length - 1));
        ctx.fillText(d.slice(5), x, H - padB + 12);
      }
    });

    // Draw series lines
    const colors = {
      discovery: '#0ea5e9',   gathering: '#8b5cf6', info: '#10b981',
      objection: '#f59e0b',   decision: '#6366f1',  handoff: '#f43f5e', misc: '#64748b',
    };

    for (const cat of categories) {
      const data = series[cat] || [];
      if (data.every(v => v === 0)) continue;

      ctx.strokeStyle = colors[cat] || '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      data.forEach((v, i) => {
        const x = padL + (chartW * i / Math.max(1, dates.length - 1));
        const y = H - padB - (chartH * v / maxVal);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    // Legend
    const legend = document.getElementById('tpl-chart-legend');
    legend.innerHTML = categories.map(c => {
      const total = (series[c] || []).reduce((a, b) => a + b, 0);
      return `<div class="flex items-center gap-1"><span style="width:10px;height:10px;background:${colors[c]};display:inline-block;border-radius:2px"></span><span class="text-slate-600">${c}: <strong>${total}</strong></span></div>`;
    }).join('');
  } catch (e) { console.warn('[chart] fail', e); }
}

// ═══════════════════════════════════════════════════════════
// AUTO-PROMOTE A/B WINNER (v27 Phase 6)
// ═══════════════════════════════════════════════════════════

async function loadAutoPromoteStatus() {
  try {
    const r = await api('/agentic-templates/auto-promote/status');
    if (!r?.success) return;

    document.getElementById('tpl-autopromote-toggle').checked = !!r.enabled;
    document.getElementById('autopromote-enabled-badge').classList.toggle('hidden', !r.enabled);

    const eligible = r.eligible || [];
    const out = document.getElementById('tpl-autopromote-eligible');
    if (eligible.length === 0) {
      out.innerHTML = '<span class="text-slate-500">Chưa có template nào đủ điều kiện auto-promote (cần 7 ngày confidence=high liên tục).</span>';
    } else {
      out.innerHTML = `<div class="bg-white rounded p-2 border border-emerald-300">
        <div class="font-semibold text-emerald-800 mb-1">🎯 ${eligible.length} template đủ điều kiện promote</div>
        ${eligible.map(e => `
          <div class="text-xs text-slate-700 py-1 border-t border-slate-100">
            <code class="bg-slate-100 px-1 rounded">${e.templateId}</code>
            → winner <strong>${e.consistentWinner}</strong>
            (streak ${e.streak} ngày, conv rate ${((e.latestAnalysis?.winner_conv_rate || 0) * 100).toFixed(1)}%)
          </div>
        `).join('')}
      </div>`;
    }
  } catch (e) { console.warn('[auto-promote] status fail', e); }
}

async function toggleAutoPromote(e) {
  try {
    const enabled = e.target.checked;
    const r = await api('/agentic-templates/auto-promote/toggle', {
      method: 'POST', body: JSON.stringify({ enabled }),
    });
    if (r?.success) {
      document.getElementById('autopromote-enabled-badge').classList.toggle('hidden', !enabled);
    }
  } catch (err) { alert('Lỗi: ' + err.message); }
}

async function runAutoPromoteNow() {
  if (!confirm('Chạy auto-promote cron NGAY? Nếu có template đủ điều kiện sẽ được promote ngay.')) return;
  try {
    const btn = document.getElementById('tpl-btn-autopromote-run');
    btn.textContent = '⏳ Đang chạy...';
    btn.disabled = true;

    const r = await api('/agentic-templates/auto-promote/run-now', { method: 'POST' });
    btn.textContent = '▶️ Chạy ngay';
    btn.disabled = false;

    if (r?.success) {
      const promoted = r.eligible?.filter(e => e.promoted) || [];
      alert(`✅ Cron chạy xong!
Templates checked: ${r.checked}
Logged today: ${r.logged}
Eligible: ${r.eligible.length}
Auto-promoted: ${promoted.length}
${promoted.length > 0 ? '\n' + promoted.map(e => `  🏆 ${e.templateId} → ${e.consistentWinner}`).join('\n') : ''}`);
      await loadAgenticTemplates();
    } else {
      alert('Lỗi: ' + (r?.error || 'unknown'));
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function showAutoPromoteLog() {
  try {
    const r = await api('/agentic-templates/auto-promote/history?limit=50');
    if (!r?.success) return;

    const html = (r.data || []).map(row => {
      const confBadge = { high: 'emerald', medium: 'amber', low: 'slate' }[row.confidence] || 'slate';
      const promoted = row.auto_promoted ? '🏆 <strong>PROMOTED</strong>' : '📊 log only';
      return `
        <div class="border-b py-2">
          <div class="flex items-center gap-2 mb-1">
            <code class="text-xs bg-slate-100 px-1.5 py-0.5 rounded">${row.template_id}</code>
            <span class="text-xs bg-${confBadge}-100 text-${confBadge}-700 px-1.5 py-0.5 rounded font-semibold uppercase">${row.confidence}</span>
            ${row.auto_promoted ? `<span class="text-xs bg-emerald-500 text-white px-1.5 py-0.5 rounded font-bold">${promoted}</span>` : `<span class="text-xs text-slate-500">${promoted}</span>`}
          </div>
          <div class="text-xs text-slate-600">
            Winner: <strong>${row.winner_key || '—'}</strong> (${((row.winner_conv_rate || 0) * 100).toFixed(1)}%)
            · Runner-up: ${row.runner_up_key || '—'} (${((row.runner_up_conv_rate || 0) * 100).toFixed(1)}%)
            · ${row.total_impressions} impressions
          </div>
          <div class="text-[10px] text-slate-400">${new Date(row.logged_at).toLocaleString('vi-VN')}</div>
        </div>
      `;
    }).join('');

    const w = window.open('', '_blank', 'width=900,height=700');
    w.document.write(`
      <html><head><title>Auto-Promote Log</title>
        <script src="https://cdn.tailwindcss.com"></script>
        <style>body{font-family:sans-serif;padding:10px}</style>
      </head><body>
        <h3 class="font-bold text-lg mb-3">🏆 Auto-Promote Log (last 50)</h3>
        <p class="text-xs text-slate-500 mb-3">Mỗi ngày 3h sáng cron ghi 1 row/template. auto_promoted=1 khi winner được auto-promote (sau 7-day streak high confidence).</p>
        ${html || '<p>Chưa có data — cron cần chạy ít nhất 1 lần.</p>'}
      </body></html>
    `);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function loadCAOStats() {
  try {
    const r = await api('/agentic-templates/cao/stats?days=7');
    if (!r?.success) return;

    document.getElementById('cao-enabled-badge').classList.toggle('hidden', !r.enabled);

    const d = r.data || {};
    const totals = d.totals || {};
    const byAction = d.byAction || [];

    const actionMap = Object.fromEntries(byAction.map(a => [a.action, a]));
    const total = totals.total || 0;
    const effectiveRate = total > 0 ? ((totals.effective_total || 0) / total * 100).toFixed(0) : '—';

    document.getElementById('tpl-cao-stats').innerHTML = `
      <div class="bg-white rounded p-2 border border-sky-200">
        <div class="text-sky-600 font-semibold">Total openings</div>
        <div class="text-xl font-bold text-sky-700">${total}</div>
        <div class="text-[10px] text-slate-500">${r.days} ngày</div>
      </div>
      <div class="bg-white rounded p-2 border border-violet-200">
        <div class="text-violet-600 font-semibold">Resume context</div>
        <div class="text-xl font-bold text-violet-700">${actionMap.resume_context?.n || 0}</div>
        <div class="text-[10px] text-slate-500">khớp mạch cũ</div>
      </div>
      <div class="bg-white rounded p-2 border border-emerald-200">
        <div class="text-emerald-600 font-semibold">Acknowledge return</div>
        <div class="text-xl font-bold text-emerald-700">${actionMap.acknowledge_return?.n || 0}</div>
        <div class="text-[10px] text-slate-500">khách quay lại</div>
      </div>
      <div class="bg-white rounded p-2 border border-amber-200">
        <div class="text-amber-600 font-semibold">Effective rate</div>
        <div class="text-xl font-bold text-amber-700">${effectiveRate}%</div>
        <div class="text-[10px] text-slate-500">khách respond</div>
      </div>
    `;
  } catch (e) { console.warn('[cao] load stats fail', e); }
}

async function showCAORecent() {
  try {
    const r = await api('/agentic-templates/cao/recent?limit=30');
    if (!r?.success) return;

    const rows = r.data || [];
    const html = rows.map(row => {
      const actionColor = { resume_context: 'violet', greet_new: 'sky', acknowledge_return: 'emerald' }[row.action] || 'slate';
      const effective = row.was_effective === 1 ? '<span class="text-emerald-600">✅ effective</span>' : row.was_effective === 0 ? '<span class="text-rose-600">❌ drop</span>' : '<span class="text-slate-400">⏳ pending</span>';
      return `
        <div class="border-b py-2">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-xs bg-${actionColor}-100 text-${actionColor}-700 px-1.5 py-0.5 rounded font-semibold">${row.action}</span>
            <code class="text-xs text-slate-500">${row.sender_id}</code>
            <span class="text-xs text-slate-500">conf=${row.confidence} rel=${row.context_relevance}</span>
            <span class="text-xs text-slate-400">${row.llm_provider}</span>
            ${effective}
          </div>
          ${row.summary_previous ? `<div class="text-xs text-slate-600 mb-1"><strong>Context:</strong> ${escapeHtml(row.summary_previous)}</div>` : ''}
          ${row.suggested_opening ? `<div class="text-xs bg-slate-50 rounded p-1.5 font-mono">${escapeHtml(row.suggested_opening)}</div>` : ''}
          <div class="text-[10px] text-slate-400 mt-1">${new Date(row.cached_at).toLocaleString('vi-VN')}</div>
        </div>
      `;
    }).join('');

    const w = window.open('', '_blank', 'width=900,height=700');
    w.document.write(`
      <html><head><title>CAO Recent Decisions</title>
        <script src="https://cdn.tailwindcss.com"></script>
        <style>body{font-family:sans-serif;padding:10px}</style>
      </head><body>
        <h3 class="font-bold text-lg mb-3">🧠 CAO Recent Decisions (last 30)</h3>
        ${html || '<p>Chưa có data.</p>'}
      </body></html>
    `);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function loadAgenticTemplates() {
  try {
    // Load auto-promote status + CAO stats
    await Promise.all([loadAutoPromoteStatus(), loadCAOStats()]);

    // Load pending suggestions count first (badge)
    try {
      const sg = await api('/agentic-templates/suggestions/pending');
      if (sg?.success) {
        const n = sg.data.length;
        const badge = document.getElementById('tpl-suggest-count');
        if (n > 0) {
          badge.textContent = `${n} mới`;
          badge.classList.remove('hidden');
        } else {
          badge.classList.add('hidden');
        }
      }
    } catch {}

    // Load analytics
    try {
      const a = await api('/agentic-templates/analytics/overview');
      if (a?.success) {
        const t = a.data.totals || {};
        const cards = [
          { label: 'Templates active', value: t.templates_active || 0, color: 'emerald' },
          { label: 'Total hits', value: t.total_hits || 0, color: 'sky' },
          { label: 'Conversions', value: t.total_conversions || 0, color: 'amber' },
          { label: 'Conversion rate', value: ((t.total_conversions || 0) / Math.max(1, t.total_hits || 1) * 100).toFixed(1) + '%', color: 'violet' },
        ];
        document.getElementById('tpl-analytics').innerHTML = cards.map(c => `
          <div class="bg-white rounded-lg border border-slate-200 p-3">
            <div class="text-xs text-slate-500">${c.label}</div>
            <div class="text-2xl font-bold text-${c.color}-600">${c.value}</div>
          </div>
        `).join('');
      }
    } catch {}

    // Load 7-day chart
    const daysSel = document.getElementById('tpl-chart-days');
    await loadTplChart(Number(daysSel?.value) || 7);

    // Load health scores (parallel with list)
    try {
      const h = await api('/agentic-templates/analytics/health-overview');
      if (h?.success) {
        _tplHealth = {};
        for (const s of (h.data || [])) _tplHealth[s.template_id] = s;
      }
    } catch {}

    // Load list
    const r = await api('/agentic-templates');
    if (r?.success) {
      _tplList = r.data;
      renderAgenticTemplatesTable();
    }
  } catch (e) {
    console.error('[templates] load fail', e);
  }
}

let _tplHealth = {};  // id → health score

function renderAgenticTemplatesTable() {
  const cat = document.getElementById('tpl-filter-category').value;
  const q = (document.getElementById('tpl-filter-search').value || '').toLowerCase();
  const showInactive = document.getElementById('tpl-filter-inactive').checked;

  let rows = _tplList;
  if (cat) rows = rows.filter(r => r.category === cat);
  if (q) rows = rows.filter(r => (r.id + ' ' + (r.description || '')).toLowerCase().includes(q));
  if (!showInactive) rows = rows.filter(r => r.active);

  const catBadge = { discovery: 'sky', gathering: 'violet', info: 'emerald', objection: 'amber', decision: 'indigo', handoff: 'rose', misc: 'slate' };
  const tierBadge = {
    green: { color: 'emerald', icon: '🟢', label: 'Khoẻ' },
    yellow: { color: 'amber', icon: '🟡', label: 'Cần chú ý' },
    red: { color: 'rose', icon: '🔴', label: 'Cần review' },
    new: { color: 'sky', icon: '🆕', label: 'Mới' },
  };

  document.getElementById('tpl-table').innerHTML = rows.length === 0
    ? '<div class="p-4 text-center text-slate-400 text-sm">Không có template khớp filter.</div>'
    : rows.map(r => {
      const h = _tplHealth[r.id];
      const tb = h ? tierBadge[h.tier] : null;
      return `
      <div class="p-3 hover:bg-slate-50 flex items-start gap-3 ${!r.active ? 'opacity-50' : ''}">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 mb-1 flex-wrap">
            <code class="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">${r.id}</code>
            <span class="text-[10px] bg-${catBadge[r.category] || 'slate'}-100 text-${catBadge[r.category] || 'slate'}-700 px-1.5 py-0.5 rounded font-semibold uppercase">${r.category}</span>
            ${tb ? `<span class="text-[10px] bg-${tb.color}-100 text-${tb.color}-700 px-1.5 py-0.5 rounded font-semibold" title="Score: ${h.score}">${tb.icon} ${tb.label}</span>` : ''}
            ${!r.active ? '<span class="text-[10px] bg-slate-300 text-slate-700 px-1.5 py-0.5 rounded">INACTIVE</span>' : ''}
            ${r.hotel_id > 0 ? `<span class="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded">hotel #${r.hotel_id}</span>` : ''}
          </div>
          <div class="text-sm text-slate-700 mb-1">${escapeHtml(r.description || '(no description)')}</div>
          <div class="text-xs text-slate-400 line-clamp-2 font-normal">${escapeHtml((r.content || '').substring(0, 160))}${(r.content || '').length > 160 ? '…' : ''}</div>
          <div class="text-xs text-slate-400 mt-1">
            📊 ${r.hits || 0} hits · ${r.clicks || 0} clicks · ${r.conversions || 0} conv
            ${h ? `· CVR ${(h.metrics.conv_rate * 100).toFixed(1)}%` : ''}
            ${r.last_used_at ? '· last: ' + new Date(r.last_used_at).toLocaleString('vi-VN') : ''}
            · v${r.version}
          </div>
        </div>
        <div class="flex gap-1">
          <button onclick="openTplEditor('${r.id}')" class="px-2 py-1 bg-indigo-100 hover:bg-indigo-200 text-indigo-700 rounded text-xs">✎ Sửa</button>
          <button onclick="openVariantsModal('${r.id}')" class="px-2 py-1 bg-violet-100 hover:bg-violet-200 text-violet-700 rounded text-xs" title="A/B variants">🅰🅱</button>
          <button onclick="cloneTpl('${r.id}')" class="px-2 py-1 bg-sky-100 hover:bg-sky-200 text-sky-700 rounded text-xs" title="Nhân bản">🔁</button>
          <button onclick="deleteTpl('${r.id}')" class="px-2 py-1 bg-rose-100 hover:bg-rose-200 text-rose-700 rounded text-xs">${r.active ? '🚫 Tắt' : '✓ Bật'}</button>
        </div>
      </div>
    `;}).join('');
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function openTplEditor(id) {
  _tplEditing = id;
  document.getElementById('tpl-modal-title').textContent = id ? `Sửa: ${id}` : 'Tạo template mới';
  document.getElementById('tpl-btn-reset').classList.toggle('hidden', !id);

  if (id) {
    const r = await api('/agentic-templates/' + encodeURIComponent(id));
    if (!r?.success) return alert('Không load được template');
    const t = r.data;
    document.getElementById('tpl-field-id').value = t.id;
    document.getElementById('tpl-field-id').disabled = true;
    document.getElementById('tpl-field-category').value = t.category;
    document.getElementById('tpl-field-description').value = t.description || '';
    document.getElementById('tpl-field-content').value = t.content;
    document.getElementById('tpl-field-trigger').value = t.trigger_conditions ? JSON.stringify(t.trigger_conditions, null, 2) : '';
    document.getElementById('tpl-field-qr').value = t.quick_replies ? JSON.stringify(t.quick_replies, null, 2) : '';
    document.getElementById('tpl-field-confidence').value = t.confidence;
    document.getElementById('tpl-field-active').checked = !!t.active;
  } else {
    document.getElementById('tpl-field-id').value = '';
    document.getElementById('tpl-field-id').disabled = false;
    document.getElementById('tpl-field-category').value = 'misc';
    document.getElementById('tpl-field-description').value = '';
    document.getElementById('tpl-field-content').value = '';
    document.getElementById('tpl-field-trigger').value = '';
    document.getElementById('tpl-field-qr').value = '';
    document.getElementById('tpl-field-confidence').value = '0.9';
    document.getElementById('tpl-field-active').checked = true;
  }
  document.getElementById('tpl-preview-out').textContent = '';
  document.getElementById('tpl-modal').classList.remove('hidden');
}

function closeTplModal() {
  document.getElementById('tpl-modal').classList.add('hidden');
  _tplEditing = null;
}

async function saveTpl() {
  try {
    const id = document.getElementById('tpl-field-id').value.trim();
    if (!id) return alert('ID bắt buộc');
    const body = {
      category: document.getElementById('tpl-field-category').value,
      description: document.getElementById('tpl-field-description').value,
      content: document.getElementById('tpl-field-content').value,
      confidence: Number(document.getElementById('tpl-field-confidence').value) || 0.9,
      active: document.getElementById('tpl-field-active').checked ? 1 : 0,
    };
    const trg = document.getElementById('tpl-field-trigger').value.trim();
    if (trg) {
      try { body.trigger_conditions = JSON.parse(trg); } catch { return alert('Trigger JSON invalid'); }
    }
    const qr = document.getElementById('tpl-field-qr').value.trim();
    if (qr) {
      try { body.quick_replies = JSON.parse(qr); } catch { return alert('Quick replies JSON invalid'); }
    }

    if (_tplEditing) {
      await api('/agentic-templates/' + encodeURIComponent(_tplEditing), { method: 'PUT', body: JSON.stringify(body) });
    } else {
      body.id = id;
      await api('/agentic-templates', { method: 'POST', body: JSON.stringify(body) });
    }

    closeTplModal();
    await loadAgenticTemplates();
    alert('✅ Đã lưu');
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function deleteTpl(id) {
  if (!confirm('Tắt template "' + id + '"?')) return;
  try {
    await api('/agentic-templates/' + encodeURIComponent(id), { method: 'DELETE' });
    await loadAgenticTemplates();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function previewTpl() {
  try {
    const id = document.getElementById('tpl-field-id').value.trim();
    if (!id) return alert('Nhập ID trước');
    const mockCtx = {
      customerName: 'Anh Minh',
      customerTier: 'vip',
      isVip: true,
      topic: 'giá phòng',
      missingSlots: 'ngày check-in, số khách',
      hotelName: 'Sonder Airport',
      district: 'Tân Bình',
      priceFrom: '550k/đêm',
      checkinDate: '25/5',
      nights: 2,
      guests: '2 người lớn',
    };

    // Nếu template đã exist, dùng backend preview để tận dụng renderString
    if (_tplEditing) {
      const r = await api('/agentic-templates/' + encodeURIComponent(id) + '/preview', {
        method: 'POST', body: JSON.stringify(mockCtx),
      });
      if (r?.success) {
        document.getElementById('tpl-preview-out').textContent = r.rendered;
      }
    } else {
      // Client-side render nhanh cho preview trước khi save
      let out = document.getElementById('tpl-field-content').value;
      out = out.replace(/\{\{\^(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, k, b) => !mockCtx[k] ? b : '');
      out = out.replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, k, b) => mockCtx[k] ? b : '');
      out = out.replace(/\{\{(\w+)\}\}/g, (_, k) => mockCtx[k] ?? '');
      out = out.replace(/\n{3,}/g, '\n\n').trim();
      document.getElementById('tpl-preview-out').textContent = out;
    }
  } catch (e) { alert('Preview lỗi: ' + e.message); }
}

async function resetTplToDefault() {
  if (!_tplEditing) return;
  if (!confirm('Reset "' + _tplEditing + '" về default? Snapshot hiện tại sẽ lưu vào history.')) return;
  try {
    await api('/agentic-templates/' + encodeURIComponent(_tplEditing) + '/reset', { method: 'POST' });
    alert('✅ Đã reset. Reload để thấy nội dung default.');
    closeTplModal();
    await loadAgenticTemplates();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function showTplDebugSelections() {
  if (!_tplEditing) return;
  try {
    const r = await api('/agentic-templates/' + encodeURIComponent(_tplEditing) + '/selections');
    if (!r?.success) return;

    const html = (r.data || []).map(row => {
      const candidates = (row.candidates || []).map(c =>
        `<code class="${c.id === _tplEditing ? 'bg-emerald-100 text-emerald-700 font-bold' : 'bg-slate-100 text-slate-600'} px-1 rounded text-[10px] mr-1">${c.id}:${c.score}</code>`
      ).join('');
      return `
        <div class="border-b py-2">
          <div class="text-xs text-slate-500">👤 ${row.sender_id} · ${new Date(row.created_at).toLocaleString('vi-VN')} · intent=${row.intent} · turn=${row.turn_number}</div>
          <div class="mt-1">Candidates: ${candidates || '(none)'}</div>
          <div class="text-xs text-slate-400">Confidence: ${row.confidence_score}</div>
        </div>
      `;
    }).join('');

    const h = computeHealthLocal(_tplEditing);

    const w = window.open('', '_blank', 'width=800,height=700');
    w.document.write(`
      <html><head><title>Debug ${_tplEditing}</title>
        <style>body{font-family:sans-serif;padding:10px;max-width:800px}code{font-family:monospace}details{margin-bottom:10px}</style>
      </head><body>
        <h3>🔍 Debug: ${escapeHtml(_tplEditing)}</h3>
        <p><strong>Last ${r.data?.length || 0} selections</strong> (lý do bot chọn template này, và candidates thay thế)</p>
        ${html || '<p>Chưa có selection log. Template chưa fire lần nào.</p>'}
      </body></html>
    `);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

function computeHealthLocal(id) {
  return _tplHealth[id] || null;
}

async function showTplHistory() {
  if (!_tplEditing) return;
  try {
    const r = await api('/agentic-templates/' + encodeURIComponent(_tplEditing) + '/history');
    if (!r?.success) return;
    const html = (r.data || []).map(h => `
      <div class="border-b py-2">
        <div class="text-xs text-slate-500">v${h.version} · ${new Date(h.changed_at).toLocaleString('vi-VN')} · by ${h.changed_by || 'admin'}</div>
        <pre class="text-xs font-mono bg-slate-50 p-2 mt-1 whitespace-pre-wrap">${escapeHtml((h.content || '').substring(0, 300))}...</pre>
      </div>
    `).join('');
    const w = window.open('', '_blank', 'width=700,height=600');
    w.document.write('<html><head><title>History</title><style>body{font-family:sans-serif;padding:10px}</style></head><body><h3>Lịch sử: ' + escapeHtml(_tplEditing) + '</h3>' + (html || '<p>Chưa có history</p>') + '</body></html>');
  } catch (e) { alert('Lỗi: ' + e.message); }
}

// ═══════════════════════════════════════════════════════════
// AI SUGGESTIONS (v27B)
// ═══════════════════════════════════════════════════════════

// Render evidence snippets — show conversation excerpts to back up AI's proposal
function renderEvidenceExcerpts(evidence) {
  if (!evidence) return '';
  const stuck = evidence.sample_stuck || [];
  const handoff = evidence.sample_handoff || [];
  const unmatched = evidence.sample_unmatched || [];

  if (stuck.length === 0 && handoff.length === 0 && unmatched.length === 0) return '';

  const excerpt = (exchange) => (exchange || []).map(m => {
    const icon = m.role === 'user' ? '👤' : '🤖';
    const bg = m.role === 'user' ? 'bg-sky-50 border-sky-200' : 'bg-slate-50 border-slate-200';
    return `<div class="text-xs ${bg} border rounded p-1 mb-0.5"><span class="font-semibold">${icon} ${m.role}:</span> ${escapeHtml(m.msg)}</div>`;
  }).join('');

  let html = '<details class="mt-2"><summary class="cursor-pointer text-xs text-slate-500 hover:text-slate-700">📋 Bằng chứng (' +
    (stuck.length + handoff.length) + ' hội thoại, ' + unmatched.length + ' messages lặp)</summary><div class="mt-2 space-y-2">';

  for (const s of stuck.slice(0, 2)) {
    html += `<div class="border-l-2 border-amber-400 pl-2">
      <div class="text-[10px] text-amber-700 font-semibold mb-1">⏸ STUCK (${s.stuck_turns} turns) — ${s.sender}</div>
      ${excerpt(s.last_exchange)}
    </div>`;
  }
  for (const h of handoff.slice(0, 2)) {
    html += `<div class="border-l-2 border-rose-400 pl-2">
      <div class="text-[10px] text-rose-700 font-semibold mb-1">📞 HANDOFF (${escapeHtml(h.reason || 'unknown')}) — ${h.sender}</div>
      ${excerpt(h.last_exchange)}
    </div>`;
  }
  if (unmatched.length > 0) {
    html += `<div class="border-l-2 border-indigo-400 pl-2">
      <div class="text-[10px] text-indigo-700 font-semibold mb-1">🔁 TIN NHẮN KHÔNG KHỚP TEMPLATE</div>
      ${unmatched.slice(0, 5).map(m => `<div class="text-xs bg-indigo-50 border border-indigo-200 rounded p-1 mb-0.5">• ${escapeHtml(m)}</div>`).join('')}
    </div>`;
  }
  html += '</div></details>';
  return html;
}

async function toggleTplSuggestions() {
  const list = document.getElementById('tpl-suggestions-list');
  if (list.classList.contains('hidden')) {
    list.classList.remove('hidden');
    await reloadTplSuggestions();
  } else {
    list.classList.add('hidden');
  }
}

async function reloadTplSuggestions() {
  try {
    const r = await api('/agentic-templates/suggestions/pending');
    if (!r?.success) return;
    const rows = r.data || [];
    const list = document.getElementById('tpl-suggestions-list');

    if (rows.length === 0) {
      list.innerHTML = '<div class="text-center text-slate-400 text-sm p-4">Chưa có gợi ý nào. Bấm "Chạy phân tích" để AI quét hội thoại.</div>';
      return;
    }

    list.innerHTML = rows.map(s => {
      const evidence = s.evidence || {};
      const sourceBadge = {
        stuck_turns: { label: 'Stuck conversations', color: 'amber' },
        handoff_log: { label: 'Handoff log', color: 'rose' },
        low_hit_templates: { label: 'Low-hit templates', color: 'slate' },
        pattern_repeat: { label: 'Pattern lặp', color: 'indigo' },
      }[s.analysis_source] || { label: s.analysis_source, color: 'slate' };

      return `
        <div class="bg-white border border-slate-200 rounded-lg p-3" id="suggest-${s.id}">
          <div class="flex items-start justify-between gap-3">
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-2 mb-1">
                <code class="text-xs font-mono bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded">${s.suggested_id}</code>
                <span class="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-semibold uppercase">${s.category}</span>
                <span class="text-[10px] bg-${sourceBadge.color}-100 text-${sourceBadge.color}-700 px-1.5 py-0.5 rounded">📊 ${sourceBadge.label}</span>
                <span class="text-[10px] text-slate-500">AI conf: ${(s.confidence * 100).toFixed(0)}%</span>
              </div>
              <div class="text-sm text-slate-700 mb-1">${escapeHtml(s.description || '')}</div>
              <div class="text-xs text-slate-500 mb-2">💡 ${escapeHtml(evidence.reasoning || '')}</div>

              ${renderEvidenceExcerpts(evidence)}

              <details class="text-xs mt-2">
                <summary class="cursor-pointer text-indigo-600 hover:underline">Xem content + trigger</summary>
                <pre class="bg-slate-50 p-2 mt-2 rounded whitespace-pre-wrap font-normal text-slate-700">${escapeHtml(s.content)}</pre>
                <div class="mt-2 text-slate-600"><strong>Trigger:</strong> <code class="bg-slate-100 px-1">${escapeHtml(JSON.stringify(s.trigger_conditions))}</code></div>
                ${s.quick_replies ? `<div class="mt-1 text-slate-600"><strong>Quick replies:</strong> ${s.quick_replies.map(q => `<span class="bg-slate-100 px-1 rounded">${escapeHtml(q.title)}</span>`).join(' ')}</div>` : ''}
              </details>
            </div>
            <div class="flex flex-col gap-1 shrink-0">
              <button onclick="approveTplSuggestion(${s.id}, false)" class="px-2 py-1 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-xs font-medium">✓ Duyệt</button>
              <button onclick="editTplSuggestion(${s.id})" class="px-2 py-1 bg-indigo-500 hover:bg-indigo-600 text-white rounded text-xs">✏️ Sửa</button>
              <button onclick="rejectTplSuggestion(${s.id})" class="px-2 py-1 bg-rose-400 hover:bg-rose-500 text-white rounded text-xs">✗ Bỏ</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  } catch (e) { console.error('[suggestions] load fail', e); }
}

async function analyzeTplSuggestions() {
  if (!confirm('Chạy phân tích AI? Sẽ gọi Gemini để quét hội thoại stuck/handoff. Mất ~10-30 giây.')) return;
  try {
    const btn = document.getElementById('tpl-btn-analyze');
    const orig = btn.textContent;
    btn.textContent = '⏳ Đang phân tích...';
    btn.disabled = true;

    const r = await api('/agentic-templates/suggestions/analyze', { method: 'POST' });
    btn.textContent = orig;
    btn.disabled = false;

    if (r?.success) {
      const stats = r.evidence_stats || {};
      alert(`✅ Phân tích xong!
Evidence: ${stats.stuck || 0} stuck · ${stats.handoff || 0} handoff · ${stats.unmatched || 0} messages
AI đề xuất: ${r.suggestions?.length || 0} templates
Đã lưu: ${r.suggestions_created || 0} (sau dedup)`);

      // Show suggestions panel + reload
      document.getElementById('tpl-suggestions-list').classList.remove('hidden');
      await reloadTplSuggestions();
      await loadAgenticTemplates();  // refresh count badge
    } else {
      alert('Lỗi: ' + (r?.error || 'unknown'));
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function approveTplSuggestion(id, edited) {
  if (!edited && !confirm('Duyệt nguyên bản đề xuất này? Template sẽ được thêm vào active list ngay.')) return;
  try {
    const r = await api('/agentic-templates/suggestions/' + id + '/approve', {
      method: 'POST', body: JSON.stringify({}),
    });
    if (r?.success) {
      alert(`✅ Đã duyệt. Template "${r.template_id}" đã active.`);
      document.getElementById(`suggest-${id}`)?.remove();
      await loadAgenticTemplates();
    } else {
      alert('Lỗi: ' + (r?.error || 'unknown'));
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function editTplSuggestion(id) {
  // Load suggestion → populate editor modal → user edits → approve với overrides
  try {
    const r = await api('/agentic-templates/suggestions/pending');
    if (!r?.success) return;
    const s = r.data.find(x => x.id === id);
    if (!s) return alert('Không load được suggestion');

    _tplEditing = null;  // Đang create template mới
    document.getElementById('tpl-modal-title').textContent = `Sửa & Duyệt: ${s.suggested_id}`;
    document.getElementById('tpl-btn-reset').classList.add('hidden');
    document.getElementById('tpl-field-id').value = s.suggested_id;
    document.getElementById('tpl-field-id').disabled = false;
    document.getElementById('tpl-field-category').value = s.category;
    document.getElementById('tpl-field-description').value = (s.description || '').replace(/ \| AI: .*$/, '');
    document.getElementById('tpl-field-content').value = s.content;
    document.getElementById('tpl-field-trigger').value = s.trigger_conditions ? JSON.stringify(s.trigger_conditions, null, 2) : '';
    document.getElementById('tpl-field-qr').value = s.quick_replies ? JSON.stringify(s.quick_replies, null, 2) : '';
    document.getElementById('tpl-field-confidence').value = s.confidence;
    document.getElementById('tpl-field-active').checked = true;
    document.getElementById('tpl-preview-out').textContent = '';

    // Override save behavior: call approve with body overrides
    const saveBtn = document.getElementById('tpl-btn-save');
    const origClick = saveBtn.onclick;
    saveBtn.textContent = '✓ Duyệt template';
    saveBtn.onclick = async () => {
      try {
        const body = {
          category: document.getElementById('tpl-field-category').value,
          description: document.getElementById('tpl-field-description').value,
          content: document.getElementById('tpl-field-content').value,
        };
        const trg = document.getElementById('tpl-field-trigger').value.trim();
        if (trg) { try { body.trigger_conditions = JSON.parse(trg); } catch { return alert('Trigger JSON invalid'); } }
        const qr = document.getElementById('tpl-field-qr').value.trim();
        if (qr) { try { body.quick_replies = JSON.parse(qr); } catch { return alert('QR JSON invalid'); } }

        const res = await api('/agentic-templates/suggestions/' + id + '/approve', {
          method: 'POST', body: JSON.stringify(body),
        });
        if (res?.success) {
          alert(`✅ Đã duyệt template "${res.template_id}"`);
          saveBtn.textContent = '💾 Lưu';
          saveBtn.onclick = origClick;
          closeTplModal();
          document.getElementById(`suggest-${id}`)?.remove();
          await loadAgenticTemplates();
        } else {
          alert('Lỗi: ' + (res?.error || 'unknown'));
        }
      } catch (e) { alert('Lỗi: ' + e.message); }
    };

    document.getElementById('tpl-modal').classList.remove('hidden');
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function rejectTplSuggestion(id) {
  const note = prompt('Lý do bỏ? (optional)');
  if (note === null) return;
  try {
    const r = await api('/agentic-templates/suggestions/' + id + '/reject', {
      method: 'POST', body: JSON.stringify({ note }),
    });
    if (r?.success) {
      document.getElementById(`suggest-${id}`)?.remove();
      await loadAgenticTemplates();
    } else {
      alert('Lỗi: ' + (r?.error || 'unknown'));
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

// Wire event listeners (delegated — run once)
document.addEventListener('DOMContentLoaded', () => {
  const byId = (x) => document.getElementById(x);
  if (byId('tpl-btn-refresh')) {
    byId('tpl-btn-refresh').addEventListener('click', loadAgenticTemplates);
    byId('tpl-btn-new').addEventListener('click', () => openTplEditor(null));
    byId('tpl-filter-category').addEventListener('change', renderAgenticTemplatesTable);
    byId('tpl-filter-search').addEventListener('input', renderAgenticTemplatesTable);
    byId('tpl-filter-inactive').addEventListener('change', renderAgenticTemplatesTable);
    byId('tpl-modal-close').addEventListener('click', closeTplModal);
    byId('tpl-btn-cancel').addEventListener('click', closeTplModal);
    byId('tpl-btn-save').addEventListener('click', saveTpl);
    byId('tpl-btn-preview').addEventListener('click', previewTpl);
    byId('tpl-btn-reset').addEventListener('click', resetTplToDefault);
    byId('tpl-btn-history').addEventListener('click', showTplHistory);
    byId('tpl-btn-debug').addEventListener('click', showTplDebugSelections);
  }
  if (byId('tpl-btn-analyze')) {
    byId('tpl-btn-analyze').addEventListener('click', analyzeTplSuggestions);
    byId('tpl-btn-toggle-suggestions').addEventListener('click', toggleTplSuggestions);
  }
  if (byId('tpl-btn-export')) {
    byId('tpl-btn-export').addEventListener('click', exportTemplates);
    byId('tpl-btn-import').addEventListener('click', () => byId('tpl-import-file').click());
    byId('tpl-import-file').addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) importTemplates(f);
      e.target.value = '';
    });
  }
  if (byId('tpl-chart-days')) {
    byId('tpl-chart-days').addEventListener('change', (e) => loadTplChart(Number(e.target.value)));
  }
  if (byId('var-modal-close')) {
    byId('var-modal-close').addEventListener('click', () => {
      byId('tpl-variants-modal').classList.add('hidden');
      _varCurrentId = null;
    });
    byId('var-btn-create').addEventListener('click', createVariant);
  }
  if (byId('tpl-btn-cao-recent')) {
    byId('tpl-btn-cao-recent').addEventListener('click', showCAORecent);
  }
  if (byId('tpl-autopromote-toggle')) {
    byId('tpl-autopromote-toggle').addEventListener('change', toggleAutoPromote);
    byId('tpl-btn-autopromote-run').addEventListener('click', runAutoPromoteNow);
    byId('tpl-btn-autopromote-log').addEventListener('click', showAutoPromoteLog);
  }
});

// ═══════════════════════════════════════════════════════════════
// VIDEO STUDIO (mảng 3 của VP MKT) — tất cả prefix vs để tránh conflict
// Backend isolated: /api/video-studio/*  |  DB tables: video_*
// ═══════════════════════════════════════════════════════════════

const VS_API = '/api/video-studio';
let _vsStatus = null;
let _vsCurrentProjectId = null;
let _vsPickedIdeaId = null;

async function vsApi(path, opts = {}) {
  const r = await fetch(VS_API + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    credentials: 'include',
    body: opts.body,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

function vsEsc(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ── Status check ──
async function vsCheckStatus() {
  try {
    _vsStatus = await vsApi('/status');
    return _vsStatus;
  } catch (e) {
    return null;
  }
}

// ── DASHBOARD ──
async function vsLoadDashboard() {
  if (!_vsStatus) await vsCheckStatus();

  const banner = document.getElementById('vs-dash-banner');
  if (!_vsStatus?.enabled) {
    banner.innerHTML = `
      <div class="bg-amber-50 border border-amber-300 rounded-lg p-4">
        <div class="font-bold text-amber-800">⚠️ Video Studio module chưa bật</div>
        <div class="text-sm text-amber-700 mt-1">Vào <button onclick="switchTab('vs-settings')" class="underline">Video Settings</button> → bật toggle + paste API keys.</div>
      </div>
    `;
    document.getElementById('vs-dash-summary').innerHTML = '';
    document.getElementById('vs-dash-recent').innerHTML = '';
    return;
  }

  const keys = _vsStatus.api_keys || {};
  const missing = Object.entries(keys).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    banner.innerHTML = `
      <div class="bg-rose-50 border border-rose-300 rounded-lg p-4">
        <div class="font-bold text-rose-800">⚠️ Thiếu API keys</div>
        <div class="text-sm text-rose-700 mt-1">Cần setup: <strong>${missing.join(', ')}</strong>. Vào Video Settings.</div>
      </div>
    `;
  } else {
    banner.innerHTML = '';
  }

  try {
    const s = await vsApi('/dashboard/summary');
    if (!s.success) return;
    const d = s.data;
    const statusMap = Object.fromEntries((d.status_counts || []).map(r => [r.status, r.n]));
    const cards = [
      { label: 'Total projects', value: (d.status_counts || []).reduce((sum, r) => sum + r.n, 0), color: 'slate' },
      { label: 'Đang review', value: (statusMap.script_review || 0) + (statusMap.voice_review || 0) + (statusMap.qc_review || 0), color: 'amber' },
      { label: 'Published', value: statusMap.published || 0, color: 'emerald' },
      { label: 'Ideas mới', value: d.unused_ideas || 0, color: 'indigo' },
    ];
    document.getElementById('vs-dash-summary').innerHTML = cards.map(c => `
      <div class="bg-white rounded-lg border p-4">
        <div class="text-xs text-slate-500">${c.label}</div>
        <div class="text-3xl font-bold text-${c.color}-600 mt-1">${c.value}</div>
      </div>
    `).join('');

    const recent = d.recent_projects || [];
    document.getElementById('vs-dash-recent').innerHTML = recent.length
      ? recent.map(p => `
        <div class="p-3 hover:bg-slate-50 flex items-center gap-3 cursor-pointer" onclick="vsOpenProject(${p.id})">
          <div class="flex-1">
            <div class="font-medium">${vsEsc(p.title)}</div>
            <div class="text-xs text-slate-500">${new Date(p.updated_at).toLocaleString('vi-VN')}</div>
          </div>
          <span class="text-xs font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">${vsEsc(p.status)}</span>
        </div>
      `).join('')
      : '<div class="p-6 text-center text-slate-400 text-sm">Chưa có project nào. Tạo video đầu tiên!</div>';

    // Ideas badge
    const badge = document.getElementById('vs-ideas-badge');
    if (d.unused_ideas > 0) { badge.textContent = d.unused_ideas + ' mới'; badge.classList.remove('hidden'); }
    else { badge.classList.add('hidden'); }
  } catch (e) {
    console.warn('[vs] dashboard fail:', e.message);
  }
}

// (Sử dụng switchTab gốc line 105 — không redefine)

// ── CREATE ──
function vsInitCreate() {
  // No-op — form already in DOM, wait for user input
}

async function vsSubmitCreate() {
  try {
    const topic = document.getElementById('vs-create-topic').value.trim();
    if (!topic) return alert('Nhập topic');

    const btn = document.getElementById('vs-create-submit');
    btn.disabled = true; btn.textContent = '⏳ Creating...';

    const payload = {
      topic,
      target_duration_sec: Number(document.getElementById('vs-create-duration').value),
      tier: document.getElementById('vs-create-tier').value,
      style: document.getElementById('vs-create-style').value,
      audience: document.getElementById('vs-create-audience').value || undefined,
      idea_id: _vsPickedIdeaId,
    };

    const createR = await vsApi('/projects', { method: 'POST', body: JSON.stringify(payload) });
    if (!createR.success) { alert('Lỗi: ' + createR.error); btn.disabled = false; btn.textContent = '🎬 Tạo project + generate script'; return; }

    btn.textContent = '⏳ Generating script (Gemini)...';
    const scriptR = await vsApi(`/projects/${createR.id}/generate-script`, { method: 'POST', body: JSON.stringify({}) });

    btn.disabled = false;
    btn.textContent = '🎬 Tạo project + generate script';

    if (scriptR.success) {
      alert(`✅ Project #${createR.id} — script generated (${scriptR.scenes?.length} scenes). Review ngay.`);
      _vsPickedIdeaId = null;
      document.getElementById('vs-create-topic').value = '';
      document.getElementById('vs-create-audience').value = '';
      switchTab('vs-projects');
      setTimeout(() => vsOpenProject(createR.id), 200);
    } else {
      alert('Lỗi gen script: ' + (scriptR.error || 'unknown'));
    }
  } catch (e) {
    alert('Lỗi: ' + e.message);
    const btn = document.getElementById('vs-create-submit');
    btn.disabled = false; btn.textContent = '🎬 Tạo project + generate script';
  }
}

// ── IDEAS ──
async function vsLoadIdeas() {
  try {
    const r = await vsApi('/ideas?limit=100');
    const list = document.getElementById('vs-ideas-list');
    if (!r.data || r.data.length === 0) {
      list.innerHTML = '<div class="bg-white rounded-lg border p-6 text-center text-slate-400">Chưa có ideas. Bấm "AI brainstorm" hoặc "Discover".</div>';
      return;
    }

    list.innerHTML = r.data.map(i => {
      const score = (i.relevance_score * 0.6 + i.trending_score * 0.4);
      const tier = score >= 0.7 ? 'emerald' : score >= 0.5 ? 'amber' : 'slate';
      const seasonBadge = i.seasonal_tag && i.seasonal_tag !== 'evergreen'
        ? `<span class="text-[10px] bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded">${vsEsc(i.seasonal_tag)}</span>` : '';
      return `
        <div class="bg-white rounded-lg border p-3 flex items-start gap-3">
          <div class="flex-1">
            <div class="flex items-center gap-2 mb-1 flex-wrap">
              <span class="text-[10px] bg-${tier}-100 text-${tier}-700 px-1.5 py-0.5 rounded font-bold">${(score * 100).toFixed(0)}%</span>
              <span class="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">${vsEsc(i.source_type)}</span>
              ${seasonBadge}
            </div>
            <div class="font-medium">${vsEsc(i.topic)}</div>
            ${i.description ? `<div class="text-xs text-slate-500 mt-1">${vsEsc(i.description)}</div>` : ''}
            ${i.target_audience ? `<div class="text-xs text-slate-400 mt-1">🎯 ${vsEsc(i.target_audience)}</div>` : ''}
          </div>
          <div class="flex gap-1 flex-col">
            <button onclick="vsUseIdea(${i.id}, ${JSON.stringify(vsEsc(i.topic)).replace(/\"/g, '&quot;')})" class="px-2 py-1 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-xs whitespace-nowrap">🎬 Dùng</button>
            <button onclick="vsDeleteIdea(${i.id})" class="px-2 py-1 bg-rose-100 text-rose-700 rounded text-xs">🗑</button>
          </div>
        </div>
      `;
    }).join('');
  } catch (e) { console.error('[vs] ideas fail', e); }
}

async function vsBrainstorm() {
  try {
    const btn = document.getElementById('vs-ideas-brainstorm');
    btn.textContent = '⏳ AI đang nghĩ...'; btn.disabled = true;
    const r = await vsApi('/ideas/brainstorm', { method: 'POST', body: JSON.stringify({ count: 10 }) });
    btn.textContent = '🧠 AI brainstorm'; btn.disabled = false;
    alert(`✅ Thêm ${r.saved} ideas mới`);
    await vsLoadIdeas();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsDiscover() {
  try {
    const btn = document.getElementById('vs-ideas-discover');
    btn.textContent = '⏳ Scan RSS + Reddit...'; btn.disabled = true;
    const r = await vsApi('/ideas/discover', { method: 'POST' });
    btn.textContent = '🔍 Discover (RSS + Reddit)'; btn.disabled = false;
    alert(`✅ Discovery!\n  RSS: ${r.rss_found}\n  Reddit: ${r.reddit_found}\n  AI: ${r.ai_generated}\n  Saved: ${r.saved}`);
    await vsLoadIdeas();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsAddManualIdea() {
  const topic = prompt('Topic:');
  if (!topic) return;
  const desc = prompt('Mô tả (optional):') || '';
  try {
    await vsApi('/ideas', { method: 'POST', body: JSON.stringify({ topic, description: desc }) });
    await vsLoadIdeas();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsDeleteIdea(id) {
  if (!confirm('Xoá idea?')) return;
  await vsApi('/ideas/' + id, { method: 'DELETE' });
  await vsLoadIdeas();
}

function vsUseIdea(id, topic) {
  _vsPickedIdeaId = id;
  switchTab('vs-create');
  setTimeout(() => {
    document.getElementById('vs-create-topic').value = topic;
  }, 100);
  alert('✅ Đã chọn idea. Chỉnh config + bấm Tạo project.');
}

// ── PROJECTS ──
async function vsLoadProjects() {
  try {
    document.getElementById('vs-project-detail-wrap').classList.add('hidden');
    document.getElementById('vs-projects-list').classList.remove('hidden');

    const filter = document.getElementById('vs-projects-filter-status').value;
    const path = filter ? `/projects?status=${filter}` : '/projects';
    const r = await vsApi(path);

    document.getElementById('vs-projects-list').innerHTML = r.data.length === 0
      ? '<div class="bg-white rounded-lg border p-6 text-center text-slate-400">Chưa có project.</div>'
      : r.data.map(p => `
        <div class="bg-white rounded-lg border p-3 hover:bg-slate-50 cursor-pointer" onclick="vsOpenProject(${p.id})">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-bold">${vsEsc(p.status)}</span>
            <span class="text-xs text-slate-500">#${p.id}</span>
            <span class="text-xs text-slate-500">${p.target_duration_sec}s · ${vsEsc(p.tier)}</span>
          </div>
          <div class="font-medium">${vsEsc(p.title)}</div>
          <div class="text-xs text-slate-400 mt-1">${new Date(p.updated_at).toLocaleString('vi-VN')}</div>
        </div>
      `).join('');
  } catch (e) { console.error('[vs] projects fail:', e); }
}

async function vsOpenProject(id) {
  try {
    _vsCurrentProjectId = id;
    switchTab('vs-projects');
    setTimeout(async () => {
      document.getElementById('vs-projects-list').classList.add('hidden');
      document.getElementById('vs-project-detail-wrap').classList.remove('hidden');

      const content = document.getElementById('vs-project-detail-content');
      content.innerHTML = '<div class="text-slate-400">⏳ Loading...</div>';

      const r = await vsApi('/projects/' + id);
      if (!r.success) { content.innerHTML = `<div class="text-rose-600">Lỗi: ${vsEsc(r.error)}</div>`; return; }
      content.innerHTML = vsRenderProjectDetail(r.data);
    }, 100);
  } catch (e) { alert('Lỗi: ' + e.message); }
}

function vsRenderProjectDetail(p) {
  const script = p.script;
  let html = `
    <div class="mb-4">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-bold">${vsEsc(p.status)}</span>
        <span class="text-xs text-slate-500">#${p.id} · ${p.target_duration_sec}s · ${vsEsc(p.tier)}</span>
        <span class="text-xs text-slate-500">Cost: $${((p.cost_cents || 0) / 100).toFixed(2)}</span>
      </div>
      <h2 class="text-xl font-bold mt-1">${vsEsc(p.title)}</h2>
      <div class="text-sm text-slate-600">Topic: ${vsEsc(p.topic)}</div>
    </div>
  `;

  // Status-specific action panels
  if (p.status === 'draft') {
    html += `<div class="mb-4 p-3 bg-amber-50 rounded border border-amber-200">
      <button onclick="vsRetryScript(${p.id})" class="text-indigo-600 hover:underline">Tạo script</button>
    </div>`;
  }

  if (p.status === 'script_review' && script) {
    html += `<div class="mb-4 p-3 bg-indigo-50 rounded border border-indigo-300">
      <div class="font-semibold text-indigo-800 mb-2">🛑 Gate 1: Review script</div>
      <div class="mt-2 flex gap-2">
        <button onclick="vsApproveScript(${p.id})" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm font-medium">✅ Approve → Fetch visuals</button>
        <button onclick="vsRetryScript(${p.id})" class="px-3 py-1.5 bg-slate-200 rounded text-sm">🔄 Re-generate</button>
      </div>
    </div>`;
  }

  if (p.status === 'visuals') {
    html += `<div class="mb-4 p-3 bg-sky-50 rounded border border-sky-300">
      <div class="font-semibold text-sky-800 mb-2">🎨 Fetch stock clips</div>
      <button onclick="vsFetchVisuals(${p.id})" class="px-3 py-1.5 bg-sky-500 hover:bg-sky-600 text-white rounded text-sm font-medium">🔍 Fetch (Pexels + Pixabay)</button>
    </div>`;
  }

  if (p.status === 'voice_review') {
    const hasVoice = (p.scenes || []).some(s => s.voice_segment_url);
    if (!hasVoice) {
      html += `<div class="mb-4 p-3 bg-indigo-50 rounded border border-indigo-300">
        <div class="font-semibold text-indigo-800 mb-2">🗣️ Gate 2: Generate voice</div>
        <div class="text-sm text-slate-700">ElevenLabs TTS per-scene. Cost ~$0.36/video.</div>
        <button onclick="vsGenVoice(${p.id})" class="mt-2 px-3 py-1.5 bg-indigo-500 hover:bg-indigo-600 text-white rounded text-sm font-medium">🗣️ Generate voice</button>
      </div>`;
    } else {
      html += `<div class="mb-4 p-3 bg-emerald-50 rounded border border-emerald-300">
        <div class="font-semibold text-emerald-800 mb-2">✅ Voice ready — listen + approve</div>
        <div class="mt-2 flex gap-2">
          <button onclick="vsApproveVoice(${p.id})" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm font-medium">✅ Approve → Compose</button>
          <button onclick="vsGenVoice(${p.id})" class="px-3 py-1.5 bg-slate-200 rounded text-sm">🔄 Re-gen</button>
        </div>
      </div>`;
    }
  }

  if (p.status === 'composing') {
    html += `<div class="mb-4 p-3 bg-violet-50 rounded border border-violet-300">
      <div class="font-semibold text-violet-800 mb-2">🎬 Gate 3: Compose (FFmpeg)</div>
      <button onclick="vsCompose(${p.id})" class="px-3 py-1.5 bg-violet-500 hover:bg-violet-600 text-white rounded text-sm font-medium">🎬 Compose video</button>
    </div>`;
  }

  if (p.status === 'qc_review' && p.draft_video_url) {
    html += `<div class="mb-4 p-3 bg-amber-50 rounded border border-amber-300">
      <div class="font-semibold text-amber-800 mb-2">🔍 Gate 4: Final preview + approve</div>
      <video src="${vsEsc(p.draft_video_url)}" controls class="mt-2 max-w-sm rounded border" style="max-height: 600px"></video>
      <div class="mt-2 flex gap-2">
        <button onclick="vsApproveFinal(${p.id})" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm font-medium">✅ Approve final</button>
        <button onclick="vsCompose(${p.id})" class="px-3 py-1.5 bg-slate-200 rounded text-sm">🔄 Re-compose</button>
      </div>
    </div>`;
  }

  if (p.status === 'approved' && p.final_video_url) {
    html += `<div class="mb-4 p-3 bg-emerald-50 rounded border border-emerald-300">
      <div class="font-semibold text-emerald-800 mb-2">✅ Ready to publish</div>
      <video src="${vsEsc(p.final_video_url)}" controls class="mt-2 max-w-sm rounded border" style="max-height: 600px"></video>
      <div class="mt-2 text-sm text-slate-600">Publishers FB/IG/Zalo sẽ có ở V1.6.</div>
    </div>`;
  }

  if (script) {
    html += `<div class="mb-4 bg-white rounded-lg border p-4">
      <h3 class="font-bold mb-2">📝 Script Overview</h3>
      <div class="text-sm mb-2"><strong>Hook:</strong> ${vsEsc(script.hook_question)}</div>
      <div class="text-sm mb-2"><strong>CTA:</strong> ${vsEsc(script.cta_text)}</div>
      <div class="text-sm mb-1"><strong>Caption:</strong> ${vsEsc(script.caption_social || p.caption_text || '')}</div>
      ${script.hashtags?.length ? `<div class="text-xs text-slate-500">${script.hashtags.map(h => vsEsc(h)).join(' ')}</div>` : ''}
    </div>`;
  }

  html += '<h3 class="font-bold mb-2">🎬 Scenes</h3><div class="space-y-2">';
  for (const s of p.scenes || []) {
    const kindColor = { hook: 'indigo', main: 'slate', cta: 'emerald' };
    const statusColor = { ready: 'emerald', failed: 'rose', pending: 'amber', generating: 'sky' };
    html += `
      <div class="bg-white rounded-lg border p-3">
        <div class="flex items-center gap-2 mb-1 flex-wrap">
          <span class="text-[10px] bg-${kindColor[s.kind] || 'slate'}-100 text-${kindColor[s.kind] || 'slate'}-700 px-1.5 py-0.5 rounded font-bold">${vsEsc(s.kind)} #${s.scene_index}</span>
          <span class="text-[10px] bg-${statusColor[s.status] || 'slate'}-100 text-${statusColor[s.status] || 'slate'}-700 px-1.5 py-0.5 rounded">${vsEsc(s.status)}</span>
          <span class="text-xs text-slate-500">${s.duration_sec}s</span>
          ${s.visual_provider ? `<span class="text-xs text-slate-500">· ${vsEsc(s.visual_provider)}</span>` : ''}
        </div>
        <div class="text-sm"><strong>Text:</strong> ${vsEsc(s.text)}</div>
        <div class="text-xs text-slate-500 mt-1"><strong>Visual:</strong> ${vsEsc(s.visual_prompt)}</div>
        ${s.visual_url ? `
          <details class="mt-2">
            <summary class="cursor-pointer text-xs text-indigo-600">🎨 Xem clip</summary>
            <video src="${vsEsc(s.visual_url)}" controls class="mt-2 max-w-xs rounded"></video>
          </details>` : ''}
        ${s.voice_segment_url ? `
          <div class="mt-2"><audio src="${vsEsc(s.voice_segment_url)}" controls class="w-full max-w-sm" style="height: 32px"></audio></div>` : ''}
      </div>
    `;
  }
  html += '</div>';

  html += `<div class="mt-4 flex gap-2">
    <button onclick="vsDeleteProject(${p.id})" class="px-3 py-1.5 bg-rose-100 text-rose-700 rounded text-sm">🗑 Xoá</button>
  </div>`;
  return html;
}

async function vsRetryScript(id) {
  if (!confirm('Re-generate script?')) return;
  await vsApi(`/projects/${id}/generate-script`, { method: 'POST', body: JSON.stringify({}) });
  vsOpenProject(id);
}
async function vsApproveScript(id) { await vsApi(`/projects/${id}/approve-script`, { method: 'POST' }); vsOpenProject(id); }
async function vsFetchVisuals(id) {
  try {
    const btn = event.target; btn.disabled = true; btn.textContent = '⏳ Fetching...';
    const r = await vsApi(`/projects/${id}/generate-visuals`, { method: 'POST' });
    alert(`Fetched: ${r.fetched}, Failed: ${r.failed}`);
    vsOpenProject(id);
  } catch (e) { alert('Lỗi: ' + e.message); }
}
async function vsGenVoice(id) {
  if (!confirm('Generate voice? Sẽ gọi ElevenLabs API.')) return;
  try {
    const btn = event.target; btn.disabled = true; btn.textContent = '⏳ ElevenLabs...';
    const r = await vsApi(`/projects/${id}/generate-voice`, { method: 'POST' });
    if (r.success) alert(`✅ Voice generated: ${r.scenes_generated} scenes`);
    else alert('Lỗi: ' + (r.error || 'unknown'));
    vsOpenProject(id);
  } catch (e) { alert('Lỗi: ' + e.message); }
}
async function vsApproveVoice(id) { await vsApi(`/projects/${id}/approve-voice`, { method: 'POST' }); vsOpenProject(id); }
async function vsCompose(id) {
  if (!confirm('Compose video (30-60s)?')) return;
  try {
    const btn = event.target; btn.disabled = true; btn.textContent = '⏳ Composing...';
    const r = await vsApi(`/projects/${id}/compose`, { method: 'POST' });
    if (r.success) alert(`✅ Composed!\nDuration: ${r.duration_sec?.toFixed(1)}s\nSize: ${((r.size_bytes || 0) / 1024 / 1024).toFixed(1)}MB`);
    else alert('Lỗi: ' + r.error);
    vsOpenProject(id);
  } catch (e) { alert('Lỗi: ' + e.message); }
}
async function vsApproveFinal(id) { await vsApi(`/projects/${id}/approve-final`, { method: 'POST' }); vsOpenProject(id); }
async function vsDeleteProject(id) {
  if (!confirm('Xoá project?')) return;
  await vsApi(`/projects/${id}`, { method: 'DELETE' });
  switchTab('vs-projects');
}

// ── BRAND KIT ──
async function vsLoadBrandKit() {
  try {
    const r = await vsApi('/brand-kits/default');
    if (!r.success) { document.getElementById('vs-brand-kit-content').innerHTML = '<div class="text-slate-400">⏳ Enable module first</div>'; return; }
    const k = r.data;
    document.getElementById('vs-brand-kit-content').innerHTML = `
      <div class="bg-white rounded-lg border p-5 space-y-3">
        <div class="flex items-center gap-2 mb-2">
          <h3 class="font-bold">${vsEsc(k.name)}</h3>
          <span class="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-bold">DEFAULT</span>
        </div>
        <div class="grid grid-cols-2 gap-3 text-sm">
          <div><div class="text-slate-500 text-xs">Logo position</div><div>${vsEsc(k.logo_position)}</div></div>
          <div><div class="text-slate-500 text-xs">Aspect</div><div>${vsEsc(k.aspect_ratio)} (${vsEsc(k.resolution)})</div></div>
          <div><div class="text-slate-500 text-xs">Primary</div><div><span class="inline-block w-4 h-4 rounded mr-1 align-middle" style="background:${vsEsc(k.primary_color)}"></span>${vsEsc(k.primary_color)}</div></div>
          <div><div class="text-slate-500 text-xs">Secondary</div><div><span class="inline-block w-4 h-4 rounded mr-1 align-middle" style="background:${vsEsc(k.secondary_color)}"></span>${vsEsc(k.secondary_color)}</div></div>
          <div><div class="text-slate-500 text-xs">Font</div><div>${vsEsc(k.subtitle_font)}</div></div>
          <div><div class="text-slate-500 text-xs">Music mood</div><div>${vsEsc(k.music_mood)}</div></div>
          <div class="col-span-2"><div class="text-slate-500 text-xs">LUT file</div><div class="text-xs font-mono">${vsEsc(k.color_lut_file || '—')}</div></div>
        </div>
        <div class="border-t pt-3 text-xs text-slate-500">
          Brand kit auto-generate khi enable module. V2 sẽ có UI edit.
        </div>
      </div>
    `;
  } catch (e) {
    document.getElementById('vs-brand-kit-content').innerHTML = `<div class="text-rose-600">Lỗi: ${vsEsc(e.message)}</div>`;
  }
}

// ── SETTINGS ──
async function vsLoadSettings() {
  await vsCheckStatus();
  document.getElementById('vs-settings-enabled').checked = _vsStatus?.enabled || false;
}

async function vsToggleEnabled(e) {
  try {
    await vsApi('/toggle', { method: 'POST', body: JSON.stringify({ enabled: e.target.checked }) });
    await vsCheckStatus();
  } catch (err) {
    alert('Lỗi: ' + err.message);
    e.target.checked = !e.target.checked;
  }
}

async function vsSaveSettings() {
  try {
    const payload = {
      pexels_api_key: document.getElementById('vs-settings-pexels').value || undefined,
      pixabay_api_key: document.getElementById('vs-settings-pixabay').value || undefined,
      elevenlabs_api_key: document.getElementById('vs-settings-elevenlabs').value || undefined,
      elevenlabs_voice_id: document.getElementById('vs-settings-voice-id').value || undefined,
    };
    const filtered = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== undefined));
    await vsApi('/settings', { method: 'POST', body: JSON.stringify(filtered) });
    alert('✅ Đã lưu');
    await vsCheckStatus();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsListVoices() {
  try {
    const r = await vsApi('/voices');
    const panel = document.getElementById('vs-settings-voice-list-result');
    if (!r.success || !r.data?.length) {
      panel.innerHTML = '<div class="text-rose-600">Không load được voices. Check API key đã save chưa.</div>';
    } else {
      panel.innerHTML = '<div class="bg-white border rounded p-2">' + r.data.map(v => `
        <div class="flex items-center justify-between gap-2 py-1 border-b last:border-b-0">
          <div>
            <div class="font-mono text-xs">${vsEsc(v.voice_id)}</div>
            <div class="text-sm">${vsEsc(v.name)} <span class="text-slate-500">(${vsEsc(v.language || 'n/a')})</span></div>
          </div>
          <button onclick="document.getElementById('vs-settings-voice-id').value='${vsEsc(v.voice_id)}'" class="px-2 py-1 bg-emerald-500 text-white rounded text-xs">Pick</button>
        </div>
      `).join('') + '</div>';
    }
    panel.classList.remove('hidden');
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsPreviewVoice() {
  const voiceId = document.getElementById('vs-settings-voice-id').value.trim();
  if (!voiceId) return alert('Nhập Voice ID');
  try {
    const r = await vsApi('/voices/preview', { method: 'POST', body: JSON.stringify({ voice_id: voiceId }) });
    if (!r.success) return alert('Lỗi: ' + (r.error || 'unknown'));
    const audio = document.getElementById('vs-settings-voice-audio');
    audio.src = 'data:audio/mpeg;base64,' + r.audio_base64;
    audio.classList.remove('hidden');
    audio.play();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

// ── Wire events ──
document.addEventListener('DOMContentLoaded', () => {
  const $ = (x) => document.getElementById(x);
  if ($('vs-create-submit')) {
    $('vs-create-submit').addEventListener('click', vsSubmitCreate);
    $('vs-create-pick-idea').addEventListener('click', () => switchTab('vs-ideas'));
    $('vs-ideas-brainstorm').addEventListener('click', vsBrainstorm);
    $('vs-ideas-discover').addEventListener('click', vsDiscover);
    $('vs-ideas-add').addEventListener('click', vsAddManualIdea);
    $('vs-projects-refresh').addEventListener('click', vsLoadProjects);
    $('vs-projects-filter-status').addEventListener('change', vsLoadProjects);
    $('vs-back-to-projects').addEventListener('click', () => {
      document.getElementById('vs-project-detail-wrap').classList.add('hidden');
      document.getElementById('vs-projects-list').classList.remove('hidden');
    });
    $('vs-settings-enabled').addEventListener('change', vsToggleEnabled);
    $('vs-settings-save').addEventListener('click', vsSaveSettings);
    $('vs-settings-voice-list').addEventListener('click', vsListVoices);
    $('vs-settings-voice-preview').addEventListener('click', vsPreviewVoice);
  }
});

// ====== Init ======
checkAuth();


// ═══════════════════════════════════════════════
// Series Story tab — UI logic
// ═══════════════════════════════════════════════

async function loadStoriesUI() {
  const root = document.querySelector('[data-panel="series-story"]');
  if (!root) return;
  const list = root.querySelector('#series-story-list');
  const detail = root.querySelector('#series-story-detail');
  const loading = root.querySelector('#series-story-loading');
  loading.classList.remove('hidden');
  detail.classList.add('hidden');
  list.innerHTML = '';

  try {
    const r = await api('/stories');
    if (!r.ok) throw new Error(r.error || 'fetch fail');
    const series = r.series || [];

    if (series.length === 0) {
      list.innerHTML = '<div class="bg-amber-50 border border-amber-200 p-4 rounded text-sm">Chưa có series nào. Click <b>Tạo series tháng kế</b> để build manual, hoặc chờ cron 28 hằng tháng tự kích hoạt.</div>';
      loading.classList.add('hidden');
      return;
    }

    list.innerHTML = series.map(function(s) {
      var statusBadge = (s.status === 'completed') ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-700';
      return '<div class="bg-white rounded-lg border border-slate-200 p-4 mb-2 cursor-pointer hover:border-purple-400 transition" onclick="loadSeriesEpisodes(' + s.id + ')">' +
        '<div class="flex items-start justify-between gap-3">' +
          '<div class="flex-1">' +
            '<div class="font-bold text-lg">' + storyEsc(s.title) + ' <span class="text-xs text-slate-500 font-normal">(' + s.month_slug + ')</span></div>' +
            (s.subtitle ? '<div class="text-sm text-slate-600 mt-0.5">' + storyEsc(s.subtitle) + '</div>' : '') +
            '<div class="text-xs text-slate-500 mt-1">' +
              '<b>' + s.episodes_count + ' tập</b> · ' +
              '<span class="text-emerald-600">' + s.published_count + ' đã đăng</span> · ' +
              storyVnDate(s.first_sched) + ' → ' + storyVnDate(s.last_sched) +
            '</div>' +
          '</div>' +
          '<div class="text-xs px-2 py-1 rounded ' + statusBadge + '">' + s.status + '</div>' +
        '</div>' +
      '</div>';
    }).join('');

    loading.classList.add('hidden');
    if (series.length > 0) loadSeriesEpisodes(series[0].id);
  } catch (e) {
    list.innerHTML = '<div class="text-red-500 text-sm">Lỗi: ' + e.message + '</div>';
    loading.classList.add('hidden');
  }
}

async function loadSeriesEpisodes(seriesId) {
  const detail = document.querySelector('#series-story-detail');
  detail.classList.remove('hidden');
  detail.innerHTML = '<div class="text-slate-500 text-sm py-4">Đang tải tập...</div>';

  try {
    const r = await api('/stories/' + seriesId + '/episodes');
    if (!r.ok) throw new Error(r.error || 'fetch fail');
    const eps = r.episodes || [];
    const series = r.series;

    detail.innerHTML =
      '<h3 class="text-xl font-bold mt-6 mb-3 flex items-center gap-2">' +
        '<i data-lucide="library" class="text-purple-500"></i>' +
        storyEsc(series.title) + ' — 8 tập' +
      '</h3>' +
      '<div class="grid grid-cols-1 md:grid-cols-2 gap-4">' +
        eps.map(function(ep) { return storyRenderEpCard(seriesId, ep); }).join('') +
      '</div>';
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
  } catch (e) {
    detail.innerHTML = '<div class="text-red-500 text-sm">Lỗi: ' + e.message + '</div>';
  }
}

function storyRenderEpCard(seriesId, ep) {
  const statusColor = ({
    published: 'bg-emerald-100 text-emerald-700',
    approved: 'bg-blue-100 text-blue-700',
    publishing: 'bg-amber-100 text-amber-700',
    failed: 'bg-red-100 text-red-700',
    draft: 'bg-slate-100 text-slate-700',
  })[ep.status] || 'bg-slate-100 text-slate-700';

  const fbIds = JSON.parse(ep.fb_post_ids || '[]');
  const fbLinks = fbIds.map(function(e) {
    const parts = e.split(':');
    return '<a href="https://www.facebook.com/' + parts[1] + '" target="_blank" class="text-blue-600 underline">FB page ' + parts[0] + '</a>';
  }).join(' · ');

  const captionPreview = (ep.caption || '').slice(0, 320);
  const isCut = (ep.caption || '').length > 320;

  return '<div class="bg-white rounded-lg border border-slate-200 overflow-hidden flex flex-col">' +
    (ep.image_url
      ? '<img src="' + storyEsc(ep.image_url) + '" alt="ep' + ep.episode_no + '" class="w-full h-48 object-cover bg-slate-100" loading="lazy">'
      : '<div class="bg-slate-100 h-48 flex items-center justify-center text-slate-400 text-sm">Chưa có ảnh</div>'
    ) +
    '<div class="p-3 flex-1 flex flex-col">' +
      '<div class="flex items-center justify-between mb-1 gap-2">' +
        '<div class="font-semibold text-sm truncate">Tập ' + ep.episode_no + ': ' + storyEsc(ep.title || '') + '</div>' +
        '<span class="text-[10px] px-2 py-0.5 rounded shrink-0 ' + statusColor + '">' + ep.status + '</span>' +
      '</div>' +
      '<div class="text-xs text-slate-500 mb-2">' +
        '📅 ' + storyVnDate(ep.scheduled_at) + ' · ' + (ep.caption ? ep.caption.length : 0) + ' chars' +
        (ep.published_at ? ' · 📤 ' + storyVnDate(ep.published_at) : '') +
      '</div>' +
      '<div class="text-sm text-slate-700 max-h-32 overflow-y-auto whitespace-pre-wrap mb-2 bg-slate-50 p-2 rounded text-xs">' +
        storyEsc(captionPreview) + (isCut ? '...' : '') +
      '</div>' +
      (fbLinks ? '<div class="text-xs mb-2">' + fbLinks + (ep.blog_slug ? ' · <a href="https://sondervn.com/blog/' + ep.blog_slug + '" target="_blank" class="text-blue-600 underline">Blog Sondervn</a>' : '') + '</div>' : '') +
      '<div class="flex flex-wrap gap-1 mt-auto pt-2 border-t border-slate-100">' +
        '<button onclick="storyRegenImage(' + seriesId + ',' + ep.episode_no + ')" class="text-[11px] bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded">🎨 Regen ảnh</button>' +
        '<button onclick="storyRegenCaption(' + seriesId + ',' + ep.episode_no + ')" class="text-[11px] bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded">✏️ Regen caption</button>' +
        (ep.status === 'published'
          ? '<button onclick="storyUnpublish(' + seriesId + ',' + ep.episode_no + ')" class="text-[11px] bg-red-50 hover:bg-red-100 text-red-700 px-2 py-1 rounded ml-auto">🗑️ Xóa post FB</button>'
          : '<button onclick="storyPublishNow(' + seriesId + ',' + ep.episode_no + ')" class="text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white px-2 py-1 rounded ml-auto">📤 Đăng ngay</button>'
        ) +
      '</div>' +
    '</div>' +
  '</div>';
}

async function storyRegenImage(sid, n) {
  if (!confirm('Regen ảnh tập ' + n + '? (~10-30s)')) return;
  const r = await api('/stories/' + sid + '/episodes/' + n + '/regen-image', { method: 'POST' });
  alert(r.ok ? '✓ Đã regen ảnh' : 'Lỗi: ' + (r.error || 'unknown'));
  loadSeriesEpisodes(sid);
}

async function storyRegenCaption(sid, n) {
  const minC = prompt('Regen caption tập ' + n + '. Min chars (700-2500):', '1300');
  if (!minC) return;
  const maxC = prompt('Max chars:', '1700');
  if (!maxC) return;
  const extra = prompt('Hướng dẫn thêm cho AI (để trống nếu không cần):', '') || undefined;
  const r = await api('/stories/' + sid + '/episodes/' + n + '/regen-caption', {
    method: 'POST',
    body: JSON.stringify({
      minChars: parseInt(minC),
      maxChars: parseInt(maxC),
      extraInstruction: extra,
    }),
    headers: { 'Content-Type': 'application/json' },
  });
  alert(r.ok ? '✓ Đã regen caption (' + (r.episode && r.episode.length) + ' chars)' : 'Lỗi: ' + (r.error || 'unknown'));
  loadSeriesEpisodes(sid);
}

async function storyPublishNow(sid, n) {
  if (!confirm('Đăng tập ' + n + ' NGAY lên TẤT CẢ page + cross-post Sondervn blog?\\n(Override schedule, không thể undo trừ khi xóa post sau)')) return;
  const r = await api('/stories/' + sid + '/episodes/' + n + '/publish-now', { method: 'POST' });
  alert(r.ok ? '✓ Đã đăng lên ' + r.published_pages + ' page' : 'Lỗi: ' + (r.error || 'unknown'));
  loadSeriesEpisodes(sid);
}

async function storyUnpublish(sid, n) {
  if (!confirm('Xóa post tập ' + n + ' trên FB? (Reset status về approved, có thể đăng lại)')) return;
  const r = await api('/stories/' + sid + '/episodes/' + n + '/unpublish', { method: 'POST' });
  alert(r.ok ? '✓ Đã xóa ' + (r.deleted ? r.deleted.length : 0) + ' FB post' : 'Lỗi: ' + (r.error || 'unknown'));
  loadSeriesEpisodes(sid);
}

async function storyBuildNext() {
  const slug = prompt('Tháng cần build (YYYY-MM):', '2026-06');
  if (!slug) return;
  if (!/^\d{4}-\d{2}$/.test(slug)) { alert('Format sai. Phải YYYY-MM'); return; }
  if (!confirm('AI Claude sẽ:\\n1. Đề xuất concept mới (city + nhân vật)\\n2. Generate 8 tập caption\\n3. Generate 8 ảnh\\n4. Schedule T5/T7 trong tháng ' + slug + '\\n\\nMất ~3-5 phút. Continue?')) return;
  alert('Đang build... (xem console log để theo dõi). Dialog này tự đóng sau ~3 phút.');
  const r = await api('/stories/build-month/' + slug, { method: 'POST' });
  alert(r.ok ? '✓ Đã build series ' + slug + ' (id=' + r.series_id + ')' : 'Lỗi: ' + (r.error || 'unknown'));
  loadStoriesUI();
}

function storyVnDate(epochMs) {
  if (!epochMs) return '-';
  const d = new Date(Number(epochMs));
  const vn = new Date(d.getTime() + 7 * 3600000);
  return vn.toISOString().slice(0, 16).replace('T', ' ');
}

function storyEsc(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"]/g, function(m) {
    return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[m];
  });
}

// ═══════════════════════════════════════════════════════════════════
// Daily Tips (Rail B) — V2.1 admin UI
// ═══════════════════════════════════════════════════════════════════

let _vsTipsCurrentId = null;

async function vsTipsLoadAll() {
  await Promise.all([vsTipsLoadStats(), vsTipsLoadList()]);
  document.getElementById('vs-tips-detail-wrap')?.classList.add('hidden');
  document.getElementById('vs-tips-list')?.classList.remove('hidden');
}

async function vsTipsLoadStats() {
  try {
    const r = await vsApi('/tips/projects?limit=200');
    if (!r?.success) return;
    const all = r.data || [];
    const byStatus = {};
    let totalCost = 0;
    for (const p of all) {
      byStatus[p.status] = (byStatus[p.status] || 0) + 1;
      totalCost += p.cost_cents || 0;
    }
    const cards = [
      { label: 'Total projects', value: all.length, color: 'slate' },
      { label: 'Đang review', value: (byStatus.script_review || 0) + (byStatus.qc_review || 0), color: 'amber' },
      { label: 'Published', value: byStatus.published || 0, color: 'emerald' },
      { label: 'Total cost', value: '$' + (totalCost / 100).toFixed(2), color: 'indigo' },
    ];
    document.getElementById('vs-tips-stats').innerHTML = cards.map(c => `
      <div class="bg-white rounded-lg border p-3">
        <div class="text-xs text-slate-500">${c.label}</div>
        <div class="text-2xl font-bold text-${c.color}-600 mt-1">${c.value}</div>
      </div>
    `).join('');
  } catch {}
}

async function vsTipsLoadList() {
  try {
    const status = document.getElementById('vs-tips-filter-status')?.value || '';
    const cat = document.getElementById('vs-tips-filter-category')?.value || '';
    const path = '/tips/projects?limit=50' + (status ? `&status=${status}` : '');
    const r = await vsApi(path);
    if (!r?.success) return;

    let projects = r.data || [];
    if (cat) projects = projects.filter(p => p.category === cat);

    document.getElementById('vs-tips-list').innerHTML = projects.length === 0
      ? '<div class="bg-white rounded-lg border p-6 text-center text-slate-400">Chưa có project. Bấm "+ Manual create" hoặc đợi cron T2/T4/T6 19:00.</div>'
      : projects.map(p => `
        <div class="bg-white rounded-lg border p-3 hover:bg-slate-50 cursor-pointer" onclick="vsTipsOpenDetail(${p.id})">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-bold">${vsEsc(p.status)}</span>
            <span class="text-[10px] bg-${p.category === 'booking_tips' ? 'sky' : p.category === 'sonder_areas' ? 'emerald' : 'amber'}-100 text-slate-700 px-1.5 py-0.5 rounded">${vsEsc(p.category)}</span>
            <span class="text-xs text-slate-500">#${p.id} · ${p.duration_sec || 0}s · $${((p.cost_cents || 0) / 100).toFixed(2)}</span>
          </div>
          <div class="font-medium">${vsEsc(p.topic)}</div>
          <div class="text-xs text-slate-400 mt-1">${new Date(p.updated_at).toLocaleString('vi-VN')}</div>
        </div>
      `).join('');
  } catch (e) { console.error('[vs-tips] list:', e); }
}

async function vsTipsOpenDetail(id) {
  _vsTipsCurrentId = id;
  document.getElementById('vs-tips-list').classList.add('hidden');
  document.getElementById('vs-tips-detail-wrap').classList.remove('hidden');
  const content = document.getElementById('vs-tips-detail-content');
  content.innerHTML = '<div class="text-slate-400">⏳ Loading...</div>';

  try {
    const r = await vsApi('/tips/projects/' + id);
    if (!r?.success) { content.innerHTML = `<div class="text-rose-600">${vsEsc(r.error)}</div>`; return; }
    content.innerHTML = vsTipsRenderDetail(r.data);
  } catch (e) {
    content.innerHTML = `<div class="text-rose-600">${vsEsc(e.message)}</div>`;
  }
}

function vsTipsRenderDetail(p) {
  const tips = p.tips || [];
  const variants = p.hookVariants || {};
  const hashtags = p.hashtags || [];

  let html = `
    <div class="mb-4">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-bold">${vsEsc(p.status)}</span>
        <span class="text-xs text-slate-500">#${p.id} · ${p.duration_sec || 0}s · ${vsEsc(p.category)} · $${((p.cost_cents || 0) / 100).toFixed(2)}</span>
      </div>
      <h2 class="text-xl font-bold mt-1">${vsEsc(p.topic)}</h2>
    </div>
  `;

  // Action buttons based on status
  const actions = [];
  if (p.status === 'draft') actions.push(`<button onclick="vsTipsAction(${p.id}, 'generate-script')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">▶ Generate script</button>`);
  if (p.status === 'script_review') actions.push(`<button onclick="vsTipsAction(${p.id}, 'fetch-visuals')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">▶ Fetch visuals</button>`);
  if (p.status === 'visuals' || (p.status === 'voice' && !p.voice_segments_json)) actions.push(`<button onclick="vsTipsAction(${p.id}, 'synth-voice')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">▶ Synth voice</button>`);
  if (p.status === 'composing' || (p.status === 'voice' && p.voice_segments_json)) actions.push(`<button onclick="vsTipsAction(${p.id}, 'compose')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">▶ Compose video</button>`);
  if (p.status === 'qc_review') actions.push(`<button onclick="vsTipsAction(${p.id}, 'approve')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">✓ Approve</button>`);
  if (p.status === 'approved') actions.push(`<button onclick="vsTipsAction(${p.id}, 'publish')" class="px-3 py-1.5 bg-violet-500 hover:bg-violet-600 text-white rounded text-sm">📤 Publish</button>`);

  if (actions.length > 0) {
    html += `<div class="mb-4 flex gap-2 flex-wrap">${actions.join('')}</div>`;
  }

  // Video preview
  if (p.draft_video_url || p.final_video_url) {
    const url = p.final_video_url || p.draft_video_url;
    html += `<div class="mb-4">
      <video src="${vsEsc(url)}" controls class="rounded border max-w-sm" style="max-height: 600px"></video>
    </div>`;
  }

  // Hook variants A/B
  if (variants.A || variants.B) {
    html += `<div class="bg-white rounded-lg border p-4 mb-4">
      <h3 class="font-bold mb-2">🪝 Hook A/B variants</h3>
      <div class="text-sm space-y-2">
        <div><strong class="text-emerald-600">A:</strong> ${vsEsc(variants.A || '')}</div>
        <div><strong class="text-amber-600">B:</strong> ${vsEsc(variants.B || '')}</div>
      </div>
    </div>`;
  }

  // 5 tips list
  if (tips.length > 0) {
    html += '<h3 class="font-bold mb-2">5 tips</h3><div class="space-y-2">';
    for (const t of tips) {
      html += `
        <div class="bg-white rounded-lg border p-3">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-2xl font-bold text-orange-500 bg-orange-100 rounded-full w-10 h-10 flex items-center justify-center">${t.number}</span>
            <span class="font-bold">${vsEsc(t.title)}</span>
          </div>
          <div class="text-sm text-slate-700 mb-1">${vsEsc(t.text)}</div>
          <div class="text-xs text-slate-500"><strong>Pexels query:</strong> ${vsEsc(t.visual_query)}</div>
          ${t.visual_url ? `<details class="mt-2"><summary class="text-xs text-indigo-600 cursor-pointer">🎨 Xem clip</summary><video src="${vsEsc(t.visual_url)}" controls class="mt-2 max-w-xs rounded"></video></details>` : ''}
        </div>
      `;
    }
    html += '</div>';
  }

  // CTA + caption
  if (p.cta_text || p.caption_text) {
    html += `<div class="bg-white rounded-lg border p-4 mt-4">
      ${p.cta_text ? `<div class="mb-2"><strong>CTA:</strong> ${vsEsc(p.cta_text)}</div>` : ''}
      ${p.caption_text ? `<div class="text-sm text-slate-600">${vsEsc(p.caption_text)}</div>` : ''}
      ${hashtags.length > 0 ? `<div class="text-xs text-indigo-600 mt-2">${hashtags.map(h => vsEsc(h)).join(' ')}</div>` : ''}
    </div>`;
  }

  if (p.error_log) {
    html += `<div class="mt-4 bg-rose-50 border border-rose-300 rounded p-3 text-sm text-rose-700">⚠ ${vsEsc(p.error_log)}</div>`;
  }

  return html;
}

async function vsTipsAction(id, action) {
  if (!confirm(`Run "${action}" cho project #${id}?`)) return;
  try {
    const btn = event.target;
    btn.disabled = true;
    btn.textContent = '⏳ Running...';
    const r = await vsApi(`/tips/projects/${id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
    btn.disabled = false;
    if (r.ok || r.success) {
      alert('✅ Done. Status updated.');
    } else {
      alert('❌ ' + (r.error || 'failed'));
    }
    vsTipsOpenDetail(id);
    vsTipsLoadStats();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsTipsManualCreate() {
  const cat = prompt('Category (booking_tips / sonder_areas / seasonal_trends):', 'booking_tips');
  if (!cat) return;
  const topic = prompt('Topic (để trống để auto pick từ ideas):', '');
  try {
    const r = await vsApi('/tips/projects', {
      method: 'POST',
      body: JSON.stringify({ category: cat, topic: topic || undefined }),
    });
    if (r.success) {
      alert(`✅ Project #${r.id} created. Topic: ${r.topic}`);
      vsTipsOpenDetail(r.id);
    } else {
      alert('❌ ' + (r.error || 'failed'));
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsTipsAutoRun() {
  if (!confirm('Run cron auto NGAY (gen 1 video Tips full pipeline ~3 phút, có cost)?')) return;
  try {
    const btn = document.getElementById('vs-tips-auto-run');
    btn.disabled = true;
    btn.textContent = '⏳ Running...';
    const r = await vsApi('/tips/auto-run', { method: 'POST', body: JSON.stringify({ skipPublish: true }) });
    btn.disabled = false;
    btn.textContent = '▶ Run now (cron simulation)';
    if (r.ok) {
      alert(`✅ Auto run done!\nProject #${r.project_id}\nCategory: ${r.category}\nTopic: ${r.topic}\nDuration: ${r.duration_sec?.toFixed(1)}s\nSteps: ${r.steps_completed?.join(', ')}`);
    } else {
      alert(`❌ ${r.error}`);
    }
    vsTipsLoadAll();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsTipsReplenish() {
  try {
    const btn = document.getElementById('vs-tips-replenish');
    btn.disabled = true; btn.textContent = '⏳ Generating...';
    const r = await vsApi('/tips/ideas/replenish', { method: 'POST' });
    btn.disabled = false; btn.textContent = '🔄 Replenish ideas';
    if (r.success) {
      alert(`✅ Generated: ${r.generated} new ideas across categories: ${r.categories?.join(', ')}`);
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsTipsIdeasGen() {
  const cat = document.getElementById('vs-tips-ideas-cat').value;
  try {
    const btn = document.getElementById('vs-tips-ideas-gen');
    btn.disabled = true; btn.textContent = '⏳';
    const r = await vsApi('/tips/ideas/generate', { method: 'POST', body: JSON.stringify({ category: cat, count: 8 }) });
    btn.disabled = false; btn.textContent = 'Generate 8 ideas';
    if (r.success) {
      alert(`✅ Generated ${r.generated} ideas for ${cat} (saved=${r.saved})`);
      vsTipsIdeasLoad();
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsTipsIdeasLoad() {
  const cat = document.getElementById('vs-tips-ideas-cat').value;
  try {
    const r = await vsApi('/tips/ideas?category=' + cat);
    if (!r.success) return;
    const list = document.getElementById('vs-tips-ideas-list');
    list.innerHTML = (r.data || []).map(idea => `
      <div class="bg-white rounded border p-2 text-sm flex items-center gap-2">
        <span class="text-[10px] bg-${idea.used_video_id ? 'slate' : 'emerald'}-100 text-${idea.used_video_id ? 'slate' : 'emerald'}-700 px-1.5 py-0.5 rounded">${idea.used_video_id ? 'used' : 'unused'}</span>
        <span class="text-xs text-slate-500">${idea.hook_pattern || 'n/a'}</span>
        <span class="text-xs text-slate-500">score=${(idea.relevance_score * 0.6 + idea.trending_score * 0.4).toFixed(2)}</span>
        <span class="flex-1">${vsEsc(idea.topic)}</span>
      </div>
    `).join('') || '<div class="text-slate-400">Chưa có idea. Bấm "Generate 8 ideas".</div>';
  } catch {}
}

// ═══════════════════════════════════════════════════════════════════
// Weekend Special (Rail C) — V2.2 admin UI
// ═══════════════════════════════════════════════════════════════════

let _vsWeekendCurrentId = null;

async function vsWeekendLoadAll() {
  await Promise.all([vsWeekendLoadStats(), vsWeekendLoadList()]);
  document.getElementById('vs-weekend-detail-wrap')?.classList.add('hidden');
  document.getElementById('vs-weekend-list')?.classList.remove('hidden');
}

async function vsWeekendLoadStats() {
  try {
    const r = await vsApi('/weekend/projects?limit=200');
    if (!r?.success) return;
    const all = r.data || [];
    const byStatus = {};
    let totalCost = 0;
    for (const p of all) {
      byStatus[p.status] = (byStatus[p.status] || 0) + 1;
      totalCost += p.cost_cents || 0;
    }
    const cards = [
      { label: 'Total projects', value: all.length, color: 'slate' },
      { label: 'Đang review', value: (byStatus.script_review || 0) + (byStatus.qc_review || 0), color: 'amber' },
      { label: 'Published', value: byStatus.published || 0, color: 'emerald' },
      { label: 'Total cost', value: '$' + (totalCost / 100).toFixed(2), color: 'indigo' },
    ];
    document.getElementById('vs-weekend-stats').innerHTML = cards.map(c => `
      <div class="bg-white rounded-lg border p-3">
        <div class="text-xs text-slate-500">${c.label}</div>
        <div class="text-2xl font-bold text-${c.color}-600 mt-1">${c.value}</div>
      </div>
    `).join('');
  } catch {}
}

async function vsWeekendLoadList() {
  try {
    const status = document.getElementById('vs-weekend-filter-status')?.value || '';
    const theme = document.getElementById('vs-weekend-filter-theme')?.value || '';
    const params = [];
    if (status) params.push(`status=${status}`);
    if (theme) params.push(`theme=${theme}`);
    const path = '/weekend/projects?limit=50' + (params.length ? '&' + params.join('&') : '');
    const r = await vsApi(path);
    if (!r?.success) return;

    const themeColor = {
      day_in_area: 'sky',
      inside_sonder: 'violet',
      guest_story: 'amber',
      why_sonder: 'emerald',
    };

    document.getElementById('vs-weekend-list').innerHTML = (r.data || []).length === 0
      ? '<div class="bg-white rounded-lg border p-6 text-center text-slate-400">Chưa có project. Bấm "+ Manual create" hoặc đợi cron CN 19:00.</div>'
      : r.data.map(p => `
        <div class="bg-white rounded-lg border p-3 hover:bg-slate-50 cursor-pointer" onclick="vsWeekendOpenDetail(${p.id})">
          <div class="flex items-center gap-2 mb-1">
            <span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-bold">${vsEsc(p.status)}</span>
            <span class="text-[10px] bg-${themeColor[p.theme_type] || 'slate'}-100 text-${themeColor[p.theme_type] || 'slate'}-700 px-1.5 py-0.5 rounded">${vsEsc(p.theme_type)}</span>
            <span class="text-xs text-slate-500">#${p.id} · ${p.duration_sec || 0}s · $${((p.cost_cents || 0) / 100).toFixed(2)}</span>
          </div>
          <div class="font-medium">${vsEsc(p.theme_subject || p.topic)}</div>
          <div class="text-xs text-slate-400 mt-1">${new Date(p.updated_at).toLocaleString('vi-VN')}</div>
        </div>
      `).join('');
  } catch (e) { console.error('[vs-weekend] list:', e); }
}

async function vsWeekendOpenDetail(id) {
  _vsWeekendCurrentId = id;
  document.getElementById('vs-weekend-list').classList.add('hidden');
  document.getElementById('vs-weekend-detail-wrap').classList.remove('hidden');
  const content = document.getElementById('vs-weekend-detail-content');
  content.innerHTML = '<div class="text-slate-400">⏳ Loading...</div>';

  try {
    const r = await vsApi('/weekend/projects/' + id);
    if (!r?.success) { content.innerHTML = `<div class="text-rose-600">${vsEsc(r.error)}</div>`; return; }
    content.innerHTML = vsWeekendRenderDetail(r.data);
  } catch (e) {
    content.innerHTML = `<div class="text-rose-600">${vsEsc(e.message)}</div>`;
  }
}

function vsWeekendRenderDetail(p) {
  const script = p.script || {};
  const scenes = script.scenes || [];
  const visuals = p.visuals || [];
  const hashtags = p.hashtags || [];

  let html = `
    <div class="mb-4">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-bold">${vsEsc(p.status)}</span>
        <span class="text-xs text-slate-500">#${p.id} · ${p.duration_sec || 0}s · ${vsEsc(p.theme_type)} · $${((p.cost_cents || 0) / 100).toFixed(2)}</span>
      </div>
      <h2 class="text-xl font-bold mt-1">${vsEsc(p.theme_subject || p.topic)}</h2>
      <div class="text-sm text-slate-600">${vsEsc(p.topic)}</div>
    </div>
  `;

  // Action buttons
  const actions = [];
  if (p.status === 'draft') actions.push(`<button onclick="vsWeekendAction(${p.id}, 'generate-script')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">▶ Generate script</button>`);
  if (p.status === 'script_review') actions.push(`<button onclick="vsWeekendAction(${p.id}, 'fetch-visuals')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">▶ Fetch visuals</button>`);
  if (p.status === 'visuals' || (p.status === 'voice' && !p.voice_segments_json)) actions.push(`<button onclick="vsWeekendAction(${p.id}, 'synth-voice')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">▶ Synth voice</button>`);
  if (p.status === 'composing' || p.status === 'voice') actions.push(`<button onclick="vsWeekendAction(${p.id}, 'compose')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">▶ Compose</button>`);
  if (p.status === 'qc_review') actions.push(`<button onclick="vsWeekendAction(${p.id}, 'approve')" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">✓ Approve</button>`);
  if (p.status === 'approved') actions.push(`<button onclick="vsWeekendAction(${p.id}, 'publish')" class="px-3 py-1.5 bg-violet-500 hover:bg-violet-600 text-white rounded text-sm">📤 Publish</button>`);

  if (actions.length > 0) html += `<div class="mb-4 flex gap-2 flex-wrap">${actions.join('')}</div>`;

  if (p.draft_video_url || p.final_video_url) {
    const url = p.final_video_url || p.draft_video_url;
    html += `<div class="mb-4"><video src="${vsEsc(url)}" controls class="rounded border max-w-sm" style="max-height: 600px"></video></div>`;
  }

  if (p.thumbnail_url) {
    html += `<div class="mb-4"><strong>Thumbnail:</strong> <img src="${vsEsc(p.thumbnail_url)}" class="max-w-xs rounded border mt-2"></div>`;
  }

  if (p.hook_text) {
    html += `<div class="bg-white rounded-lg border p-4 mb-4">
      <h3 class="font-bold mb-2">🪝 Hook</h3>
      <div class="text-sm">${vsEsc(p.hook_text)}</div>
    </div>`;
  }

  // Scenes
  if (scenes.length > 0) {
    html += '<h3 class="font-bold mb-2">📋 Scenes</h3><div class="space-y-2">';
    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];
      const v = visuals[i];
      html += `
        <div class="bg-white rounded-lg border p-3">
          <div class="flex items-center gap-2 mb-1 flex-wrap">
            <span class="text-[10px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-bold">scene ${s.scene_idx} · ${s.beat}</span>
            ${s.overlay_text ? `<span class="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">${vsEsc(s.overlay_text)}</span>` : ''}
            <span class="text-xs text-slate-500">${s.duration_sec}s · ${s.mood} · ${s.camera}</span>
            ${v ? `<span class="text-[10px] bg-${v.type === 'ai' ? 'violet' : 'emerald'}-100 text-${v.type === 'ai' ? 'violet' : 'emerald'}-700 px-1.5 py-0.5 rounded">${v.type}</span>` : ''}
          </div>
          <div class="text-sm text-slate-700 mb-1">${vsEsc(s.text)}</div>
          <details class="text-xs">
            <summary class="cursor-pointer text-indigo-600">Xem visual prompts</summary>
            <div class="mt-1 text-slate-500"><strong>AI prompt:</strong> ${vsEsc(s.visual_prompt)}</div>
            <div class="text-slate-500"><strong>Pexels query:</strong> ${vsEsc(s.visual_query)}</div>
            ${v?.relative_url ? (v.type === 'ai' ? `<img src="${vsEsc(v.relative_url)}" class="mt-2 max-w-xs rounded">` : `<video src="${vsEsc(v.relative_url)}" controls class="mt-2 max-w-xs rounded"></video>`) : ''}
          </details>
        </div>
      `;
    }
    html += '</div>';
  }

  // CTA + caption
  if (p.cta_text || p.caption_text) {
    html += `<div class="bg-white rounded-lg border p-4 mt-4">
      ${p.cta_text ? `<div class="mb-2"><strong>CTA:</strong> ${vsEsc(p.cta_text)}</div>` : ''}
      ${p.caption_text ? `<div class="text-sm text-slate-600">${vsEsc(p.caption_text)}</div>` : ''}
      ${hashtags.length > 0 ? `<div class="text-xs text-indigo-600 mt-2">${hashtags.map(h => vsEsc(h)).join(' ')}</div>` : ''}
    </div>`;
  }

  if (p.error_log) {
    html += `<div class="mt-4 bg-rose-50 border border-rose-300 rounded p-3 text-sm text-rose-700">⚠ ${vsEsc(p.error_log)}</div>`;
  }

  return html;
}

async function vsWeekendAction(id, action) {
  if (!confirm(`Run "${action}" cho project #${id}?`)) return;
  try {
    const btn = event.target;
    btn.disabled = true;
    btn.textContent = '⏳ Running...';
    const r = await vsApi(`/weekend/projects/${id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
    btn.disabled = false;
    if (r.ok || r.success) alert('✅ Done.');
    else alert('❌ ' + (r.error || 'failed'));
    vsWeekendOpenDetail(id);
    vsWeekendLoadStats();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsWeekendManualCreate() {
  const theme = prompt('Theme (day_in_area / inside_sonder / guest_story / why_sonder):', 'day_in_area');
  if (!theme) return;
  const subject = prompt('Subject (để trống để auto pick):', '');
  try {
    const r = await vsApi('/weekend/projects', {
      method: 'POST',
      body: JSON.stringify({ theme_type: theme, theme_subject: subject || undefined }),
    });
    if (r.success) {
      alert(`✅ Project #${r.id} created\nTheme: ${r.theme_type}\nSubject: ${r.theme_subject}`);
      vsWeekendOpenDetail(r.id);
    } else {
      alert('❌ ' + (r.error || 'failed'));
    }
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsWeekendAutoRun() {
  if (!confirm('Run cron auto NGAY (gen 1 video Weekend full pipeline ~4 phút, có cost)?')) return;
  try {
    const btn = document.getElementById('vs-weekend-auto-run');
    btn.disabled = true;
    btn.textContent = '⏳ Running...';
    const r = await vsApi('/weekend/auto-run', { method: 'POST', body: JSON.stringify({ skipPublish: true }) });
    btn.disabled = false;
    btn.textContent = '▶ Run now';
    if (r.ok) {
      alert(`✅ Auto run done!\nProject #${r.project_id}\nTheme: ${r.theme_type}\nSubject: ${r.theme_subject}\nDuration: ${r.duration_sec?.toFixed(1)}s\nSteps: ${r.steps_completed?.join(', ')}`);
    } else if (r.skipped) {
      alert(`Skipped: ${r.skipped}`);
    } else {
      alert(`❌ ${r.error}`);
    }
    vsWeekendLoadAll();
  } catch (e) { alert('Lỗi: ' + e.message); }
}

async function vsWeekendShowThemes() {
  try {
    const r = await vsApi('/weekend/themes');
    if (!r?.success) return;
    const themes = r.themes || {};
    const todayTheme = r.today_theme;
    const sundayInfo = r.sunday_info;

    const content = document.getElementById('vs-weekend-themes-content');
    let html = `<div class="bg-amber-50 border border-amber-300 rounded p-3 mb-3 text-sm">
      <strong>Hôm nay:</strong> ${sundayInfo.isSunday ? `Sunday #${sundayInfo.sundayNum} → theme=${todayTheme?.theme}` : 'Not Sunday — next Sunday will rotate'}
    </div>`;

    for (const [key, meta] of Object.entries(themes)) {
      html += `<div class="bg-white border rounded p-3 mb-2">
        <div class="font-bold">${vsEsc(meta.label)} <span class="text-xs text-slate-500">[${vsEsc(key)}]</span></div>
        <div class="text-xs text-slate-600 mt-1">${vsEsc(meta.description)}</div>
        <div class="text-xs text-slate-500 mt-1">📊 ${meta.scenes_target} scenes · ${meta.duration_target_sec}s · voice=${vsEsc(meta.voice_style)} · bgm=${vsEsc(meta.bgm_mood)}</div>
        <details class="mt-2 text-xs">
          <summary class="cursor-pointer text-indigo-600">${meta.subjects.length} subjects pool</summary>
          <ul class="mt-1 ml-4 list-disc">${meta.subjects.map(s => `<li>${vsEsc(s)}</li>`).join('')}</ul>
        </details>
      </div>`;
    }
    content.innerHTML = html;
  } catch {}
}

// Wire events for Tips + Weekend tabs
document.addEventListener('DOMContentLoaded', () => {
  // Tips
  const e = (id, evt, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(evt, fn); };
  e('vs-tips-refresh', 'click', vsTipsLoadAll);
  e('vs-tips-filter-status', 'change', vsTipsLoadList);
  e('vs-tips-filter-category', 'change', vsTipsLoadList);
  e('vs-tips-back', 'click', () => {
    document.getElementById('vs-tips-detail-wrap').classList.add('hidden');
    document.getElementById('vs-tips-list').classList.remove('hidden');
  });
  e('vs-tips-manual', 'click', vsTipsManualCreate);
  e('vs-tips-auto-run', 'click', vsTipsAutoRun);
  e('vs-tips-replenish', 'click', vsTipsReplenish);
  e('vs-tips-ideas-gen', 'click', vsTipsIdeasGen);
  e('vs-tips-ideas-load', 'click', vsTipsIdeasLoad);

  // Weekend
  e('vs-weekend-refresh', 'click', vsWeekendLoadAll);
  e('vs-weekend-filter-status', 'change', vsWeekendLoadList);
  e('vs-weekend-filter-theme', 'change', vsWeekendLoadList);
  e('vs-weekend-back', 'click', () => {
    document.getElementById('vs-weekend-detail-wrap').classList.add('hidden');
    document.getElementById('vs-weekend-list').classList.remove('hidden');
  });
  e('vs-weekend-manual', 'click', vsWeekendManualCreate);
  e('vs-weekend-auto-run', 'click', vsWeekendAutoRun);
  e('vs-weekend-themes', 'click', vsWeekendShowThemes);

  // ═══ V3 Sonder Stories (Anthology) ═══
  e('vs-anth-refresh', 'click', vsAnthLoadAll);
  e('vs-anth-today-pick', 'click', vsAnthShowTodayPick);
  e('vs-anth-generate-now', 'click', vsAnthGenerateNow);
  e('vs-anth-back', 'click', () => {
    document.getElementById('vs-anth-detail-wrap').classList.add('hidden');
    document.getElementById('vs-anth-episodes-list').classList.remove('hidden');
  });
  e('vs-anth-filter-status', 'change', vsAnthLoadEpisodes);
  e('vs-anth-facts-char', 'change', vsAnthLoadFacts);
  e('vs-anth-cron-toggle', 'change', vsAnthToggleCron);
  e('vs-anth-save-publish-settings', 'click', vsAnthSavePublishSettings);
  // Subtab switcher
  document.querySelectorAll('.vs-anth-subtab').forEach((b) => {
    b.addEventListener('click', () => vsAnthSwitchSubtab(b.dataset.subtab));
  });

  // ═══ V4 Cinema ═══
  e('vs-cin-refresh', 'click', vsCinLoadAll);
  e('vs-cin-health', 'click', vsCinShowHealth);
  e('vs-cin-budget', 'click', vsCinShowBudget);
  e('vs-cin-estimate', 'click', vsCinShowEstimate);
  e('vs-cin-generate', 'click', vsCinGeneratePOC);
  e('vs-cin-cron-toggle', 'change', vsCinToggleCron);
  e('vs-cin-save-settings', 'click', vsCinSaveSettings);
  e('vs-cin-filter-status', 'change', vsCinLoadEpisodes);
  e('vs-cin-back', 'click', () => {
    document.getElementById('vs-cin-detail-wrap').classList.add('hidden');
    document.getElementById('vs-cin-episodes-list').classList.remove('hidden');
  });
  document.querySelectorAll('.vs-cin-subtab').forEach((b) => {
    b.addEventListener('click', () => vsCinSwitchSubtab(b.dataset.subtab));
  });
});

// ═══════════════════════════════════════════════════════════
// V3 Sonder Stories Anthology — admin UI handlers
// ═══════════════════════════════════════════════════════════

async function vsAnthLoadAll() {
  await Promise.all([
    vsAnthLoadStatus(),
    vsAnthLoadStats(),
    vsAnthLoadEpisodes(),
  ]);
}

async function vsAnthLoadStatus() {
  try {
    const r = await fetch('/api/anthology/status', { credentials: 'include' });
    const d = await r.json();
    const banner = document.getElementById('vs-anth-status-banner');
    const cronToggle = document.getElementById('vs-anth-cron-toggle');
    const pubFb = document.getElementById('vs-anth-pub-fb');
    const pubYt = document.getElementById('vs-anth-pub-yt');
    const ytStatus = document.getElementById('vs-anth-yt-status');
    const ytPrivacy = document.getElementById('vs-anth-yt-privacy');
    const fbPageSel = document.getElementById('vs-anth-fb-page');
    if (d.success) {
      const pick = d.today_pick;
      const fbBadge = d.publish_fb_enabled ? '<span class="ml-2 text-blue-600">FB✓</span>' : '<span class="ml-2 text-slate-400">FB✗</span>';
      const ytBadge = (d.publish_yt_enabled && d.yt_connected) ? '<span class="ml-1 text-red-600">YT✓</span>' : '<span class="ml-1 text-slate-400">YT✗</span>';
      banner.innerHTML = `
        <div class="flex items-center justify-between">
          <div>
            <span class="font-semibold">📅 Today's pick:</span>
            <span class="ml-2">${pick.primary}${pick.is_crossover ? ` + ${(pick.secondary || []).join(', ')}` : ''}</span>
            <span class="text-slate-500 ml-2">(${pick.reason})</span>
          </div>
          <div class="text-xs text-slate-600">Cron: ${d.cron_enabled ? '<span class="text-emerald-600 font-semibold">ENABLED</span>' : '<span class="text-rose-600">DISABLED</span>'} • ${d.cron_schedule}${fbBadge}${ytBadge}</div>
        </div>`;
      if (cronToggle) cronToggle.checked = d.cron_enabled;
      if (pubFb) pubFb.checked = d.publish_fb_enabled;
      if (pubYt) pubYt.checked = d.publish_yt_enabled;
      if (ytPrivacy) ytPrivacy.value = d.yt_privacy || 'public';
      if (ytStatus) {
        ytStatus.innerHTML = d.yt_connected
          ? '<span class="text-emerald-600 font-semibold">YT OAuth connected</span>'
          : '<span class="text-rose-600">YT OAuth chưa setup — qua admin → YouTube tab connect trước</span>';
      }
      if (fbPageSel && d.fb_pages) {
        fbPageSel.innerHTML = '<option value="">(First page — auto)</option>'
          + d.fb_pages.map((p) => `<option value="${p.fb_page_id}" ${d.fb_page_id_selected === p.fb_page_id ? 'selected' : ''}>${p.name} (${p.fb_page_id})</option>`).join('');
      }
    } else {
      banner.innerHTML = `<span class="text-rose-600">Error: ${d.error}</span>`;
    }
  } catch (err) {
    console.error('[anth] loadStatus err:', err);
  }
}

async function vsAnthSavePublishSettings() {
  try {
    const body = {
      publish_fb_enabled: document.getElementById('vs-anth-pub-fb').checked,
      publish_yt_enabled: document.getElementById('vs-anth-pub-yt').checked,
      fb_page_id: document.getElementById('vs-anth-fb-page').value || '',
      yt_privacy: document.getElementById('vs-anth-yt-privacy').value || 'public',
    };
    const r = await fetch('/api/anthology/publish-settings', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const d = await r.json();
    if (d.success) {
      alert('Saved publish settings');
      vsAnthLoadStatus();
    } else {
      alert('Error: ' + d.error);
    }
  } catch (e) {
    alert('Error: ' + e.message);
  }
}

async function vsAnthPublishNow(id) {
  if (!confirm(`Publish ngay ep#${id} lên FB Reels + YouTube Shorts?`)) return;
  try {
    const r = await fetch(`/api/anthology/episodes/${id}/publish-now`, {
      method: 'POST',
      credentials: 'include',
    });
    const d = await r.json();
    let msg = `Result for ep#${id}:\n`;
    msg += `\n📘 FB: ${d.fb?.skipped ? 'skipped (disabled)' : (d.fb?.ok ? '✅ post_id=' + d.fb.post_id : '❌ ' + d.fb?.error)}`;
    msg += `\n📺 YT: ${d.yt?.skipped ? 'skipped (disabled)' : (d.yt?.ok ? '✅ ' + d.yt.url : '❌ ' + d.yt?.error)}`;
    alert(msg);
    vsAnthOpenDetail(id);
    vsAnthLoadEpisodes();
  } catch (e) {
    alert('Error: ' + e.message);
  }
}

async function vsAnthLoadStats() {
  try {
    const r = await fetch('/api/anthology/stats', { credentials: 'include' });
    const d = await r.json();
    if (!d.success) return;
    const grid = document.getElementById('vs-anth-stats');
    const byStatus = d.by_status || {};
    grid.innerHTML = `
      <div class="bg-rose-50 border border-rose-200 rounded p-3">
        <div class="text-xs text-rose-700 font-semibold uppercase">Total episodes</div>
        <div class="text-3xl font-bold text-rose-900">${d.total_episodes || 0}</div>
      </div>
      <div class="bg-amber-50 border border-amber-200 rounded p-3">
        <div class="text-xs text-amber-700 font-semibold uppercase">QC Review</div>
        <div class="text-3xl font-bold text-amber-900">${byStatus.qc_review || 0}</div>
      </div>
      <div class="bg-emerald-50 border border-emerald-200 rounded p-3">
        <div class="text-xs text-emerald-700 font-semibold uppercase">Published</div>
        <div class="text-3xl font-bold text-emerald-900">${byStatus.published || 0}</div>
      </div>
      <div class="bg-slate-50 border border-slate-200 rounded p-3">
        <div class="text-xs text-slate-700 font-semibold uppercase">Active arcs</div>
        <div class="text-3xl font-bold text-slate-900">${(d.active_arcs || []).length}</div>
      </div>`;
  } catch (err) {
    console.error('[anth] loadStats err:', err);
  }
}

async function vsAnthLoadEpisodes() {
  try {
    const status = document.getElementById('vs-anth-filter-status').value;
    const url = status ? `/api/anthology/episodes?status=${status}&limit=50` : '/api/anthology/episodes?limit=50';
    const r = await fetch(url, { credentials: 'include' });
    const d = await r.json();
    const list = document.getElementById('vs-anth-episodes-list');
    if (!d.success || !d.episodes || d.episodes.length === 0) {
      list.innerHTML = '<div class="text-slate-500 text-sm py-4">Chưa có tập nào. Click "▶ Generate now" để tạo tập đầu tiên.</div>';
      return;
    }
    list.innerHTML = d.episodes.map((ep) => {
      const chars = ep.character_ids ? JSON.parse(ep.character_ids).join(', ') : '?';
      const statusColor = {
        published: 'bg-emerald-100 text-emerald-800',
        approved: 'bg-blue-100 text-blue-800',
        qc_review: 'bg-amber-100 text-amber-800',
        composing_video: 'bg-indigo-100 text-indigo-800',
        synthesizing_voice: 'bg-purple-100 text-purple-800',
        fetching_visuals: 'bg-pink-100 text-pink-800',
        generating_script: 'bg-cyan-100 text-cyan-800',
        failed: 'bg-rose-100 text-rose-800',
        draft: 'bg-slate-100 text-slate-700',
      }[ep.status] || 'bg-slate-100 text-slate-700';
      const dur = ep.video_duration_sec ? `${ep.video_duration_sec}s` : '—';
      return `
        <div class="bg-white border rounded p-3 hover:bg-slate-50 cursor-pointer" onclick="vsAnthOpenDetail(${ep.id})">
          <div class="flex items-center justify-between">
            <div class="flex-1">
              <div class="flex items-center gap-2">
                <span class="font-semibold text-sm">Ep #${ep.episode_no}</span>
                <span class="text-xs px-2 py-0.5 rounded ${statusColor}">${ep.status}</span>
                <span class="text-xs text-slate-500">slot=${ep.slot || '?'} • ${chars}</span>
              </div>
              <div class="text-sm font-semibold mt-1">${ep.title || '(no title)'}</div>
              ${ep.hook_surface ? `<div class="text-xs text-slate-600 mt-0.5 italic">"${ep.hook_surface}"</div>` : ''}
            </div>
            <div class="text-xs text-slate-500 text-right">
              <div>${dur}</div>
              ${ep.error ? `<div class="text-rose-600 max-w-xs truncate" title="${ep.error}">⚠ ${ep.error.slice(0, 40)}</div>` : ''}
            </div>
          </div>
        </div>`;
    }).join('');
  } catch (err) {
    console.error('[anth] loadEpisodes err:', err);
  }
}

async function vsAnthOpenDetail(id) {
  try {
    const r = await fetch(`/api/anthology/episodes/${id}`, { credentials: 'include' });
    const d = await r.json();
    if (!d.success) { alert('Error: ' + d.error); return; }
    const ep = d.episode;
    const script = ep.script;

    document.getElementById('vs-anth-episodes-list').classList.add('hidden');
    document.getElementById('vs-anth-detail-wrap').classList.remove('hidden');

    const chars = (ep.characters || []).map((c) => `<span class="px-2 py-0.5 bg-slate-100 rounded text-xs">${c.name} (${c.role})</span>`).join(' ');
    const values = (ep.brand_values || []).map((v) => `<span class="px-2 py-0.5 bg-rose-50 border border-rose-200 rounded text-xs">${v}</span>`).join(' ');
    const logos = (ep.logo_placements || []).map((l) => `<span class="px-2 py-0.5 bg-amber-50 border border-amber-200 rounded text-xs">${l}</span>`).join(' ');

    let layersHtml = '';
    if (script && script.layers) {
      layersHtml = script.layers.map((l) => `
        <div class="border-l-4 border-rose-300 pl-3 py-2">
          <div class="text-xs font-semibold uppercase text-rose-700">L${l.layer_no} • ${l.layer_name} • ${l.duration_target_sec}s</div>
          <div class="text-sm mt-1 italic">"${l.voiceover_text}"</div>
          <div class="text-xs text-slate-500 mt-1">📷 ${l.visual_prompt}</div>
        </div>`).join('');
    }

    let videoHtml = '';
    if (ep.final_video_url) {
      videoHtml = `<video controls class="w-full max-w-sm rounded border" src="${ep.final_video_url}"></video>`;
    } else {
      videoHtml = '<div class="text-slate-500 text-sm">Video chưa render xong</div>';
    }

    document.getElementById('vs-anth-detail-content').innerHTML = `
      <div class="bg-white rounded border p-5 max-w-5xl">
        <div class="flex items-start justify-between mb-3">
          <div>
            <h3 class="text-xl font-bold">Tập #${ep.episode_no} • ${ep.title}</h3>
            <div class="text-sm text-slate-600 mt-1">${ep.caption || ''}</div>
          </div>
          <div class="flex gap-2 flex-wrap">
            ${ep.status === 'qc_review' ? `<button onclick="vsAnthApprove(${ep.id})" class="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded text-sm">✓ Approve</button>` : ''}
            ${(ep.status === 'qc_review' || ep.status === 'approved') && ep.final_video_url ? `<button onclick="vsAnthPublishNow(${ep.id})" class="px-3 py-1.5 bg-rose-500 hover:bg-rose-600 text-white rounded text-sm font-semibold">🚀 Publish FB+YT now</button>` : ''}
            ${ep.status === 'approved' ? `<button onclick="vsAnthMarkPublished(${ep.id})" class="px-3 py-1.5 bg-blue-500 hover:bg-blue-600 text-white rounded text-sm">📤 Mark published (no upload)</button>` : ''}
            ${ep.status !== 'published' ? `<button onclick="vsAnthDelete(${ep.id})" class="px-3 py-1.5 bg-rose-100 hover:bg-rose-200 text-rose-700 rounded text-sm">🗑 Delete</button>` : ''}
          </div>
        </div>
        <div class="grid grid-cols-2 gap-4 mb-4">
          <div>
            <div class="text-xs font-semibold uppercase text-slate-500 mb-1">Video</div>
            ${videoHtml}
          </div>
          <div class="space-y-2 text-sm">
            <div><span class="text-slate-500 text-xs">Status:</span> <span class="font-semibold">${ep.status}</span></div>
            <div><span class="text-slate-500 text-xs">Slot:</span> ${ep.slot || '?'}</div>
            <div><span class="text-slate-500 text-xs">Duration:</span> ${ep.video_duration_sec || '?'}s</div>
            ${ep.fb_post_ids ? `<div><span class="text-slate-500 text-xs">📘 FB:</span> ${(JSON.parse(ep.fb_post_ids) || []).map((id) => `<a href="https://facebook.com/${id}" target="_blank" class="text-blue-600 hover:underline text-xs">${id}</a>`).join(', ')}</div>` : ''}
            ${ep.yt_video_id ? `<div><span class="text-slate-500 text-xs">📺 YT:</span> <a href="https://youtu.be/${ep.yt_video_id}" target="_blank" class="text-red-600 hover:underline text-xs">youtu.be/${ep.yt_video_id}</a></div>` : ''}
            <div><span class="text-slate-500 text-xs">Characters:</span> ${chars || '—'}</div>
            <div><span class="text-slate-500 text-xs">Location:</span> ${ep.location?.name || '?'}</div>
            <div><span class="text-slate-500 text-xs">Arc:</span> ${ep.arc?.arc_title || '—'} ${ep.arc ? `(beat: ${ep.beat || '?'})` : ''}</div>
            <div><span class="text-slate-500 text-xs">Brand values:</span> ${values || '—'}</div>
            <div><span class="text-slate-500 text-xs">Logo placements:</span> ${logos || '—'}</div>
            ${script?.hook_arc && script.hook_arc !== script.hook_surface ? `<div><span class="text-slate-500 text-xs">Hook arc (loyal):</span> <em>"${script.hook_arc}"</em></div>` : ''}
            ${ep.error ? `<div class="text-rose-600 text-xs mt-2 p-2 bg-rose-50 rounded">⚠ ${ep.error}</div>` : ''}
          </div>
        </div>

        ${layersHtml ? `<div class="mt-4">
          <div class="text-xs font-semibold uppercase text-slate-500 mb-2">📐 6-Layer Script</div>
          <div class="space-y-1">${layersHtml}</div>
        </div>` : ''}
      </div>`;
  } catch (err) {
    console.error('[anth] openDetail err:', err);
    alert('Lỗi: ' + err.message);
  }
}

async function vsAnthApprove(id) {
  if (!confirm(`Approve tập #${id}?`)) return;
  const r = await fetch(`/api/anthology/episodes/${id}/approve`, { method: 'POST', credentials: 'include' });
  const d = await r.json();
  if (d.success) {
    alert('Approved!');
    vsAnthOpenDetail(id);
    vsAnthLoadEpisodes();
  } else {
    alert('Error: ' + d.error);
  }
}

async function vsAnthMarkPublished(id) {
  if (!confirm(`Mark tập #${id} as published? (Sẽ trigger persist facts + bump counters + advance arc)`)) return;
  const r = await fetch(`/api/anthology/episodes/${id}/mark-published`, { method: 'POST', credentials: 'include' });
  const d = await r.json();
  if (d.success) {
    alert('Marked published!');
    vsAnthOpenDetail(id);
    vsAnthLoadEpisodes();
  } else {
    alert('Error: ' + d.error);
  }
}

async function vsAnthDelete(id) {
  if (!confirm(`Xoá tập #${id} hoàn toàn?`)) return;
  const r = await fetch(`/api/anthology/episodes/${id}`, { method: 'DELETE', credentials: 'include' });
  const d = await r.json();
  if (d.success) {
    alert('Đã xoá');
    document.getElementById('vs-anth-detail-wrap').classList.add('hidden');
    document.getElementById('vs-anth-episodes-list').classList.remove('hidden');
    vsAnthLoadEpisodes();
  } else {
    alert('Error: ' + d.error);
  }
}

async function vsAnthShowTodayPick() {
  const r = await fetch('/api/anthology/today-pick', { credentials: 'include' });
  const d = await r.json();
  if (d.success) {
    alert(`Today's pick:\n\nPrimary: ${d.pick.primary}${d.pick.is_crossover ? '\nSecondary: ' + (d.pick.secondary || []).join(', ') : ''}\nArc: ${d.pick.arc_slug || 'none'}\nReason: ${d.pick.reason}`);
  }
}

async function vsAnthGenerateNow() {
  if (!confirm('Generate tập mới ngay bây giờ? Pipeline sẽ chạy 5-10 phút (script → visuals → voice → compose).')) return;
  const btn = document.getElementById('vs-anth-generate-now');
  btn.disabled = true;
  btn.textContent = '⏳ Generating...';
  try {
    const r = await fetch('/api/anthology/generate', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const d = await r.json();
    if (d.success) {
      alert(`✅ Tập #${d.episode_no} (id=${d.episode_id}) generated!\n\nTitle: ${d.script?.title}\nDuration: ${d.duration_sec?.toFixed(1)}s\nVideo: ${d.final_video_url}`);
      vsAnthLoadAll();
    } else {
      alert(`❌ Failed at step "${d.step_failed}": ${d.error}`);
    }
  } catch (err) {
    alert('Lỗi: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '▶ Generate now';
  }
}

async function vsAnthToggleCron(ev) {
  const enabled = ev.target.checked;
  const r = await fetch('/api/anthology/toggle-cron', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  const d = await r.json();
  if (!d.success) {
    alert('Error: ' + d.error);
    ev.target.checked = !enabled;
  } else {
    alert('Cron ' + (enabled ? 'ENABLED' : 'DISABLED') + '. ' + (d.note || ''));
  }
}

function vsAnthSwitchSubtab(subtab) {
  document.querySelectorAll('.vs-anth-subtab').forEach((b) => {
    if (b.dataset.subtab === subtab) {
      b.classList.add('border-rose-500', 'font-semibold');
      b.classList.remove('border-transparent', 'text-slate-600');
    } else {
      b.classList.remove('border-rose-500', 'font-semibold');
      b.classList.add('border-transparent', 'text-slate-600');
    }
  });
  document.querySelectorAll('.vs-anth-content').forEach((d) => {
    d.classList.toggle('hidden', d.dataset.subtabContent !== subtab);
  });
  // Lazy-load subtab content
  if (subtab === 'arcs') vsAnthLoadArcs();
  else if (subtab === 'characters') vsAnthLoadCharacters();
  else if (subtab === 'facts') vsAnthLoadFacts();
}

async function vsAnthLoadArcs() {
  const r = await fetch('/api/anthology/arcs', { credentials: 'include' });
  const d = await r.json();
  const list = document.getElementById('vs-anth-arcs-list');
  if (!d.success || !d.arcs) { list.innerHTML = '<div class="text-slate-500 text-sm">No arcs</div>'; return; }
  list.innerHTML = d.arcs.map((a) => {
    const progress = a.episodes_planned ? Math.round((a.episodes_published / a.episodes_planned) * 100) : 0;
    const statusColor = a.status === 'active' ? 'bg-emerald-100 text-emerald-800' : a.status === 'completed' ? 'bg-slate-100 text-slate-600' : 'bg-amber-100 text-amber-800';
    return `
      <div class="bg-white border rounded p-3">
        <div class="flex items-center justify-between mb-1">
          <div class="font-semibold text-sm">${a.arc_title}</div>
          <span class="text-xs px-2 py-0.5 rounded ${statusColor}">${a.status}</span>
        </div>
        <div class="text-xs text-slate-600">${a.character_slug} • Season ${a.season_no}</div>
        <div class="text-xs text-slate-700 mt-1 italic">${a.premise || ''}</div>
        <div class="mt-2 h-2 bg-slate-200 rounded overflow-hidden"><div class="h-full bg-rose-500" style="width: ${progress}%"></div></div>
        <div class="text-xs text-slate-500 mt-1">${a.episodes_published || 0} / ${a.episodes_planned} tập (${progress}%)</div>
      </div>`;
  }).join('');
}

async function vsAnthLoadCharacters() {
  const r = await fetch('/api/anthology/characters', { credentials: 'include' });
  const d = await r.json();
  const list = document.getElementById('vs-anth-chars-list');
  if (!d.success) return;
  list.innerHTML = d.characters.map((c) => `
    <div class="bg-white border rounded p-3">
      <div class="flex items-center justify-between">
        <div class="font-semibold">${c.name} <span class="text-xs text-slate-500">${c.age}t • ${c.role}</span></div>
        <div class="text-xs text-rose-600 font-semibold">${c.appearance_count} eps</div>
      </div>
      <div class="text-xs text-slate-600 mt-1 line-clamp-2">${c.backstory}</div>
      <div class="text-xs text-slate-500 mt-1">voice: ${c.voice_style}${c.voice_id_override ? ' (custom voice)' : ' (Ngân default)'}</div>
    </div>`).join('');
}

// ═══════════════════════════════════════════════════════════
// V4 Sonder Cinema (long-form) — admin UI handlers
// ═══════════════════════════════════════════════════════════

async function vsCinLoadAll() {
  await Promise.all([vsCinLoadStatus(), vsCinLoadBudget(), vsCinLoadEpisodes()]);
}

async function vsCinLoadStatus() {
  try {
    const r = await fetch('/api/cinema/status', { credentials: 'include' });
    const d = await r.json();
    if (!d.success) return;

    const banner = document.getElementById('vs-cin-status-banner');
    const cron = document.getElementById('vs-cin-cron-toggle');
    const pubYt = document.getElementById('vs-cin-pub-yt');
    const pubFb = document.getElementById('vs-cin-pub-fb');
    const ytStatus = document.getElementById('vs-cin-yt-status');
    const ytPriv = document.getElementById('vs-cin-yt-privacy');
    const fbPage = document.getElementById('vs-cin-fb-page');
    const capEp = document.getElementById('vs-cin-cap-ep');
    const capMonth = document.getElementById('vs-cin-cap-month');
    const veoFast = document.getElementById('vs-cin-veo-fast');
    const targetDur = document.getElementById('vs-cin-target-dur');

    const ytBadge = (d.publish_yt_enabled && d.yt_connected) ? '<span class="ml-2 text-red-600">YT✓</span>' : '<span class="ml-2 text-slate-400">YT✗</span>';
    const fbBadge = d.publish_fb_enabled ? '<span class="ml-1 text-blue-600">FB✓</span>' : '<span class="ml-1 text-slate-400">FB✗</span>';
    const falBadge = d.fal_api_key_set ? '<span class="ml-2 text-emerald-600">FAL✓</span>' : '<span class="ml-2 text-rose-600">FAL✗ thiếu key</span>';
    const hedraBadge = d.hedra_api_key_set ? '<span class="text-emerald-600">Hedra✓</span>' : '<span class="text-amber-600">Hedra○ optional</span>';

    banner.innerHTML = `
      <div class="flex items-center justify-between">
        <div>
          <span class="font-semibold">🎬 Cinema</span> • cap $${d.max_cost_per_ep_usd}/tập • $${d.max_monthly_budget_usd}/tháng • ${d.veo_use_fast ? 'Veo Fast' : 'Veo Premium'}
        </div>
        <div class="text-xs">Cron: ${d.cron_enabled ? '<span class="text-emerald-600 font-semibold">ON</span>' : '<span class="text-rose-600">OFF</span>'}${ytBadge}${fbBadge}${falBadge} ${hedraBadge}</div>
      </div>
      <div class="text-xs text-slate-600 mt-1">${d.cron_schedule}</div>`;

    if (cron) cron.checked = d.cron_enabled;
    if (pubYt) pubYt.checked = d.publish_yt_enabled;
    if (pubFb) pubFb.checked = d.publish_fb_enabled;
    if (ytPriv) ytPriv.value = d.yt_privacy;
    if (capEp) capEp.value = d.max_cost_per_ep_usd;
    if (capMonth) capMonth.value = d.max_monthly_budget_usd;
    if (veoFast) veoFast.checked = d.veo_use_fast;
    if (targetDur) targetDur.value = String(d.target_duration_sec || 60);
    if (ytStatus) {
      ytStatus.innerHTML = d.yt_connected
        ? '<span class="text-emerald-600 font-semibold">YT OAuth connected</span>'
        : '<span class="text-rose-600">Cần connect YT qua admin trước</span>';
    }
    if (fbPage && d.fb_pages) {
      fbPage.innerHTML = '<option value="">(First page)</option>'
        + d.fb_pages.map((p) => `<option value="${p.fb_page_id}" ${d.fb_page_id_selected === p.fb_page_id ? 'selected' : ''}>${p.name}</option>`).join('');
    }
  } catch (e) { console.error('[cin] status err:', e); }
}

async function vsCinLoadBudget() {
  try {
    const r = await fetch('/api/cinema/budget-report', { credentials: 'include' });
    const d = await r.json();
    if (!d.success) return;
    const grid = document.getElementById('vs-cin-budget-card');
    const usedPct = d.cap_cents > 0 ? Math.round((d.spent_cents / d.cap_cents) * 100) : 0;
    const usedColor = usedPct < 60 ? 'emerald' : usedPct < 90 ? 'amber' : 'rose';
    grid.innerHTML = `
      <div class="bg-purple-50 border border-purple-200 rounded p-3">
        <div class="text-xs text-purple-700 font-semibold uppercase">Episodes (${d.month})</div>
        <div class="text-3xl font-bold text-purple-900">${d.episodes_count}</div>
      </div>
      <div class="bg-${usedColor}-50 border border-${usedColor}-200 rounded p-3">
        <div class="text-xs text-${usedColor}-700 font-semibold uppercase">Spent / Cap</div>
        <div class="text-2xl font-bold text-${usedColor}-900">$${d.spent_usd.toFixed(2)} / $${d.cap_usd.toFixed(0)}</div>
        <div class="text-[11px] text-${usedColor}-700 mt-1">${usedPct}% used</div>
      </div>
      <div class="bg-slate-50 border border-slate-200 rounded p-3">
        <div class="text-xs text-slate-700 font-semibold uppercase">Remaining</div>
        <div class="text-2xl font-bold text-slate-900">$${d.remaining_usd.toFixed(2)}</div>
      </div>
      <div class="bg-slate-50 border border-slate-200 rounded p-3">
        <div class="text-xs text-slate-700 font-semibold uppercase">By provider</div>
        <div class="text-[11px] mt-1 space-y-0.5">${Object.entries(d.by_provider).map(([k, v]) => `<div>${k}: $${v.cost_usd.toFixed(2)} (${v.calls})</div>`).join('') || '—'}</div>
      </div>`;
  } catch (e) { console.error('[cin] budget err:', e); }
}

async function vsCinLoadEpisodes() {
  try {
    const status = document.getElementById('vs-cin-filter-status').value;
    const url = status ? `/api/cinema/episodes?status=${status}&limit=50` : '/api/cinema/episodes?limit=50';
    const r = await fetch(url, { credentials: 'include' });
    const d = await r.json();
    const list = document.getElementById('vs-cin-episodes-list');
    if (!d.success || !d.episodes || !d.episodes.length) {
      list.innerHTML = '<div class="text-slate-500 text-sm py-4">Chưa có Cinema episode nào. Click "▶ Generate POC" để test.</div>';
      return;
    }
    list.innerHTML = d.episodes.map((ep) => {
      const colorMap = {
        published: 'bg-emerald-100 text-emerald-800',
        approved: 'bg-blue-100 text-blue-800',
        qc_review: 'bg-amber-100 text-amber-800',
        composing: 'bg-indigo-100 text-indigo-800',
        generating_video: 'bg-pink-100 text-pink-800',
        synthesizing_voice: 'bg-purple-100 text-purple-800',
        storyboard: 'bg-cyan-100 text-cyan-800',
        generating_script: 'bg-cyan-100 text-cyan-800',
        budget_exceeded: 'bg-orange-100 text-orange-800',
        failed: 'bg-rose-100 text-rose-800',
        draft: 'bg-slate-100 text-slate-700',
      };
      const statusColor = colorMap[ep.status] || 'bg-slate-100 text-slate-700';
      const dur = ep.total_duration_actual_sec ? `${Math.floor(ep.total_duration_actual_sec / 60)}m${ep.total_duration_actual_sec % 60}s` : '—';
      const cost = ep.cost_cents_actual ? `$${(ep.cost_cents_actual / 100).toFixed(2)}` : (ep.cost_cents_estimate ? `~$${(ep.cost_cents_estimate / 100).toFixed(2)}` : '—');
      return `
        <div class="bg-white border rounded p-3 hover:bg-slate-50 cursor-pointer" onclick="vsCinOpenDetail(${ep.id})">
          <div class="flex items-center justify-between">
            <div class="flex-1">
              <div class="flex items-center gap-2">
                <span class="font-semibold text-sm">Cinema #${ep.episode_no}</span>
                <span class="text-xs px-2 py-0.5 rounded ${statusColor}">${ep.status}</span>
                <span class="text-xs text-slate-500">${ep.primary_character_slug} • ${ep.shot_count || '?'} shots</span>
              </div>
              <div class="text-sm font-semibold mt-1">${ep.title || '(no title)'}</div>
              ${ep.error ? `<div class="text-xs text-rose-600 mt-0.5 max-w-xl truncate">⚠ ${ep.error}</div>` : ''}
            </div>
            <div class="text-xs text-slate-500 text-right">
              <div>${dur}</div>
              <div class="font-mono">${cost}</div>
            </div>
          </div>
        </div>`;
    }).join('');
  } catch (e) { console.error('[cin] episodes err:', e); }
}

async function vsCinOpenDetail(id) {
  try {
    const r = await fetch(`/api/cinema/episodes/${id}`, { credentials: 'include' });
    const d = await r.json();
    if (!d.success) { alert('Error: ' + d.error); return; }
    const ep = d.episode;

    document.getElementById('vs-cin-episodes-list').classList.add('hidden');
    document.getElementById('vs-cin-detail-wrap').classList.remove('hidden');

    let videoHtml = ep.final_video_url
      ? `<video controls class="w-full max-w-sm rounded border" src="${ep.final_video_url}"></video>`
      : '<div class="text-slate-500 text-sm">Video chưa render</div>';
    let teaserHtml = ep.teaser_video_url
      ? `<video controls class="w-full max-w-xs rounded border" src="${ep.teaser_video_url}"></video>`
      : '<div class="text-slate-500 text-xs">Teaser chưa cut</div>';

    let shotsHtml = '';
    if (ep.shots && ep.shots.length) {
      shotsHtml = ep.shots.map((s) => `
        <div class="border-l-4 border-purple-300 pl-2 py-1 text-xs">
          <div class="flex items-center gap-2">
            <span class="font-mono">#${s.shot_no}</span>
            <span class="px-1.5 py-0 bg-slate-100 rounded text-[10px]">${s.act}</span>
            <span class="px-1.5 py-0 bg-purple-50 rounded text-[10px]">${s.shot_type}</span>
            <span class="px-1.5 py-0 bg-amber-50 rounded text-[10px]">${s.provider}</span>
            <span class="text-slate-500">${s.duration_target_sec}s</span>
            <span class="${s.status === 'done' ? 'text-emerald-600' : s.status === 'failed' ? 'text-rose-600' : 'text-slate-500'}">${s.status}</span>
            ${s.cost_cents > 0 ? `<span class="text-slate-500 ml-auto">$${(s.cost_cents / 100).toFixed(2)}</span>` : ''}
          </div>
          ${s.voiceover_text ? `<div class="text-slate-700 mt-1 italic">"${s.voiceover_text.slice(0, 200)}"</div>` : ''}
          ${s.error ? `<div class="text-rose-600 mt-1">⚠ ${s.error}</div>` : ''}
        </div>`).join('');
    }

    document.getElementById('vs-cin-detail-content').innerHTML = `
      <div class="bg-white rounded border p-5 max-w-5xl">
        <div class="flex items-start justify-between mb-3">
          <div>
            <h3 class="text-xl font-bold">Cinema #${ep.episode_no} • ${ep.title}</h3>
            <div class="text-sm text-slate-600 mt-1">${ep.premise || ''}</div>
          </div>
          <div class="flex gap-2 flex-wrap">
            ${ep.status === 'qc_review' ? `<button onclick="vsCinApprove(${ep.id})" class="px-3 py-1.5 bg-emerald-500 text-white rounded text-sm">✓ Approve</button>` : ''}
            ${(ep.status === 'qc_review' || ep.status === 'approved') && ep.final_video_url ? `<button onclick="vsCinPublishNow(${ep.id})" class="px-3 py-1.5 bg-purple-500 text-white rounded text-sm font-semibold">🚀 Publish YT+FB</button>` : ''}
            ${ep.status !== 'published' ? `<button onclick="vsCinDelete(${ep.id})" class="px-3 py-1.5 bg-rose-100 text-rose-700 rounded text-sm">🗑 Delete</button>` : ''}
          </div>
        </div>
        <div class="grid grid-cols-2 gap-4 mb-4">
          <div>
            <div class="text-xs font-semibold uppercase text-slate-500 mb-1">Full Video (${ep.total_duration_actual_sec || '?'}s)</div>
            ${videoHtml}
          </div>
          <div class="space-y-2 text-sm">
            <div><span class="text-slate-500 text-xs">Status:</span> <span class="font-semibold">${ep.status}</span></div>
            <div><span class="text-slate-500 text-xs">Character:</span> ${ep.primary_character_slug}</div>
            <div><span class="text-slate-500 text-xs">Shots:</span> ${ep.shot_count || '?'}</div>
            <div><span class="text-slate-500 text-xs">Cost actual:</span> $${((ep.cost_cents_actual || 0) / 100).toFixed(2)} <span class="text-xs text-slate-400">(est $${((ep.cost_cents_estimate || 0) / 100).toFixed(2)})</span></div>
            ${ep.cost_logs && ep.cost_logs.length ? `<div class="text-xs"><strong>Breakdown:</strong> ${ep.cost_logs.map((l) => `${l.provider}=$${(l.cost / 100).toFixed(2)}`).join(', ')}</div>` : ''}
            ${ep.yt_video_id ? `<div><span class="text-slate-500 text-xs">📺 YT:</span> <a href="https://youtu.be/${ep.yt_video_id}" target="_blank" class="text-red-600 hover:underline">${ep.yt_video_id}</a></div>` : ''}
            ${ep.fb_video_id ? `<div><span class="text-slate-500 text-xs">📘 FB:</span> <a href="https://facebook.com/${ep.fb_video_id}" target="_blank" class="text-blue-600 hover:underline">${ep.fb_video_id}</a></div>` : ''}
            <div class="pt-2 border-t">
              <div class="text-xs font-semibold uppercase text-slate-500 mb-1">Teaser 60s</div>
              ${teaserHtml}
            </div>
            ${ep.error ? `<div class="text-rose-600 text-xs mt-2 p-2 bg-rose-50 rounded">⚠ ${ep.error}</div>` : ''}
          </div>
        </div>
        ${shotsHtml ? `<div class="mt-4">
          <div class="text-xs font-semibold uppercase text-slate-500 mb-2">${ep.shots.length} Shots</div>
          <div class="space-y-1">${shotsHtml}</div>
        </div>` : ''}
      </div>`;
  } catch (e) {
    alert('Lỗi: ' + e.message);
  }
}

async function vsCinApprove(id) {
  if (!confirm(`Approve Cinema ep#${id}?`)) return;
  const r = await fetch(`/api/cinema/episodes/${id}/approve`, { method: 'POST', credentials: 'include' });
  const d = await r.json();
  if (d.success) { alert('Approved'); vsCinOpenDetail(id); vsCinLoadEpisodes(); }
  else alert('Error: ' + d.error);
}

async function vsCinPublishNow(id) {
  if (!confirm(`Publish Cinema ep#${id} lên YT long-form + FB Reels teaser?`)) return;
  try {
    const r = await fetch(`/api/cinema/episodes/${id}/publish-now`, { method: 'POST', credentials: 'include' });
    const d = await r.json();
    let msg = `Cinema ep#${id} publish:\n`;
    msg += `\n📺 YT: ${d.yt?.skipped ? 'skipped' : (d.yt?.ok ? '✅ ' + d.yt.url : '❌ ' + d.yt?.error)}`;
    msg += `\n📘 FB: ${d.fb?.skipped ? 'skipped' : (d.fb?.ok ? '✅ post=' + d.fb.post_id : '❌ ' + d.fb?.error)}`;
    alert(msg);
    vsCinOpenDetail(id); vsCinLoadAll();
  } catch (e) { alert('Error: ' + e.message); }
}

async function vsCinDelete(id) {
  if (!confirm(`Xoá Cinema ep#${id}?`)) return;
  const r = await fetch(`/api/cinema/episodes/${id}`, { method: 'DELETE', credentials: 'include' });
  const d = await r.json();
  if (d.success) {
    document.getElementById('vs-cin-detail-wrap').classList.add('hidden');
    document.getElementById('vs-cin-episodes-list').classList.remove('hidden');
    vsCinLoadEpisodes();
  } else alert('Error: ' + d.error);
}

async function vsCinShowEstimate() {
  // Compare all 4 modes
  const modes = [
    { sec: 60, label: 'PILOT 60s' },
    { sec: 90, label: 'PILOT 90s' },
    { sec: 180, label: 'MID 3 phút' },
    { sec: 360, label: 'FULL 6 phút' },
  ];
  let msg = `📊 Cost estimate per duration mode:\n\n`;
  for (const m of modes) {
    try {
      const r = await fetch('/api/cinema/estimate', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_duration_sec: m.sec }),
      });
      const d = await r.json();
      if (d.success) {
        const breakdown = Object.entries(d.by_provider_cents)
          .map(([k, v]) => `${k}=$${(v / 100).toFixed(2)}`)
          .join(', ');
        msg += `${m.label}: $${(d.total_cents / 100).toFixed(2)}\n  (${breakdown})\n\n`;
      }
    } catch (e) { /* skip */ }
  }
  msg += '\n→ Recommendation: Bắt đầu PILOT 60s, scale up nếu quality OK.';
  alert(msg);
}

async function vsCinShowBudget() {
  const r = await fetch('/api/cinema/budget-report', { credentials: 'include' });
  const d = await r.json();
  if (!d.success) return;
  let msg = `💰 Budget tháng ${d.month}:\n\n`;
  msg += `Spent: $${d.spent_usd.toFixed(2)} / $${d.cap_usd}\n`;
  msg += `Remaining: $${d.remaining_usd.toFixed(2)}\n`;
  msg += `Episodes: ${d.episodes_count}\n\nBy provider:\n`;
  for (const [k, v] of Object.entries(d.by_provider)) {
    msg += `  ${k}: $${v.cost_usd.toFixed(2)} (${v.calls} calls)\n`;
  }
  alert(msg);
}

async function vsCinShowHealth() {
  const banner = document.getElementById('vs-cin-health-banner');
  banner.classList.remove('hidden');
  banner.innerHTML = '<span class="text-slate-500">🩺 Đang check tất cả providers...</span>';
  try {
    const r = await fetch('/api/cinema/health', { credentials: 'include' });
    const d = await r.json();
    if (!d.success) { banner.innerHTML = `<span class="text-rose-600">Error: ${d.error}</span>`; return; }

    const cinemaReady = d.cinema_ready;
    const anthologyReady = d.anthology_ready;
    const overall = d.overall_healthy;

    const fmt = (c) => c.healthy === false || c.configured === false
      ? `<span class="text-rose-600">✗</span>`
      : `<span class="text-emerald-600">✓</span>`;

    const falStatus = d.checks.fal.locked
      ? `<span class="text-rose-600 font-semibold">LOCKED — Top up at <a href="https://fal.ai/dashboard/billing" target="_blank" class="underline">fal.ai/billing</a></span>`
      : d.checks.fal.healthy
        ? `<span class="text-emerald-600">healthy</span>`
        : `<span class="text-amber-600">${d.checks.fal.message}</span>`;

    banner.innerHTML = `
      <div class="space-y-2">
        <div class="flex items-center gap-3">
          <span class="text-base font-bold ${overall ? 'text-emerald-700' : 'text-amber-700'}">${overall ? '✅ Tất cả OK' : '⚠ Một số provider có vấn đề'}</span>
          <span class="text-xs text-slate-500">Cinema ready: ${cinemaReady ? '✅' : '✗'} | Anthology ready: ${anthologyReady ? '✅' : '✗'}</span>
          ${d.cached ? '<span class="text-xs text-slate-400">(cached)</span>' : ''}
        </div>
        <div class="grid grid-cols-2 gap-x-6 gap-y-1 text-xs">
          <div>${fmt(d.checks.pexels)} <strong>🟢 Pexels (TIER 0 FREE):</strong> ${d.checks.pexels.message}</div>
          <div>${fmt(d.checks.luma)} <strong>🟡 LumaLabs (TIER 0.5):</strong> ${d.checks.luma.message}</div>
          <div>${fmt(d.checks.fal)} <strong>🟠 FAL.ai (TIER 1-3):</strong> ${falStatus}</div>
          <div>${fmt(d.checks.hedra)} <strong>🔴 Hedra:</strong> ${d.checks.hedra.message}</div>
          <div>${fmt(d.checks.youtube)} <strong>📺 YouTube:</strong> ${d.checks.youtube.message}</div>
          <div>${fmt(d.checks.facebook)} <strong>📘 Facebook:</strong> ${d.checks.facebook.message}</div>
          <div>${fmt(d.checks.elevenlabs)} <strong>🎙 ElevenLabs:</strong> ${d.checks.elevenlabs.message}</div>
          <div>${fmt(d.checks.claude)} <strong>🤖 Claude:</strong> ${d.checks.claude.message}</div>
          <div>${fmt(d.checks.bgm_library)} <strong>🎵 BGM Library:</strong> ${d.checks.bgm_library.message}</div>
        </div>
      </div>`;
  } catch (e) {
    banner.innerHTML = `<span class="text-rose-600">Health check fail: ${e.message}</span>`;
  }
}

async function vsCinGeneratePOC() {
  // Read current target duration from settings (already loaded in status)
  const targetDur = parseInt(document.getElementById('vs-cin-target-dur')?.value || '60', 10);
  const modeLabel = targetDur <= 90 ? `PILOT ${targetDur}s` : targetDur <= 220 ? `MID ${targetDur}s` : `FULL ${targetDur}s`;
  const expectedCost = targetDur <= 90 ? '~$8-12' : targetDur <= 220 ? '~$25-35' : '~$60-90';
  const expectedTime = targetDur <= 90 ? '5-10 phút' : targetDur <= 220 ? '15-20 phút' : '30-45 phút';

  const character = prompt('Character (linh/tuan/vy/khanh/ha/tai):', 'linh');
  if (!character) return;

  const defaultIdea = targetDur <= 90
    ? 'Linh sảnh đêm 22h, viết nhật ký. Tuấn rót trà gừng. Không ai nói nhiều. Linh nhận ra Sài Gòn không vội.'
    : 'Một đêm ở Sonder. Linh ngày 2 ở Sài Gòn, ngồi sảnh đêm, cuộc nói chuyện ngắn với chú Tuấn callback phở Bà Tám.';
  const idea = prompt('Episode idea (1-2 sentences):', defaultIdea);
  if (!idea) return;

  if (!confirm(`Generate Cinema ${modeLabel} POC: ${character}\n\nIdea: ${idea}\n\nPipeline mất ${expectedTime} (script + shots × providers + voice + compose). Cost ${expectedCost}. Confirm?`)) return;

  const btn = document.getElementById('vs-cin-generate');
  btn.disabled = true; btn.textContent = `⏳ Generating ${modeLabel} (${expectedTime})...`;

  try {
    const r = await fetch('/api/cinema/generate', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        primary_character: character,
        episode_idea: idea,
        target_duration_sec: targetDur,
      }),
    });
    const d = await r.json();
    if (d.success) {
      alert(`✅ Cinema ${modeLabel} ep#${d.episode_no} generated!\n\nTitle: ${d.script?.title}\nDuration: ${d.duration_sec?.toFixed(1)}s\nCost: $${((d.cost_cents || 0) / 100).toFixed(2)}\nVideo: ${d.final_video_url}`);
      vsCinLoadAll();
    } else if (d.budget_exceeded) {
      alert(`💰 Budget exceeded: ${d.error}\n\nVào Settings tăng cap hoặc đợi tháng sau.`);
    } else {
      alert(`❌ Failed step "${d.step_failed}": ${d.error}`);
    }
  } catch (e) { alert('Error: ' + e.message); }
  finally { btn.disabled = false; btn.textContent = '▶ Generate POC'; }
}

async function vsCinSaveSettings() {
  try {
    const body = {
      publish_yt_enabled: document.getElementById('vs-cin-pub-yt').checked,
      publish_fb_enabled: document.getElementById('vs-cin-pub-fb').checked,
      veo_use_fast: document.getElementById('vs-cin-veo-fast').checked,
      yt_privacy: document.getElementById('vs-cin-yt-privacy').value,
      fb_page_id: document.getElementById('vs-cin-fb-page').value || '',
      max_cost_per_ep_usd: parseFloat(document.getElementById('vs-cin-cap-ep').value),
      max_monthly_budget_usd: parseFloat(document.getElementById('vs-cin-cap-month').value),
      target_duration_sec: parseInt(document.getElementById('vs-cin-target-dur').value, 10),
    };
    const fal = document.getElementById('vs-cin-fal-key').value.trim();
    const hedra = document.getElementById('vs-cin-hedra-key').value.trim();
    const luma = document.getElementById('vs-cin-luma-key')?.value?.trim();
    const pexels = document.getElementById('vs-cin-pexels-key')?.value?.trim();
    if (fal) body.fal_api_key = fal;
    if (hedra) body.hedra_api_key = hedra;
    if (luma) body.luma_api_key = luma;
    if (pexels) body.pexels_api_key = pexels;

    const r = await fetch('/api/cinema/settings', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const d = await r.json();
    if (d.success) {
      alert('Saved Cinema settings');
      document.getElementById('vs-cin-fal-key').value = '';
      document.getElementById('vs-cin-hedra-key').value = '';
      const lumaEl = document.getElementById('vs-cin-luma-key');
      const pexelsEl = document.getElementById('vs-cin-pexels-key');
      if (lumaEl) lumaEl.value = '';
      if (pexelsEl) pexelsEl.value = '';
      vsCinLoadStatus();
    } else alert('Error: ' + d.error);
  } catch (e) { alert('Error: ' + e.message); }
}

async function vsCinToggleCron(ev) {
  const enabled = ev.target.checked;
  const r = await fetch('/api/cinema/toggle-cron', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  const d = await r.json();
  if (!d.success) { alert('Error: ' + d.error); ev.target.checked = !enabled; }
  else alert('Cron ' + (enabled ? 'ENABLED' : 'DISABLED') + '. ' + (d.note || ''));
}

function vsCinSwitchSubtab(subtab) {
  document.querySelectorAll('.vs-cin-subtab').forEach((b) => {
    if (b.dataset.subtab === subtab) {
      b.classList.add('border-purple-500', 'font-semibold');
      b.classList.remove('border-transparent', 'text-slate-600');
    } else {
      b.classList.remove('border-purple-500', 'font-semibold');
      b.classList.add('border-transparent', 'text-slate-600');
    }
  });
  document.querySelectorAll('.vs-cin-content').forEach((d) => {
    d.classList.toggle('hidden', d.dataset.subtabContent !== subtab);
  });
}

async function vsAnthLoadFacts() {
  const charSlug = document.getElementById('vs-anth-facts-char').value;
  const url = charSlug ? `/api/anthology/facts?character=${charSlug}&limit=100` : '/api/anthology/facts?limit=100';
  const r = await fetch(url, { credentials: 'include' });
  const d = await r.json();
  const list = document.getElementById('vs-anth-facts-list');
  if (!d.success) return;
  if (d.facts.length === 0) {
    list.innerHTML = '<div class="text-slate-500 text-sm">Chưa có fact nào established</div>';
    return;
  }
  list.innerHTML = d.facts.map((f) => `
    <div class="px-3 py-1.5 bg-slate-50 border-l-4 border-rose-300 rounded">
      <span class="font-semibold text-rose-700">${f.fact_key}</span>
      <span class="text-slate-700"> = ${f.fact_value}</span>
      ${f.notes ? `<span class="text-slate-500 text-xs"> (${f.notes})</span>` : ''}
    </div>`).join('');
}
