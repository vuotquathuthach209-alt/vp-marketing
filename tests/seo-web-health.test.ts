import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  clearSeoWebHealthCache,
  getSeoWebHealthStatus,
  getSeoWebsiteTargets,
  resolveSeoWebsiteBaseUrl,
  runSeoWebHealth,
  SeoFetch,
} from '../src/services/seo-web-health';

const page = (url: string) => `<!doctype html>
<html lang="vi"><head>
  <title>Sonder Vietnam - Can ho dich vu va khach san</title>
  <meta name="description" content="Dat phong va can ho dich vu Sonder Vietnam voi thong tin minh bach, vi tri thuan tien va dich vu chuyen nghiep cho ky nghi cua ban.">
  <link rel="canonical" href="${url}">
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage"}</script>
</head><body><h1>Sonder Vietnam</h1></body></html>`;

function validFetch(counter?: { calls: number }): SeoFetch {
  return async (input, init) => {
    counter && (counter.calls += 1);
    assert.equal(init?.method, 'GET');
    assert.equal(init?.redirect, 'manual');
    assert.ok(init?.signal);
    const url = String(input);
    if (url.endsWith('/robots.txt')) {
      return new Response(
        'User-agent: *\nAllow: /\nSitemap: https://sondervn.com/sitemap.xml\nSitemap: https://sondervn.com/tin-tuc-sitemap.xml',
        { status: 200, headers: { 'content-type': 'text/plain' } },
      );
    }
    if (url.endsWith('/sitemap.xml')) {
      return new Response(
        '<urlset><url><loc>https://sondervn.com/</loc></url><url><loc>https://sondervn.com/khach-san</loc></url></urlset>',
        { status: 200, headers: { 'content-type': 'application/xml' } },
      );
    }
    if (url.endsWith('/tin-tuc-sitemap.xml')) {
      return new Response(
        '<urlset><url><loc>https://sondervn.com/tin-tuc</loc></url></urlset>',
        { status: 200, headers: { 'content-type': 'application/xml' } },
      );
    }
    return new Response(page(url), { status: 200, headers: { 'content-type': 'text/html' } });
  };
}

test('SEO monitor is restricted to the canonical Sonder origins and fixed paths', () => {
  assert.equal(resolveSeoWebsiteBaseUrl('https://sondervn.com').origin, 'https://sondervn.com');
  assert.equal(resolveSeoWebsiteBaseUrl('https://www.sondervn.com/').origin, 'https://www.sondervn.com');
  for (const unsafe of [
    'http://sondervn.com',
    'https://evil.example',
    'https://sondervn.com.evil.example',
    'https://sondervn.com:8443',
    'https://user:pass@sondervn.com',
    'https://sondervn.com/custom-path',
    'https://sondervn.com?url=http://127.0.0.1',
  ]) {
    assert.throws(() => resolveSeoWebsiteBaseUrl(unsafe), /SEO/i);
  }

  assert.deepEqual(
    getSeoWebsiteTargets('https://sondervn.com').map((target) => new URL(target.url).pathname),
    ['/robots.txt', '/sitemap.xml', '/tin-tuc-sitemap.xml', '/', '/tin-tuc', '/khach-san', '/apartment', '/khu-vuc/sai-gon'],
  );
});

test('health check reads only technical signals and keeps all eight fixed resources healthy', async () => {
  const report = await runSeoWebHealth({ fetchImpl: validFetch() });
  assert.equal(report.overall, 'healthy');
  assert.deepEqual(report.summary, { checked: 8, ok: 8, warning: 0, error: 0 });
  assert.equal(report.policy.readOnly, true);
  assert.equal(report.policy.autoEdit, false);
  assert.equal(report.policy.autoPublish, false);
  assert.equal(report.policy.rawContentStored, false);
  assert.equal(report.policy.googleContentStored, false);
  assert.equal(JSON.stringify(report).includes('<html'), false, 'raw HTML must not be retained in the report');
  assert.deepEqual(
    report.targets.map((target) => target.key),
    ['robots', 'main_sitemap', 'news_sitemap', 'homepage', 'news', 'hotels', 'apartments', 'saigon_area'],
  );
});

test('robots parser keeps the crawler group when Sitemap appears between its rules', async () => {
  const fallback = validFetch();
  const report = await runSeoWebHealth({
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) {
        return new Response(
          'User-agent: *\nSitemap: https://sondervn.com/sitemap.xml\nDisallow: /\n\nUser-agent: Googlebot\nDisallow: /',
          { status: 200, headers: { 'content-type': 'text/plain' } },
        );
      }
      return fallback(input, init);
    },
  });
  const robots = report.targets.find((target) => target.key === 'robots');
  assert.equal(robots?.status, 'error');
  assert.ok(robots?.issues.some((entry) => entry.code === 'robots_blocks_all'));
  assert.ok(robots?.issues.some((entry) => entry.code === 'robots_blocks_google'));
});

test('page checks honor X-Robots-Tag and flag canonical drift or invalid JSON-LD', async () => {
  const fallback = validFetch();
  const report = await runSeoWebHealth({
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith('/apartment')) {
        const unsafePage = page('https://sondervn.com/').replace(
          '{"@context":"https://schema.org","@type":"WebPage"}',
          '{invalid',
        );
        return new Response(unsafePage, {
          status: 200,
          headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex, nofollow' },
        });
      }
      return fallback(input, init);
    },
  });
  const apartment = report.targets.find((target) => target.key === 'apartments');
  assert.equal(apartment?.status, 'error');
  assert.ok(apartment?.issues.some((entry) => entry.code === 'page_noindex'));
  assert.ok(apartment?.issues.some((entry) => entry.code === 'page_canonical_mismatch'));
  assert.ok(apartment?.issues.some((entry) => entry.code === 'page_invalid_structured_data'));
});

test('redirects and oversized responses fail closed', async () => {
  const redirectReport = await runSeoWebHealth({
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1' } }),
  });
  assert.equal(redirectReport.overall, 'unavailable');
  assert.ok(redirectReport.targets.every((target) => target.issues[0]?.code === 'redirect_blocked'));

  const oversizedReport = await runSeoWebHealth({
    fetchImpl: async () => new Response('x', { status: 200, headers: { 'content-length': '5000' } }),
    maxResponseBytes: 1_024,
  });
  assert.ok(oversizedReport.targets.every((target) => target.issues[0]?.code === 'response_too_large'));
});

test('each fetch has an enforced timeout', async () => {
  // The injected client deliberately ignores AbortSignal. Promise.race in the
  // service must still bound the request instead of trusting client behaviour.
  const hangingFetch: SeoFetch = async () => new Promise(() => {});
  const report = await runSeoWebHealth({ fetchImpl: hangingFetch, timeoutMs: 100 });
  assert.equal(report.overall, 'unavailable');
  assert.ok(report.targets.every((target) => target.issues[0]?.code === 'request_timeout'));
});

test('status endpoint service reuses the short-lived in-memory cache', async () => {
  clearSeoWebHealthCache();
  const counter = { calls: 0 };
  let clock = Date.parse('2026-08-12T00:00:00.000Z');
  const options = {
    fetchImpl: validFetch(counter),
    cacheTtlMs: 60_000,
    now: () => clock,
  };
  const first = await getSeoWebHealthStatus(options);
  clock += 10_000;
  const second = await getSeoWebHealthStatus(options);
  assert.equal(first.cache.hit, false);
  assert.equal(second.cache.hit, true);
  assert.equal(counter.calls, 8);
  clearSeoWebHealthCache();
});

test('SEO web route is authenticated, superadmin-only and GET-only', () => {
  const routeSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'routes', 'seo-web.ts'),
    'utf8',
  );
  assert.match(routeSource, /router\.use\(authMiddleware\)/);
  assert.match(routeSource, /router\.use\(superadminOnly\)/);
  assert.match(routeSource, /router\.get\('\/status'/);
  assert.equal(/router\.(?:post|put|patch|delete)\(/.test(routeSource), false);
  assert.equal(/req\.(?:body|query|params)/.test(routeSource), false);
});
