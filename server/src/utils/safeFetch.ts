import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * fetch() for URLs that come from outside (admin feed URLs, catalog image links).
 * Only https, never private/loopback/link-local addresses (SSRF guard), bounded time and size.
 */
export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
  /** Accept plain http as well (only for well-known public APIs we call ourselves). */
  allowHttp?: boolean;
}

function isPrivateIPv4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function isPrivateIPv6(ip: string): boolean {
  const v = ip.toLowerCase();
  if (v === '::1' || v === '::') return true;
  if (v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')) {
    return true;
  }
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  return mapped ? isPrivateIPv4(mapped[1]) : false;
}

async function assertPublicUrl(raw: string, allowHttp: boolean): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Not a valid URL.');
  }
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
    throw new Error('Only https:// URLs are allowed.');
  }
  if (url.username || url.password) throw new Error('URLs with credentials are not allowed.');

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await dns.lookup(host, { all: true });
  if (addresses.length === 0) throw new Error(`Could not resolve ${host}.`);
  for (const { address, family } of addresses) {
    if ((family === 4 && isPrivateIPv4(address)) || (family === 6 && isPrivateIPv6(address))) {
      throw new Error('That address points to a private network and is blocked.');
    }
  }
  return url;
}

async function readLimited(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new Error(`Response is larger than ${Math.round(maxBytes / 1024)} KB.`);
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`Response is larger than ${Math.round(maxBytes / 1024)} KB.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export interface SafeFetchResult {
  status: number;
  contentType: string;
  body: Buffer;
}

export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const { timeoutMs = 15_000, maxBytes = 8 * 1024 * 1024, headers = {}, allowHttp = false } = options;
  let current = rawUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    const url = await assertPublicUrl(current, allowHttp);
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': 'TaanaCatalogBot/1.0 (+catalog sync)', Accept: '*/*', ...headers },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`Redirect without a location (HTTP ${res.status}).`);
      current = new URL(location, url).toString();
      continue;
    }
    const body = await readLimited(res, maxBytes);
    return { status: res.status, contentType: res.headers.get('content-type') ?? '', body };
  }
  throw new Error('Too many redirects.');
}

export async function safeFetchJson<T>(rawUrl: string, options: SafeFetchOptions = {}): Promise<T> {
  const result = await safeFetch(rawUrl, { maxBytes: 3 * 1024 * 1024, ...options });
  if (result.status < 200 || result.status >= 300) throw new Error(`HTTP ${result.status} from ${new URL(rawUrl).host}`);
  try {
    return JSON.parse(result.body.toString('utf8')) as T;
  } catch {
    throw new Error('The response is not valid JSON.');
  }
}

export async function safeFetchImage(rawUrl: string, options: SafeFetchOptions = {}): Promise<Buffer> {
  const result = await safeFetch(rawUrl, options);
  if (result.status < 200 || result.status >= 300) throw new Error(`Image download failed (HTTP ${result.status}).`);
  if (!/^image\//i.test(result.contentType) && result.contentType !== '') {
    throw new Error(`The link is not an image (${result.contentType}).`);
  }
  if (result.body.length < 200) throw new Error('The image is empty.');
  return result.body;
}
