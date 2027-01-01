import type { Logger } from '../../logger.js';
import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { usageEvent } from '../../usage/event.js';
import type { UsagePlan } from '../../usage/kinds.js';
import { usageMonthOf } from '../../usage/month.js';
import { usageStampFor } from '../../usage/plan-of.js';
import { usageWeekOf } from '../../usage/week.js';
import type { AiLimitWindow } from './gate.js';
import { POSTHOG_CAPTURE_URL } from './posthog-events.js';
import { silentFor } from '../../reviewers.js';

/**
 * MUT-1647 (Basel 2026-12-14): `ai_read_limit_reached {plan, window}`, once per payer per window. AI reads run in jobs, so
 * a client never sees most refusals: the API says it. The "once" is the usage ledger's: the first refusal of a window
 * records an `AI_LIMIT_HIT` whose entity key is `<subjectKey>:<window>:<period>`, and the unique (kind, entityKey) makes
 * the next one a duplicate that sends nothing. The event carries the plan and the window only: no person, no amount, no
 * text. The default sink is a log line; PostHog plugs in behind the server telemetry gate (index.ts).
 */
export interface AiLimitReachedEvent {
  plan: UsagePlan;
  window: AiLimitWindow;
}

export interface AiLimitEvents {
  aiReadLimitReached(event: AiLimitReachedEvent): void;
}

export function loggedAiLimitEvents(logger: Logger): AiLimitEvents {
  return { aiReadLimitReached: (event) => logger.info({ event: 'ai_read_limit_reached', ...event }, 'ai_read_limit_reached') };
}

type LimitStore = Pick<LedgerStore, 'billing' | 'memberships' | 'organizations' | 'integrations' | 'planLimits' | 'usage'>;

/** Records the refusal and, the first time in its window, sends the event. Never throws: it must not touch the read. */
export async function noteAiLimitReached(deps: { store: LimitStore; events: AiLimitEvents | undefined }, input: { organization: Organization; window: AiLimitWindow; now: Date }): Promise<void> {
  if (!deps.events) return;
  try {
    const stamp = await usageStampFor(deps.store, { organization: input.organization, principal: { kind: 'job' }, actorUserId: null }, input.now);
    const period = input.window === 'week' ? usageWeekOf(input.now) : usageMonthOf(input.now);
    const hit = usageEvent(stamp, { kind: 'AI_LIMIT_HIT', detail: input.window === 'week' ? 'WEEK' : 'MONTH', entityKey: `${stamp.subjectKey}:${input.window}:${period}`, organizationId: input.organization.id }, input.now);
    if ((await deps.store.usage.record(hit, null)).kind !== 'recorded') return;
    const events = deps.events;
    silentFor(input.organization.id, () => events.aiReadLimitReached({ plan: stamp.plan, window: input.window }));
  } catch {
    // A failed note is a missing data point, never a failed read.
  }
}

/** `ai_read_limit_reached` to PostHog, behind the server telemetry gate. Only `plan`, `window` and `environment` are copied. */
export function posthogAiLimitEvents(options: { key: string; environment: string; fetchImpl?: typeof fetch; warn: (message: string) => void }): AiLimitEvents {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    aiReadLimitReached(event: AiLimitReachedEvent): void {
      const body = JSON.stringify({ api_key: options.key, event: 'ai_read_limit_reached', distinct_id: 'mtb3a-api', properties: { plan: event.plan, window: event.window, environment: options.environment, $process_person_profile: false } });
      void doFetch(POSTHOG_CAPTURE_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        .then((res) => { if (!res.ok) options.warn(`ai_read_limit_reached: PostHog answered ${res.status}`); })
        .catch(() => options.warn('ai_read_limit_reached: PostHog could not be reached'));
    },
  };
}
