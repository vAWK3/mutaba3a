import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, expense, libraryReceipt, todayInJerusalem, uid } from '../../support/portalApi';
import { stubBill } from '../../support/billsApi';

/**
 * MUT-2178 (epic MUT-2175, ADR-643): Linked papers in the portal. Written, not run (sprint mode, one QA pass before
 * the release). The fake API has no paper routes, so each test answers the bill's `linked[]` and the paper routes itself.
 */
const TODAY = todayInJerusalem();
const FIRM = { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' as const };
const BILLS = `/p/${OFFICE_A}/expenses/bills`;
const drawerOf = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });
const PAPER = { source: 'PAPER', receiptId: 'paper-1', creditId: null, billPaymentId: null, kind: 'DELIVERY_NOTE', number: '5534', date: '2026-12-10', fileType: 'PDF', amount: null };

/**
 * The link and unlink routes change the bill's `linked` (the FakeApi answers it on the bill's read from `billLinked`). The
 * FakeApi's own catch-all /v1 route is registered inside `api.open` and the latest route wins, so this runs in `api.open`'s
 * `beforeGoto`: after the FakeApi's route, before the page loads. */
async function papersOnBill(page: Page, billId: string, linked: Array<Record<string, unknown>>) {
  await page.route(new RegExp(`/v1/bills/${billId}/link-matches$`), (route) => route.fulfill({ json: { items: [] } }));
  await page.route(new RegExp(`/v1/bills/${billId}/papers(/.*)?$`), (route) => {
    const method = route.request().method();
    if (method === 'DELETE') linked.splice(0, linked.length);
    if (method === 'POST') linked.push(PAPER);
    return route.fulfill({ json: { receipt: {}, linked } });
  });
}

const world = (extra: Record<string, unknown> = {}, linked: Array<Record<string, unknown>> = []) => {
  const bill = stubBill(1, TODAY);
  const note = libraryReceipt(1, { filename: 'dn-5534.pdf', receivedOn: TODAY, documentKind: 'DELIVERY_NOTE' } as never);
  const api = new FakeApi({ profiles: [FIRM], bills: [bill], receipts: [note], extraFeatures: ['linked_papers'], billLinked: { [bill.id]: linked }, ...extra });
  return { api, bill, note, linked };
};

test('A To-review delivery note is linked to a bill and shows as a paper row', { tag: '@portal.linked-papers.link-from-bill' }, async ({ page, step }) => {
  const { api, bill, linked } = world();
  const papers = () => papersOnBill(page, bill.id, linked);
  await step('Open a bill with no papers', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}`, 'en', { beforeGoto: papers });
    await expect(drawerOf(page, bill.vendor).getByRole('button', { name: 'Link a document' })).toBeVisible();
  });
  await step('Press Link a document', async () => {
    await drawerOf(page, bill.vendor).getByRole('button', { name: 'Link a document' }).click();
  });
  await step('Choose From To review and the delivery note', async () => {
    await page.getByRole('button', { name: /From To review/ }).click();
    await page.getByRole('button', { name: /dn-5534\.pdf/ }).click();
    await expect(page.getByRole('radio', { name: 'Delivery note' })).toBeChecked();
  });
  await step('Press Link', async () => {
    await page.getByRole('button', { name: 'Link', exact: true }).click();
    await expect(drawerOf(page, bill.vendor).getByRole('button', { name: /Delivery note/ })).toContainText('PDF');
    await expect(drawerOf(page, bill.vendor).getByRole('button', { name: /Delivery note/ })).not.toContainText('₪');
  });
});

test('A receipt is attached to the payment that has none', { tag: '@portal.linked-papers.attach-to-payment' }, async ({ page, step }) => {
  const { api, bill, linked } = world();
  const papers = () => papersOnBill(page, bill.id, linked);
  await step('Open a bill with one payment and no receipt on it', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}`, 'en', { beforeGoto: papers });
    await drawerOf(page, bill.vendor).getByRole('button', { name: 'Record payment' }).click();
    await drawerOf(page, /Record payment/).getByRole('button', { name: 'Record payment' }).click();
  });
  await step('Press Link a document and choose a To-review receipt', async () => {
    await drawerOf(page, bill.vendor).getByRole('button', { name: 'Link a document' }).click();
    await page.getByRole('button', { name: /From To review/ }).click();
    await page.getByRole('button', { name: /dn-5534\.pdf/ }).click();
    await page.getByRole('radio', { name: 'Receipt' }).click();
    await expect(page.getByRole('button', { name: /Attach to the .* payment/ })).toBeVisible();
  });
});

test('A credit note on an open bill leads to Apply, not a paper link', { tag: '@portal.linked-papers.apply-credit' }, async ({ page, step }) => {
  const { api, bill, linked } = world({ extraFeatures: ['linked_papers', 'supplier_credits'] });
  const papers = () => papersOnBill(page, bill.id, linked);
  await step('Open an open bill with supplier credits on', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}`, 'en', { beforeGoto: papers });
  });
  await step('Press Link a document and choose a To-review credit note', async () => {
    await drawerOf(page, bill.vendor).getByRole('button', { name: 'Link a document' }).click();
    await page.getByRole('button', { name: /From To review/ }).click();
    await page.getByRole('button', { name: /dn-5534\.pdf/ }).click();
    await page.getByRole('radio', { name: 'Credit note' }).click();
    await expect(page.getByRole('button', { name: 'Apply to this bill' })).toBeVisible();
  });
});

test('A delivery note is uploaded onto an issued document and shows after its chain', { tag: '@portal.linked-papers.link-from-issued' }, async ({ page, step }) => {
  // MUT-2200: the fake's issued document carries `papers` while `linked_papers` is on; the paper routes change it.
  const invoice = { docType: 'TAX_INVOICE' as const, number: 1, customerName: 'Northwind Labs', gross: '118.00', documentDate: TODAY, papers: [] };
  const api = new FakeApi({ profiles: [FIRM], invoicing: 'ready', clients: 1, issuedDocs: { [OFFICE_A]: [invoice] }, extraFeatures: ['linked_papers', 'document_actions'] });
  const documentId = uid(0xd0, 500);
  await step('Open an issued tax invoice', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued/${documentId}`);
    await expect(page.getByRole('button', { name: 'Link a document' })).toBeVisible();
  });
  await step('Press Link a document, choose Upload a file, choose Delivery note', async () => {
    await page.getByRole('button', { name: 'Link a document' }).click();
    await page.getByTestId('link-file-input').setInputFiles({ name: 'dn-5534.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 qa') });
    await page.getByRole('radio', { name: 'Delivery note' }).click();
  });
  await step('Press Link', async () => {
    await page.getByRole('button', { name: 'Link', exact: true }).click();
    const row = page.getByTestId('linked-documents').getByRole('button', { name: /Delivery note/ });
    await expect(row).toBeVisible();
    await expect(row).not.toContainText('₪');
  });
});

test('Files dropped on the list open the kind step one at a time', { tag: '@portal.linked-papers.drop' }, async ({ page, step }) => {
  const { api, bill, linked } = world();
  const papers = () => papersOnBill(page, bill.id, linked);
  await step('Open a bill and drag a file over Linked documents', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}`, 'en', { beforeGoto: papers });
    const list = drawerOf(page, bill.vendor).getByTestId('linked-documents');
    const data = await page.evaluateHandle(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array([1, 2, 3])], 'dn.pdf', { type: 'application/pdf' }));
      return transfer;
    });
    await list.dispatchEvent('dragenter', { dataTransfer: data });
    await list.dispatchEvent('dragover', { dataTransfer: data });
    await expect(list.getByText('Drop to link')).toBeVisible();
    await step('Drop it', async () => {
      await list.dispatchEvent('drop', { dataTransfer: data });
      await expect(page.getByTestId('link-pane').getByText('dn.pdf')).toBeVisible();
    });
  });
});

test('Link to… on a To-review file picks a target, links and says where it went', { tag: '@portal.linked-papers.link-to' }, async ({ page, step }) => {
  const { api, note, bill, linked } = world();
  const papers = async () => {
    await papersOnBill(page, bill.id, linked);
    await page.route(/\/v1\/receipts\/[^/]+\/link-targets/, (route) =>
      route.fulfill({ json: { matches: [], bills: [{ type: 'bill', id: bill.id, title: bill.vendor, number: bill.reference, docType: null, date: TODAY, amount: '1170.00', currency: 'ILS' }], expenses: [], issued: [] } }),
    );
  };
  await step('Open a To-review file and press Link to…', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses/receipts/${note.id}`, 'en', { beforeGoto: papers });
    await page.getByRole('button', { name: 'Link to…' }).click();
  });
  await step('Search a bill and choose it', async () => {
    await page.getByRole('searchbox').fill(bill.vendor.slice(0, 4));
    await expect(page.getByRole('heading', { name: 'Supplier bills' })).toBeVisible();
    await page.getByRole('button', { name: new RegExp(bill.vendor) }).first().click();
  });
  await step('Press Link', async () => {
    await page.getByRole('button', { name: 'Link', exact: true }).click();
    await expect(page.getByText(/Linked to Supplier bill/)).toBeVisible();
  });
});

test('Unlink removes the paper with no confirm and Undo puts it back', { tag: '@portal.linked-papers.unlink-undo' }, async ({ page, step }) => {
  const { api, bill, linked } = world({}, [PAPER]);
  const papers = () => papersOnBill(page, bill.id, linked);
  await step('Open a paper on a bill', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}`, 'en', { beforeGoto: papers });
    await drawerOf(page, bill.vendor).getByRole('button', { name: /Delivery note/ }).click();
  });
  await step('Press Unlink', async () => {
    await page.getByRole('button', { name: 'Unlink' }).click();
    await expect(page.getByText('Unlinked')).toBeVisible();
  });
  await step('Press Undo', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(drawerOf(page, bill.vendor).getByRole('button', { name: /Delivery note/ })).toBeVisible();
  });
});

test('A read-only person sees the papers and no Link row or Unlink', { tag: '@portal.linked-papers.read-only' }, async ({ page, step }) => {
  const { bill, linked } = world({}, [PAPER]);
  const api = new FakeApi({ profiles: [{ ...FIRM, billsAccess: 'read' as const }], bills: [bill], extraFeatures: ['linked_papers'], billLinked: { [bill.id]: linked } });
  const papers = () => papersOnBill(page, bill.id, linked);
  await step('Open a bill with a paper as a read-only role', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}`, 'en', { beforeGoto: papers });
    const drawer = drawerOf(page, bill.vendor);
    await expect(drawer.getByRole('heading', { name: 'Linked documents' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Link a document' })).toHaveCount(0);
    await drawer.getByRole('button', { name: /Delivery note/ }).click();
    await expect(page.getByRole('button', { name: 'Unlink' })).toHaveCount(0);
  });
});

/** MUT-429: Link to… onto an expense, and what the person reads when the expense refuses. Written, not run. */
const expenseWorld = () => {
  const spent = expense(1, { amount: '212.00', vendor: 'Spinneys', occurredOn: '2026-12-10' });
  const note = libraryReceipt(1, { filename: 'spinneys-copy.pdf', receivedOn: TODAY });
  const api = new FakeApi({ profiles: [FIRM], expenses: [spent], receipts: [note], extraFeatures: ['linked_papers'] });
  const targets = async (page: Page) => {
    await page.route(/\/v1\/receipts\/[^/]+\/link-targets/, (route) =>
      route.fulfill({ json: { matches: [], bills: [], expenses: [{ type: 'expense', id: spent.id, title: 'Spinneys', number: null, docType: null, date: '2026-12-10', amount: '212.00', currency: 'ILS' }], issued: [] } }),
    );
  };
  return { api, spent, note, targets };
};
test('Link to… an existing expense files the receipt on it and says where it went', { tag: '@portal.linked-papers.link-to-expense' }, async ({ page, step }) => {
  const { api, spent, note, targets } = expenseWorld();
  await step('Open a To-review file, press Link to…, search an expense and choose it', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses/receipts/${note.id}`, 'en', { beforeGoto: () => targets(page) });
    await page.getByRole('button', { name: 'Link to…' }).click();
    await page.getByRole('searchbox').fill('Spin');
    await page.getByRole('button', { name: /Spinneys/ }).first().click();
  });
  await step('Say it is a receipt and press Attach as receipt: the notice reads Linked to the expense, with Show', async () => {
    // Nothing has read the file's kind, so the person picks it before the button can act
    await page.getByRole('radio', { name: 'Receipt' }).click();
    await page.getByRole('button', { name: 'Attach as receipt' }).click();
    await expect(page.getByTestId('toast-live').getByText(/Linked to/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show' })).toBeVisible();
    await expect.poll(() => api.last('POST', new RegExp(`^/v1/receipts/${note.id}/file$`))?.body).toEqual({ expenseId: spent.id });
    expect(api.last('PATCH', new RegExp(`^/v1/receipts/${note.id}$`))?.body).toEqual({ documentKind: 'RECEIPT' });
  });
});

test('Link to… an expense that holds the most files says so, and nothing moves', { tag: '@portal.linked-papers.link-to-expense-full' }, async ({ page, step }) => {
  const { api, note, targets } = expenseWorld();
  await step('Choose the expense', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses/receipts/${note.id}`, 'en', {
      beforeGoto: async () => {
        await targets(page);
        await page.route(new RegExp(`/v1/receipts/${note.id}/file$`), (route) => route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'too many', details: { reason: 'TOO_MANY_RECEIPTS' } } } }));
      },
    });
    await page.getByRole('button', { name: 'Link to…' }).click();
    await page.getByRole('searchbox').fill('Spin');
    await page.getByRole('button', { name: /Spinneys/ }).first().click();
  });
  await step('Say it is a receipt and press Attach as receipt: the banner names the reason; the file stays in To review', async () => {
    await page.getByRole('radio', { name: 'Receipt' }).click();
    await page.getByRole('button', { name: 'Attach as receipt' }).click();
    await expect(page.getByRole('alert')).toContainText('This expense has the most files it can hold.');
    await expect(page.getByTestId('link-pane')).toBeVisible();
  });
});
