import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-2219: repeat a document. Written with the build, not run yet (sprint mode, no QA). The repeat routes and To issue
 * are stubbed on the page; the issued invoice and the issue itself are the fake API's.
 */
const C1 = customer(0).id;
const SCHEDULE = 'a1111111-1111-4111-8111-111111111111';
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const schedule = (over: Record<string, unknown> = {}) => ({
  id: SCHEDULE, customerId: C1, docType: 'TAX_INVOICE', currency: 'ILS', language: 'en', customerOrderRef: null,
  body: { lines: [{ description: 'Hosting', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] },
  interval: 1, day: 1, firstDate: '2027-01-01', end: { kind: 'none' }, state: 'ACTIVE', pausedReason: null, due: [], overflow: 0, next: '2027-01-01', version: 1, createdAt: new Date().toISOString(), ...over,
});

const due = (dates: string[]) => ({
  view: 'to-issue',
  groups: [{ customerId: C1, items: dates.map((date) => ({ kind: 'TAX_INVOICE', entry: { kind: 'repeat', id: SCHEDULE, number: '' }, customerId: C1, amount: '1000.00', currency: 'ILS', date, issuable: true, reason: null, action: 'ISSUE', appliesToDocumentId: null, origin: 'REPEAT', repeat: { scheduleId: SCHEDULE, date, overflow: 0 } })) }],
  counts: { total: dates.length, byKind: { TAX_INVOICE: dates.length } },
});

// MUT-2217: after issuing, newly typed lines are offered for the price list; these flows are about the document, so Not now.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

test('Set a repeat from an issued invoice, issue a due date, skip another', { tag: '@portal.repeat.set-issue-skip' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Al-Nour Development'],
    extraFeatures: ['repeat_documents'],
    documentFeatures: { actions: true },
    issuedDocs: { [OFFICE_A]: [{ docType: 'TAX_INVOICE', number: 1001, customerId: C1, customerName: 'Al-Nour Development', gross: '1180.00', documentDate: daysAgo(10), lines: [{ description: 'Hosting', unitPrice: '1000.00' }] }] },
  });
  const created: unknown[] = [];
  let current: ReturnType<typeof schedule> | null = null;
  // The document page reads THIS document's repeat (GET /v1/issued-documents/{id}/repeat, MUT-2219): none until saved.
  await api.stub('**/v1/issued-documents/*/repeat', (route) => route.fulfill({ json: { schedule: current, issuedFrom: null } }));
  const dates = [daysAgo(3), daysAgo(1)];
  await api.stub('**/v1/repeat-schedules', (route) => {
    if (route.request().method() === 'POST') {
      created.push(route.request().postDataJSON());
      current = schedule();
      return route.fulfill({ status: 201, json: current });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await api.stub('**/v1/repeat-schedules/*/skip', (route) => {
    return route.fulfill({ json: schedule() });
  });
  await api.stub('**/v1/repeat-schedules/*/issue-start**', (route) =>
    route.fulfill({ json: { docType: 'TAX_INVOICE', customerId: C1, currency: 'ILS', language: 'en', pricesIncludeVat: false, lines: [{ description: 'Hosting', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00', discount: '' }], fromRepeat: { scheduleId: SCHEDULE, date: dates[0] } } }),
  );
  await api.stub('**/v1/documents-due**', (route) => (route.request().url().includes('/count') ? route.fulfill({ json: { total: dates.length } }) : route.fulfill({ json: due(dates) })));

  await step('Open the issued invoice and press Repeat…', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('income-row').filter({ hasText: 'Tax invoice 1001' }).locator('button.hp-idoc-row').click();
    await page.getByTestId('repeat-open').click();
    await expect(page.getByTestId('repeat-summary')).toContainText('Every month');
  });

  await step('Save the repeat', async () => {
    await page.getByTestId('repeat-save').click();
    await expect(page.getByTestId('repeat-schedule')).toContainText(/Repeats every month · next/);
  });

  await step('Open To issue and issue the older date', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    await page.getByTestId('due-repeat-issue').first().click();
    await expect(page.getByLabel('Description')).toHaveValue('Hosting');
    await page.getByTestId('issue-submit').click();
  });

  await step('Skip the next date', async () => {
    await page.getByTestId('due-repeat-skip').first().click();
    await expect(page.getByText(/skipped/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  });

  expect(created).toEqual([expect.objectContaining({ interval: 1, day: 1, end: { kind: 'none' } })]);
});
