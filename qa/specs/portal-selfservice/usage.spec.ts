import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { GRID_VIEWPORT } from '../../support/portal';
import { person } from '../../support/agent';
import { chooseLanguage, grantPlan, planLimitsInForce, setPlanLimits } from '../../support/selfService';
import { malafatAs, malafatSeat, startMalafatSignIn } from '../../support/malafat';

/**
 * MUT-735 (ADR-281): a finished scan is metered by the live dev API (support/selfservice-live.mjs), and GET /v1/billing
 * reports it against the plan's limit with its level. The billing screen's usage line is MUT-731's; this checks the
 * answer it will read, as the portal's own session asks for it.
 */
const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'server', 'ocr', 'tests', 'fixtures', 'syn-025-en-photo.jpg');
const FILE_NAME = 'usage-receipt.jpg';

test('A finished receipt upload counts one scan this month, against Solo’s 100', { tag: '@portal-selfservice.usage.billing-usage' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  await chooseLanguage(page, 'en');
  const me = await person(page, { agentAccess: false });
  await grantPlan(me.id, 'SOLO');
  const billing = async () => (await (await page.request.get('/v1/billing')).json()).usage;

  await step('Before any upload, Billing reports this month with no scans, Solo’s limits, nothing near', async () => {
    const usage = await billing();
    expect(usage.plan).toBe('solo');
    expect(usage.month).toBe(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit' }).format(new Date()));
    expect(usage.meters).toEqual([
      { meter: 'documents', used: 0, limit: 50, level: 'ok' },
      { meter: 'scans', used: 0, limit: 100, level: 'ok' },
    ]);
    expect(usage.businesses).toEqual({ used: 0, limit: 1 });
  });
  await step('Upload a receipt photo in Expenses › Receipts', async () => {
    await page.goto(`/p/${me.profileId}/expenses/receipts`);
    // MUT-2150: the grid opens on Filed (an upload waits in To review); All shows it.
    await page.getByRole('tab', { name: 'All', exact: true }).click();
    await page.getByTestId('receipts-upload-input').setInputFiles({ name: FILE_NAME, mimeType: 'image/jpeg', buffer: fs.readFileSync(FIXTURE) });
    await expect(page.getByRole('list', { name: 'Documents' }).getByRole('link', { name: `Open ${FILE_NAME}` })).toBeVisible();
  });
  await step('Billing now reports one scan of 100; reloading the page counts nothing more', async () => {
    await expect.poll(async () => (await billing()).meters[1]).toEqual({ meter: 'scans', used: 1, limit: 100, level: 'ok' });
    await page.reload();
    await expect(page.getByRole('list', { name: 'Documents' }).getByRole('link', { name: `Open ${FILE_NAME}` })).toBeVisible();
    expect((await billing()).meters).toEqual([
      { meter: 'documents', used: 0, limit: 50, level: 'ok' },
      { meter: 'scans', used: 1, limit: 100, level: 'ok' },
    ]);
  });
});

/**
 * MUT-950 (epic MUT-949): plan limits are data. The operator's change goes through the admin route (what the console
 * will call), and the public plans list and a person's Billing usage read it back. The two tests touch only Business's
 * documents and Firm's scans, which no other spec asserts (the run's database is its own).
 */
const publicPlans = async (page: Page) => (await (await page.request.get('/v1/plans')).json()).plans as { plan: string; limits: Record<string, number>; scheduled: { field: string; value: number; effectiveFrom: string }[] }[];

test('An operator’s limit increase shows on the public plans list and on a Business person’s Billing usage at once', { tag: '@portal-selfservice.usage.plan-limits-increase' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const me = await person(page, { agentAccess: false });
  await grantPlan(me.id, 'BUSINESS');
  const documents = async () => (await (await page.request.get('/v1/billing')).json()).usage.meters[0].limit as number;
  let before = 0;

  await step('A person on Business reads Billing’s usage: the documents limit is the Business value in force', async () => {
    before = await documents();
    expect(before).toBe((await planLimitsInForce()).business!.documentsPerMonth);
  });
  await step('The operator raises Business’s documents a month by one', async () => {
    await setPlanLimits({ business: { documentsPerMonth: before + 1 } });
  });
  await step('The person reads Billing’s usage again: one higher, no wait; the public plans list shows the same number', async () => {
    expect(await documents()).toBe(before + 1);
    const business = (await publicPlans(page)).find((p) => p.plan === 'business')!;
    expect(business.limits.documentsPerMonth).toBe(before + 1);
    expect(business.scheduled).toEqual([]);
  });
});

test('An operator’s limit decrease is announced with its date and leaves today’s limit alone', { tag: '@portal-selfservice.usage.plan-limits-decrease' }, async ({ page, step }) => {
  const today = (await planLimitsInForce()).firm!.scansPerMonth!;

  await step('The operator lowers Firm’s scans a month by one', async () => {
    const result = await setPlanLimits({ firm: { scansPerMonth: today - 1 } });
    expect(result.scheduled).toEqual([expect.objectContaining({ plan: 'firm', field: 'scansPerMonth', value: today - 1 })]);
  });
  await step('The public plans list still shows today’s number, with the decrease scheduled from the first of next month in Jerusalem', async () => {
    const firm = (await publicPlans(page)).find((p) => p.plan === 'firm')!;
    expect(firm.limits.scansPerMonth).toBe(today);
    expect(firm.scheduled).toHaveLength(1);
    const from = new Date(firm.scheduled[0]!.effectiveFrom);
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(from);
    const of = (type: string) => parts.find((p) => p.type === type)?.value;
    expect([of('day'), of('hour'), of('minute')]).toEqual(['01', '00', '00']);
    expect(from.getTime()).toBeGreaterThan(Date.now());
  });
  await step('The operator sets Firm’s scans back to the value in force: the announced change is gone', async () => {
    const result = await setPlanLimits({ firm: { scansPerMonth: today } });
    expect(result.cancelled).toBe(1);
    expect(result.scheduled).toEqual([]);
    expect((await publicPlans(page)).find((p) => p.plan === 'firm')!.scheduled).toEqual([]);
  });
});

/**
 * MUT-1722 (ADR-512 B7): a Malafat-covered profile is limited by the Firm row. The firm's emailed-receipts month reads
 * Firm's cap (it read Business's before), and the person's own plan stays theirs: Malafat names no plan.
 */
test('A Malafat firm is capped at Firm’s limits, and the seat’s own plan is untouched', { tag: '@portal-selfservice.usage.malafat-firm-caps' }, async ({ page, step }) => {
  await chooseLanguage(page, 'en');
  const seat = await malafatSeat('PARTNER', 'rula');
  await malafatAs(page, seat);
  await step('Sign in with Malafat as a partner of the office and create the account', async () => {
    await startMalafatSignIn(page);
    await page.getByRole('checkbox', { name: /terms of service/ }).check();
    await page.getByRole('button', { name: 'Create account and continue' }).click();
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}/);
  });
  await step('The firm is covered by Malafat; the person names no plan of their own from it', async () => {
    const me = (await (await page.request.get('/v1/me')).json()) as { profiles: Array<{ id: string; billing: { source: string; tier: string | null } | null }> };
    expect(me.profiles.find((p) => p.id === seat.organizationId)?.billing).toMatchObject({ source: 'MALAFAT', tier: null });
  });
  await step('The firm’s emailed receipts read Firm’s monthly cap', async () => {
    const firm = (await publicPlans(page)).find((p) => p.plan === 'firm')!;
    const view = await page.request.get(`/v1/receipt-email?profileId=${seat.organizationId}`);
    expect(view.status()).toBe(200);
    expect(((await view.json()) as { month: { cap: number } }).month.cap).toBe(firm.limits.emailReceiptsPerMonth);
  });
});
