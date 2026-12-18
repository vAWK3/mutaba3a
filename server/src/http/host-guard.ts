import type { MiddlewareHandler } from 'hono';
import { ApiError } from '../errors.js';

/**
 * MUT-2243 (pen-test hardening, MUT-2232): Host-header injection guard for deployed servers (production, staging).
 * Cloud Run routes by Host, so a request reaches the service only under one of its own names: the portal host (through
 * the front door, which sets the upstream's), the run.app hosts (phones, Malafat, Cloud Scheduler) and the passkey
 * origins. Anything else, and any X-Forwarded-Host naming another host, is refused before a route can build a link
 * from it. /health and /ready answer to any host (probes).
 */
const PROBE_PATHS: ReadonlySet<string> = new Set(['/health', '/ready']);
const RUN_APP_SUFFIX = '.run.app';

export function allowedHostsOf(origins: readonly (string | undefined)[]): Set<string> {
  const hosts = new Set<string>();
  for (const origin of origins) {
    if (!origin) continue;
    try {
      hosts.add(new URL(origin).host.toLowerCase());
    } catch {
      // config already refused a malformed origin
    }
  }
  return hosts;
}

function hostAllowed(host: string, allowed: ReadonlySet<string>): boolean {
  const name = host.trim().toLowerCase();
  if (allowed.has(name)) return true;
  return name.replace(/:\d+$/, '').endsWith(RUN_APP_SUFFIX) && /^[a-z0-9.-]+$/.test(name.replace(/:\d+$/, ''));
}

export function hostGuard(allowed: ReadonlySet<string>): MiddlewareHandler {
  return async (c, next) => {
    if (PROBE_PATHS.has(c.req.path)) return next();
    const host = c.req.header('host');
    const forwarded = c.req.header('x-forwarded-host');
    const bad = (host !== undefined && !hostAllowed(host, allowed)) || (forwarded !== undefined && forwarded.split(',').some((h) => !hostAllowed(h, allowed)));
    if (bad) throw new ApiError('NOT_FOUND', 'Not found');
    await next();
  };
}
