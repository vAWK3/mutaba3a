import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, libraryReceipt, todayInJerusalem, dmy } from '../../support/portalApi';
import { stubBill } from '../../support/billsApi';
import { waitingBody, waitingItem } from '../../support/waitingStub';

/**
 * MUT-309 (epic MUT-298; MUT-308's routes, ADR-360): vendor bills in the portal over the in-memory API, which answers
 * the way the server does (qa/support/billsApi.ts). Design: .claude/designs/mut-309-portal-bills.md.
 */

const PHONE = { width: 375, height: 812 };
const AR_TO_PAY = 'للدفع';
const TODAY = todayInJerusalem();
const FIRM = { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' as const };
const BILLS = `/p/${OFFICE_A}/expenses/bills`;
const drawerOf = (page: import('@playwright/test').Page, name: string | RegExp) => page.getByRole('dialog', { name });
/** MUT-2539: bills and expenses are one list; `?view=bills` opens it on To pay. */
const rowsOf = (page: import('@playwright/test').Page, source: 'bill' | 'expense') => page.locator(`[data-testid="expense-document-row"][data-source="${source}"]`);
const toPayTab = (page: import('@playwright/test').Page, name = 'To pay') => page.getByRole('tab', { name, exact: true });

test('An owner adds a bill by hand; it is listed unpaid and We owe counts it', { tag: '@portal.bills.add-by-hand' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM] });

  await step('Open the old Bills address on a firm profile with no bills: Expenses on To pay', async () => {
    await api.open(page, BILLS);
    await expect(toPayTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Nothing here.')).toBeVisible();
  });

  await step('Add bill with a vendor and ₪1,170, keeping the due date 30 days after the bill date', async () => {
    await page.getByRole('button', { name: 'Add bill' }).first().click();
    const drawer = drawerOf(page, 'New bill');
    await drawer.getByLabel(/^Supplier(?!['’])/).fill('Nablus Print House');
    await drawer.getByLabel(/^Amount\b/).fill('1170');
    await drawer.getByRole('button', { name: 'Save bill' }).click();
    await expect(drawerOf(page, 'Nablus Print House')).toBeVisible();
    expect(api.last('POST', '/v1/bills')?.body).toMatchObject({ vendor: 'Nablus Print House', amount: '1170.00', currency: 'ILS', issueDate: TODAY });
    await drawerOf(page, 'Nablus Print House').getByRole('button', { name: 'Close' }).click();
    await expect(rowsOf(page, 'bill').filter({ hasText: 'Nablus Print House' })).toContainText('₪1,170.00');
    await expect(page.getByTestId('expenses-totals')).toContainText(/₪1,170\.00\s*to pay/);
  });
});

test('A To-review receipt becomes a bill in one step and leaves To review', { tag: '@portal.bills.from-receipt' }, async ({ page, step }) => {
  const read = {
    readerVersion: 'phone-1.4',
    date: { value: TODAY, source: 'qr', confidence: 0.98 },
    totalMinor: { value: '117000', source: 'qr', confidence: 0.98 },
    currency: { value: 'ILS', source: 'qr', confidence: 0.98 },
    vendorName: { value: 'Al-Quds Office Supplies', source: 'qr', confidence: 0.95 },
  };
  const receipt = libraryReceipt(1, { filename: 'invoice-88231.jpg', suggested: read, receivedOn: TODAY });
  const api = new FakeApi({ profiles: [FIRM], receipts: [receipt] });

  await step('Open a To-review receipt and answer Not paid yet', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses/receipts/${receipt.id}`);
    await page.getByRole('group', { name: 'How was it paid?' }).getByRole('button', { name: 'Not paid yet' }).click();
    await expect(page.getByLabel(/^Supplier(?!['’])/)).toHaveValue('Al-Quds Office Supplies');
    await expect(page.getByLabel(/^Amount\b/)).toHaveValue('1170.00');
    await expect(page.getByLabel(/^Bill date/)).toHaveValue(dmy(TODAY));
  });

  await step('Save bill', async () => {
    await page.getByRole('button', { name: 'Save bill' }).click();
    await expect(page.getByText('Saved as a bill')).toBeVisible();
    expect(api.last('POST', '/v1/bills')?.body).toMatchObject({ receiptId: receipt.id });
    expect(api.calls('POST', new RegExp(`/receipts/${receipt.id}/approve$`))).toHaveLength(0);
  });

  await step('Open the bill', async () => {
    await page.goto(BILLS);
    await rowsOf(page, 'bill').filter({ hasText: 'Al-Quds Office Supplies' }).click();
    await expect(drawerOf(page, 'Al-Quds Office Supplies').getByText('invoice-88231.jpg')).toBeVisible();
  });
});

test('A bill paid in two parts reads Partly paid, then Paid, and Spent lists two expenses from it', { tag: '@portal.bills.pay-in-two-parts' }, async ({ page, step }) => {
  const bill = stubBill(1, TODAY);
  const api = new FakeApi({ profiles: [FIRM], bills: [bill] });

  await step('Open the bill and record a payment of ₪500', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}`);
    await drawerOf(page, 'Al-Quds Office Supplies').getByRole('button', { name: 'Record payment' }).click();
    const pane = drawerOf(page, 'Record payment · Al-Quds Office Supplies');
    await pane.getByLabel(/^Amount\b/).fill('500');
    await expect(pane.getByText('Left after this').locator('..')).toContainText('₪670.00');
    await pane.getByRole('button', { name: 'Record payment' }).click();
    const drawer = drawerOf(page, 'Al-Quds Office Supplies');
    await expect(drawer.getByText('Partly paid')).toBeVisible();
    await expect(drawer.getByRole('group', { name: 'Amounts' })).toContainText('₪670.00');
  });

  await step('Record a payment of the rest', async () => {
    await drawerOf(page, 'Al-Quds Office Supplies').getByRole('button', { name: 'Record payment' }).click();
    await drawerOf(page, 'Record payment · Al-Quds Office Supplies').getByRole('button', { name: 'Record payment' }).click();
    const drawer = drawerOf(page, 'Al-Quds Office Supplies');
    await expect(drawer.locator('.hp-bill-pill-in').getByText('Paid', { exact: true })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Record payment' })).toHaveCount(0);
    expect(api.calls('POST', '/v1/bill-payments')).toHaveLength(2);
  });

  await step('Open Spent › Expenses', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses`);
    const rows = rowsOf(page, 'expense');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: '₪500.00' })).toHaveCount(1);
    await expect(rows.filter({ hasText: '₪670.00' })).toHaveCount(1);
  });
});

test('Reversing a payment, with a reason, makes the bill owe that money again and removes its expense', { tag: '@portal.bills.reverse-reopens' }, async ({ page, step }) => {
  const bill = stubBill(1, TODAY);
  const api = new FakeApi({ profiles: [FIRM], bills: [bill] });
  await api.open(page, `${BILLS}?bill=${bill.id}&billPane=pay`);
  const pane = drawerOf(page, 'Record payment · Al-Quds Office Supplies');
  await pane.getByLabel(/^Amount\b/).fill('500');
  await pane.getByRole('button', { name: 'Record payment' }).click();

  await step('Open a partly paid bill and choose Reverse payment', async () => {
    const drawer = drawerOf(page, 'Al-Quds Office Supplies');
    await expect(drawer.getByText('Partly paid')).toBeVisible();
    await drawer.getByRole('button', { name: 'Reverse payment' }).click();
  });

  await step('Confirm without a reason, then with one', async () => {
    const confirm = drawerOf(page, 'Al-Quds Office Supplies').getByRole('group', { name: /^Reverse BILLPAY-/ });
    await confirm.getByRole('button', { name: 'Reverse payment' }).click();
    await expect(confirm.getByText('Give a reason')).toBeVisible();
    expect(api.calls('POST', /\/bill-payments\/[^/]+\/reverse$/)).toHaveLength(0);
    await confirm.getByLabel('Reason').fill('Paid the wrong bill');
    await confirm.getByRole('button', { name: 'Reverse payment' }).click();
    const drawer = drawerOf(page, 'Al-Quds Office Supplies');
    await expect(drawer.getByRole('list', { name: 'Payments' })).toContainText('Reversed');
    await expect(drawer.getByRole('group', { name: 'Amounts' })).toContainText('₪1,170.00');
    await page.goto(`/p/${OFFICE_A}/expenses`);
    await expect(rowsOf(page, 'bill')).toHaveCount(1);
    await expect(rowsOf(page, 'expense')).toHaveCount(0);
  });
});

test('An expense posted by a bill payment opens read-only and links to its bill', { tag: '@portal.bills.posted-expense-read-only' }, async ({ page, step }) => {
  const bill = stubBill(1, TODAY);
  const api = new FakeApi({ profiles: [FIRM], bills: [bill] });
  await api.open(page, `${BILLS}?bill=${bill.id}&billPane=pay`);
  const pane = drawerOf(page, 'Record payment · Al-Quds Office Supplies');
  await pane.getByLabel(/^Amount\b/).fill('500');
  await pane.getByRole('button', { name: 'Record payment' }).click();
  await expect(drawerOf(page, 'Al-Quds Office Supplies').getByText('Partly paid')).toBeVisible();

  await step('Open an expense that came from a bill payment', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses`);
    await rowsOf(page, 'expense').click();
    await expect(page.getByText('From bill · Al-Quds Office Supplies')).toBeVisible();
    await expect(page.getByText('Changes only by reversing the payment.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  });

  await step('Open its bill', async () => {
    await page.getByRole('link', { name: 'Open bill' }).click();
    await expect(drawerOf(page, 'Al-Quds Office Supplies')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/expenses\\?view=bills&bill=${bill.id}`));
  });
});

test('An overdue bill is marked and sits in its aging bucket', { tag: '@portal.bills.overdue-marked' }, async ({ page, step }) => {
  const late = stubBill(1, TODAY, { dueIn: -10, vendor: 'Jerusalem Power Co.' });
  const soon = stubBill(2, TODAY, { dueIn: 3 });
  const api = new FakeApi({ profiles: [FIRM], bills: [late, soon] });

  // MUT-2539: bills and expenses are one list, so the old Bills address opens Expenses on To pay (no aging row). MUT-2595: days late, and a Late filter.
  await step('Open Bills with one bill 10 days late and one due in 3 days', async () => {
    await api.open(page, BILLS);
    await expect(toPayTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(rowsOf(page, 'bill')).toHaveCount(2);
    await expect(page.getByTestId('expenses-totals')).toContainText(/₪2,340\.00\s*to pay/);
  });

  await step('The late bill says 10 days late, the other To pay, each with its due date', async () => {
    const lateRow = rowsOf(page, 'bill').filter({ hasText: 'Jerusalem Power Co.' });
    const soonRow = rowsOf(page, 'bill').filter({ hasText: 'Al-Quds Office Supplies' });
    await expect(lateRow.locator('.hp-xdoc-statecell')).toHaveText('10 days late');
    await expect(soonRow.locator('.hp-xdoc-statecell')).toHaveText('To pay');
    await expect(lateRow.locator('.hp-xdoc-due')).not.toBeEmpty();
    await expect(soonRow.locator('.hp-xdoc-due')).not.toBeEmpty();
  });

  await step('Turn on Late: only the late bill, and the total is what is past due', async () => {
    await page.getByTestId('expenses-filter-late').click();
    await expect(page).toHaveURL(/late=/);
    await expect(rowsOf(page, 'bill')).toHaveCount(1);
    await expect(page.getByTestId('expenses-totals')).toContainText(/₪1,170\.00\s*to pay/);
    await expect(page.getByTestId('expenses-totals')).not.toContainText('spent');
  });
});

test('Owed shows Owed to us and We owe side by side, per currency, never summed', { tag: '@portal.bills.we-owe' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM], bills: [stubBill(1, TODAY), stubBill(2, TODAY, { currency: 'USD', amount: '240.00', vat: null, vendor: 'Cloud Hosting Ltd' })] });

  await step('Open Owed with open bills in ILS and USD', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByRole('group', { name: 'Owed to us · ILS' })).toBeVisible();
    const weOwe = page.getByRole('group', { name: 'We owe · ILS' });
    await expect(weOwe).toContainText('₪1,170.00');
    await expect(weOwe.getByRole('link', { name: 'Bills' })).toHaveAttribute('href', `/p/${OFFICE_A}/expenses?view=bills`); // MUT-1418: Bills is a view of Expenses
  });

  await step('Switch to USD', async () => {
    await page.getByRole('tab', { name: 'USD' }).click();
    await expect(page.getByRole('group', { name: 'We owe · USD' })).toContainText('$240.00');
    await expect(page.getByRole('group', { name: 'Owed to us · USD' })).toBeVisible();
    await expect(page.getByText('$1,410.00')).toHaveCount(0);
  });
});

test('Home lists bills overdue and due this week by vendor and days, with no amounts', { tag: '@portal.bills.home-due' }, async ({ page, step }) => {
  const late = stubBill(1, TODAY, { dueIn: -10, vendor: 'Jerusalem Power Co.' });
  const api = new FakeApi({ profiles: [FIRM], bills: [stubBill(2, TODAY, { dueIn: 3 }), late, stubBill(3, TODAY, { dueIn: 40, vendor: 'Later Ltd' })] });

  // Waiting for you reads the server's own list; this is its answer for the same two bills
  const due = [late, stubBill(2, TODAY, { dueIn: 3 })].map((b) => waitingItem('bill', b.id, { action: 'PAY', opens: { kind: 'BILL', id: b.id }, party: b.vendor, amountMinor: '117000', currency: 'ILS', dueOn: b.dueDate }));
  await api.stub('**/v1/waiting', (route) => route.fulfill({ json: waitingBody([{ source: 'bill', filter: 'PAY', items: due }]) }));

  await step('Open home with one bill 10 days late and one due in 3 days', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    const line = page.getByRole('region', { name: 'Needs you' }).getByRole('link', { name: /Bills (due|to pay)/ });
    await expect(line).toContainText('2');
    await expect(line).not.toContainText('₪');
    await line.click();
    await expect(page).toHaveURL(new RegExp(`/waiting\\?filter=pay`));
    const items = page.getByRole('region', { name: /Bills (due|to pay)/ }).getByRole('listitem');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('Jerusalem Power Co.');
  });

  await step('Open a bill from the group', async () => {
    await page.getByRole('region', { name: /Bills (due|to pay)/ }).getByRole('button', { name: /Jerusalem Power Co\./ }).click();
    await expect(drawerOf(page, 'Jerusalem Power Co.')).toBeVisible();
  });
});

test('A profile that is not a firm shows nothing of bills', { tag: '@portal.bills.not-on-personal' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], bills: [stubBill(1, TODAY, { dueIn: -10 })] });

  await step('Open Spent, Owed and home on a business profile that is not a firm', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expect(page.getByRole('navigation', { name: 'Expenses pages' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Expenses pages' }).getByRole('link', { name: 'Bills' })).toHaveCount(0);
    await page.goto(`/p/${OFFICE_A}/owed`);
    await expect(page.getByText('We owe')).toHaveCount(0);
    await page.goto(`/p/${OFFICE_A}`);
    await expect(page.getByRole('region', { name: 'Needs you' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Bills (due|to pay)/ })).toHaveCount(0);
    expect(api.calls('GET', '/v1/bills')).toHaveLength(0);
    expect(api.calls('GET', '/v1/summaries/payables')).toHaveLength(0);
  });
});

test('Bills read right to left in Arabic at 375 px', { tag: '@portal.bills.arabic-rtl' }, async ({ page, step }) => {
  const bill = stubBill(1, TODAY, { dueIn: -10, vendor: 'كهرباء القدس' });
  const api = new FakeApi({ profiles: [FIRM], bills: [bill] });

  await step('Open Bills and a bill in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await api.open(page, BILLS, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(toPayTab(page, AR_TO_PAY)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('expenses-totals')).toContainText('1,170.00');
    await expectNoHorizontalOverflow(page, 'Bills, Arabic, 375');
    await rowsOf(page, 'bill').filter({ hasText: 'كهرباء القدس' }).click();
    await expect(drawerOf(page, 'كهرباء القدس')).toContainText('متأخرة 10 أيام');
    await expectNoHorizontalOverflow(page, 'Bill drawer, Arabic, 375');
  });
});

test('The empty Bills list shows its scene, the nuqta dropping in', { tag: '@portal.bills.empty-art' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM] });

  // ADR-763 (MUT-2539): Bills is To pay on Expenses; Add bill sits in the page's header.
  await step('Open Expenses, To pay, on a firm profile with no bills', async () => {
    await api.open(page, BILLS);
    const empty = page.locator('.hp-bills-empty');
    await expect(empty.getByText('Nothing here.')).toBeVisible();
    await expect(empty.locator('[data-scene="bills-empty"]:not([data-placeholder])')).toBeVisible();
    await expect(empty.locator('[data-scene="bills-empty"] [data-part="nuqta"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add bill' })).toBeVisible();
  });
});

test('Paying what is left turns the pill to Paid and shows the paid spot once', { tag: '@portal.bills.paid-moment' }, async ({ page, step }) => {
  const bill = stubBill(1, TODAY);
  const api = new FakeApi({ profiles: [FIRM], bills: [bill] });
  const pane = () => drawerOf(page, 'Record payment · Al-Quds Office Supplies');
  const drawer = () => drawerOf(page, 'Al-Quds Office Supplies');

  await step('Open an unpaid bill and Record payment, typing ₪500 then ₪1,170', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}`);
    await drawer().getByRole('button', { name: 'Record payment' }).click();
    const left = pane().getByText('Left after this').locator('..').locator('.hp-counting');
    await pane().getByLabel(/^Amount\b/).fill('500');
    await expect(left).toHaveText('₪670.00');
    await pane().getByLabel(/^Amount\b/).fill('1170');
    await expect(left).toHaveText('₪0.00');
  });

  await step('Record the payment', async () => {
    await pane().getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer().locator('.hp-bill-pill')).toContainText('Paid');
    await expect(drawer().locator('[data-scene="bill-paid"]')).toBeVisible();
    await expect(drawer().getByRole('status')).toHaveText('Payment recorded · ₪0.00 left');
    await expect(drawer().locator('.drawer-title')).toBeFocused();
    await expect(drawer().getByRole('group', { name: 'Amounts' }).locator('.hp-counting').last()).toHaveText('₪0.00');
  });

  await step('Close the drawer and open the bill again', async () => {
    await drawer().getByRole('button', { name: 'Close' }).click();
    // A settled bill is listed under Paid as its expense, which links back to the bill
    await page.getByRole('tab', { name: 'Paid', exact: true }).click();
    await rowsOf(page, 'expense').filter({ hasText: 'Al-Quds Office Supplies' }).click();
    await page.getByRole('link', { name: 'Open bill' }).click();
    await expect(drawer().locator('.hp-bill-pill')).toContainText('Paid');
    await expect(drawer().locator('[data-scene="bill-paid"]')).toHaveCount(0);
  });
});

const BUSINESS = { ...office(OFFICE_A, 'Nour Studio'), bills: true };
const PDF = { name: 'card-slip.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 slip') };

test('A business profile that is not a firm shows Bills and its payables', { tag: '@portal.bills.business-profile' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [BUSINESS], bills: [stubBill(1, TODAY)] });

  await step('Open Expenses on a business profile that is not a firm, with one open bill', async () => {
    await api.open(page, BILLS);
    await expect(toPayTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(rowsOf(page, 'bill').filter({ hasText: 'Al-Quds Office Supplies' })).toBeVisible();
    await expect(page.getByTestId('expenses-totals')).toContainText(/₪1,170\.00\s*to pay/);
  });
});

test('Paying a bill by Card with a receipt files it, and the expense never reaches Needs receipt', { tag: '@portal.bills.pay-card-add-receipt' }, async ({ page, step }) => {
  const bill = stubBill(1, TODAY);
  const api = new FakeApi({ profiles: [BUSINESS], bills: [bill] });

  await step('Open an unpaid bill and Record payment', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}`);
    await drawerOf(page, 'Al-Quds Office Supplies').getByRole('button', { name: 'Record payment' }).click();
  });

  await step('Choose Card and upload a receipt file', async () => {
    const pane = drawerOf(page, 'Record payment · Al-Quds Office Supplies');
    await pane.getByRole('radio', { name: 'Card' }).check();
    await pane.getByTestId('bill-receipt-input').setInputFiles(PDF);
    await expect(pane.getByText('card-slip.pdf')).toBeVisible();
  });

  await step('Record the payment', async () => {
    await drawerOf(page, 'Record payment · Al-Quds Office Supplies').getByRole('button', { name: 'Record payment' }).click();
    await expect(drawerOf(page, 'Al-Quds Office Supplies')).toBeVisible();
    expect(api.last('POST', '/v1/bill-payments')?.body).toMatchObject({ method: 'CARD' });
    await expect.poll(() => api.calls('POST', /\/v1\/expenses\/[^/]+\/receipts$/).length).toBe(1);
  });

  await step('Open Needs receipt', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses`);
    await expect(page.getByRole('navigation', { name: 'Expenses pages' }).getByRole('link', { name: 'Documents' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Expenses pages' }).getByRole('link', { name: /Needs receipt/ })).toHaveCount(0);
  });
});

test('Paying a bill with no receipt leaves its expense in Needs receipt', { tag: '@portal.bills.pay-later' }, async ({ page, step }) => {
  const bill = stubBill(1, TODAY);
  const api = new FakeApi({ profiles: [BUSINESS], bills: [bill] });

  await step('Open an unpaid bill and Record payment by Bank transfer with the receipt slot empty', async () => {
    await api.open(page, `${BILLS}?bill=${bill.id}&billPane=pay`);
    const pane = drawerOf(page, 'Record payment · Al-Quds Office Supplies');
    await expect(pane.getByRole('radio', { name: 'Bank transfer' })).toBeChecked();
    await pane.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawerOf(page, 'Al-Quds Office Supplies')).toBeVisible();
  });

  await step('Open Needs receipt', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses?view=needs`);
    const row = page.getByTestId('needs-receipt-row');
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('button', { name: 'Attach' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Without receipt', exact: true })).toBeVisible();
  });
});

