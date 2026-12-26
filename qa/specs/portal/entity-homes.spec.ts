import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, QA_USER_ID, customer, office } from '../../support/portal';
import { FakeApi, customerSummary, expense, project, receivable, todayInJerusalem, uid } from '../../support/portalApi';

/**
 * MUT-2251, MUT-2252, MUT-2253 (entity homes, Basel's picks A/A/A on 2026-12-18): a supplier's page, the payment accounts
 * in a business profile's settings with each account's page, and a client's Matters tab with the read-only matter drawer.
 * Each flow runs in Arabic first (the portal's default), then the headings are checked again in English.
 */

const TODAY = todayInJerusalem();
const YEAR = TODAY.slice(0, 4);
const LAST_YEAR = String(Number(YEAR) - 1);
const FIRM = { ...office(OFFICE_A, 'Nour Studio'), role: 'OWNER' as const };

const AR_TABS = ['الحركات', 'المستندات', 'التفاصيل'] as const;

/** Open `path` in `language` and wait for the page's own landmark. */
const openIn = async (api: FakeApi, page: Page, path: string, language: 'ar' | 'en') => {
  await api.open(page, path, language);
};

// ---------------------------------------------------------------- MUT-2251: the supplier page

const V1 = uid(0xa, 701);
const V2 = uid(0xa, 702);
const receiptOf = (expenseId: string) => ({ id: uid(0xc, 701), expenseId, filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: 2048, status: 'READY' as const, scanStatus: 'CLEAN' as const, uploadedByUserId: QA_USER_ID, createdAt: '2026-10-01T09:00:00.000Z', completedAt: '2026-10-01T09:00:00.000Z' });

function vendorWorld() {
  const withReceipt = { ...expense(701, { amount: '120.00', title: 'Paper', vendor: 'Al-Quds Stationery', occurredOn: `${YEAR}-01-10` }), vendorId: V1 };
  withReceipt.receipts = [receiptOf(withReceipt.id)];
  const noReceipt = { ...expense(702, { amount: '80.00', title: 'Pens', vendor: 'Al-Quds Stationery', occurredOn: `${YEAR}-01-12` }), vendorId: V1 };
  const dollars = { ...expense(703, { amount: '30.00', currency: 'USD', title: 'Imported ink', vendor: 'Al-Quds Stationery', occurredOn: `${YEAR}-01-14` }), vendorId: V1 };
  const lastYear = { ...expense(705, { amount: '15.00', title: 'Old stapler', vendor: 'Al-Quds Stationery', occurredOn: `${LAST_YEAR}-03-01` }), vendorId: V1 };
  const other = { ...expense(704, { amount: '999.00', title: 'Posters', vendor: 'Bait Lahm Print', occurredOn: `${YEAR}-01-11` }), vendorId: V2 };
  return {
    withReceipt,
    api: new FakeApi({
      profiles: [FIRM],
      expenses: [withReceipt, noReceipt, dollars, lastYear, other],
      vendors: [
        { name: 'Al-Quds Stationery', id: V1, phone: '0599123456', email: 'orders@alquds.example.test' },
        { name: 'Bait Lahm Print', id: V2, registrationNo: '514567890' },
      ],
    }),
  };
}

test('An expense with a saved supplier opens the supplier page: Ledger, Documents, Details with No tax ID', { tag: '@portal.entity-homes.vendor-page' }, async ({ page, step }) => {
  const { api, withReceipt } = vendorWorld();
  const vendorRows = page.getByTestId('vendor-expenses').getByRole('listitem');

  await step('Arabic: open the expense and choose the supplier link in its drawer', async () => {
    await openIn(api, page, `/p/${OFFICE_A}/expenses?expense=${withReceipt.id}`, 'ar');
    await page.getByTestId('expense-vendor-link').click();
    await expect(page.getByTestId('vendor-page')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Al-Quds Stationery' })).toBeVisible();
    for (const name of AR_TABS) await expect(page.getByRole('tab', { name })).toBeVisible();
  });
  await step('Ledger lists only this supplier’s expenses and this year’s total per currency', async () => {
    await expect(vendorRows).toHaveCount(4);
    await expect(page.getByText('Posters')).toHaveCount(0);
    const totals = page.getByRole('group', { name: 'هذه السنة' });
    await expect(totals).toContainText('200.00');
    await expect(totals).toContainText('30.00');
    await expect(totals).not.toContainText('215.00');
  });
  await step('Documents lists only the expense with a receipt', async () => {
    await page.getByRole('tab', { name: 'المستندات' }).click();
    await expect(vendorRows).toHaveCount(1);
    await expect(vendorRows.first()).toContainText('Paper');
  });
  await step('Details shows “No tax ID”, the phone and the email', async () => {
    await page.getByRole('tab', { name: 'التفاصيل' }).click();
    const details = page.getByTestId('vendor-details');
    await expect(details.getByTestId('vendor-no-tax-id')).toHaveText('لا يوجد رقم مشتغل أو شركة');
    await expect(details).toContainText('0599123456');
    await expect(details).toContainText('orders@alquds.example.test');
  });

  await step('English: the same page reads Ledger, Documents, Details and No tax ID', async () => {
    await openIn(api, page, `/p/${OFFICE_A}/vendors/${V1}?tab=details`, 'en');
    for (const name of ['Ledger', 'Documents', 'Details']) await expect(page.getByRole('tab', { name })).toBeVisible();
    await expect(page.getByTestId('vendor-no-tax-id')).toHaveText('No tax ID');
  });
  await step('A supplier that has a tax ID shows the number, not the flag', async () => {
    await openIn(api, page, `/p/${OFFICE_A}/vendors/${V2}?tab=details`, 'en');
    await expect(page.getByTestId('vendor-details')).toContainText('514567890');
    await expect(page.getByTestId('vendor-no-tax-id')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------- MUT-2252: payment accounts in settings

const ISRACARD = { id: 'c0000000-0000-4000-8000-0000000000a1', kind: 'CARD' as const, label: 'Isracard', tail: '4417', isDefault: true };
const OLD_VISA = { id: 'c0000000-0000-4000-8000-0000000000a3', kind: 'CARD' as const, label: 'Old Visa', tail: '1111', archived: true };

test('Payment accounts in the profile’s settings list the cards, add one and open its page', { tag: '@portal.entity-homes.payment-accounts' }, async ({ page, step }) => {
  const paid = { ...expense(711, { amount: '45.00', title: 'Lunch', vendor: 'Cafe Zeitoun', occurredOn: TODAY }), paymentAccountId: ISRACARD.id };
  const elsewhere = { ...expense(712, { amount: '700.00', title: 'Rent', vendor: 'Landlord', occurredOn: TODAY }), paymentAccountId: 'c0000000-0000-4000-8000-0000000000a9' };
  const api = new FakeApi({ profiles: [FIRM], paymentAccounts: [ISRACARD, OLD_VISA], expenses: [paid, elsewhere] });
  const section = page.getByTestId('payment-accounts-section');
  const SETTINGS = `/p/${OFFICE_A}/profiles/${OFFICE_A}/accounts`;

  await step('Arabic: open the business profile’s settings, حسابات الدفع', async () => {
    await openIn(api, page, SETTINGS, 'ar');
    await expect(section).toBeVisible();
    await expect(section.getByText('Isracard')).toBeVisible();
    await expect(section.getByRole('button', { name: 'المُزالة (1)' })).toBeVisible();
  });
  await step('Choose إضافة بطاقة, type 9020 and the name Leumi Visa, then إضافة', async () => {
    await section.getByRole('button', { name: 'إضافة بطاقة' }).click();
    await page.getByLabel('آخر 4 أرقام').fill('9020');
    await page.getByLabel('الاسم').fill('Leumi Visa');
    await page.getByRole('button', { name: 'إضافة', exact: true }).click();
    await expect(section.getByText('Leumi Visa')).toBeVisible();
    expect(api.last('POST', '/v1/payment-accounts')?.body).toMatchObject({ kind: 'CARD', tail: '9020', label: 'Leumi Visa' });
  });
  await step('Removed accounts open from the المُزالة (1) row', async () => {
    await section.getByRole('button', { name: 'المُزالة (1)' }).click();
    await expect(section.getByText('Old Visa')).toBeVisible();
  });
  await step('Open Isracard: this month’s spending, only the expenses paid with it, and تعديل', async () => {
    await section.getByRole('link', { name: /Isracard/ }).click();
    const account = page.getByTestId('payment-account-page');
    await expect(account).toBeVisible();
    await expect(account.getByRole('group', { name: 'هذا الشهر' })).toContainText('45.00');
    const activity = account.getByTestId('payment-account-activity').getByRole('listitem');
    await expect(activity).toHaveCount(1);
    await expect(activity.first()).toContainText('Cafe Zeitoun');
    await expect(account.getByRole('button', { name: 'تعديل' })).toBeVisible();
  });

  await step('English: the account page reads This month and Edit; the list reads Add card', async () => {
    await openIn(api, page, `${SETTINGS}?account=${ISRACARD.id}`, 'en');
    const account = page.getByTestId('payment-account-page');
    await expect(account.getByRole('group', { name: 'This month' })).toContainText('45.00');
    await expect(account.getByRole('button', { name: 'Edit' })).toBeVisible();
    await openIn(api, page, SETTINGS, 'en');
    await expect(section.getByRole('button', { name: 'Add card' })).toBeVisible();
    await expect(section.getByRole('button', { name: 'Removed (1)' })).toBeVisible();
  });
});

// ---------------------------------------------------------------- MUT-2253: a client's Matters tab

const C1 = customer(0).id;
const RETAINER = project(721, C1, 'Retainer 2026');
const WEBSITE = project(722, C1, 'Website');

test('A client with matters has a Matters tab; a matter opens read-only with its money and entries', { tag: '@portal.entity-homes.client-matters' }, async ({ page, step }) => {
  const summary = customerSummary(C1, {
    currency: 'ILS',
    outstanding: '2000.00',
    overdue: '0.00',
    status: 'DUE',
    matters: [
      { projectId: RETAINER.id, agreed: '5000.00', posted: '3000.00', paid: '1000.00', outstanding: '2000.00', status: 'DUE' },
      { projectId: WEBSITE.id, agreed: '800.00', posted: '800.00', paid: '800.00', outstanding: '0.00', status: 'PAID' },
    ],
  });
  const api = new FakeApi({
    profiles: [FIRM],
    clients: 1,
    projects: [RETAINER, WEBSITE],
    customerSummaries: [summary],
    receivables: [receivable(721, { customerId: C1, projectId: RETAINER.id, gross: '3000.00', paid: '1000.00', title: 'Milestone 1', postingDate: `${YEAR}-01-05`, dueDate: `${YEAR}-02-05` })],
  });
  const matters = page.getByTestId('client-matters');

  await step('Arabic: open the client; the الملفات tab is there', async () => {
    await openIn(api, page, `/p/${OFFICE_A}/clients/${C1}`, 'ar');
    await page.getByRole('tab', { name: 'الملفات' }).click();
    await expect(matters).toBeVisible();
  });
  await step('Each matter shows what is outstanding and what was received, the most outstanding first', async () => {
    const rows = matters.getByRole('row');
    await expect(rows.nth(1)).toContainText('Retainer 2026');
    await expect(rows.nth(1)).toContainText('2,000.00');
    await expect(rows.nth(1)).toContainText('1,000.00');
    await expect(rows.nth(2)).toContainText('Website');
    await expect(rows.nth(2)).toContainText('800.00');
  });
  await step('Choose Retainer 2026: the drawer shows المتفق عليه, the entries and يُدار في Malafat, and no edit action', async () => {
    await matters.getByRole('button', { name: 'Retainer 2026' }).click();
    const drawer = page.getByRole('dialog', { name: 'Retainer 2026' });
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('يُدار في Malafat');
    await expect(drawer).toContainText('المتفق عليه');
    await expect(drawer).toContainText('5,000.00');
    await expect(drawer.getByTestId('matter-entries')).toContainText('Milestone 1');
    await expect(drawer.getByRole('button', { name: /تعديل|حفظ|حذف|Edit|Save|Delete/ })).toHaveCount(0);
    await expect(drawer.getByRole('textbox')).toHaveCount(0);
  });

  await step('English: the same tab reads Matters, Agreed and Managed in Malafat', async () => {
    await openIn(api, page, `/p/${OFFICE_A}/clients/${C1}?tab=matters&matter=${RETAINER.id}`, 'en');
    await expect(page.getByRole('tab', { name: 'Matters' })).toBeVisible();
    const drawer = page.getByRole('dialog', { name: 'Retainer 2026' });
    await expect(drawer).toContainText('Managed in Malafat');
    await expect(drawer).toContainText('Agreed');
    await expect(drawer.getByTestId('matter-entries')).toContainText('Milestone 1');
    await expect(drawer.getByRole('button', { name: /Edit|Save|Delete/ })).toHaveCount(0);
  });
});
