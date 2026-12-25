import type { MiddlewareHandler } from 'hono';
import { ApiError } from '../errors.js';
import { isViaFrontDoor } from '../auth/sessions.js';

/**
 * MUT-2233 (pen-test hardening, MUT-2232): /admin, /jobs and /openapi.json are not for the public internet.
 * The front door (Cloudflare Worker) refuses them at the edge; this is the server's own copy of that rule, for the
 * case the Worker is stale or bypassed: a request that proves it came through the front door never reaches them.
 * Operators, Cloud Scheduler and Cloud Tasks call the service directly (no front-door token), so they are untouched.
 * Keep in step with server/infrastructure/frontdoor/worker/front-door.js.
 */
const CLOSED_PATH = /^\/(?:admin|jobs|engine)(?:\/|$)|^\/openapi\.json\/?$/;

export function isClosedToPublic(pathname: string): boolean {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  return CLOSED_PATH.test(path.replace(/\/{2,}/g, '/').toLowerCase());
}

export function edgeClosedPaths(frontDoorToken: string | undefined): MiddlewareHandler {
  return async (c, next) => {
    if (frontDoorToken && isClosedToPublic(c.req.path) && isViaFrontDoor((name) => c.req.header(name), frontDoorToken)) {
      throw new ApiError('NOT_FOUND', 'Not found');
    }
    await next();
  };
}
