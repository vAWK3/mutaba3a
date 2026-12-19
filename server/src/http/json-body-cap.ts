import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ApiError } from '../errors.js';

/**
 * MUT-2241 (pen-test hardening, MUT-2232): a JSON request body is at most 1 MiB, everywhere, unless its route is listed
 * in JSON_BODY_OVERRIDES. Only JSON bodies are capped here: files and mail arrive as binary or multipart on routes
 * with their own limits (uploads, contact import, cheques, inbound mail), and webhooks keep their smaller ones.
 * The cap holds for a chunked body too (hono's bodyLimit counts the stream), not only for a declared Content-Length.
 */
export const DEFAULT_JSON_BODY_BYTES = 1024 * 1024;

/** Routes whose JSON legitimately runs larger: method, a path pattern (`*` is one segment), the cap in bytes. */
export const JSON_BODY_OVERRIDES: readonly { method: string; pattern: RegExp; maxBytes: number }[] = [
  // Up to 2000 statement row choices (routes/bank-statements.ts ChoicesRequestSchema).
  { method: 'PUT', pattern: /^\/v1\/bank-statements\/reads\/[^/]+\/choices$/, maxBytes: 2 * 1024 * 1024 },
];

const JSON_TYPE = /^application\/(?:[a-z0-9.+-]+\+)?json\b/i;

export function jsonBodyCapFor(method: string, path: string): number {
  const hit = JSON_BODY_OVERRIDES.find((o) => o.method === method && o.pattern.test(path));
  return hit?.maxBytes ?? DEFAULT_JSON_BODY_BYTES;
}

export function jsonBodyCap(): MiddlewareHandler {
  return async (c: Context, next) => {
    const type = c.req.header('content-type') ?? '';
    if (!JSON_TYPE.test(type.trim()) || c.req.method === 'GET' || c.req.method === 'HEAD') return next();
    const maxSize = jsonBodyCapFor(c.req.method, c.req.path);
    return bodyLimit({
      maxSize,
      onError: (ctx) => {
        const err = new ApiError('PAYLOAD_TOO_LARGE', `A request body is at most ${Math.round(maxSize / 1024)} KB`);
        return ctx.json(err.toEnvelope(ctx.get('requestId')), err.status);
      },
    })(c, next);
  };
}
