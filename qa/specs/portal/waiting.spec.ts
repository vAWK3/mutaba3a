import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { ClientBooksApi, STUDIO } from '../../support/clientBooksApi';
import { PARTIES, ReviewApi } from '../../support/reviewApi';
import { waitingBody, waitingItem } from '../../support/waitingStub';

/** MUT-2542: Waiting for you (portal_nav on): the filters, Check with its next item, the old addresses, and the accountant's desk. */
const WAITING = `/p/${OFFICE_A}/waiting`;
const id = (n: number) => `bbb20000-0000-4000-8000-00000000000${n}`;
const bills = ['Gulf Feed', 'Paz', 'Office Depot', 'Cedar Print'].map((party, i) =>
  waitingItem('bill', id(i + 1), { action: 'PAY', opens: { kind: 'BILL', id: id(i + 1) }, party, amountMinor: '410000', currency: 'ILS', dueOn: '2026-12-28' }));
const answer = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

function world(groups: Parameters<typeof waitingBody>[0]) {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, extraFeatures: ['portal_nav', 'review_inbox'] });
  api.stub('**/v1/waiting', (route) => route.fulfill(answer(waitingBody(groups))));
  return api;
}

test('the filters count what waits, and All shows the first three of each kind', { tag: '@portal.waiting.filters' }, async ({ page, step }) => {
  const filters = page.getByRole('group', { name: 'Waiting for you' });
  await step('Choose Waiting for you in the sidebar', async () => {
    await world([{ source: 'bill', filter: 'PAY', items: bills }]).open(page, `/p/${OFFICE_A}`);
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Waiting for you, 4' }).click();
    await expect(filters.getByRole('button')).toHaveCount(2);
    await expect(page.getByRole('region', { name: /Bills to pay/ }).getByRole('listitem')).toHaveCount(3);
    await attachScreenshot(page, 'portal-waiting-all');
  });
  await step('Show all opens the Pay filter', async () => {
    await page.getByRole('button', { name: 'Show all: Bills to pay' }).click();
    await expect(page).toHaveURL(new RegExp(`${WAITING}\\?filter=pay`));
    await expect(page.getByRole('region', { name: /Bills to pay/ }).getByRole('listitem')).toHaveCount(4);
  });
  await step('Nothing waits, in Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await world([]).open(page, WAITING, 'ar');
    await expect(page.getByText('لا يوجد شيء بانتظارك.')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Waiting for you, Arabic, 375');
  });
});

test('a clean receipt can be corrected or deleted before Confirm, and the next one follows', { tag: '@portal.waiting.check-next' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true });
  const drawer = page.getByRole('dialog');
  await step('Open a receipt: Edit and Delete sit beside Confirm', async () => {
    await api.open(page, WAITING);
    await page.getByRole('button', { name: new RegExp(PARTIES[0]) }).click();
    await expect(drawer.getByRole('link', { name: 'Edit' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Confirm', exact: true })).toBeVisible();
  });
  await step('Delete, then Undo: nothing was deleted', async () => {
    await drawer.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    expect(api.calls('DELETE', /\/receipts\//)).toHaveLength(0);
  });
  await step('Confirm shows the next one', async () => {
    await page.goto(`${WAITING}?filter=check`);
    await page.getByRole('button', { name: `Receipt ${PARTIES[0]}` }).click();
    await drawer.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(() => api.calls('POST', /\/review\/confirm$/).length).toBe(1);
    await expect(drawer.getByText(/of 3$/)).toBeVisible();
  });
});

test('the old addresses open the page on the right filter', { tag: '@portal.waiting.old-addresses' }, async ({ page, step }) => {
  await step('Open /review?view=income', async () => {
    await new ReviewApi({ nav: true }).open(page, `/p/${OFFICE_A}/review?view=income`);
    await expect(page).toHaveURL(/\/waiting\?(?=.*filter=check)(?=.*view=income)/);
  });
  await step('Open /expenses/approve', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses/approve`);
    await expect(page).toHaveURL(new RegExp(`${WAITING}\\?filter=approve`));
  });
});

test('the accountant has the same page across their clients', { tag: '@portal.waiting.desk' }, async ({ page, step }) => {
  const groups = [{ source: 'vat_missing', filter: 'VAT', items: [waitingItem('vat_missing', `${STUDIO}:2026-11`, { action: 'ASK', opens: { kind: 'VAT_PERIOD', id: '2026-11' }, client: { profileId: STUDIO, name: 'Studio' }, count: 6, dueOn: '2027-01-15', period: { key: '2026-11', kind: 'BIMONTHLY', year: 2026, firstMonth: 11, lastMonth: 12 } })] }];
  const api = new ClientBooksApi({ features: ['portal_nav'], extend: (method, path) => (method === 'GET' && path === '/v1/clients/waiting' ? answer(waitingBody(groups)) : null) });
  await step('Open Client books and choose Waiting for you', async () => {
    await api.open(page, '/client-books');
    await page.getByRole('link', { name: 'Waiting for you, 1' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Waiting for you' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Studio/ }).filter({ hasText: 'Missing: 6' })).toBeVisible();
    await attachScreenshot(page, 'portal-waiting-desk');
  });
  await step('Choose VAT, open the period and go back: the filter is kept', async () => {
    await page.getByRole('group', { name: 'Waiting for you' }).getByRole('button', { name: /VAT/ }).click();
    await page.getByRole('link', { name: /Studio/ }).filter({ hasText: 'Missing: 6' }).click();
    await expect(page).toHaveURL(new RegExp(`/client-books/${STUDIO}\\?panel=ask`));
    await page.goBack();
    await expect(page).toHaveURL(/\/client-books\/waiting\?filter=vat/);
  });
});

test('a takeover offer is counted and opens the profile’s Owners', { tag: '@portal.waiting.takeover-offer' }, async ({ page, step }) => {
  const offer = waitingItem('handover', id(9), { action: 'OPEN', opens: { kind: 'HANDOVER', id: id(9) }, party: 'Basel Sader', dueOn: '2027-01-05' });
  await step('Waiting for you counts the offer', async () => {
    await world([{ source: 'handover', filter: 'APPROVE', items: [offer] }]).open(page, WAITING);
    await expect(page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Waiting for you, 1' })).toBeVisible();
  });
  await step('Open it: the Team page, which holds the Owners', async () => {
    await page.getByRole('link', { name: /Basel Sader/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/firm`));
  });
});

/** MUT-2523 (ADR-781). */
test('invoice copies are their own group and open in Check', { tag: '@portal.waiting.invoice-copies' }, async ({ page, step }) => {
  const copy = waitingItem('invoice_copy', id(7), { action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: `invoice:${id(7)}`, params: { source: 'POS', kind: 'INVOICE_COPY', direction: 'IN' } }, party: 'Cedar Print', amountMinor: '118000', currency: 'ILS' });
  await step('As the owner, open Waiting for you with an invoice copy waiting', async () => {
    await world([{ source: 'invoice_copy', filter: 'CHECK', items: [copy] }]).open(page, WAITING);
    await expect(page.getByRole('group', { name: 'Waiting for you' }).getByRole('button', { name: /^Check\s*1$/ })).toBeVisible();
    await expect(page.getByRole('region', { name: /Invoices/ })).toBeVisible();
  });
  await step('Press its row', async () => {
    await page.getByRole('region', { name: /Invoices/ }).getByRole('button', { name: /Cedar Print/ }).click();
    await expect(page).toHaveURL(new RegExp(`${WAITING}\\?filter=check&item=invoice`));
  });
});
