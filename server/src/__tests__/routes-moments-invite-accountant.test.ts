import { describe, expect, it } from 'vitest';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { accountantHarness, businessOf, DAY, expenseOn, json, person, read, shared, T0, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-609 (epic MUT-1222): `ask.invite_accountant` through GET /v1/me/moments/next and POST /v1/me/moments/events, over the
 * memory store. The harness clock starts at 2026-11-06; each test moves it where the rule under test needs it (a MONTHLY
 * profile: the November period ends on the 30th, the October one ended on the 31st).
 */
const ENGINE = { engine: true, budget: DEFAULT_MOMENTS_BUDGET };
const AT_PERIOD_END = new Date('2026-11-27T09:00:00Z');
const MID_PERIOD = new Date('2026-11-16T09:00:00Z');
const OTHERS = 'consent.usage_analytics,tip.scan,tip.bank_texts,tip.portal,tip.widgets,tip.malafat,tip.co_owners,tip.tax_authority,tip.claude,tip.invoicing';

async function setup(entries = 20) {
  const h = accountantHarness({ vatPeriodReminders: true, moments: ENGINE });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  expect((await h.app.request(`/v1/profiles/${profileId}/reporting-rhythm`, json({ kind: 'MONTHLY' }, owner.auth, 'PUT'))).status).toBe(200);
  for (let i = 0; i < entries; i += 1) await expenseOn(h, owner, profileId, `Item ${String(i)}`);
  return { h, owner, profileId };
}

const next = async (h: AccountantHarness, who: Person, profileId: string | null) => {
  const query = `surface=phone&slot=idle&entry=app&exclude=${OTHERS}${profileId ? `&profileId=${profileId}` : ''}`;
  const res = await h.app.request(`/v1/me/moments/next?${query}`, { headers: who.auth });
  expect(res.status).toBe(200);
  return (await read(res)).moment as { id: string; payload: { profileId?: string } } | null;
};

const answer = (h: AccountantHarness, who: Person, profileId: string, value: 'later' | 'accept' | 'stop' | 'ignored') =>
  h.app.request('/v1/me/moments/events', json({ events: [{ clientEventId: `evt-${Math.random().toString(36).slice(2, 12)}`, momentId: 'ask.invite_accountant', kind: 'answered', answer: value, channel: 'phone', at: h.now().toISOString(), profileId }] }, who.auth));

describe('ask.invite_accountant eligibility on the server', () => {
  it('is offered at a period end on an owned Business profile with 20 entries, with the profile in its payload', async () => {
    const { h, owner, profileId } = await setup();
    h.setNow(AT_PERIOD_END);
    expect(await next(h, owner, profileId)).toMatchObject({ id: 'ask.invite_accountant', payload: { profileId } });
  });

  it('is not offered with 19 entries', async () => {
    const { h, owner, profileId } = await setup(19);
    h.setNow(AT_PERIOD_END);
    expect(await next(h, owner, profileId)).toBeNull();
  });

  it('is not offered in the middle of the period', async () => {
    const { h, owner, profileId } = await setup();
    h.setNow(MID_PERIOD);
    expect(await next(h, owner, profileId)).toBeNull();
  });

  it('is offered in the first 10 days of the next period', async () => {
    const { h, owner, profileId } = await setup();
    h.setNow(new Date('2026-12-08T09:00:00Z'));
    expect((await next(h, owner, profileId))?.id).toBe('ask.invite_accountant');
    h.setNow(new Date('2026-12-12T09:00:00Z'));
    expect(await next(h, owner, profileId)).toBeNull();
  });

  it('never in the account’s first 7 days', async () => {
    const { h, owner, profileId } = await setup();
    // 2026-11-09: three days after sign-up, inside the October period's first 10 days, so only the age rule refuses it.
    h.setNow(new Date(T0.getTime() + 3 * DAY));
    expect(await next(h, owner, profileId)).toBeNull();
    h.setNow(new Date(T0.getTime() + 3 * DAY));
  });

  it('is not offered on a profile shared with an accountant', async () => {
    const { h, owner, profileId } = await setup();
    h.setNow(AT_PERIOD_END);
    expect((await next(h, owner, profileId))?.id).toBe('ask.invite_accountant');
    await shared(h, owner, profileId);
    expect(await next(h, owner, profileId)).toBeNull();
  });

  it('is not offered on the personal profile, or with no profile named', async () => {
    const { h, owner } = await setup();
    h.setNow(AT_PERIOD_END);
    expect(await next(h, owner, owner.personalId)).toBeNull();
    expect(await next(h, owner, null)).toBeNull();
  });

  it('is offered within 2 days after a period download, and not 3 days after', async () => {
    const { h, owner, profileId } = await setup();
    // No filing period, so only the download can open it. The memory audit log stamps rows with the real clock: the harness follows it.
    expect((await h.app.request(`/v1/profiles/${profileId}/reporting-rhythm`, json({ kind: 'UNSURE' }, owner.auth, 'PUT'))).status).toBe(200);
    await h.store.audit.append({ organizationId: profileId, actorType: 'USER', actorId: owner.userId, action: 'period.downloaded', entityType: 'organization', entityId: profileId, metadata: { type: 'report' }, requestId: null });
    h.setNow(new Date(Date.now() + 3_600_000));
    expect((await next(h, owner, profileId))?.id).toBe('ask.invite_accountant');
    h.setNow(new Date(Date.now() + 3 * DAY));
    expect(await next(h, owner, profileId)).toBeNull();
  });
});

describe('the three answers, through POST /v1/me/moments/events', () => {
  it('Not now hides it until the next period', async () => {
    const { h, owner, profileId } = await setup();
    h.setNow(AT_PERIOD_END);
    expect((await answer(h, owner, profileId, 'later')).status).toBe(200);
    expect(await next(h, owner, profileId)).toBeNull();
    // Hidden for 30 days (to 27 Dec): still hidden on the 26th, back in the next period's closing days.
    h.setNow(new Date('2026-12-26T09:00:00Z'));
    expect(await next(h, owner, profileId)).toBeNull();
    h.setNow(new Date('2026-12-28T09:00:00Z'));
    expect((await next(h, owner, profileId))?.id).toBe('ask.invite_accountant');
  });

  it('I don’t have an accountant ends it for good, and period-status keeps the answer for the quiet row', async () => {
    const { h, owner, profileId } = await setup();
    h.setNow(AT_PERIOD_END);
    expect((await answer(h, owner, profileId, 'stop')).status).toBe(200);
    h.setNow(new Date('2027-05-27T09:00:00Z'));
    expect(await next(h, owner, profileId)).toBeNull();
    const status = await read(await h.app.request(`/v1/profiles/${profileId}/period-status`, { headers: owner.auth }));
    expect(status.prompts.inviteAccountant).toMatchObject({ due: false, lastAnswer: 'stop' });
  });

  it('at most 3 offers ever: the third Not now ends it', async () => {
    const { h, owner, profileId } = await setup();
    const month = (m: string) => new Date(`2026-${m}-27T09:00:00Z`);
    for (const m of ['11', '12']) {
      h.setNow(month(m));
      expect((await next(h, owner, profileId))?.id).toBe('ask.invite_accountant');
      await answer(h, owner, profileId, 'later');
    }
    h.setNow(new Date('2027-01-27T09:00:00Z'));
    expect((await next(h, owner, profileId))?.id).toBe('ask.invite_accountant');
    await answer(h, owner, profileId, 'later');
    h.setNow(new Date('2027-02-27T09:00:00Z'));
    expect(await next(h, owner, profileId)).toBeNull();
  });

  it('a close without an answer (ignored) spends one of the three offers and hides it a period', async () => {
    const { h, owner, profileId } = await setup();
    h.setNow(AT_PERIOD_END);
    await answer(h, owner, profileId, 'ignored');
    expect(await next(h, owner, profileId)).toBeNull();
    const status = await read(await h.app.request(`/v1/profiles/${profileId}/period-status`, { headers: owner.auth }));
    expect(status.prompts.inviteAccountant).toMatchObject({ timesShown: 1, lastAnswer: 'ignored' });
  });
});
