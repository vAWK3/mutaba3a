import { describe, expect, it } from 'vitest';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { MOMENTS_CATALOG } from '../moments/catalog.js';
import { resolveLadder } from '../moments/ladder.js';
import { accountantHarness, businessOf, expenseOn, json, person, read, receiptOnExpense, SAME_ORIGIN, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1229 (epic MUT-1222): the feature ladder through the routes: GET /v1/me/prompts/next (legacy) and
 * GET /v1/me/moments/next agree, the ladder only runs with MOMENTS_ENGINE, and the budget and Tips level still decide.
 * The harness's clock is 2026-11-06 09:00 UTC; expenses are dated 2026-11-01 and typed in by hand.
 */
const withOverride = (override: unknown) => ({ engine: true, budget: DEFAULT_MOMENTS_BUDGET, ladder: resolveLadder(MOMENTS_CATALOG, JSON.stringify(override)).ladder });
const ENGINE = { engine: true, budget: DEFAULT_MOMENTS_BUDGET };
/**
 * MUT-1209 (ADR-483): the six catalog tips joined the ladder after these cases were written; at 5 entries a business
 * profile unlocks Malafat, co-owners, Tax Authority and invoicing. The scan cases lock them so they test scan alone.
 */
const LOCK_CATALOG_TIPS = Object.fromEntries(['tip.widgets', 'tip.malafat', 'tip.co_owners', 'tip.tax_authority', 'tip.claude', 'tip.invoicing'].map((id) => [id, { after: ['entries>=999'] }]));

const call = (h: AccountantHarness, method: string, path: string, who: Person, body?: unknown) => h.app.request(path, body === undefined ? { method, headers: who.auth } : json(body, who.auth, method));
const legacy = async (h: AccountantHarness, who: Person, query = 'surface=portal') => (await read(await call(h, 'GET', `/v1/me/prompts/next?${query}`, who))).prompt;
const engineNext = async (h: AccountantHarness, who: Person, query = 'surface=phone') => (await read(await call(h, 'GET', `/v1/me/moments/next?${query}`, who))).moment;

async function setup(moments: typeof ENGINE | undefined, expenses: number, { receipted = 0 }: { receipted?: number } = {}) {
  const h = accountantHarness({ vatPeriodReminders: true, ...(moments ? { moments } : {}) });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  for (let i = 0; i < expenses; i += 1) {
    const id = await expenseOn(h, owner, profileId, `Item ${i}`);
    if (i < receipted) await receiptOnExpense(h, owner, profileId, id);
  }
  await call(h, 'POST', '/v1/me/get-started/dismiss', owner);
  // The usage consent is the first moment of a new person; answered, discovery is what is left.
  const consent = await h.app.request('/v1/me/consents/usage_analytics', json({ version: 2, choice: 'yes', source: 'prompt', surface: 'ios' }, owner.auth, 'PUT'));
  expect(consent.status, await consent.clone().text()).toBe(200);
  // The consent spent today's in-app slot (one a day); two days on, discovery has room again.
  h.setNow(new Date(h.now().getTime() + 2 * 86_400_000));
  return { h, owner, profileId };
}

describe('the feature ladder on GET /v1/me/prompts/next and GET /v1/me/moments/next', () => {
  it('AC5: with the engine on, the legacy route returns the ladder’s choice, the same one moments/next offers', async () => {
    const { h, owner } = await setup(ENGINE, 5);
    expect(await legacy(h, owner)).toEqual({ id: 'scan', key: 'feature.scan', guideId: 'attach-a-receipt-on-the-portal' });
    expect(await engineNext(h, owner, 'surface=portal')).toMatchObject({ id: 'tip.scan', payload: { guideId: 'attach-a-receipt-on-the-portal' } });
  });

  it('AC1: a tip never shows before its prerequisites: scan waits for 8 manual entries when the override says so', async () => {
    const moments = withOverride({ rungs: { ...LOCK_CATALOG_TIPS, 'tip.scan': { after: ['entries>=8'] } } });
    const { h, owner, profileId } = await setup(moments, 5);
    expect(await legacy(h, owner)).toBeNull();
    expect(await engineNext(h, owner, 'surface=portal')).toBeNull();
    for (let i = 0; i < 3; i += 1) await expenseOn(h, owner, profileId, `More ${i}`);
    expect(await legacy(h, owner)).toMatchObject({ id: 'scan' });
    expect(await engineNext(h, owner, 'surface=portal')).toMatchObject({ id: 'tip.scan' });
  });

  it('AC1: the portal tip needs a closed period; the phone’s report of one counts, nothing else does', async () => {
    const { h, owner } = await setup(ENGINE, 0);
    expect(await legacy(h, owner, 'surface=phone')).toBeNull();
    expect(await legacy(h, owner, 'surface=phone&periodReviewedOnPhone=true')).toMatchObject({ id: 'portal' });
    expect(await engineNext(h, owner, 'surface=phone&periodReviewedOnPhone=true')).toMatchObject({ id: 'tip.portal' });
  });

  it('AC2: a feature already used is never tipped: a filed receipt means scan is used', async () => {
    const { h, owner } = await setup(withOverride({ rungs: LOCK_CATALOG_TIPS }), 6, { receipted: 1 });
    // 5 left without a receipt, 5 typed in by hand: scan would be unlocked, but a receipt is filed already.
    expect(await legacy(h, owner)).toBeNull();
    expect(await engineNext(h, owner, 'surface=portal')).toBeNull();
  });

  it('AC2: a browser session means the portal is used, so the portal tip never comes', async () => {
    const { h, owner } = await setup(ENGINE, 0);
    expect(await legacy(h, owner, 'surface=phone&periodReviewedOnPhone=true')).toMatchObject({ id: 'portal' });
    expect((await h.app.request('/v1/sessions', json({ email: owner.email, password: owner.password }, SAME_ORIGIN))).status).toBe(201);
    expect(await legacy(h, owner, 'surface=phone&periodReviewedOnPhone=true')).toBeNull();
  });

  it('AC3: the override reorders the ladder: portal ahead of scan, no release needed', async () => {
    const query = 'surface=phone&periodReviewedOnPhone=true';
    const catalogOrder = await setup(ENGINE, 5);
    expect(await legacy(catalogOrder.h, catalogOrder.owner, query)).toMatchObject({ id: 'scan' });
    const reordered = await setup(withOverride({ order: ['tip.portal'] }), 5);
    expect(await legacy(reordered.h, reordered.owner, query)).toMatchObject({ id: 'portal' });
    expect(await engineNext(reordered.h, reordered.owner, query)).toMatchObject({ id: 'tip.portal' });
  });

  it('AC4: the ladder only picks; the Tips level still decides whether any shows', async () => {
    const { h, owner } = await setup(ENGINE, 5);
    expect(await engineNext(h, owner, 'surface=portal')).toMatchObject({ id: 'tip.scan' });
    await h.app.request('/v1/me/reminders', json({ tipsLevel: 'off' }, owner.auth, 'PUT'));
    expect(await engineNext(h, owner, 'surface=portal')).toBeNull();
    expect(await legacy(h, owner)).toBeNull();
  });

  it('the engine off: catalog order, no ladder, the old rule exactly', async () => {
    const { h, owner } = await setup(undefined, 6, { receipted: 1 });
    // Engine off, the receipt does not matter: 5 left without one is still the scan tip.
    expect(await legacy(h, owner)).toMatchObject({ id: 'scan' });
    expect(await legacy(h, owner, 'surface=phone&periodReviewedOnPhone=true')).toMatchObject({ id: 'scan' });
  });
});
