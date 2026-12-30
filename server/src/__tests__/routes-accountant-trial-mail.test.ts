import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { accountantTrialStageOf } from '../billing/accountant-trial-mail.js';
import { trialExpiresAtOf, trialPilotEndsAtOf } from '../billing/accountant-trial.js';
import type { PushService } from '../push/service.js';
import { accountantHarness, JOB, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1355 (epic MUT-1351, ADR-469): the daily end-of-trial notices for after-pilot trials an accountant gave: a mail and
 * a push 1–3 days before the last day, and 1–3 days after it (Starter). Each stage once per grant; a payer or another
 * live grant is skipped; a pilot trial gets the MUT-1101 series instead, never these.
 */
const PATH = '/jobs/v1/billing/accountant-trial-mail';
const TRIALS = { pilotEndsAt: trialPilotEndsAtOf('2027-02-01'), cohort: 'accountant' };

function fakePush() {
  const notifyUser = vi.fn(async () => ({ sent: 1, failed: 0, removed: 0 }));
  const push: PushService = { enabled: true, notifyUser, sendTest: async () => [] };
  return { push, notifyUser };
}

async function setUp(options: { trials?: typeof TRIALS | null; cohort?: string | null; lastDayStart?: string; days?: number; paymentsOpen?: boolean } = {}) {
  const { push, notifyUser } = fakePush();
  const h = accountantHarness({ accountantProvisioning: true, accountantTrials: options.trials === undefined ? TRIALS : options.trials, push, paymentsOpen: options.paymentsOpen ?? true });
  const accountant = await person(h, { sharing: false });
  const client = await person(h, { sharing: false });
  const startDay = options.lastDayStart ?? '2027-02-10';
  const days = options.days ?? 30;
  const cohort = options.cohort ?? null;
  const grant = await h.store.billing.createGrant({
    id: randomUUID(),
    userId: client.userId,
    organizationId: null,
    tier: 'SOLO',
    reason: `accountant trial ${days}d`,
    grantedBy: 'accountant',
    expiresAt: trialExpiresAtOf(startDay, days),
    at: h.now(),
    cohort,
    referredByUserId: cohort ? accountant.userId : null,
    givenByUserId: accountant.userId,
    audit: [],
  });
  return { h, accountant, client, grant, notifyUser };
}

const run = async (h: AccountantHarness) => read(await h.app.request(PATH, { method: 'POST', headers: JOB }));
const mailsTo = (h: AccountantHarness, email: string) => h.transport.list({ to: email }).filter((m) => m.template.startsWith('accountant-trial'));

describe('accountantTrialStageOf', () => {
  it('is ending 3 to 1 days before the last day, ended 1 to 3 days after, nothing else', () => {
    const at = (iso: string) => new Date(iso);
    // Last day 11 Mar 2027 (UTC+2); 08:00 UTC is 10:00 Jerusalem.
    expect(accountantTrialStageOf('2027-03-11', at('2027-03-07T08:00:00Z'))).toBeNull();
    expect(accountantTrialStageOf('2027-03-11', at('2027-03-08T08:00:00Z'))).toEqual({ stage: 'ending', daysLeft: 3 });
    expect(accountantTrialStageOf('2027-03-11', at('2027-03-10T08:00:00Z'))).toEqual({ stage: 'ending', daysLeft: 1 });
    expect(accountantTrialStageOf('2027-03-11', at('2027-03-11T08:00:00Z'))).toBeNull();
    expect(accountantTrialStageOf('2027-03-11', at('2027-03-12T08:00:00Z'))).toEqual({ stage: 'ended', daysLeft: 0 });
    expect(accountantTrialStageOf('2027-03-11', at('2027-03-14T08:00:00Z'))).toEqual({ stage: 'ended', daysLeft: 0 });
    expect(accountantTrialStageOf('2027-03-11', at('2027-03-15T08:00:00Z'))).toBeNull();
  });
});

describe('POST /jobs/v1/billing/accountant-trial-mail (MUT-1355)', () => {
  it('is 404 while ACCOUNTANT_TRIALS is off', async () => {
    const { h } = await setUp({ trials: null });
    expect((await h.app.request(PATH, { method: 'POST', headers: JOB })).status).toBe(404);
  });

  it('ADR-811: with payments closed it mails and pushes nobody', async () => {
    const { h, client, notifyUser } = await setUp({ paymentsOpen: false });
    h.setNow(new Date('2027-03-08T08:00:00Z'));
    expect((await h.app.request(PATH, { method: 'POST', headers: JOB })).status).toBe(200);
    expect(mailsTo(h, client.email)).toHaveLength(0);
    expect(notifyUser).not.toHaveBeenCalled();
  });

  it('needs the job token', async () => {
    const { h } = await setUp();
    expect((await h.app.request(PATH, { method: 'POST' })).status).toBe(401);
  });

  it('mails and pushes 3 days before the last day, once, naming the plan, the day and the accountant', async () => {
    // A 30-day Solo trial from 10 Feb: its last day is 11 Mar.
    const { h, client, accountant, notifyUser } = await setUp();
    h.setNow(new Date('2027-03-08T08:00:00Z'));
    const summary = await run(h);
    expect(summary).toMatchObject({ checked: 1, due: 1, sent: 1, pushed: 1 });
    const [mail] = mailsTo(h, client.email);
    expect(mail).toMatchObject({ template: 'accountant-trial-ending' });
    expect(mail!.subject).toContain('Pro');
    expect(mail!.text).toContain('?billing=true&step=subscribe');
    const accountantName = (await h.store.users.getById(accountant.userId))!.displayName;
    expect(mail!.text).toContain(accountantName);
    expect(notifyUser).toHaveBeenCalledWith(client.userId, { kind: 'accountant_trial', vars: { days: 3 }, data: { stage: 'ending' } }, expect.any(Date));

    // The next day is still in the window: nothing new is mailed or pushed.
    h.setNow(new Date('2027-03-09T08:00:00Z'));
    expect(await run(h)).toMatchObject({ due: 1, sent: 0, duplicate: 1, pushed: 0 });
    expect(mailsTo(h, client.email)).toHaveLength(1);
    expect(notifyUser).toHaveBeenCalledTimes(1);
  });

  it('tells the person the day after the last day that they are on Starter', async () => {
    const { h, client, notifyUser } = await setUp();
    h.setNow(new Date('2027-03-12T08:00:00Z'));
    expect(await run(h)).toMatchObject({ sent: 1 });
    expect(mailsTo(h, client.email).map((m) => m.template)).toEqual(['accountant-trial-ended']);
    expect(notifyUser).toHaveBeenCalledWith(client.userId, { kind: 'accountant_trial', vars: { days: 0 }, data: { stage: 'ended' } }, expect.any(Date));
  });

  it('skips a person another live grant covers past the trial', async () => {
    const { h, client } = await setUp();
    await h.store.billing.createGrant({ id: randomUUID(), userId: client.userId, organizationId: null, tier: 'BUSINESS', reason: 'operator', expiresAt: null, grantedBy: 'admin', at: h.now(), audit: [] });
    h.setNow(new Date('2027-03-08T08:00:00Z'));
    expect(await run(h)).toMatchObject({ due: 0, skipped: { covered: 1 } });
    expect(mailsTo(h, client.email)).toEqual([]);
  });

  it('never mails a trial given in the pilot (it is a pilot: the MUT-1101 series)', async () => {
    const { h, client } = await setUp({ cohort: 'accountant', lastDayStart: '2026-12-10', days: 60 });
    h.setNow(new Date('2027-02-05T08:00:00Z'));
    expect(await run(h)).toMatchObject({ checked: 0 });
    expect(mailsTo(h, client.email)).toEqual([]);
  });

  it('a lengthened trial is a new grant: the old one is never told it ends', async () => {
    const { h, client, accountant, grant } = await setUp();
    const longer = { ...grant, id: randomUUID(), expiresAt: trialExpiresAtOf('2027-02-10', 40), at: new Date('2027-03-01T08:00:00Z'), givenByUserId: accountant.userId, audit: [] };
    await h.store.billing.replaceGrant(grant.id, longer);
    h.setNow(new Date('2027-03-08T08:00:00Z'));
    expect(await run(h)).toMatchObject({ checked: 0 });
    expect(mailsTo(h, client.email)).toEqual([]);
  });
});
