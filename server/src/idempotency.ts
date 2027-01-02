import { createHash } from 'node:crypto';
import type { Context, MiddlewareHandler, Next } from 'hono';
import type { AppEnv, AuthContext } from './auth/middleware.js';
import { isPlanLimitBody } from './billing/plan-limit.js';
import { ApiError } from './errors.js';
import type { IdempotencyClaim, IntegrationProvider, LedgerStore, UserIdempotencyClaim } from './repositories/ports.js';

/**
 * Idempotent financial writes (plan §11, §14.2, G4).
 *
 * Every POST that changes ledger state must carry `Idempotency-Key`. The
 * middleware claims (organization, key) before the handler runs:
 *   new         → run the handler, persist its status+body as the outcome
 *   replay      → return the persisted outcome, with `Idempotent-Replayed: true`
 *   mismatch    → 422 IDEMPOTENCY_KEY_REUSED (same key, different request)
 *   in_progress → 409 OPERATION_IN_PROGRESS (a concurrent request owns it)
 *
 * A 5xx releases the key so the client may retry; 2xx and 4xx are final, but for the refusals `runIdempotent` lists.
 * The fingerprint covers method, path and body, so the same key cannot be
 * replayed against a different operation. The body counts by meaning, not
 * bytes (MUT-199): see `requestFingerprint`.
 */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
const KEY_REUSED = 'This Idempotency-Key was already used with a different request';
const KEY_RE = /^[A-Za-z0-9_\-:.]{8,128}$/;

/** The request's Idempotency-Key, validated. Exported for a route that runs `runIdempotent` itself (MUT-764: a replay must never carry the claim code). */
export function requireKey(c: Context<AppEnv>, operation: string): string {
  const key = c.req.header(IDEMPOTENCY_HEADER);
  if (!key) throw new ApiError('IDEMPOTENCY_KEY_REQUIRED', `${IDEMPOTENCY_HEADER} header is required for ${operation}`);
  if (!KEY_RE.test(key)) {
    throw new ApiError('VALIDATION_FAILED', `${IDEMPOTENCY_HEADER} must be 8–128 characters of [A-Za-z0-9_-:.]`);
  }
  return key;
}

/**
 * A claim with no answer for this long belongs to a request that died. An issue waits at most about 130 s (its turn for
 * the Tax Authority's token, then ISSUE_WITH_ALLOCATION_TX_OPTIONS), and one still alive after this can't write twice: the document's key is unique.
 */
export const ABANDONED_AFTER_MS = 5 * 60_000;

export interface ClaimOps {
  claim(args: { key: string; operation: string; fingerprint: string; at: Date }): Promise<IdempotencyClaim | UserIdempotencyClaim>;
  complete(args: { key: string; responseStatus: number; responseBody: unknown; at: Date }): Promise<void>;
  fail(args: { key: string; at: Date }): Promise<void>;
}

/** What one idempotent attempt produced: an HTTP-style status and the body a replay returns. */
export interface IdempotentOutcome {
  status: number;
  body: unknown;
  /** Refused for now with nothing done: the key is released, so the same request can be sent again with it. */
  refusedForNow?: boolean;
}

/**
 * The claim → run → complete-or-fail state machine, free of any framework (MUT-436, review R4/OV4): the Hono
 * middlewares below and the MCP write tools both run it. `fingerprints` are tried in order, the first being the
 * current one; a later one only matches a key stored under it (the pre-MUT-199 byte fingerprint).
 *   new         → run; a 5xx, a 429, a 409 PLAN_LIMIT or a 409 PERIOD_CLOSED releases the key (nothing was done), any other status is stored and replays
 *   replay      → the stored outcome, `replayed: true`
 *   mismatch    → 422 IDEMPOTENCY_KEY_REUSED
 *   in_progress → 409 OPERATION_IN_PROGRESS
 * A thrown error releases the key and rethrows: callers that want a refusal stored return it as an outcome instead.
 */
export async function runIdempotent(
  ops: ClaimOps,
  input: { key: string; operation: string; fingerprints: readonly [string, ...string[]]; now: Date; completedAt?: () => Date },
  run: () => Promise<IdempotentOutcome>,
): Promise<IdempotentOutcome & { replayed: boolean }> {
  const { key, operation, now } = input;
  let claim = await ops.claim({ key, operation, fingerprint: input.fingerprints[0], at: now });
  // Comparing is all a claim does to an existing key, so a later fingerprint has no other effect.
  for (const fingerprint of input.fingerprints.slice(1)) {
    if (claim.kind !== 'mismatch' || fingerprint === input.fingerprints[0]) break;
    claim = await ops.claim({ key, operation, fingerprint, at: now });
  }

  switch (claim.kind) {
    case 'mismatch':
      throw new ApiError('IDEMPOTENCY_KEY_REUSED', KEY_REUSED);
    case 'in_progress':
      throw new ApiError('OPERATION_IN_PROGRESS', 'A request with this Idempotency-Key is still being processed');
    case 'replay':
      return { status: claim.record.responseStatus ?? 200, body: claim.record.responseBody, replayed: true };
    case 'new':
      break;
  }

  let outcome: IdempotentOutcome;
  try {
    outcome = await run();
  } catch (err) {
    await ops.fail({ key, at: now });
    throw err;
  }
  // A 5xx or a 429 means nothing was done: release the key so the same request can be sent again with it (MUT-255
  // review). Every other answer, 4xx included, is the request's final one and replays as such.
  // MUT-731 (TD-340): a plan's refusal (409 PLAN_LIMIT) did nothing either: released, so the same key succeeds after an
  // upgrade or the monthly reset instead of replaying the refusal for ever.
  // MUT-2824: a refusal because an earlier attempt recorded other details is about the key, not this request's answer.
  // MUT-2591: Makhzan's monthly limit is the same: nothing was made, and a bigger plan opens it.
  // MUT-2832: a closed month saved nothing, and the person may reopen it from the form and press Save again.
  // MUT-2869: an unpaid business's refusal too: the same key succeeds once the bill is paid.
  if (outcome.status >= 500 || outcome.status === 429 || outcome.refusedForNow === true || (outcome.status === 402 && isLapsedBody(outcome.body)) || (outcome.status === 409 && (isPlanLimitBody(outcome.body) || isMonthlyLimitBody(outcome.body) || isPeriodClosedBody(outcome.body) || isEarlierAccessBody(outcome.body))) || (outcome.status === 422 && isKeyReusedBody(outcome.body))) {
    await ops.fail({ key, at: now });
  } else {
    await ops.complete({ key, responseStatus: outcome.status, responseBody: outcome.body, at: (input.completedAt ?? (() => now))() });
  }
  return { status: outcome.status, body: outcome.body, replayed: false };
}

/** MUT-2781: "this person was here before" sent nothing; the confirmed send carries the same key with another body. */
const isEarlierAccessBody = (body: unknown): boolean => (body as { error?: { details?: { reason?: unknown } | null } } | null)?.error?.details?.reason === 'EARLIER_ACCESS';

const isLapsedBody = (body: unknown): boolean => (body as { error?: { code?: unknown } } | null)?.error?.code === 'SUBSCRIPTION_LAPSED';

const isPeriodClosedBody = (body: unknown): boolean => (body as { error?: { code?: unknown } } | null)?.error?.code === 'PERIOD_CLOSED';

const isKeyReusedBody = (body: unknown): boolean => (body as { error?: { code?: unknown } } | null)?.error?.code === 'IDEMPOTENCY_KEY_REUSED';

/** MUT-2591: Makhzan refused a request because the month's are used up (routes/document-requests.ts). */
const isMonthlyLimitBody = (body: unknown): boolean => (body as { error?: { details?: { reason?: unknown } | null } } | null)?.error?.details?.reason === 'MONTHLY_LIMIT';

/**
 * The claim/next()/complete-or-fail flow every idempotent write follows,
 * regardless of what it's partitioned by (organization or user, MUT-131).
 * [ops] already closes over that partition key.
 */
async function withIdempotency(c: Context<AppEnv>, next: Next, operation: string, claimKey: string, ops: ClaimOps) {
  const body = await c.req.raw.clone().text();
  const fingerprint = requestFingerprint(c.req.method, c.req.path, body);
  // A key stored before MUT-199 carries the byte fingerprint; a byte-identical replay of it must still replay.
  c.set('requestFingerprint', fingerprint);
  const legacy = byteFingerprint(c.req.method, c.req.path, body);

  const outcome = await runIdempotent(ops, { key: claimKey, operation, fingerprints: [fingerprint, legacy], now: c.get('now')(), completedAt: () => c.get('now')() }, async () => {
    await next();
    const res = c.res;
    if (res.status >= 500 || res.status === 429) return { status: res.status, body: null };
    const text = await res.clone().text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed, refusedForNow: c.get('refusedForNow') === true };
  });
  if (outcome.replayed) {
    c.header('Idempotent-Replayed', 'true');
    return c.json(outcome.body as object, outcome.status as 200);
  }
  return undefined;
}

/**
 * What makes two requests "the same" for a key (MUT-199): method, path and the body's meaning. A JSON body is
 * re-serialised with sorted keys and no insignificant whitespace or escaping, so the phone widget's Swift encoding
 * (random key order, `\/`) and the app's Dart encoding of one capture match. Array order still counts. A body that is
 * not JSON counts byte for byte. Numbers go through a double; the API sends money as strings, so no amount is affected.
 */
export function requestFingerprint(method: string, path: string, body: string): string {
  return sha256(`${method}\n${path}\n${canonicalBody(body)}`);
}

function byteFingerprint(method: string, path: string, body: string): string {
  return sha256(`${method}\n${path}\n${body}`);
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function canonicalBody(body: string): string {
  if (!body) return body;
  try {
    return canonicalJson(JSON.parse(body));
  } catch {
    return body;
  }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

/** The claims of one profile's writes. */
function organizationClaims(store: LedgerStore, organizationId: string, takesOver = false): ClaimOps {
  return {
    claim: (args) => store.idempotency.claim({ organizationId, ...args, ...(takesOver ? { staleBefore: new Date(args.at.getTime() - ABANDONED_AFTER_MS) } : {}) }),
    complete: (args) => store.idempotency.complete({ organizationId, ...args }),
    fail: (args) => store.idempotency.fail({ organizationId, ...args }),
  };
}

/** `takesOver` (MUT-2829): a request that died without an answer is run again under its key. Only for a route that finds what the first run wrote. */
export function idempotent(store: LedgerStore, operation: string, { takesOver = false }: { takesOver?: boolean } = {}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const key = requireKey(c, operation);
    const auth = c.get('auth');
    return withIdempotency(c, next, operation, claimKeyFor(auth, key), organizationClaims(store, auth.organization.id, takesOver));
  };
}

/**
 * MUT-1822: the optional key on a connected app's own door (its service token: no person, no API key). The claim belongs
 * to the connected profile (`partnerTenant`, which must run first) under the app's own name, so neither another tenant nor
 * another app with the same key ever sees the answer. Without the header nothing changes.
 */
export function partnerIdempotentWhenKeyed(store: LedgerStore, operation: string): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.req.header(IDEMPOTENCY_HEADER) === undefined) return next();
    const key = requireKey(c, operation);
    const tenant = c.get('partnerTenant');
    if (!tenant) throw new ApiError('NOT_FOUND', 'Not found');
    return withIdempotency(c, next, operation, partnerClaimKey(tenant.provider, key), organizationClaims(store, tenant.organization.id));
  };
}

/**
 * MUT-2389: [idempotent] where the key is optional, for writes that released phone builds and the portal send without
 * one. The phone's Collections outbox sends one and replays after a lost answer; without the header nothing changes.
 */
export function idempotentWhenKeyed(store: LedgerStore, operation: string): MiddlewareHandler<AppEnv> {
  const keyed = idempotent(store, operation);
  return async (c, next) => (c.req.header(IDEMPOTENCY_HEADER) === undefined ? next() : keyed(c, next));
}

/**
 * MUT-131: the same contract as [idempotent], for a route with no
 * organization at all (POST /v1/inbox) — partitioned by the signed-in
 * person instead. No `claimKeyFor`-style hashing needed: the userId column
 * already fully isolates one person's claims, since there's no second
 * principal (an API key has no identity, MUT-66) it could ever collide with.
 */
export function identityIdempotent(store: LedgerStore, operation: string): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const key = requireKey(c, operation);
    const userId = c.get('identity').user.id;
    return withIdempotency(c, next, operation, key, {
      claim: (args) => store.userIdempotency.claim({ userId, ...args }),
      complete: (args) => store.userIdempotency.complete({ userId, ...args }),
      fail: (args) => store.userIdempotency.fail({ userId, ...args }),
    });
  };
}

/**
 * The key a write is claimed under (MUT-42 brief §2). A session's keys live in
 * its user's namespace, so Malafat's GET /v1/operations/{key} can never return
 * a session's stored response, and the two principals never collide on a key.
 * API keys keep the bare key, as before.
 */
export function claimKeyFor(auth: AuthContext, key: string): string {
  // MUT-1176: a device's keys are its own: never another device's, nor its owner's.
  if (auth.kind === 'session' && auth.device) return deviceClaimKey(auth.device.id, key);
  return auth.kind === 'session' ? sessionClaimKey(auth.user.id, key) : key;
}

/** `p:` + SHA-256 of app and key: a partner app's own namespace within a profile, apart from API keys' bare keys. */
export function partnerClaimKey(provider: IntegrationProvider, key: string): string {
  return `p:${createHash('sha256').update(`${provider}\n${key}`).digest('hex')}`;
}

/** `s:` + SHA-256 of user and key: 66 characters, so it fits the existing 128-character column. Reaching it from another principal would take the session's own key and user id. */
export function sessionClaimKey(userId: string, key: string): string {
  return `s:${createHash('sha256').update(`${userId}\n${key}`).digest('hex')}`;
}

/** MUT-1176: `d:` + SHA-256 of device and key. Also the document's `requestKey`, so no other caller's retry finds a device's sale. */
export function deviceClaimKey(deviceId: string, key: string): string {
  return `d:${createHash('sha256').update(`${deviceId}\n${key}`).digest('hex')}`;
}

/**
 * What a recording route stores beside the money it wrote (`clientRequestKey`, 64 characters): half says whose key and
 * for what, half says the request's details (MUT-2824).
 */
export interface RequestKey {
  value: string;
  /** The half that is the same whatever the details: what an earlier attempt is looked up by. */
  prefix: string;
  /** The key alone, as stored before MUT-2824: it says nothing about the details. */
  legacy: string;
}

function requestKey(c: Context<AppEnv>, kind: 'payment' | 'apply'): RequestKey | null {
  const key = c.req.header(IDEMPOTENCY_HEADER);
  if (!key) return null;
  const legacy = sha256(`${claimKeyFor(c.get('auth'), key)}\n${kind}`);
  const prefix = legacy.slice(0, 32);
  const details = c.get('requestFingerprint');
  return { value: details ? prefix + details.slice(0, 32) : legacy, prefix, legacy };
}

/** MUT-1015 (ADR-373): what a person's apply stores on its allocation rows, as `paymentRequestKey` does on a payment. */
export function applyRequestKey(c: Context<AppEnv>): RequestKey | null {
  return requestKey(c, 'apply');
}

/**
 * MUT-709: what a payment-recording route stores as `Payment.clientRequestKey`. A 5xx releases the claim, so a retry
 * of a request whose payment did commit runs the handler again; the route finds that payment by this key's `prefix` and
 * answers with it instead of recording a second one. Derived from the claim key, so one principal never matches another's.
 */
export function paymentRequestKey(c: Context<AppEnv>): RequestKey | null {
  return requestKey(c, 'payment');
}

/**
 * MUT-2824: the earlier attempt that recorded this must have been the same request; otherwise the person would be told
 * their new details were saved. `runIdempotent` releases the key on this refusal, so the first details still find it.
 */
export function assertSameRequest(request: RequestKey | null, recordedKey: string | null | undefined): void {
  if (!request || !recordedKey || recordedKey === request.value || recordedKey === request.legacy) return;
  throw new ApiError('IDEMPOTENCY_KEY_REUSED', KEY_REUSED);
}
