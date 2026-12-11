import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, expenseOn, json, person, read, receiptOnExpense, signedIn, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-611 (ADR-384): GET /v1/me/prompts/next. The harness's clock is 2026-11-06 09:00 UTC; expenses are dated 2026-11-01
 * (this month, the profile's current period) and typed in by hand.
 */
const call = (h: AccountantHarness, method: string, path: string, who: Person, body?: unknown) => h.app.request(path, body === undefined ? { method, headers: who.auth } : json(body, who.auth, method));
const next = async (h: AccountantHarness, who: Person, query = 'surface=portal') => (await read(await call(h, 'GET', `/v1/me/prompts/next?${query}`, who))).prompt;

async function setup(expenses: number, { receipted = 0, card = 'dismissed' }: { receipted?: number; card?: 'dismissed' | 'showing' } = {}) {
  const h = accountantHarness({ vatPeriodReminders: true });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  for (let i = 0; i < expenses; i += 1) {
    const id = await expenseOn(h, owner, profileId, `Item ${i}`);
    if (i < receipted) await receiptOnExpense(h, owner, profileId, id);
  }
  if (card === 'dismissed') await call(h, 'POST', '/v1/me/get-started/dismiss', owner);
  return { h, owner, profileId };
}

describe('GET /v1/me/prompts/next', () => {
  it('scan: 5 expenses without a receipt this period; the response carries ids only, no copy, amounts or names', async () => {
    const { h, owner } = await setup(5);
    const res = await call(h, 'GET', '/v1/me/prompts/next?surface=portal', owner);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ prompt: { id: 'scan', key: 'feature.scan', guideId: 'attach-a-receipt-on-the-portal' } });
    expect(await next(h, owner, 'surface=phone&inAppCaptures=12&periodReviewedOnPhone=false')).toMatchObject({ id: 'scan' });
  });

  it('receipts filed count: 4 left without one is not enough', async () => {
    const { h, owner } = await setup(6, { receipted: 2 });
    expect(await next(h, owner)).toBeNull();
  });

  it('never the scan step the Get started card is showing', async () => {
    const { h, owner } = await setup(5, { card: 'showing' });
    expect(await next(h, owner)).toBeNull();
    await call(h, 'POST', '/v1/me/get-started/dismiss', owner);
    expect(await next(h, owner)).toMatchObject({ id: 'scan' });
  });

  it('bankTexts is the phone’s: 3 typed in by hand; the portal asks for nothing', async () => {
    const { h, owner } = await setup(3);
    expect(await next(h, owner, 'surface=phone')).toMatchObject({ id: 'bankTexts', key: 'feature.bank-texts' });
    expect(await next(h, owner, 'surface=portal')).toBeNull();
  });

  it('portal tip: only on the phone, only when the phone says a period was reviewed there', async () => {
    const { h, owner } = await setup(0);
    expect(await next(h, owner, 'surface=phone')).toBeNull();
    expect(await next(h, owner, 'surface=phone&periodReviewedOnPhone=true')).toMatchObject({ id: 'portal' });
    expect(await next(h, owner, 'surface=portal&periodReviewedOnPhone=true')).toBeNull();
  });

  it('Not now (stop) ends it for good; the next prompt waits 14 days', async () => {
    const { h, owner } = await setup(5);
    const res = await call(h, 'POST', '/v1/me/prompts/feature.scan/answer', owner, { answer: 'stop' });
    expect(res.status).toBe(200);
    expect(await next(h, owner)).toBeNull();
    h.setNow(new Date(h.now().getTime() + 400 * 86_400_000));
    const later = await signedAgain(h, owner);
    expect(await next(h, later)).toBeNull();
  });

  it('Show me how (accept) ends it too, and 14 days must pass before another prompt', async () => {
    const { h, owner } = await setup(5);
    await call(h, 'POST', '/v1/me/prompts/feature.scan/answer', owner, { answer: 'accept' });
    expect(await next(h, owner, 'surface=phone&periodReviewedOnPhone=true')).toBeNull();
    h.setNow(new Date(h.now().getTime() + 15 * 86_400_000));
    expect(await next(h, await signedAgain(h, owner), 'surface=phone&periodReviewedOnPhone=true')).toMatchObject({ id: 'bankTexts' });
  });

  it('the Tips switch: on by default, off gives null, and a PUT without it keeps it', async () => {
    const { h, owner } = await setup(5);
    expect((await read(await call(h, 'GET', '/v1/me/reminders', owner))).tips).toBe(true);
    const off = await call(h, 'PUT', '/v1/me/reminders', owner, { tips: false });
    expect(await read(off)).toMatchObject({ tips: false, bestTime: 'learn' });
    expect(await next(h, owner)).toBeNull();
    expect(await read(await call(h, 'PUT', '/v1/me/reminders', owner, { bestTime: 'evening' }))).toMatchObject({ tips: false, bestTime: 'evening' });
    await call(h, 'PUT', '/v1/me/reminders', owner, { tips: true });
    expect(await next(h, owner)).toMatchObject({ id: 'scan' });
  });

  it('a missing or unknown surface is 422; no session is 401; another person’s expenses never count', async () => {
    const { h, owner } = await setup(5);
    expect((await call(h, 'GET', '/v1/me/prompts/next', owner)).status).toBe(422);
    expect((await call(h, 'GET', '/v1/me/prompts/next?surface=watch', owner)).status).toBe(422);
    expect((await h.app.request('/v1/me/prompts/next?surface=portal')).status).toBe(401);
    const stranger = await person(h);
    expect(await next(h, stranger)).toBeNull();
  });
});

async function signedAgain(h: AccountantHarness, p: Person): Promise<Person> {
  return signedIn(h, p.email, p.password, p.userId, p.personalId);
}
