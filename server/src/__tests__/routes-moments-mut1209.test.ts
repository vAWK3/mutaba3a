import { describe, expect, it } from 'vitest';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { accountantHarness, businessOf, DAY, expenseOn, idem, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1209 (epic MUT-1222): the six catalog tips through GET /v1/me/moments/next, over the memory store. Malafat is the one
 * a plain business owner reaches (an owned business profile, 5 entries); the rest are pure rules in feature-catalog.test.ts.
 */
const ENGINE = { engine: true, budget: DEFAULT_MOMENTS_BUDGET };
const OTHERS = 'consent.usage_analytics,tip.scan,tip.bank_texts,tip.portal,ask.invite_accountant';

async function owner(entries: number, moments: { engine: boolean; budget: typeof DEFAULT_MOMENTS_BUDGET } = ENGINE) {
  const h = accountantHarness({ moments, ownerInvites: true });
  const who = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, who);
  for (let i = 0; i < entries; i += 1) await expenseOn(h, who, profileId, `Item ${String(i)}`);
  return { h, who, profileId };
}

const next = async (h: AccountantHarness, who: Person, surface: 'phone' | 'portal', exclude = OTHERS) => {
  const res = await h.app.request(`/v1/me/moments/next?surface=${surface}&slot=idle&entry=app&exclude=${exclude}`, { headers: who.auth });
  expect(res.status).toBe(200);
  return (await read(res)).moment as { id: string; source: { key?: string }; payload: { guideId?: string | null } } | null;
};

const stop = async (h: AccountantHarness, who: Person, key: string) => {
  const res = await h.app.request(`/v1/me/prompts/${key}/answer`, json({ answer: 'stop' }, { ...who.auth, ...idem() }));
  expect(res.status).toBe(200);
  // The answer spends the week's tip: the next one comes the week after.
  h.setNow(new Date(h.now().getTime() + 8 * DAY));
};

describe('MUT-1209 catalog tips on GET /v1/me/moments/next', () => {
  it('a business owner with 5 entries is offered the Malafat tip, with no guide; 4 entries is too early', async () => {
    const early = await owner(4);
    expect(await next(early.h, early.who, 'portal')).toBeNull();
    const { h, who } = await owner(5);
    const moment = await next(h, who, 'portal');
    expect(moment).toMatchObject({ id: 'tip.malafat', source: { key: 'feature.malafat' }, payload: { guideId: null } });
  });

  it('the co-owner tip comes next on the ladder once Malafat is answered, with its guide', async () => {
    const { h, who } = await owner(5);
    await stop(h, who, 'feature.malafat');
    const moment = await next(h, who, 'portal');
    expect(moment).toMatchObject({ id: 'tip.co_owners', source: { key: 'feature.co-owners' }, payload: { guideId: 'add-a-co-owner' } });
  });

  it('a co-owner invite already sent means the co-owner tip never comes', async () => {
    const { h, who, profileId } = await owner(5);
    const invite = await h.app.request(`/v1/profiles/${profileId}/owner-invites`, json({ email: 'partner@studio.ps' }, { ...who.auth, ...idem() }));
    expect(invite.status).toBe(201);
    await stop(h, who, 'feature.malafat');
    const moment = await next(h, who, 'portal');
    expect(moment?.id).not.toBe('tip.co_owners');
  });

  it('never through the legacy GET /v1/me/prompts/next', async () => {
    const { h, who } = await owner(5);
    const res = await h.app.request('/v1/me/prompts/next?surface=portal', { headers: who.auth });
    expect(res.status).toBe(200);
    expect((await read(res)).prompt).toBeNull();
  });
});
