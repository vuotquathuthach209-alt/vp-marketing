import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const projectRoot = path.resolve(process.cwd());
const read = (file: string) => fs.readFileSync(path.join(projectRoot, file), 'utf8');
const html = read('src/public/index.html');
const appJs = read('src/public/app.js');
const indexTs = read('src/index.ts');
const scheduler = read('src/services/occupancy-scheduler.ts');
const occupancyRoute = read('src/routes/occupancy.ts');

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
  assert.match(appJs, /function showApp\(\) \{\s*resetDashboardData\(\)/);
  assert.match(appJs, /state\.user = null;\s*resetDashboardData\(\);\s*showLogin\(\)/);
  assert.match(appJs, /state\.channels = \[\]/);
  assert.match(appJs, /state\.seo = null/);
  assert.match(appJs, /state\.sessionGeneration \+= 1/);
  assert.match(appJs, /generation !== state\.sessionGeneration/);
});

test('multi-property owners must select one explicit authorized property', () => {
  assert.match(html, /id="login-property"/);
  assert.match(appJs, /PROPERTY_SELECTION_REQUIRED/);
  assert.match(appJs, /hotel_id: Number\(property\.value\)/);
  assert.match(appJs, /option\.textContent = item\.name/);
  assert.match(appJs, /login-email'\)\.addEventListener\('input', resetPropertySelection\)/);
  assert.match(appJs, /function setLoginMode\(mode\) \{\s*resetPropertySelection\(\)/);
  assert.match(appJs, /logout-btn[\s\S]*resetPropertySelection\(\)/);
  assert.equal(appJs.includes('innerHTML = item.name'), false);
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
