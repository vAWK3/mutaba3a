import { z } from 'zod';
import type { JsonObject } from '../repositories/ports.js';

/**
 * MUT-1240 (epic MUT-1238, plan D5, ADR-470): the context pack a thread carries, so staff need not ask "which screen,
 * which version". An allow-list, never a pass-through:
 *
 *   - only these keys are kept: platform, appVersion, route, screen, lastErrorId, lastRequestIds (at most 5), errorCode, requestId (MUT-1952: the refusal's code and the refused request's id), guideId, feature (MUT-1243: the page or drawer Help was opened from),
 *     plus `plan` and `locale`, which the SERVER sets from its own data (whatever the client sent for them is dropped);
 *   - every string is cut to 200 characters; anything of the wrong type is dropped, never a 422 (the person's message
 *     matters more than a bad context line);
 *   - `null` means the person removed the line: stored as null, and the server adds nothing.
 *
 * The fields never hold amounts, names or document text: none of the allowed keys can carry them by design.
 */
export const CONTEXT_STRING_MAX = 200;
export const CONTEXT_REQUEST_IDS_MAX = 5;

export const SUPPORT_PLATFORMS = ['web', 'ios', 'android'] as const;
export type SupportPlatform = (typeof SUPPORT_PLATFORMS)[number];

const capped = z.string().transform((s) => s.slice(0, CONTEXT_STRING_MAX));
/** MUT-1952: an error code is shouty snake case (ALLOCATION_HELD); anything else is dropped. */
const errorCode = z.string().regex(/^[A-Z0-9_]{1,64}$/);
const optional = <T extends z.ZodTypeAny>(schema: T) => schema.optional().catch(undefined);

const ClientContextSchema = z
  .object({
    platform: optional(z.enum(SUPPORT_PLATFORMS)),
    appVersion: optional(capped),
    route: optional(capped),
    screen: optional(capped),
    lastErrorId: optional(capped),
    lastRequestIds: optional(z.array(z.unknown()).transform((ids) => ids.filter((id): id is string => typeof id === 'string').slice(0, CONTEXT_REQUEST_IDS_MAX).map((id) => id.slice(0, CONTEXT_STRING_MAX)))),
    errorCode: optional(errorCode),
    requestId: optional(capped),
    guideId: optional(capped),
    feature: optional(capped),
  })
  .strip();

export interface SupportContextPack {
  plan?: string;
  locale?: string;
  platform?: SupportPlatform;
  appVersion?: string;
  route?: string;
  screen?: string;
  lastErrorId?: string;
  lastRequestIds?: string[];
  /** MUT-1952: the refusal's error code (`details.reason`, else `code`) when the person asked for help from an error. */
  errorCode?: string;
  /** MUT-1952: the refused request's id (X-Request-Id), so staff find the server's log line. */
  requestId?: string;
  guideId?: string;
  feature?: string;
}

/**
 * The pack to store: `undefined` (nothing sent) → only the server's own lines; `null` → null; an object → its allowed
 * keys plus the server's lines. Anything else (a string, an array) is read as nothing sent.
 */
export function contextPackOf(raw: unknown, server: { plan: string | null; locale: string | null }): SupportContextPack | null {
  if (raw === null) return null;
  const parsed = raw !== undefined && typeof raw === 'object' && !Array.isArray(raw) ? ClientContextSchema.safeParse(raw) : null;
  const client = parsed?.success ? parsed.data : {};
  const pack: SupportContextPack = {};
  for (const [key, value] of Object.entries(client)) if (value !== undefined) (pack as Record<string, unknown>)[key] = value;
  if (server.plan) pack.plan = server.plan.slice(0, CONTEXT_STRING_MAX);
  if (server.locale) pack.locale = server.locale.slice(0, CONTEXT_STRING_MAX);
  return pack;
}

export function contextPackJson(pack: SupportContextPack | null): JsonObject | null {
  return pack ? (JSON.parse(JSON.stringify(pack)) as JsonObject) : null;
}

/** A stored pack read back through the same allow-list (a row written by older code can't widen what is shown). */
export function storedContextPack(stored: unknown): SupportContextPack | null {
  if (stored === null || stored === undefined) return null;
  const s = stored as Record<string, unknown>;
  return contextPackOf(stored, { plan: typeof s.plan === 'string' ? s.plan : null, locale: typeof s.locale === 'string' ? s.locale : null });
}
