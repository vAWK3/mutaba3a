import { test, expect } from '../../support/qa';
import { OFFICE_A, OFFICE_B, customer, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/** MUT-2141 (ISSUE_FIRST, layout A). Written with the build, not run yet (sprint 2026-12-17): QA runs it before the release. */
const C1 = customer(0).id;
const C2 = customer(1).id;
const WORLD = {
  profiles: [office(OFFICE_A, 'Nour Studio')],
  invoicing: 'ready' as const,
  clients: 2,
  clientNames: ['Northwind Labs', 'Orchard Co'],
  extraFeatures: ['issue_first', 'quotes'],
};

test('Income leads with Issue document on the suggested type and a tapped type stays', { tag: '@portal.issue-first.income-header' }, async ({ page, step }) => {
  const api = new FakeApi({ ...WORLD, typeSuggestion: { business: { docType: 'PAYMENT_REQUEST', source: 'LAST_BY_BUSINESS' } } });

  await step('Open Income on a business that issues, with issue first on', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByRole('button', { name: 'Issue document' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record without document' })).toBeVisible();
  });

  await step('Choose Issue document', async () => {
    await page.getByRole('button', { name: 'Issue document' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(drawer.getByRole('radio', { name: 'Transaction invoice' })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Choose a client, then Tax invoice/receipt, then another client', async () => {
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByLabel('Client').fill('Northwind');
    await drawer.getByRole('option', { name: /Northwind Labs/ }).click();
    await drawer.getByRole('radio', { name: 'Tax invoice/receipt' }).click();
    await drawer.getByLabel('Client').fill('Orchard');
    await drawer.getByRole('option', { name: /Orchard Co/ }).click();
    await expect(drawer.getByRole('radio', { name: 'Tax invoice/receipt' })).toHaveAttribute('aria-checked', 'true');
  });
});

test('Record without document opens the Add income drawer', { tag: '@portal.issue-first.record-without-document' }, async ({ page, step }) => {
  const api = new FakeApi(WORLD);
  await step('Open Income on a business that issues, with issue first on', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
  });
  await step('Choose Record without document', async () => {
    await page.getByRole('button', { name: 'Record without document' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});

test("A client with a preference opens the drawer on its type", { tag: '@portal.issue-first.preference-wins' }, async ({ page, step }) => {
  const api = new FakeApi({ ...WORLD, typeSuggestion: { business: { docType: 'TAX_INVOICE', source: 'DEFAULT' }, byCustomer: { [C2]: { docType: 'TAX_INVOICE_RECEIPT', source: 'PREFERENCE' } } } });
  await step("Open a client's page, on a business with issue first on and a preference for that client", async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C2}`);
  });
  await step('Choose Issue document', async () => {
    await page.getByTestId('issue-open').first().click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await expect(drawer.getByRole('radio', { name: 'Tax invoice/receipt' })).toHaveAttribute('aria-checked', 'true');
  });
  void C1;
});

test('A personal profile keeps Add income first', { tag: '@portal.issue-first.personal-unchanged' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_B, 'Personal'), type: 'PERSONAL', personalDefault: true }], extraFeatures: ['issue_first'] });
  await step('Open Income on a personal profile, with issue first on', async () => {
    await api.open(page, `/p/${OFFICE_B}/owed`);
    await expect(page.getByRole('button', { name: /Add income/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Issue document' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Record without document' })).toHaveCount(0);
  });
});
