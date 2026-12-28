import { createHmac, randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppEnv } from '../../auth/middleware.js';
import { ApiError } from '../../errors.js';
import { runIdempotent } from '../../idempotency.js';
import type { LedgerStore } from '../../repositories/ports.js';
import type { SetupCaller } from './door.js';

/**
 * MUT-2505: what every setup change goes through, after its rights and confirmation checks (so a replay is never read
 * past them): the Idempotency-Key, the business's write lease, and the group's version.
 */
export const SETUP_LEASE_MS = 30_000;

const stable = (value: unknown): string =>
  value === null || typeof value !== 'object'
    ? JSON.stringify(value ?? null)
    : Array.isArray(value)
      ? `[${value.map(stable).join(',')}]`
      : `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`).join(',')}}`;

/** Keyed, so a version or a stored fingerprint can't be used to guess a bank account or an ID number. */
const hmac = (pepper: string, purpose: string, value: unknown) => createHmac('sha256', pepper).update(`setup-${purpose}\0${stable(value)}`).digest('base64url').slice(0, 32);

export const setupVersion = (pepper: string, values: unknown): string => hmac(pepper, 'version', values);

/** Read inside the lease: a stale `If-Match` answers with the group as it is now (no full IDs or employee numbers). */
export function assertVersion(expected: string, current: string, values: unknown): void {
  if (expected !== current) throw new ApiError('CONFLICT', 'This was changed since you read it', { reason: 'VERSION_MISMATCH', current: { version: current, values } });
}

export interface SetupWrite {
  store: LedgerStore;
  pepper: string;
  organizationId: string;
  /** The person's Identity uid: one person's key never answers another's. */
  uid: string;
  operation: string;
  key: string;
  /** Everything the change is made of, `If-Match` and the target included. */
  request: unknown;
  now: Date;
}

/** Runs the change once per key, one setup write at a time per business. A refusal is thrown, which frees the key. */
export async function setupWrite<T>(c: Context<AppEnv>, write: SetupWrite, run: () => Promise<{ status: ContentfulStatusCode; body: T }>): Promise<{ status: ContentfulStatusCode; body: T }> {
  const { store, organizationId, now } = write;
  const outcome = await runIdempotent(
    {
      claim: (a) => store.idempotency.claim({ organizationId, ...a }),
      complete: (a) => store.idempotency.complete({ organizationId, ...a }),
      fail: (a) => store.idempotency.fail({ organizationId, ...a }),
    },
    { key: `setup:${write.uid}:${write.key}`, operation: write.operation, fingerprints: [hmac(write.pepper, 'request', write.request)], now },
    async () => {
      const holder = randomUUID();
      if (!(await store.businessSetup.takeWriteLease({ organizationId, holder, at: now, until: new Date(now.getTime() + SETUP_LEASE_MS) }))) {
        throw new ApiError('OPERATION_IN_PROGRESS', 'Another change to this business is being saved; send it again');
      }
      try {
        return await run();
      } finally {
        await store.businessSetup.releaseWriteLease({ organizationId, holder });
      }
    },
  );
  if (outcome.replayed) c.header('Idempotent-Replayed', 'true');
  return { status: outcome.status as ContentfulStatusCode, body: outcome.body as T };
}

/** Who changed which section, through which app, and the field names. Never a value. */
export function setupActor(caller: SetupCaller, section: 'business' | 'people' | 'money') {
  return {
    actorType: caller.person.userId ? ('USER' as const) : ('SYSTEM' as const),
    actorId: caller.person.userId,
    via: caller.provider,
    context: { section, uid: caller.person.claims.uid },
  };
}
