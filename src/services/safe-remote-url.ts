import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];

function isBlockedIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b, c] = parts;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isBlockedIpv6(address: string): boolean {
  const normalized = address.toLowerCase().split('%')[0];
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) return true;
  if (normalized.startsWith('2001:db8:')) return true;
  const first = Number.parseInt(normalized.split(':')[0] || '0', 16);
  return (
    (first & 0xfe00) === 0xfc00 ||
    (first & 0xffc0) === 0xfe80 ||
    (first & 0xff00) === 0xff00
  );
}

export function isBlockedAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return isBlockedIpv4(address);
  if (family === 6) return isBlockedIpv6(address);
  return true;
}

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

async function resolvePublicAddresses(hostname: string): Promise<Array<{ address: string; family: number }>> {
  const normalized = normalizeHostname(hostname);
  if (normalized === 'localhost' || BLOCKED_HOST_SUFFIXES.some((suffix) => normalized.endsWith(suffix))) {
    throw new Error('private or local hostname is not allowed');
  }
  const literalFamily = net.isIP(normalized);
  const addresses = literalFamily
    ? [{ address: normalized, family: literalFamily }]
    : await dns.promises.lookup(normalized, { all: true, verbatim: true });
  if (!addresses.length) throw new Error('hostname did not resolve');
  if (addresses.some((entry) => isBlockedAddress(entry.address))) {
    throw new Error('private, local or reserved network address is not allowed');
  }
  return addresses;
}

export async function assertSafeRemoteHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try { parsed = new URL(rawUrl); }
  catch { throw new Error('invalid URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('only http and https URLs are allowed');
  if (parsed.username || parsed.password) throw new Error('URL credentials are not allowed');
  if (parsed.port && !['80', '443'].includes(parsed.port)) throw new Error('non-standard URL ports are not allowed');
  await resolvePublicAddresses(parsed.hostname);
  return parsed;
}

const safeLookup = ((hostname: string, options: any, callback: any) => {
  resolvePublicAddresses(hostname)
    .then((addresses) => {
      if (options?.all) return callback(null, addresses);
      const selected = addresses[0];
      callback(null, selected.address, selected.family);
    })
    .catch((error) => callback(error));
}) as any;

/** Agents re-check the address at connection time to resist DNS rebinding. */
export function safeRemoteAgents() {
  return {
    httpAgent: new http.Agent({ lookup: safeLookup }),
    httpsAgent: new https.Agent({ lookup: safeLookup }),
  };
}

export async function fetchSafeRemote(
  rawUrl: string,
  init: RequestInit = {},
): Promise<Response> {
  const parsed = await assertSafeRemoteHttpUrl(rawUrl);
  return fetch(parsed, {
    ...init,
    redirect: 'error',
  });
}
