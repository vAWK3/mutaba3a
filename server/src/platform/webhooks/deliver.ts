import type { Logger } from '../../logger.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { TokenBox } from '../../jurisdictions/il/tax-authority/token-box.js';
import { postToPublicHost, type OutboundResult } from '../../security/outbound.js';
import type { DueWebhook } from './records.js';
import { signatureOf, SIGNATURE_HEADER } from './sign.js';

/**
 * MUT-1783 (ADR-519 d7): pushes the partner outbox to the apps that registered an address: a poke with ids and a version,
 * so an app reads again; never a value. The feed (GET /partner/v1/{provider}/events) stays the way to catch up.
 *
 * Each due event is leased before it is sent, so two runs at once send it once; a run that dies leaves it to the next.
 */
export const WEBHOOK_POLICY = {
  /** After the 1st, 2nd, 3rd and 4th failure; then every hour. */
  retryMinutes: [1, 5, 15, 60],
  giveUpHours: 72,
  leaseMs: 2 * 60_000,
  batch: 50,
  parallel: 5,
  timeoutMs: 5_000,
  /** How long the secret before the current one still signs. */
  overlapMs: 24 * 3_600_000,
} as const;

const HOUR = 3_600_000;

/** When to try again after the `attempts`-th failure; null = give up. */
export function nextAttemptAfter(attempts: number, queuedAt: Date, now: Date): Date | null {
  const minutes = WEBHOOK_POLICY.retryMinutes[attempts - 1] ?? 60;
  const next = new Date(now.getTime() + minutes * 60_000);
  return next.getTime() - queuedAt.getTime() > WEBHOOK_POLICY.giveUpHours * HOUR ? null : next;
}

/** The whole notice. No amount, name or value ever joins it: the app re-reads what changed. */
export function webhookBody(event: DueWebhook): string {
  return JSON.stringify({ id: String(event.seq), type: event.type, profileId: event.organizationId, version: event.version, ...(event.entityId ? { entityId: event.entityId } : {}), at: event.createdAt.toISOString() });
}

/** The secrets at rest: sealed under a key derived from the session pepper, for this use alone. */
export const webhookBox = (pepper: string) => new TokenBox(pepper, 'mutaba3a/partner-webhook-secrets/v1');

export type PostWebhook = (url: string, body: string, headers: Record<string, string>, timeoutMs: number) => Promise<OutboundResult>;

export interface WebhookDeps {
  store: Pick<LedgerStore, 'partnerEvents'>;
  box: TokenBox;
  logger: Pick<Logger, 'info' | 'warn'>;
  now: () => Date;
  post?: PostWebhook;
}

export interface DeliveryCounts {
  delivered: number;
  failed: number;
  dead: number;
}

export class WebhookDelivery {
  private readonly post: PostWebhook;

  constructor(private readonly deps: WebhookDeps) {
    this.post = deps.post ?? postToPublicHost;
  }

  /** Sends what is due, `organizationId`'s only when named, until nothing is due or `until` has come. */
  async run(options: { until: Date; organizationId?: string }): Promise<DeliveryCounts> {
    const counts: DeliveryCounts = { delivered: 0, failed: 0, dead: 0 };
    const { store, now } = this.deps;
    while (now() < options.until) {
      const at = now();
      const due = await store.partnerEvents.claimDue({ at, leaseUntil: new Date(at.getTime() + WEBHOOK_POLICY.leaseMs), limit: WEBHOOK_POLICY.batch, ...(options.organizationId ? { organizationId: options.organizationId } : {}) });
      for (let i = 0; i < due.length; i += WEBHOOK_POLICY.parallel) {
        for (const outcome of await Promise.all(due.slice(i, i + WEBHOOK_POLICY.parallel).map((event) => this.send(event)))) counts[outcome] += 1;
      }
      if (due.length < WEBHOOK_POLICY.batch) break;
    }
    return counts;
  }

  /** Best effort, right after a change: the job sends whatever this did not. */
  soon(organizationId: string): void {
    void this.run({ until: new Date(this.deps.now().getTime() + 10_000), organizationId }).catch((err: unknown) => this.deps.logger.warn({ err, organizationId }, 'partner webhook: the immediate send failed; the job will send it'));
  }

  private async send(event: DueWebhook): Promise<keyof DeliveryCounts> {
    const { store, box, logger, now } = this.deps;
    const at = now();
    const sealed = [event.webhookSecret, ...(event.webhookPreviousSecret && event.webhookPreviousUntil && event.webhookPreviousUntil > at ? [event.webhookPreviousSecret] : [])];
    const secrets = sealed.map((s) => box.open(s)).filter((s): s is string => s !== null);
    const body = webhookBody(event);
    const result: OutboundResult =
      secrets.length === 0
        ? { ok: false, status: null, reason: 'secret_unreadable' }
        : await this.post(event.webhookUrl, body, { 'content-type': 'application/json', 'user-agent': 'MTB3A-Webhooks/1', [SIGNATURE_HEADER]: signatureOf(secrets, body, at) }, WEBHOOK_POLICY.timeoutMs);
    const done = now();
    if (result.ok) {
      await store.partnerEvents.pushed({ seq: event.seq, at: done, status: result.status });
      return 'delivered';
    }
    const nextAttemptAt = nextAttemptAfter(event.attempts, event.queuedAt, done);
    await store.partnerEvents.pushFailed({ seq: event.seq, at: done, status: result.status, error: result.reason, nextAttemptAt });
    logger[nextAttemptAt ? 'info' : 'warn']({ seq: event.seq, provider: event.provider, integrationId: event.integrationId, status: result.status, reason: result.reason, attempts: event.attempts }, nextAttemptAt ? 'partner webhook failed; will retry' : 'partner webhook given up');
    return nextAttemptAt ? 'failed' : 'dead';
  }
}
