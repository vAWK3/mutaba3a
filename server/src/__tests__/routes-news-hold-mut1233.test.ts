import { describe, expect, it } from 'vitest';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import { MOMENTS_CATALOG, momentsCatalogProblems } from '../moments/catalog.js';
import catalogFile from '../moments/catalog.json' with { type: 'json' };
import { heldByNews } from '../moments/news-hold.js';
import { accountantHarness, businessOf, expenseOn, json, person, read } from './helpers/accountants.js';

/**
 * MUT-1233 (epic MUT-1222): a discovery tip for a feature the month's product news introduced waits `newsHoldDays` (5) after
 * the issue was sent. The harness clock is 2026-11-06 09:00 UTC.
 */
const DAY = 86_400_000;

describe('heldByNews', () => {
  const sent = (daysAgo: number, features: string[], now: Date) => ({ status: 'SENT' as const, sentAt: new Date(now.getTime() - daysAgo * DAY), features });
  const now = new Date('2026-12-10T09:00:00Z');
  it('holds a covered feature’s tip for 5 days after the send, then lets it go', () => {
    expect([...heldByNews([sent(1, ['scan'], now)], now)]).toEqual(['tip.scan']);
    expect([...heldByNews([sent(4.9, ['scan'], now)], now)]).toEqual(['tip.scan']);
    expect([...heldByNews([sent(5.1, ['scan'], now)], now)]).toEqual([]);
  });
  it('holds only the features the issue covers, and never for a draft or approved issue', () => {
    expect([...heldByNews([sent(1, ['scan', 'portal'], now)], now)].sort()).toEqual(['tip.portal', 'tip.scan']);
    expect([...heldByNews([{ status: 'APPROVED', sentAt: null, features: ['scan'] }, { status: 'DRAFT', sentAt: null, features: ['scan'] }], now)]).toEqual([]);
  });
});

describe('the catalog field newsHoldDays', () => {
  it('is set on the three feature tips and refused anywhere else', () => {
    expect(MOMENTS_CATALOG.moments.filter((m) => m.newsHoldDays !== undefined).map((m) => m.id).sort()).toEqual(['tip.bank_texts', 'tip.portal', 'tip.scan']);
    const raw = JSON.parse(JSON.stringify(catalogFile)) as { moments: Array<Record<string, unknown>> };
    raw.moments.find((m) => m.id === 'consent.usage_analytics')!.newsHoldDays = 5;
    expect(momentsCatalogProblems(raw).some((p) => p.includes('only a feature tip can wait for the product news'))).toBe(true);
  });
});

describe('the feature ladder and the product news', () => {
  async function setup() {
    const h = accountantHarness({ vatPeriodReminders: true, moments: { engine: true, budget: DEFAULT_MOMENTS_BUDGET } });
    const owner = await person(h, { displayName: 'Samer Haddad' });
    const profileId = await businessOf(h, owner);
    for (let i = 0; i < 5; i += 1) await expenseOn(h, owner, profileId, `Item ${i}`);
    await h.app.request('/v1/me/get-started/dismiss', { method: 'POST', headers: owner.auth });
    expect((await h.app.request('/v1/me/consents/usage_analytics', json({ version: 2, choice: 'yes', source: 'prompt', surface: 'ios' }, owner.auth, 'PUT'))).status).toBe(200);
    h.setNow(new Date(h.now().getTime() + 2 * DAY));
    const next = async () => (await read(await h.app.request('/v1/me/moments/next?surface=portal', { headers: owner.auth }))).moment;
    return { h, next };
  }
  const sendIssue = async (h: Awaited<ReturnType<typeof setup>>['h'], sentAt: Date) => {
    await h.store.productNews.saveDraft({ month: '2026-11', subject: { ar: 'a', en: 'a', he: '' }, body: { ar: 'a', en: 'a', he: '' }, features: ['scan'], at: sentAt });
    await h.store.productNews.approve('2026-11', 'Basel', sentAt);
    await h.store.productNews.markSent('2026-11', sentAt, 1);
  };

  it('the scan tip waits 5 days after the issue that introduced scan went out, and comes after', async () => {
    const { h, next } = await setup();
    expect(await next()).toMatchObject({ id: 'tip.scan' });
    await sendIssue(h, new Date(h.now().getTime() - DAY));
    expect(await next()).toBeNull();
    h.setNow(new Date(h.now().getTime() + 5 * DAY));
    expect(await next()).toMatchObject({ id: 'tip.scan' });
  });
});
