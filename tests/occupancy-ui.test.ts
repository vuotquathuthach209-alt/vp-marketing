import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const projectRoot = path.resolve(process.cwd());
const html = fs.readFileSync(path.join(projectRoot, 'src/public/index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(projectRoot, 'src/public/app.js'), 'utf8');
const scheduler = fs.readFileSync(path.join(projectRoot, 'src/services/scheduler.ts'), 'utf8');

test('Phase 0 sidebar exposes only the occupancy workflow and admin escape hatches', () => {
  const nav = html.match(/<nav[^>]*id="sidebar-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(nav, 'sidebar navigation must exist');

  const tabs = Array.from(nav.matchAll(/data-tab="([^"]+)"/g), match => match[1]);
  assert.deepEqual(tabs, ['occupancy', 'room-images', 'hotels', 'settings', 'dashboard']);

  const adminStart = nav.indexOf('class="nav-admin hidden');
  assert.ok(adminStart > 0, 'admin navigation must start hidden');
  const primary = nav.slice(0, adminStart);
  const admin = nav.slice(adminStart);
  assert.deepEqual(
    Array.from(primary.matchAll(/data-tab="([^"]+)"/g), match => match[1]),
    ['occupancy', 'room-images'],
  );
  assert.ok(admin.includes('data-tab="hotels"'));
  assert.ok(admin.includes('data-tab="settings"'));
  assert.ok(admin.includes('data-tab="dashboard"'));
});

test('focused mode freezes every legacy automation scheduler by default', () => {
  assert.match(scheduler, /process\.env\.OCCUPANCY_DESK_MODE \|\| 'true'/);
  assert.match(scheduler, /cron\.schedule\('\* \* \* \* \*', runOccupancyBridgeJobs\);/);
  const guard = scheduler.indexOf("if (occupancyDeskMode)");
  const legacyPosts = scheduler.indexOf('processDuePosts().catch', guard);
  assert.ok(guard >= 0 && legacyPosts > guard);
  assert.match(scheduler.slice(guard, legacyPosts), /return;/);
});

test('legacy panels remain available in source while Occupancy Desk is the default', () => {
  for (const panel of ['dashboard', 'compose', 'analytics', 'otadb', 'settings']) {
    assert.match(html, new RegExp(`data-panel="${panel}"`));
  }
  assert.match(html, /data-panel="occupancy"/);
  assert.match(appJs, /switchTab\('occupancy'\)/);
});

test('Revenue Inbox loads only aggregate tenant-scoped outbox status', () => {
  assert.match(appJs, /api\('\/occupancy\/outbox\/status'\)/);
  assert.match(appJs, /\['queued', 'processing', 'sent', 'failed'\]/);

  const panel = html.match(/<section data-panel="occupancy"[\s\S]*?<\/section>/)?.[0];
  assert.ok(panel);
  for (const piiField of ['guest_name', 'guest_phone', 'guest_email', 'message_excerpt']) {
    assert.equal(panel.includes(piiField), false);
  }
});
