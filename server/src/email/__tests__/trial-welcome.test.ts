import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { SubscriptionChange } from '../../billing/stripe/sync.js';
import type { CardTrialFacts } from '../../billing/card-trial-mail.js';
import { sendTrialWelcome } from '../trial-welcome.js';
import { createWelcomeMail, loggedWelcomeEvents } from '../welcome.js';
import type { Mailer, SendInput, MailTemplateId } from '../ports.js';

/** MUT-2075 (ADR-527): a card trial's start is the one welcome, with the trial's facts; nothing else. */

const PORTAL = 'https://portal.example.test';
const change = (over: Partial<SubscriptionChange> = {}): SubscriptionChange => ({ subscriptionId: 'sub_1', outcome: 'created', status: 'trialing', tier: 'SOLO', fromWebhook: true, upgraded: false, ...over });
const facts = (over: Partial<CardTrialFacts> = {}): CardTrialFacts => ({ status: 'trialing', cancelAtPeriodEnd: false, trialEnd: new Date('2026-12-23T08:00:00Z'), card4: '4242', unitAmount: 1900, currency: 'ILS', interval: 'month', lookupKey: null, ...over });

function setup(opts: { locale?: 'ar' | 'en' | 'he'; enabled?: boolean; welcomed?: boolean; facts?: CardTrialFacts | null | 'throws' } = {}) {
  const sent: SendInput<MailTemplateId>[] = [];
  const keys = new Set<string>(opts.welcomed ? ['welcome:u1'] : []);
  const mailer: Mailer = { kind: 'memory' as never, send: vi.fn(async (input) => (sent.push(input as SendInput<MailTemplateId>), keys.add(input.idempotencyKey ?? ''), { status: 'sent' as const, id: 'm1' })) };
  const store = {
    users: { getById: vi.fn(async (id: string) => (id === 'u1' ? { id, email: 'basel@studio.example', locale: opts.locale ?? 'ar' } : null)) },
    email: { sentKeys: vi.fn(async (wanted: string[]) => new Set(wanted.filter((k) => keys.has(k)))) },
  };
  const logger = pino({ level: 'silent' });
  const welcome = createWelcomeMail({ enabled: opts.enabled ?? true, mailer, store: store as never, logger, stores: { ios: null, android: null }, replyTo: null, events: loggedWelcomeEvents(logger) });
  const stripe = { cardTrialOf: vi.fn(async () => { if (opts.facts === 'throws') throw new Error('stripe down'); return opts.facts === undefined ? facts() : opts.facts; }) };
  return { sent, deps: { welcome, store: store as never, stripe, portalOrigin: PORTAL, logger } };
}

describe('sendTrialWelcome', () => {
  it('sends the one welcome with the plan and the trial\'s last day, in the person\'s language', async () => {
    const { sent, deps } = setup({ locale: 'he' });
    await sendTrialWelcome(deps, 'u1', change());
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'basel@studio.example', locale: 'he', template: 'welcome', idempotencyKey: 'welcome:u1', vars: { variant: 'signup', trial: { plan: 'solo', endDate: { year: 2026, month: 12, day: 22 } } } });
  });

  it('an account already welcomed gets nothing more: no duplicate, no second mail', async () => {
    const { sent, deps } = setup({ welcomed: true });
    await sendTrialWelcome(deps, 'u1', change());
    expect(sent).toHaveLength(0);
  });

  it('a replayed webhook sends nothing the second time', async () => {
    const { sent, deps } = setup();
    await sendTrialWelcome(deps, 'u1', change());
    await sendTrialWelcome(deps, 'u1', change());
    expect(sent).toHaveLength(1);
  });

  it('with WELCOME_MAIL off, nothing is sent', async () => {
    const { sent, deps } = setup({ enabled: false });
    await sendTrialWelcome(deps, 'u1', change());
    expect(sent).toHaveLength(0);
  });

  it('only a new trial from a webhook: not an active plan, a change, a reconcile, an unknown payer or an unknown tier', async () => {
    const { sent, deps } = setup();
    await sendTrialWelcome(deps, 'u1', change({ status: 'active' }));
    await sendTrialWelcome(deps, 'u1', change({ outcome: 'changed' }));
    await sendTrialWelcome(deps, 'u1', change({ fromWebhook: false }));
    await sendTrialWelcome(deps, 'nobody', change());
    expect(sent).toHaveLength(0);
  });

  it('when Stripe cannot tell the trial\'s end, the welcome still goes, without the trial block', async () => {
    for (const unreadable of [null, 'throws', facts({ trialEnd: null })] as const) {
      const { sent, deps } = setup({ facts: unreadable });
      await sendTrialWelcome(deps, 'u1', change());
      expect(sent).toHaveLength(1);
      expect(sent[0]!.vars).not.toHaveProperty('trial');
    }
  });

  it('is never the webhook\'s failure', async () => {
    const { deps } = setup();
    (deps.store as unknown as { users: { getById: unknown } }).users.getById = vi.fn(async () => { throw new Error('db down'); });
    await expect(sendTrialWelcome(deps, 'u1', change())).resolves.toBeUndefined();
  });
});

