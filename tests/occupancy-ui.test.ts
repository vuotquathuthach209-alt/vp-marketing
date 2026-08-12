import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

const projectRoot = path.resolve(process.cwd());
const read = (file: string) => fs.readFileSync(path.join(projectRoot, file), 'utf8');
const html = read('src/public/index.html');
const appJs = read('src/public/app.js');
const indexTs = read('src/index.ts');
const scheduler = read('src/services/occupancy-scheduler.ts');
const occupancyRoute = read('src/routes/occupancy.ts');

class FakeClassList {
  constructor(private readonly names: Set<string>) {}
  toggle(name: string, force?: boolean) {
    const enabled = force === undefined ? !this.names.has(name) : force;
    if (enabled) this.names.add(name);
    else this.names.delete(name);
    return enabled;
  }
  contains(name: string) { return this.names.has(name); }
}

class FakeElement {
  value = '';
  required = false;
  disabled = false;
  selected = false;
  textContent = '';
  dataset: Record<string, string> = {};
  children: FakeElement[] = [];
  listeners = new Map<string, Array<(event: any) => any>>();
  private classNames = new Set<string>();
  readonly classList = new FakeClassList(this.classNames);

  constructor(readonly id = '', initialClassName = '') { this.className = initialClassName; }
  get className() { return [...this.classNames].join(' '); }
  set className(value: string) {
    this.classNames.clear();
    for (const name of String(value || '').split(/\s+/).filter(Boolean)) this.classNames.add(name);
  }
  replaceChildren(...children: FakeElement[]) {
    this.children = children;
    const selected = children.find((child) => child.selected);
    if (selected) this.value = selected.value;
  }
  append(...children: FakeElement[]) { this.children.push(...children); }
  addEventListener(type: string, listener: (event: any) => any) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }
  setAttribute() {}
  focus() { fakeActiveElement = this; }
  querySelectorAll() { return []; }
}

let fakeActiveElement: FakeElement | null = null;

function fakeJsonResponse(status: number, body: Record<string, unknown>) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  };
}

test('Revenue Desk exposes exactly three outcome-oriented screens', () => {
  const nav = html.match(/<nav[^>]*id="sidebar-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(nav, 'sidebar navigation must exist');
  assert.deepEqual(
    Array.from(nav.matchAll(/data-tab="([^"]+)"/g), match => match[1]),
    ['attention', 'opportunities', 'results'],
  );
  assert.deepEqual(
    Array.from(html.matchAll(/data-panel="([^"]+)"/g), match => match[1]),
    ['attention', 'opportunities', 'results'],
  );
});

test('legacy marketing surfaces and background polling are absent from the focused UI', () => {
  const forbidden = [
    'data-tab="settings"',
    'data-tab="dashboard"',
    'data-panel="seo"',
    'data-panel="compose"',
    'data-panel="room-images"',
    '/training/',
    '/news/',
    '/zalo/',
    '/auto-post/',
    '/campaigns/',
    '/api/api/',
    'setInterval(',
  ];
  for (const marker of forbidden) {
    assert.equal(`${html}\n${appJs}`.includes(marker), false, `legacy marker must be removed: ${marker}`);
  }
});

test('the focused client calls only authentication, revenue, channel and SEO-health APIs', () => {
  const apiCalls = Array.from(appJs.matchAll(/api\('([^']+)'/g), match => match[1]);
  assert.deepEqual(
    [...new Set(apiCalls)].sort(),
    [
      '/auth/login',
      '/auth/logout',
      '/auth/me',
      '/channels/connections',
      '/channels/meta-selection',
      '/occupancy/outbox/deliver',
      '/occupancy/outbox/status',
      '/seo-web/status',
    ],
  );
  assert.match(appJs, /new Set\(\['attention', 'opportunities', 'results'\]\)/);
});

test('results screen does not fabricate booking or revenue outcomes', () => {
  const panel = html.match(/<section[^>]*data-panel="results"[\s\S]*?<\/section>/)?.[0];
  assert.ok(panel);
  assert.match(panel, /Chưa nối/);
  assert.match(panel, /Không hiển thị số liệu giả/);
  assert.match(panel, /Room-night/);
  assert.match(panel, /Doanh thu ròng/);
});

test('focused runtime mounts only core routes and never starts legacy automation', () => {
  assert.match(indexTs, /process\.env\.OCCUPANCY_DESK_MODE \|\| 'true'/);
  assert.equal(indexTs.includes("import { startScheduler }"), false);
  assert.equal(indexTs.includes("import { startBot as startTelegramBot }"), false);
  assert.match(indexTs, /app\.use\('\/api\/occupancy', occupancyRouter\)/);
  assert.match(indexTs, /app\.use\('\/api\/channels', channelConnectionsRouter\)/);
  assert.match(indexTs, /app\.use\('\/api\/seo-web', seoWebRouter\)/);
  assert.match(indexTs, /if \(!occupancyDeskMode\) \{[\s\S]*app\.use\('\/api\/settings'/);
  assert.match(indexTs, /if \(occupancyDeskMode\) \{[\s\S]*startOccupancyScheduler\(\)/);
  assert.match(indexTs, /else \{[\s\S]*require\('\.\/services\/telegram'\)\.startBot\(\)/);
});

test('first-party Web SEO is visible as read-only health without reviving the content factory', () => {
  assert.match(html, /id="seo-health-card"/);
  assert.match(html, /SEO Website Sonder/);
  assert.match(html, /Không tự sửa, không tự sinh bài, không scrape Google/);
  assert.match(appJs, /state\.user\?\.role !== 'superadmin'/);
  assert.equal(html.includes('data-panel="seo"'), false);
  assert.equal(appJs.includes('/seo/cron'), false);
  assert.equal(appJs.includes('/seo/articles'), false);
});

test('tenant data is cleared before a new session or logout can expose the shell', () => {
  assert.match(appJs, /function resetDashboardData\(\)/);
  assert.match(appJs, /function showLogin\(\) \{\s*resetPropertySelection\(\)/);
  assert.match(appJs, /function showApp\(\) \{\s*resetDashboardData\(\)/);
  assert.match(appJs, /state\.user = null;\s*resetDashboardData\(\);\s*showLogin\(\)/);
  assert.match(appJs, /state\.channels = \[\]/);
  assert.match(appJs, /state\.seo = null/);
  assert.match(appJs, /state\.sessionGeneration \+= 1/);
  assert.match(appJs, /generation !== state\.sessionGeneration/);
});

test('authenticated shell names the current branch returned by auth/me', () => {
  assert.match(appJs, /hotelName: result\.hotelName \|\| ''/);
  assert.match(appJs, /state\.user\?\.hotelName \|\| state\.user\?\.email/);
});

test('multi-property owners must select one explicit authorized property', () => {
  assert.match(html, /id="login-property"/);
  assert.match(html, /Chọn chi nhánh…/);
  assert.match(html, /id="login-change-account"/);
  assert.match(appJs, /'HOTEL_SELECTION_REQUIRED', 'PROPERTY_SELECTION_REQUIRED'/);
  assert.match(appJs, /\? \{ hotel_id: Number\(property\.value\) \}/);
  assert.match(appJs, /option\.textContent = item\.name\.trim\(\)/);
  assert.match(appJs, /password\.value = ''/);
  assert.match(appJs, /show\(document\.getElementById\('login-credentials-fields'\), false\)/);
  assert.match(appJs, /submit\.textContent = 'Vào chi nhánh'/);
  assert.match(appJs, /submit\.disabled = true/);
  assert.match(appJs, /select\.focus\(\)/);
  assert.match(appJs, /if \(selectingProperty && !property\.value\)/);
  assert.match(appJs, /submit\.disabled = awaitingProperty && !property\.value/);
  assert.match(appJs, /login-property'\)\.addEventListener\('change'/);
  assert.match(appJs, /login-email'\)\.addEventListener\('input', resetPropertySelection\)/);
  assert.match(appJs, /function setLoginMode\(mode\) \{\s*resetPropertySelection\(\)/);
  assert.match(appJs, /logout-btn[\s\S]*resetPropertySelection\(\)/);
  assert.equal(appJs.includes('innerHTML = item.name'), false);
  assert.match(appJs, /property && property\.value\s*\? \{ hotel_id: Number\(property\.value\) \}\s*: \{\s*email:[\s\S]*password:/);
  assert.equal(appJs.includes('{ hotel_id: Number(property.value), password:'), false);
});

test('mocked multi-property login clears the password and submits only an explicit branch', async () => {
  fakeActiveElement = null;
  const initialClasses: Record<string, string> = {
    'login-view': 'login-shell hidden',
    'app-view': 'app-shell hidden',
    'login-tab-hotel': 'login-tab active',
    'login-tab-admin': 'login-tab',
    'login-admin-fields': 'hidden',
    'login-property-fields': 'property-selection hidden',
    'global-error': 'notice error hidden',
    'channel-feedback': 'notice info hidden',
  };
  const elements = new Map<string, FakeElement>();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, new FakeElement(id, initialClasses[id] || ''));
    return elements.get(id)!;
  };
  element('login-mode').value = 'hotel';

  const loginBodies: Array<Record<string, unknown>> = [];
  let loginCount = 0;
  let authenticated = false;
  const fetchMock = async (url: string, options: any = {}) => {
    if (url === '/api/auth/me') {
      return fakeJsonResponse(200, authenticated
        ? { authenticated: true, role: 'owner', email: 'owner@example.invalid', hotelId: 13, hotelName: 'Sonder Branch Two' }
        : { authenticated: false });
    }
    if (url === '/api/auth/login') {
      loginBodies.push(JSON.parse(options.body));
      loginCount += 1;
      if (loginCount === 1) {
        return fakeJsonResponse(409, {
          code: 'HOTEL_SELECTION_REQUIRED',
          properties: [
            { hotel_id: 25, name: 'Sonder Branch One' },
            { hotel_id: 50, name: 'Sonder Branch Two' },
          ],
        });
      }
      authenticated = true;
      return fakeJsonResponse(200, { ok: true, hotel_name: 'Sonder Branch Two' });
    }
    if (url === '/api/occupancy/outbox/status') return fakeJsonResponse(200, { configured: true, counts: {} });
    if (url === '/api/channels/connections') return fakeJsonResponse(200, { items: [] });
    return fakeJsonResponse(200, {});
  };
  const documentMock = {
    getElementById: element,
    querySelectorAll: () => [],
    createElement: () => new FakeElement(),
    createTextNode: (text: string) => Object.assign(new FakeElement(), { textContent: text }),
  };
  const windowMock = {
    location: { search: '', pathname: '/', hash: '', origin: 'https://app.sondervn.com', assign() {} },
    history: { replaceState() {} },
    confirm: () => true,
  };
  const context = vm.createContext({
    document: documentMock,
    window: windowMock,
    fetch: fetchMock,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    console,
  });
  vm.runInContext(appJs, context);
  await new Promise<void>((resolve) => setImmediate(resolve));

  element('login-email').value = 'owner@example.invalid';
  element('login-hotel-password').value = 'not-recorded-by-test';
  const submitLogin = element('login-form').listeners.get('submit')![0];
  await submitLogin({ preventDefault() {} });

  assert.deepEqual(loginBodies[0], {
    email: 'owner@example.invalid',
    password: 'not-recorded-by-test',
  });
  assert.equal(element('login-hotel-password').value, '');
  assert.equal(element('login-credentials-fields').classList.contains('hidden'), true);
  assert.equal(element('login-property-fields').classList.contains('hidden'), false);
  assert.equal(element('login-property').value, '', 'no branch may be selected by default');
  assert.equal(element('login-submit').disabled, true, 'CTA stays disabled after the 409 handler finishes');
  assert.equal(fakeActiveElement, element('login-property'));
  assert.deepEqual(element('login-property').children.map((option) => option.textContent), [
    'Chọn chi nhánh…',
    'Sonder Branch One',
    'Sonder Branch Two',
  ]);

  element('login-property').value = '50';
  element('login-property').listeners.get('change')![0]({ currentTarget: element('login-property') });
  assert.equal(element('login-submit').disabled, false);
  await submitLogin({ preventDefault() {} });

  assert.deepEqual(loginBodies[1], { hotel_id: 50 });
  assert.equal(Object.hasOwn(loginBodies[1], 'password'), false);
  assert.equal(Object.hasOwn(loginBodies[1], 'email'), false);
  assert.equal(element('sidebar-user').textContent, 'Sonder Branch Two');
});

test('Meta connect UI only follows a server-issued official OAuth session', () => {
  assert.match(appJs, /item\.connect_available === true/);
  assert.match(appJs, /readiness\.oauth_implemented === true/);
  assert.match(appJs, /approvedMetaAuthorizationUrl\(provider, result\.authorization_url\)/);
  assert.match(appJs, /validOauthStateExpiry\(result\.state_expires_at\)/);
  assert.match(appJs, /window\.location\.assign\(authorizationUrl\)/);
  assert.match(appJs, /'www\.facebook\.com'/);
  assert.match(appJs, /'www\.instagram\.com'/);
  assert.match(appJs, /dialog\\\/oauth/);
  assert.match(appJs, /oauth\\\/authorize/);
  assert.match(appJs, /!url\.username && !url\.password/);
  assert.equal(appJs.includes('access_token='), false);
  assert.equal(appJs.includes('client_secret'), false);
});

test('OAuth callback feedback is bounded and removes callback state from the address bar', () => {
  assert.match(appJs, /\['connected', 'success', 'selection', 'denied', 'error'\]\.includes\(outcome\)/);
  assert.match(appJs, /META_CHANNELS\.has\(provider\)/);
  assert.match(appJs, /window\.history\.replaceState/);
  assert.match(appJs, /consumeOauthReturn\(\);\s*checkAuth\(\)/);
  assert.equal(appJs.includes('params.get(\'error_description\')'), false);
});

test('multiple Meta assets require an explicit selection without exposing credentials', () => {
  assert.match(appJs, /api\('\/channels\/meta-selection'\)/);
  assert.match(appJs, /external_account_id: id/);
  assert.match(appJs, /không tự gắn tất cả Page\/Instagram/);
  assert.match(appJs, /window\.confirm\(`Kết nối/);
});

test('unconfigured channel copy names the actual provider instead of calling every app Meta', () => {
  assert.match(appJs, /`Ứng dụng \$\{providerName\} chưa được cấu hình trên máy chủ\.`/);
  assert.equal(appJs.includes("return 'Ứng dụng Meta chưa được cấu hình trên máy chủ.'"), false);
});

test('channel cards require provider proof before claiming a connection', () => {
  assert.match(appJs, /function hasOfficialConnectionProof\(account\)/);
  assert.match(appJs, /account\?\.credential_state === 'stored_encrypted'/);
  assert.match(appJs, /account\?\.provider_verified_at/);
  assert.match(appJs, /item\.status === 'connected' && allAccountsProven[\s\S]*'connected'/);
  assert.match(appJs, /accountLine\.textContent = `\$\{accountName\} · \$\{status\}`/);
});

test('disconnect is confirmed and restricted to a same-origin API route', () => {
  assert.match(appJs, /window\.confirm\(`/);
  assert.match(appJs, /url\.origin !== window\.location\.origin/);
  assert.match(appJs, /url\.pathname\.startsWith\('\/api\/channels\/connections\/'\)/);
  assert.match(appJs, /method: 'DELETE'/);
});

test('API reads bypass browser cache and channel loading is announced accessibly', () => {
  assert.match(appJs, /cache: 'no-store'/);
  assert.match(html, /id="channel-feedback"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(appJs, /grid\.setAttribute\('aria-busy', 'true'\)/);
});

test('tenant status APIs are explicitly non-cacheable', () => {
  assert.match(occupancyRoute, /router\.get\('\/outbox\/status',[\s\S]*Cache-Control', 'private, no-store'/);
});

test('PMS status only turns green for recent delivery evidence', () => {
  assert.match(appJs, /const BRIDGE_RECENT_SUCCESS_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(appJs, /successAge >= 0[\s\S]*successAge <= BRIDGE_RECENT_SUCCESS_MS/);
  assert.match(appJs, /hasRecentSuccess[\s\S]*'ready'/);
  assert.match(appJs, /PMS cần kiểm tra lại kết nối/);
});

test('focused scheduler keeps delivery, privacy, local backup and retention', () => {
  assert.match(scheduler, /cron\.schedule\('\* \* \* \* \*'/);
  assert.match(scheduler, /deliverSalesOutbox\(\)/);
  assert.match(scheduler, /deliverPrivacyErasureOutbox\(\)/);
  assert.match(scheduler, /await db\.backup\(rawPath\)/);
  assert.match(scheduler, /pragma\('quick_check'/);
  assert.match(scheduler, /scrubExpiredSalesOutbox\(\)/);
  assert.equal(scheduler.includes('backup_webhook_url'), false);
  assert.equal(scheduler.includes('./telegram'), false);
});
