import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, expense } from '../../support/portalApi';

/**
 * MUT-1226 (epic MUT-1222, ADR-443): the portal's arbiter client, on the FakeApi's arbiter in miniature. One ask per
 * tab, never over a deep-linked page's first render, and what the person answers here the phone does not ask again.
 * The server's budget, class order and ledger are route-tested; this is the portal's timing and look.
 */

const HOME = `/p/${OFFICE_A}`;
const SPENT = `/p/${OFFICE_A}/expenses`;
const TIP = 'Keep the receipt with the expense';
const ASK = 'Share usage counts?';
/** Past the idle wait (1.5 s) and the second a moment must be on screen (1 s). */
const SETTLE_MS = 3000;

function world() {
  const expenses = [1, 2, 3, 4, 5].map((n) => expense(n, { amount: `${n * 10}.00`, occurredOn: '2026-11-01' }));
  return new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], expenses, featurePrompt: { guideId: null }, usageConsent: {}, moments: true });
}

test('Two asks are due: one shows, the other waits for the next tab; an answer here is none on the phone; a deep link gets nothing over it', { tag: '@portal.moments.arbiter' }, async ({ page, step }) => {
  const api = world();
  const phoneNext = () => page.evaluate(async () => ((await (await fetch('/v1/me/moments/next?surface=phone&slot=idle&entry=app')).json()) as { moment: { id: string } | null }).moment?.id ?? null);

  await step('Open Home when the usage ask and the scan tip are both due: only the usage ask shows', async () => {
    await api.open(page, HOME);
    await expect(page.getByRole('complementary', { name: ASK })).toBeVisible();
    await page.waitForTimeout(SETTLE_MS);
    await expect(page.getByRole('region', { name: TIP })).toHaveCount(0);
    expect(api.calls('GET', '/v1/me/moments/next')).toHaveLength(1);
  });

  await step("Answer the usage ask with Don't share: the tip does not follow in this tab", async () => {
    await page.getByRole('complementary', { name: ASK }).getByRole('button', { name: "Don't share" }).click();
    await expect(page.getByRole('complementary', { name: ASK })).toHaveCount(0);
    await page.waitForTimeout(SETTLE_MS);
    await expect(page.getByRole('region', { name: TIP })).toHaveCount(0);
    expect(api.calls('GET', '/v1/me/moments/next')).toHaveLength(1);
  });

  const second = await page.context().newPage();
  await step('Open the portal in a second tab: the scan tip shows there, in its own look', async () => {
    await api.open(second, HOME);
    const banner = second.getByRole('region', { name: TIP });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Not now' })).toBeVisible();
    await expect.poll(() => api.momentEvents.filter((e) => e.momentId === 'tip.scan' && e.kind === 'shown').length).toBe(1);
  });

  await step('Ask the phone for its next moment, press Not now on the tip, and ask again: none', async () => {
    expect(await phoneNext()).toBe('tip.scan');
    await second.getByRole('region', { name: TIP }).getByRole('button', { name: 'Not now' }).click();
    await expect(second.getByRole('region', { name: TIP })).toHaveCount(0);
    await expect.poll(() => api.momentEvents.filter((e) => e.momentId === 'tip.scan' && e.kind === 'answered').length).toBe(1);
    expect(api.momentEvents.find((e) => e.kind === 'answered')).toMatchObject({ momentId: 'tip.scan', answer: 'stop', channel: 'portal' });
    expect(api.calls('POST', /^\/v1\/me\/prompts\/feature\.scan\/answer$/)).toHaveLength(0);
    expect(await phoneNext()).toBeNull();
  });
  await second.close();

  await step('Open a deep link to Spent when the usage ask is due: nothing is over it, and the portal asks nothing there', async () => {
    const deep = world();
    const third = await page.context().newPage();
    await deep.open(third, SPENT);
    await expect(third.getByRole('heading', { level: 1 })).toBeVisible();
    await third.waitForTimeout(SETTLE_MS);
    await expect(third.getByRole('complementary', { name: ASK })).toHaveCount(0);
    await expect(third.getByRole('region', { name: TIP })).toHaveCount(0);
    expect(deep.calls('GET', '/v1/me/moments/next')).toHaveLength(0);
    await third.getByRole('link', { name: 'Home' }).click();
    await expect(third.getByRole('complementary', { name: ASK })).toBeVisible();
    expect(deep.calls('GET', '/v1/me/moments/next')).toHaveLength(1);
    await third.close();
  });
});

/**
 * MUT-1647 (approaches a and c over Home): the AI reading ask the server says is due, drawn when the arbiter chose it.
 * Which approach comes when (the gaps, the 3 a year, the quiet after Settings) is the server's, route-tested in
 * server/src/__tests__/receipt-ai-ask.route.test.ts; this is the portal's look and what it writes back.
 */
const AI_ASK = 'Read receipts with AI?';
function aiWorld(ask: 'start' | 'home', options: { agreed?: boolean; missedCount?: number } = {}) {
  return new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    starter: {},
    moments: true,
    receiptAi: { ask, agreed: options.agreed ?? false, missedCount: options.missedCount ?? 0, cap: { used: 0, limit: 3, resetsOn: '2026-12-20', window: 'week' } },
  });
}

test('A person who signed up before opens the app: the start screen is the AI reading agreement, once; Not now spends it', { tag: '@portal.moments.ai-ask-start' }, async ({ page, step }) => {
  const api = aiWorld('start');
  const ask = page.getByRole('complementary', { name: AI_ASK });

  await step('Open Home: the agreement shows, its title first, with Agree and turn on and Not now', async () => {
    await api.open(page, HOME);
    await expect(ask).toBeVisible();
    await expect(ask.locator('.hp-consent-lead')).toHaveCount(0);
    await expect(ask.getByRole('listitem')).toHaveCount(3);
    await expect(ask.getByRole('button', { name: 'Agree and turn on' })).toBeVisible();
  });

  await step('Press Not now: the ask closes, nothing is agreed or turned on, and the moment is answered later', async () => {
    await ask.getByRole('button', { name: 'Not now' }).click();
    await expect(ask).toHaveCount(0);
    await expect.poll(() => api.momentEvents.filter((e) => e.momentId === 'ask.receipt_ai_start' && e.kind === 'answered' && e.answer === 'later').length).toBe(1);
    expect(api.calls('PUT', /^\/v1\/me\/receipt-ai$/)).toHaveLength(0);
    expect(api.calls('PUT', /^\/v1\/me\/consents\/receipt_ai$/)).toHaveLength(0);
  });

  await step('Open Home again: the start screen does not come back', async () => {
    await api.open(page, HOME);
    await page.waitForTimeout(SETTLE_MS);
    await expect(ask).toHaveCount(0);
  });
});

test('The Home drawer leads with the person\'s count of documents with missing fields; Agree and turn on turns reading on from Home', { tag: '@portal.moments.ai-ask-home' }, async ({ page, step }) => {
  const api = aiWorld('home', { agreed: true, missedCount: 3 });
  const ask = page.getByRole('complementary', { name: AI_ASK });

  await step('Open Home: the drawer shows with "3 documents were missing fields in the last 30 days" above its title', async () => {
    await api.open(page, HOME);
    await expect(ask).toBeVisible();
    await expect(ask.locator('.hp-consent-lead')).toHaveText('3 documents were missing fields in the last 30 days');
  });

  await step('Press Agree and turn on: reading turns on from the Home ask, the agreement already given is not asked again', async () => {
    await ask.getByRole('button', { name: 'Agree and turn on' }).click();
    await expect(ask).toHaveCount(0);
    expect(api.last('PUT', /^\/v1\/me\/receipt-ai$/)?.body).toEqual({ on: true, at: 'prompt', approach: 'home' });
    expect(api.calls('PUT', /^\/v1\/me\/consents\/receipt_ai$/)).toHaveLength(0);
    await expect.poll(() => api.momentEvents.filter((e) => e.momentId === 'ask.receipt_ai_home' && e.answer === 'accept').length).toBe(1);
  });
});
