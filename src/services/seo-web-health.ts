import * as cheerio from 'cheerio';

export const DEFAULT_SEO_WEBSITE_BASE_URL = 'https://sondervn.com';
export const DEFAULT_SEO_HEALTH_TIMEOUT_MS = 8_000;
export const DEFAULT_SEO_HEALTH_MAX_BYTES = 1_000_000;
export const DEFAULT_SEO_HEALTH_CACHE_TTL_MS = 5 * 60_000;

const APPROVED_HOSTNAMES = new Set(['sondervn.com', 'www.sondervn.com']);

const TARGET_DEFINITIONS = [
  { key: 'robots', label: 'Robots', path: '/robots.txt', kind: 'robots' },
  { key: 'main_sitemap', label: 'Main sitemap', path: '/sitemap.xml', kind: 'sitemap' },
  { key: 'news_sitemap', label: 'Tin tuc sitemap', path: '/tin-tuc-sitemap.xml', kind: 'sitemap' },
  { key: 'homepage', label: 'Homepage', path: '/', kind: 'page' },
  { key: 'news', label: 'Tin tuc', path: '/tin-tuc', kind: 'page' },
  { key: 'hotels', label: 'Khach san', path: '/khach-san', kind: 'page' },
  { key: 'apartments', label: 'Can ho', path: '/apartment', kind: 'page' },
  { key: 'saigon_area', label: 'Khu vuc Sai Gon', path: '/khu-vuc/sai-gon', kind: 'page' },
] as const;

type SeoTargetKind = typeof TARGET_DEFINITIONS[number]['kind'];
export type SeoTargetKey = typeof TARGET_DEFINITIONS[number]['key'];
export type SeoFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface SeoHealthIssue {
  code: string;
  severity: 'warning' | 'error';
  message: string;
}

export interface SeoTargetHealth {
  key: SeoTargetKey;
  label: string;
  kind: SeoTargetKind;
  url: string;
  status: 'ok' | 'warning' | 'error';
  httpStatus: number | null;
  responseMs: number;
  bytes: number;
  signals: Record<string, string | number | boolean | null>;
  issues: SeoHealthIssue[];
}

export interface SeoWebHealthReport {
  generatedAt: string;
  overall: 'healthy' | 'needs_attention' | 'unavailable';
  origin: string;
  policy: {
    readOnly: true;
    fixedFirstPartyTargets: true;
    autoEdit: false;
    autoPublish: false;
    rawContentStored: false;
    googleContentStored: false;
  };
  summary: {
    checked: number;
    ok: number;
    warning: number;
    error: number;
  };
  targets: SeoTargetHealth[];
}

export interface SeoWebHealthResponse extends SeoWebHealthReport {
  cache: {
    hit: boolean;
    ttlSeconds: number;
    expiresAt: string;
  };
}

export interface RunSeoWebHealthOptions {
  baseUrl?: string;
  fetchImpl?: SeoFetch;
  timeoutMs?: number;
  maxResponseBytes?: number;
  now?: () => number;
}

export interface GetSeoWebHealthOptions extends RunSeoWebHealthOptions {
  cacheTtlMs?: number;
  bypassCache?: boolean;
}

class BoundedFetchError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
  }
}

interface CachedReport {
  key: string;
  expiresAt: number;
  report: SeoWebHealthReport;
}

let cachedReport: CachedReport | null = null;
let inFlight: { key: string; promise: Promise<SeoWebHealthReport> } | null = null;

/**
 * The monitor may be pointed at the canonical or www Sonder origin only.
 * Paths, query strings, credentials, non-HTTPS schemes and custom ports fail
 * closed so neither a caller nor a configuration typo can turn it into an
 * arbitrary URL fetcher.
 */
export function resolveSeoWebsiteBaseUrl(
  raw = process.env.SEO_WEBSITE_BASE_URL || DEFAULT_SEO_WEBSITE_BASE_URL,
): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('SEO_WEBSITE_BASE_URL is invalid');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (parsed.protocol !== 'https:' || !APPROVED_HOSTNAMES.has(hostname)) {
    throw new Error('SEO website monitor is restricted to HTTPS sondervn.com');
  }
  if (parsed.username || parsed.password || parsed.port) {
    throw new Error('SEO website monitor does not allow credentials or custom ports');
  }
  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    throw new Error('SEO_WEBSITE_BASE_URL must be an origin without path, query or fragment');
  }

  return new URL(`https://${hostname}/`);
}

export function isApprovedSonderWebsiteUrl(raw: string | URL): boolean {
  try {
    const parsed = raw instanceof URL ? raw : new URL(raw);
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    return parsed.protocol === 'https:'
      && APPROVED_HOSTNAMES.has(hostname)
      && !parsed.username
      && !parsed.password
      && !parsed.port;
  } catch {
    return false;
  }
}

export function getSeoWebsiteTargets(baseUrl?: string): Array<{
  key: SeoTargetKey;
  label: string;
  kind: SeoTargetKind;
  url: string;
}> {
  const base = resolveSeoWebsiteBaseUrl(baseUrl);
  return TARGET_DEFINITIONS.map((target) => {
    const url = new URL(target.path, base);
    if (!isApprovedSonderWebsiteUrl(url)) {
      throw new Error('SEO target escaped the approved Sonder origin');
    }
    return { ...target, url: url.toString() };
  });
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<{ body: string; bytes: number }> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new BoundedFetchError('response_too_large', `Response exceeds ${maxBytes} bytes`);
  }

  if (!response.body) return { body: '', bytes: 0 };

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let body = '';
  let bytes = 0;

  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel('SEO response size limit exceeded');
        throw new BoundedFetchError('response_too_large', `Response exceeds ${maxBytes} bytes`);
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
    return { body, bytes };
  } finally {
    reader.releaseLock();
  }
}

async function fetchBounded(
  fetchImpl: SeoFetch,
  url: string,
  timeoutMs: number,
  maxBytes: number,
): Promise<{ response: Response; body: string; bytes: number }> {
  if (!isApprovedSonderWebsiteUrl(url)) {
    throw new BoundedFetchError('target_not_allowed', 'Only approved Sonder website URLs may be fetched');
  }

  const controller = new AbortController();
  let timedOut = false;
  let rejectTimeout: ((error: Error) => void) | null = null;
  const timeout = new Promise<never>((_resolve, reject) => {
    rejectTimeout = reject;
  });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
    rejectTimeout?.(new BoundedFetchError('request_timeout', `Request exceeded ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    const request = (async () => {
      const response = await fetchImpl(url, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml,text/plain;q=0.9,*/*;q=0.1',
          'User-Agent': 'SonderSEOHealth/1.0 (+https://sondervn.com)',
        },
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        throw new BoundedFetchError('redirect_blocked', 'Redirects are not followed by the SEO health monitor');
      }
      if (!response.ok) {
        await response.body?.cancel();
        return { response, body: '', bytes: 0 };
      }
      const bounded = await readBoundedBody(response, maxBytes);
      return { response, ...bounded };
    })();
    return await Promise.race([request, timeout]);
  } catch (error: any) {
    if (timedOut || error?.name === 'AbortError') {
      throw new BoundedFetchError('request_timeout', `Request exceeded ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function issue(code: string, severity: SeoHealthIssue['severity'], message: string): SeoHealthIssue {
  return { code, severity, message };
}

function inspectRobots(body: string): {
  signals: SeoTargetHealth['signals'];
  issues: SeoHealthIssue[];
} {
  const lines = body
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').trim());
  const userAgents = lines
    .filter((line) => /^user-agent\s*:/i.test(line))
    .map((line) => line.replace(/^user-agent\s*:/i, '').trim().toLowerCase());
  const sitemapUrls = lines
    .filter((line) => /^sitemap\s*:/i.test(line))
    .map((line) => line.replace(/^sitemap\s*:/i, '').trim());
  const hasExternalSitemap = sitemapUrls.some((url) => !isApprovedSonderWebsiteUrl(url));

  let currentAgents: string[] = [];
  let groupHasRules = false;
  let disallowsAll = false;
  let disallowsGoogle = false;
  for (const line of lines) {
    if (!line) {
      currentAgents = [];
      groupHasRules = false;
      continue;
    }
    if (/^user-agent\s*:/i.test(line)) {
      if (groupHasRules) {
        currentAgents = [];
        groupHasRules = false;
      }
      currentAgents.push(line.replace(/^user-agent\s*:/i, '').trim().toLowerCase());
      continue;
    }
    if (/^(?:allow|disallow)\s*:/i.test(line)) groupHasRules = true;
    if (/^disallow\s*:/i.test(line)) {
      const value = line.replace(/^disallow\s*:/i, '').trim();
      if (currentAgents.includes('*') && value === '/') disallowsAll = true;
      if (currentAgents.some((agent) => agent === 'googlebot' || agent === 'googlebot-smartphone') && value === '/') {
        disallowsGoogle = true;
      }
    }
  }

  const issues: SeoHealthIssue[] = [];
  if (!userAgents.length) issues.push(issue('robots_missing_user_agent', 'error', 'robots.txt has no User-agent directive'));
  if (!sitemapUrls.length) issues.push(issue('robots_missing_sitemap', 'warning', 'robots.txt has no Sitemap directive'));
  if (hasExternalSitemap) issues.push(issue('robots_external_sitemap', 'error', 'robots.txt references a non-Sonder sitemap'));
  if (disallowsAll) issues.push(issue('robots_blocks_all', 'error', 'robots.txt blocks all crawlers from the entire site'));
  if (disallowsGoogle) issues.push(issue('robots_blocks_google', 'error', 'robots.txt blocks Googlebot from the entire site'));

  return {
    signals: {
      userAgentDirectives: userAgents.length,
      sitemapDirectives: sitemapUrls.length,
      allCrawlersBlocked: disallowsAll,
      googlebotBlocked: disallowsGoogle,
      externalSitemap: hasExternalSitemap,
    },
    issues,
  };
}

function inspectSitemap(body: string): {
  signals: SeoTargetHealth['signals'];
  issues: SeoHealthIssue[];
} {
  const validRoot = /<(?:urlset|sitemapindex)(?:\s|>)/i.test(body);
  const locations = Array.from(body.matchAll(/<loc(?:\s[^>]*)?>([\s\S]*?)<\/loc>/gi), (match) =>
    match[1].replace(/&amp;/g, '&').trim(),
  );
  let firstParty = 0;
  let external = 0;
  let invalid = 0;
  for (const location of locations) {
    try {
      const parsed = new URL(location);
      if (isApprovedSonderWebsiteUrl(parsed)) firstParty += 1;
      else external += 1;
    } catch {
      invalid += 1;
    }
  }

  const issues: SeoHealthIssue[] = [];
  if (!validRoot) issues.push(issue('sitemap_invalid_xml_root', 'error', 'Sitemap has no urlset or sitemapindex root'));
  if (!locations.length) issues.push(issue('sitemap_empty', 'error', 'Sitemap contains no URL locations'));
  if (external) issues.push(issue('sitemap_external_urls', 'error', 'Sitemap contains non-Sonder URLs'));
  if (invalid) issues.push(issue('sitemap_invalid_urls', 'warning', 'Sitemap contains invalid URL locations'));

  return {
    signals: {
      validRoot,
      locationCount: locations.length,
      firstPartyLocationCount: firstParty,
      externalLocationCount: external,
      invalidLocationCount: invalid,
    },
    issues,
  };
}

function inspectPage(body: string, pageUrl: string, xRobotsTag = ''): {
  signals: SeoTargetHealth['signals'];
  issues: SeoHealthIssue[];
} {
  const $ = cheerio.load(body);
  const title = $('head title').first().text().replace(/\s+/g, ' ').trim();
  const description = $('meta[name="description" i]').first().attr('content')?.trim() || '';
  const canonicalRaw = $('link[rel~="canonical" i]').first().attr('href')?.trim() || '';
  const robots = $('meta[name="robots" i]').first().attr('content')?.toLowerCase() || '';
  const h1Count = $('h1').length;
  const structuredDataCount = $('script[type="application/ld+json" i]').length;
  let validStructuredDataCount = 0;
  $('script[type="application/ld+json" i]').each((_index, element) => {
    try {
      JSON.parse($(element).text());
      validStructuredDataCount += 1;
    } catch {
      // Report invalid JSON-LD below without retaining the source payload.
    }
  });
  let canonical: URL | null = null;
  try {
    if (canonicalRaw) canonical = new URL(canonicalRaw, pageUrl);
  } catch {
    canonical = null;
  }

  const issues: SeoHealthIssue[] = [];
  if (!title) issues.push(issue('page_missing_title', 'error', 'Page has no title'));
  else if (title.length < 15 || title.length > 65) issues.push(issue('page_title_length', 'warning', 'Page title is outside the 15-65 character guardrail'));
  if (!description) issues.push(issue('page_missing_description', 'warning', 'Page has no meta description'));
  else if (description.length < 50 || description.length > 170) issues.push(issue('page_description_length', 'warning', 'Meta description is outside the 50-170 character guardrail'));
  if (!canonicalRaw) issues.push(issue('page_missing_canonical', 'warning', 'Page has no canonical link'));
  else if (!canonical || !isApprovedSonderWebsiteUrl(canonical)) issues.push(issue('page_invalid_canonical', 'error', 'Canonical does not point to an approved Sonder website URL'));
  else if (!/^https:\/\//i.test(canonicalRaw)) issues.push(issue('page_relative_canonical', 'warning', 'Canonical should be an absolute HTTPS URL'));
  else {
    const expected = new URL(pageUrl);
    const normalizedPath = (value: string) => value.replace(/\/+$/, '') || '/';
    if (canonical.origin !== expected.origin || normalizedPath(canonical.pathname) !== normalizedPath(expected.pathname)) {
      issues.push(issue('page_canonical_mismatch', 'warning', 'Canonical points to a different Sonder page'));
    }
  }
  const metaNoindex = /(?:^|[,\s])noindex(?:$|[,\s])/i.test(robots);
  const headerNoindex = /(?:^|[,\s])noindex(?:$|[,\s])/i.test(xRobotsTag);
  if (metaNoindex || headerNoindex) issues.push(issue('page_noindex', 'error', 'Page is marked noindex'));
  if (h1Count === 0) issues.push(issue('page_missing_h1', 'warning', 'Page has no H1'));
  else if (h1Count > 1) issues.push(issue('page_multiple_h1', 'warning', 'Page has multiple H1 elements'));
  if (structuredDataCount === 0) issues.push(issue('page_missing_structured_data', 'warning', 'Page has no JSON-LD structured data'));
  else if (validStructuredDataCount !== structuredDataCount) {
    issues.push(issue('page_invalid_structured_data', 'warning', 'Page contains invalid JSON-LD'));
  }

  return {
    signals: {
      titleLength: title.length,
      descriptionLength: description.length,
      canonicalPresent: Boolean(canonicalRaw),
      canonicalFirstParty: Boolean(canonical && isApprovedSonderWebsiteUrl(canonical)),
      noindex: metaNoindex || headerNoindex,
      xRobotsTagPresent: Boolean(xRobotsTag),
      h1Count,
      structuredDataCount,
      validStructuredDataCount,
    },
    issues,
  };
}

function targetStatus(issues: SeoHealthIssue[]): SeoTargetHealth['status'] {
  if (issues.some((entry) => entry.severity === 'error')) return 'error';
  if (issues.length) return 'warning';
  return 'ok';
}

async function inspectTarget(
  target: ReturnType<typeof getSeoWebsiteTargets>[number],
  fetchImpl: SeoFetch,
  timeoutMs: number,
  maxBytes: number,
  now: () => number,
): Promise<SeoTargetHealth> {
  const startedAt = now();
  try {
    const fetched = await fetchBounded(fetchImpl, target.url, timeoutMs, maxBytes);
    const responseMs = Math.max(0, now() - startedAt);
    if (!fetched.response.ok) {
      const issues = [issue('http_error', 'error', `Website returned HTTP ${fetched.response.status}`)];
      return {
        ...target,
        status: 'error',
        httpStatus: fetched.response.status,
        responseMs,
        bytes: 0,
        signals: {},
        issues,
      };
    }

    const inspected = target.kind === 'robots'
      ? inspectRobots(fetched.body)
      : target.kind === 'sitemap'
        ? inspectSitemap(fetched.body)
        : inspectPage(fetched.body, target.url, fetched.response.headers.get('x-robots-tag') || '');
    return {
      ...target,
      status: targetStatus(inspected.issues),
      httpStatus: fetched.response.status,
      responseMs,
      bytes: fetched.bytes,
      signals: inspected.signals,
      issues: inspected.issues,
    };
  } catch (error: any) {
    const code = error instanceof BoundedFetchError ? error.code : 'fetch_failed';
    return {
      ...target,
      status: 'error',
      httpStatus: null,
      responseMs: Math.max(0, now() - startedAt),
      bytes: 0,
      signals: {},
      issues: [issue(code, 'error', error?.message || 'Website check failed')],
    };
  }
}

export async function runSeoWebHealth(options: RunSeoWebHealthOptions = {}): Promise<SeoWebHealthReport> {
  const targets = getSeoWebsiteTargets(options.baseUrl);
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = Math.max(100, options.timeoutMs ?? DEFAULT_SEO_HEALTH_TIMEOUT_MS);
  const maxBytes = Math.max(1_024, options.maxResponseBytes ?? DEFAULT_SEO_HEALTH_MAX_BYTES);
  const now = options.now || Date.now;
  const generatedAt = now();
  const results = await Promise.all(
    targets.map((target) => inspectTarget(target, fetchImpl, timeoutMs, maxBytes, now)),
  );
  const summary = {
    checked: results.length,
    ok: results.filter((target) => target.status === 'ok').length,
    warning: results.filter((target) => target.status === 'warning').length,
    error: results.filter((target) => target.status === 'error').length,
  };
  const allUnavailable = results.every((target) => target.httpStatus === null);

  return {
    generatedAt: new Date(generatedAt).toISOString(),
    overall: allUnavailable ? 'unavailable' : summary.warning || summary.error ? 'needs_attention' : 'healthy',
    origin: resolveSeoWebsiteBaseUrl(options.baseUrl).origin,
    policy: {
      readOnly: true,
      fixedFirstPartyTargets: true,
      autoEdit: false,
      autoPublish: false,
      rawContentStored: false,
      googleContentStored: false,
    },
    summary,
    targets: results,
  };
}

export function clearSeoWebHealthCache(): void {
  cachedReport = null;
  inFlight = null;
}

export async function getSeoWebHealthStatus(
  options: GetSeoWebHealthOptions = {},
): Promise<SeoWebHealthResponse> {
  const base = resolveSeoWebsiteBaseUrl(options.baseUrl);
  const cacheTtlMs = Math.max(1_000, options.cacheTtlMs ?? DEFAULT_SEO_HEALTH_CACHE_TTL_MS);
  const now = options.now || Date.now;
  const checkedAt = now();
  const key = `${base.origin}|${options.timeoutMs ?? DEFAULT_SEO_HEALTH_TIMEOUT_MS}|${options.maxResponseBytes ?? DEFAULT_SEO_HEALTH_MAX_BYTES}`;

  if (!options.bypassCache && cachedReport?.key === key && cachedReport.expiresAt > checkedAt) {
    return {
      ...cachedReport.report,
      cache: {
        hit: true,
        ttlSeconds: Math.ceil(cacheTtlMs / 1_000),
        expiresAt: new Date(cachedReport.expiresAt).toISOString(),
      },
    };
  }

  let reportPromise: Promise<SeoWebHealthReport>;
  if (!options.bypassCache && inFlight?.key === key) {
    reportPromise = inFlight.promise;
  } else {
    reportPromise = runSeoWebHealth({ ...options, baseUrl: base.toString() });
    if (!options.bypassCache) inFlight = { key, promise: reportPromise };
  }

  try {
    const report = await reportPromise;
    const expiresAt = checkedAt + cacheTtlMs;
    if (!options.bypassCache) cachedReport = { key, expiresAt, report };
    return {
      ...report,
      cache: {
        hit: false,
        ttlSeconds: Math.ceil(cacheTtlMs / 1_000),
        expiresAt: new Date(expiresAt).toISOString(),
      },
    };
  } finally {
    if (inFlight?.promise === reportPromise) inFlight = null;
  }
}
