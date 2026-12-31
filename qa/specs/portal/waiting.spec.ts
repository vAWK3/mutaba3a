import type { Page } from '@playwright/test';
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

test('the filters count what waits, and the open section shows every row read', { tag: '@portal.waiting.filters' }, async ({ page, step }) => {
  const filters = page.getByRole('group', { name: 'Waiting for you' });
  await step('Choose Waiting for you in the sidebar', async () => {
    await world([{ source: 'bill', filter: 'PAY', items: bills }]).open(page, `/p/${OFFICE_A}`);
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Waiting for you, 4' }).click();
    await expect(filters.getByRole('button')).toHaveCount(2);
    await expect(page.getByRole('region', { name: /Bills to pay/ }).getByRole('listitem')).toHaveCount(4);
    await attachScreenshot(page, 'portal-waiting-all');
  });
  await step('Choose Pay', async () => {
    await filters.getByRole('button', { name: /^Pay/ }).click();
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
test('invoice copies are their own section, in To review’s part', { tag: '@portal.waiting.invoice-copies' }, async ({ page, step }) => {
  const copy = waitingItem('invoice_copy', id(7), { action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: `invoice:${id(7)}`, params: { source: 'POS', kind: 'INVOICE_COPY', direction: 'IN' } }, party: 'Cedar Print', amountMinor: '118000', currency: 'ILS' });
  await step('As the owner, open Waiting for you with an invoice copy waiting', async () => {
    await world([{ source: 'invoice_copy', filter: 'CHECK', items: [copy] }]).open(page, WAITING);
    await expect(page.getByRole('group', { name: 'Waiting for you' }).getByRole('button', { name: /^Check\s*1$/ })).toBeVisible();
    await expect(page.getByRole('region', { name: /Invoices/ })).toBeVisible();
  });
});

// ---- MUT-2767: sections, and marking several at once ---------------------------------------------------------------------

type Row = ReturnType<typeof waitingItem>;
type MarkSource = 'needs_receipt' | 'to_issue';
const uuid = (n: number) => `ccc20000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const paper = (n: number, party = `Shop ${n}`) => waitingItem('needs_receipt', uuid(n), { action: 'ATTACH', opens: { kind: 'EXPENSE', id: uuid(n) }, party, amountMinor: '4200', currency: 'ILS', at: '2026-12-01T09:00:00.000Z' });
const paid = (n: number, party: string) => waitingItem('to_issue', uuid(n), { action: 'INVOICE', opens: { kind: 'DUE_ENTRY', id: uuid(n), params: { entry: 'received' } }, party, amountMinor: '50000', currency: 'ILS', at: '2026-12-01T09:00:00.000Z' });

/** A server that keeps what was marked: the list, the section read whole and both marks. */
function markWorld(source: MarkSource, recent: Row[], { older = [], refuse, profile = office(OFFICE_A, 'Nour Studio') }: { older?: Row[]; refuse?: string; profile?: ReturnType<typeof office> } = {}) {
  const api = new FakeApi({ profiles: [profile], clients: 2, extraFeatures: ['portal_nav', 'review_inbox'] });
  const gone = new Set<string>();
  const live = (rows: Row[]) => rows.filter((row) => !gone.has(row.opens.id));
  const sent: string[][] = [];
  api.stub('**/v1/waiting', (route) => {
    const rows = [...live(recent), ...live(older)];
    return route.fulfill(answer(waitingBody(rows.length > 0 ? [{ source, filter: 'DOCUMENTS', items: rows.slice(0, 50), count: rows.length }] : [])));
  });
  api.stub(`**/v1/waiting/${source}`, (route) =>
    route.fulfill(answer({ source, count: live(recent).length + live(older).length, items: live(recent), older: { before: '2025-12-31', count: live(older).length, items: live(older) }, notForInvoiceAllowed: source === 'needs_receipt' ? null : true })));
  const mark = (ids: string[], on: boolean) => {
    if (on) sent.push(ids);
    for (const one of ids) if (on) gone.add(one); else gone.delete(one);
  };
  for (const [path, on] of [['waive', true], ['unwaive', false]] as const)
    api.stub(`**/v1/expenses/needs-receipt/${path}`, (route) => {
      const { ids } = route.request().postDataJSON() as { ids: string[] };
      mark(ids, on);
      return route.fulfill(answer({ ids }));
    });
  api.stub('**/v1/expenses/*/receipt-waived', (route) => {
    mark([new URL(route.request().url()).pathname.split('/').at(-2)!], true);
    return route.fulfill(answer({}));
  });
  api.stub('**/v1/documents-due/not-for-invoice', (route) => {
    const { items, value } = route.request().postDataJSON() as { items: { id: string }[]; value: boolean };
    if (refuse && items.some((i) => i.id === refuse)) return route.fulfill({ ...answer({ error: { code: 'CONFLICT', message: 'tax document', details: { reason: 'HAS_TAX_DOCUMENT', kind: 'received', id: refuse }, requestId: 'qa' } }), status: 409 });
    mark(items.map((i) => i.id), value);
    return route.fulfill(answer({ changed: items.length }));
  });
  return { api, sent };
}
const section = (page: Page, name: RegExp) => page.getByRole('region', { name });
const counted = (page: Page, n: number) => expect(page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: `Waiting for you, ${n}` })).toBeVisible();

test('one expense is marked Without receipt from its row, and Undo brings it back', { tag: '@portal.waiting.without-receipt' }, async ({ page, step }) => {
  const { api } = markWorld('needs_receipt', [paper(1), paper(2), paper(3)]);
  await step('Press Without receipt on the first row', async () => {
    await api.open(page, WAITING);
    await page.getByRole('button', { name: 'Without receipt: Shop 1' }).click();
    await expect(page.getByText('Shop 1', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Without receipt: Shop 2' })).toBeFocused();
    await counted(page, 2);
  });
  await step('Press Undo', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Shop 1', { exact: true })).toBeVisible();
    await counted(page, 3);
  });
});

test('Select all takes every recent row of a long section and leaves the older ones', { tag: '@portal.waiting.select-all' }, async ({ page, step }) => {
  const { api, sent } = markWorld('needs_receipt', Array.from({ length: 63 }, (_, i) => paper(i + 1)), { older: [paper(901, 'Old A'), paper(902, 'Old B')] });
  const needs = section(page, /Needs receipt/);
  await step('Tick Select all', async () => {
    await api.open(page, WAITING);
    await needs.getByRole('checkbox', { name: 'Select all · 63' }).check();
    await expect(needs.getByText('63 selected')).toBeVisible();
    await attachScreenshot(page, 'portal-waiting-selected');
  });
  await step('Mark them: the number is asked first', async () => {
    await needs.getByRole('button', { name: 'Without receipt', exact: true }).click();
    await needs.getByRole('button', { name: 'Mark 63' }).click();
    await counted(page, 2);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toHaveLength(63);
  });
  await step('Open the older group and mark it with its own Select all', async () => {
    await needs.getByRole('button', { name: 'Older than 12 months · 2' }).click();
    await needs.getByRole('checkbox', { name: 'Select all · 2' }).check();
    await needs.getByRole('button', { name: 'Without receipt', exact: true }).click();
    await expect(page.getByText('Nothing is waiting for you.')).toBeVisible();
  });
});

test('payments are marked Not for invoice together, or none when one has a tax invoice', { tag: '@portal.waiting.not-for-invoice' }, async ({ page, step }) => {
  const rows = [paid(1, 'Amal'), paid(2, 'Cedar'), paid(3, 'Gulf Feed')];
  const issue = section(page, /To issue/);
  const markAll = async (n: number) => {
    await issue.getByRole('checkbox', { name: `Select all · ${n}` }).check();
    await issue.getByRole('button', { name: 'Not for invoice', exact: true }).click();
    await issue.getByRole('button', { name: `Mark ${n}` }).click();
  };
  await step('Mark all three', async () => {
    await markWorld('to_issue', rows).api.open(page, WAITING);
    await markAll(3);
    await expect(page.getByText('3 marked not for invoice')).toBeVisible();
    await expect(page.getByText('Nothing is waiting for you.')).toBeVisible();
  });
  await step('With one that has a tax invoice nothing is marked, and it is named', async () => {
    await markWorld('to_issue', rows, { refuse: uuid(2) }).api.open(page, WAITING);
    await markAll(3);
    await expect(issue.getByRole('alert')).toContainText('Cedar');
    await expect(issue.getByRole('listitem')).toHaveCount(3);
    await attachScreenshot(page, 'portal-waiting-refused');
  });
});

test('Latin names start with the Arabic page, in dark mode and at 200% text', { tag: '@portal.waiting.sections-rtl' }, async ({ page, step }) => {
  await step('Open Needs receipt in Arabic, dark', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await markWorld('needs_receipt', [paper(1, 'Office Depot'), paper(2, 'مكتبة النور')]).api.open(page, WAITING, 'ar');
    const [latin, arabic] = await Promise.all(['Office Depot', 'مكتبة النور'].map((name) => page.getByText(name, { exact: true }).boundingBox()));
    expect(Math.abs(latin!.x + latin!.width - (arabic!.x + arabic!.width))).toBeLessThan(2);
    await attachScreenshot(page, 'portal-waiting-ar-dark');
  });
  await step('At 200% text the rows still fit', async () => {
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    await expectNoHorizontalOverflow(page, 'Waiting for you, Arabic, 200%');
    await attachScreenshot(page, 'portal-waiting-ar-200');
  });
});

test('someone who only reads has nothing to tick', { tag: '@portal.waiting.read-only' }, async ({ page, step }) => {
  await step('Open Needs receipt as a reading accountant sees the business', async () => {
    await markWorld('needs_receipt', [paper(1)], { profile: { ...office(OFFICE_A, 'Nour Studio'), readOnly: true } }).api.open(page, WAITING);
    await expect(page.getByText('Shop 1', { exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Without receipt/ })).toHaveCount(0);
  });
});
