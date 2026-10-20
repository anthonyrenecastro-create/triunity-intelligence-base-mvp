import { lookup } from 'node:dns/promises';
import type {
  AdapterContext,
  AdapterResult,
  Capability,
  ConnectionConfig,
  ConnectionKind,
  ConnectivityAdapter,
} from '../types.js';

const MAX_RESPONSE_BYTES = 1_000_000;

function isPrivateIp(ip: string): boolean {
  if (ip.includes(':')) {
    const v = ip.toLowerCase();
    return v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
  }
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return true;
  const [a, b] = parts;
  return a === 10 || a === 127 || a === 0
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 169 && b === 254)
    || (a === 100 && b >= 64 && b <= 127);
}

/**
 * SSRF guard: adapters may only call public http(s) targets. Hostnames are
 * resolved and every resulting address is checked against private ranges.
 */
export async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`Blocked URL protocol: ${url.protocol}`);
  }
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error(`Blocked internal host: ${host}`);
  }
  const addresses = await lookup(host, { all: true }).catch(() => [] as Array<{ address: string }>);
  for (const { address } of addresses) {
    if (isPrivateIp(address)) {
      throw new Error(`Blocked private address for host: ${host}`);
    }
  }
  return url;
}

async function fetchWithTimeout(url: URL, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Redirects are not followed: a public URL must not bounce the adapter
    // to an internal target.
    return await fetch(url, { ...init, signal: controller.signal, redirect: 'manual' });
  } finally {
    clearTimeout(timer);
  }
}

export class RestAdapter implements ConnectivityAdapter {
  readonly kind: ConnectionKind = 'rest';

  public async healthCheck(config: ConnectionConfig, ctx: AdapterContext): Promise<{ healthy: boolean; detail?: string }> {
    if (!config.baseUrl) return { healthy: false, detail: 'No baseUrl configured' };
    try {
      const url = await assertPublicUrl(config.baseUrl);
      const res = await fetchWithTimeout(url, { method: 'GET' }, ctx.timeoutMs);
      return { healthy: res.status < 500, detail: `HTTP ${res.status}` };
    } catch (err: any) {
      return { healthy: false, detail: err.message || 'Health check failed' };
    }
  }

  public async discover(config: ConnectionConfig, _ctx: AdapterContext): Promise<Capability[]> {
    const declared = (config.settings?.capabilities as Capability[] | undefined) || [];
    return declared.map(c => ({ ...c, connectionId: config.id }));
  }

  public async invoke(config: ConnectionConfig, capability: Capability, input: Record<string, unknown>, ctx: AdapterContext): Promise<AdapterResult> {
    const started = Date.now();
    const provenance = {
      connectionId: config.id,
      capabilityId: capability.id,
      executedAt: new Date().toISOString(),
      latencyMs: 0,
      source: config.baseUrl || config.id,
    };
    try {
      if (!config.baseUrl) throw new Error('Connection has no baseUrl');
      if (!capability.route) throw new Error(`Capability ${capability.id} has no REST route`);

      const pathKeys = new Set([...capability.route.path.matchAll(/\{(\w+)\}/g)].map(m => m[1]));
      const path = capability.route.path.replace(/\{(\w+)\}/g, (_m, key) => encodeURIComponent(String(input[key] ?? '')));
      const url = await assertPublicUrl(new URL(path, config.baseUrl).toString());
      const method = capability.route.method.toUpperCase();

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'triunity-uicl/1.0',
      };
      if (config.authEnvRef) {
        const secret = ctx.secret(config.authEnvRef);
        if (secret) headers['Authorization'] = `Bearer ${secret}`;
      }

      let body: string | undefined;
      if (method === 'GET' || method === 'HEAD') {
        for (const [k, v] of Object.entries(input)) {
          if (!pathKeys.has(k)) url.searchParams.set(k, String(v));
        }
      } else {
        const payload: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(input)) {
          if (!pathKeys.has(k)) payload[k] = v;
        }
        body = JSON.stringify(payload);
      }

      const res = await fetchWithTimeout(url, { method, headers, body }, ctx.timeoutMs);
      const text = await res.text();
      if (text.length > MAX_RESPONSE_BYTES) throw new Error('Response exceeded the 1MB limit');

      let data: unknown = text;
      try { data = JSON.parse(text); } catch { /* plain-text response */ }

      provenance.latencyMs = Date.now() - started;
      if (!res.ok) {
        return { ok: false, data, provenance, error: `HTTP ${res.status}` };
      }
      return { ok: true, data, provenance };
    } catch (err: any) {
      provenance.latencyMs = Date.now() - started;
      return { ok: false, data: null, provenance, error: err.message || 'REST invoke failed' };
    }
  }
}
