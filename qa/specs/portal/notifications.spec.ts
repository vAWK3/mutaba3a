import { test, expect } from '../../support/qa';
import { ApprovalApi, FIRM, approvalExpense } from '../../support/approvalApi';

/** MUT-2525 (epic MUT-2509): the approval notices in the portal's bell, over the in-memory approval API. */

const row = { kind: 'reminder' as const, profileId: FIRM, profileName: 'Haddad & Partners', subject: null, at: '2026-11-20T09:00:00.000Z', read: false };

test('What waits for approval is one row that opens To approve', { tag: '@portal.notifications.approvals' }, async ({ page, step }) => {
  const api = new ApprovalApi({
    viewer: 'OWNER',
    expenses: [approvalExpense(1, { title: 'Court fee' }), approvalExpense(2, { title: 'Taxi' })],
    bell: [{ ...row, id: 'reminder:a1', reminderKind: 'approvals_waiting', count: 2, target: { type: 'expense_queue', profileId: FIRM } }],
  });

  await step('As the owner, open Home after a submitter sent two expenses', async () => {
    await api.open(page, `/p/${FIRM}`);
    await expect(page.getByTestId('bell-dot')).toBeVisible();
  });

  await step('Press the bell', async () => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const list = page.getByRole('dialog', { name: 'Notifications' });
    await expect(list.getByText('2 expenses wait for approval')).toBeVisible();
    await expect(list).not.toContainText('10.00');
  });

  await step('Press the approval row', async () => {
    await page.getByRole('button', { name: /2 expenses wait for approval/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${FIRM}/waiting\\?filter=approve&section=expense_approval$`));
    await expect(page.getByTestId('approval-row')).toHaveCount(2);
  });
});

test('A sent-back expense opens with its reason', { tag: '@portal.notifications.decided' }, async ({ page, step }) => {
  const sentBack = approvalExpense(1, { title: 'Stationery', approval: 'REJECTED', rejectionReason: 'Receipt unreadable' });
  const api = new ApprovalApi({
    viewer: 'SUBMITTER',
    expenses: [sentBack],
    bell: [{ ...row, id: 'reminder:d1', reminderKind: 'expense_decided', count: 1, decision: 'REJECTED', target: { type: 'expense', profileId: FIRM, expenseId: sentBack.id } }],
  });

  await step('As the submitter, open Spent after an expense was sent back', async () => {
    await api.open(page, `/p/${FIRM}/expenses`);
    await expect(page.getByTestId('bell-dot')).toBeVisible();
  });

  await step('Press the bell', async () => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const list = page.getByRole('dialog', { name: 'Notifications' });
    await expect(list.getByText('Expense sent back')).toBeVisible();
    await expect(list).not.toContainText('Receipt unreadable');
  });

  await step('Press "Expense sent back"', async () => {
    await page.getByRole('button', { name: /Expense sent back/ }).click();
    await expect(page.getByTestId('expense-rejected-banner')).toHaveText('Rejected: Receipt unreadable');
  });
});

/** MUT-2528 (ADR-771): not yet run. */
test('Someone joined is one row that opens the business’s settings', { tag: '@portal.notifications.joined' }, async ({ page, step }) => {
  const api = new ApprovalApi({
    viewer: 'OWNER',
    expenses: [],
    bell: [{ ...row, id: 'reminder:j1', reminderKind: 'member_joined', target: { type: 'people', profileId: FIRM } }],
  });

  await step('As the owner, open Home after someone joined the business', async () => {
    await api.open(page, `/p/${FIRM}`);
    await expect(page.getByTestId('bell-dot')).toBeVisible();
  });

  await step('Press the bell', async () => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText(/^Someone joined/)).toBeVisible();
  });

  await step('Press the joined row', async () => {
    await page.getByRole('button', { name: /Someone joined/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${FIRM}/profiles/${FIRM}$`));
  });
});

/** MUT-2519 (ADR-773): not yet run. */
test('Taken by your accountant is one row that opens the business', { tag: '@portal.notifications.taken' }, async ({ page, step }) => {
  const api = new ApprovalApi({
    viewer: 'OWNER',
    expenses: [],
    bell: [{ ...row, id: 'reminder:t1', reminderKind: 'period_taken', subject: '2026-B5', target: { type: 'period', profileId: FIRM, periodKey: '2026-B5' } }],
  });

  await step('As the owner, open Expenses after the accountant took a period', async () => {
    await api.open(page, `/p/${FIRM}/expenses`);
    await expect(page.getByTestId('bell-dot')).toBeVisible();
  });

  await step('Press the bell', async () => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('Taken by your accountant')).toBeVisible();
  });

  await step('Press the taken row', async () => {
    await page.getByRole('button', { name: /Taken by your accountant/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${FIRM}$`));
  });
});

/** MUT-2523 (ADR-781): not yet run. */
test('3 invoices arrived is one row that opens what waits', { tag: '@portal.notifications.invoices-arrived' }, async ({ page, step }) => {
  const api = new ApprovalApi({
    viewer: 'OWNER',
    expenses: [],
    bell: [{ ...row, id: 'reminder:i1', reminderKind: 'invoices_arrived', subject: null, count: 3, target: { type: 'receipts', profileId: FIRM } }],
  });

  await step('As the owner, open Expenses after invoice copies arrived by email', async () => {
    await api.open(page, `/p/${FIRM}/expenses`);
    await expect(page.getByTestId('bell-dot')).toBeVisible();
  });
  await step('Press the bell', async () => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('3 invoices arrived')).toBeVisible();
  });
  await step('Press the arrived row', async () => {
    await page.getByRole('button', { name: /3 invoices arrived/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${FIRM}/(expenses|waiting)`));
  });
});

/** MUT-2606: not yet run. */
test('Receipts read opens the receipt, a batch the list, a deleted one says so', { tag: '@portal.notifications.receipts-read' }, async ({ page, step }) => {
  const receipt = '00000000-0000-4000-8000-00000000c601';
  const read = { ...row, reminderKind: 'receipts_ready' as const };
  const api = new ApprovalApi({
    viewer: 'OWNER',
    expenses: [],
    bell: [
      { ...read, id: 'reminder:r1', target: { type: 'receipts', profileId: FIRM, receiptId: receipt } },
      { ...read, id: 'reminder:r2', target: { type: 'receipts', profileId: FIRM } },
      { ...read, id: 'reminder:r3', target: { type: 'receipts', profileId: FIRM, deleted: true } },
    ],
  });

  await step('As the owner, open Home after receipts were read', async () => {
    await api.open(page, `/p/${FIRM}`);
    await expect(page.getByTestId('bell-dot')).toBeVisible();
  });
  await step('Press the bell', async () => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    const list = page.getByRole('dialog', { name: 'Notifications' });
    await expect(list.getByText('Receipts read')).toHaveCount(2);
    await expect(list.getByText('Receipt deleted')).toBeVisible();
  });
  await step('Press "Receipts read"', async () => {
    await page.getByRole('button', { name: /Receipts read/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`/p/${FIRM}/expenses/receipts/${receipt}$`));
  });
  await step("Press the bell, then the batch's row", async () => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await page.getByRole('button', { name: /Receipts read/ }).nth(1).click();
    await expect(page).toHaveURL(new RegExp(`/p/${FIRM}/(waiting\\?filter=check|expenses)`));
  });
});

/** MUT-2619 (ADR-790): not yet run. */
test('Rows name the money, and Mark all read clears the dot', { tag: '@portal.notifications.money-titles' }, async ({ page, step }) => {
  const receipt = { ...row, reminderKind: 'receipts_ready' as const, target: { type: 'receipts' as const, profileId: FIRM } };
  const api = new ApprovalApi({
    viewer: 'OWNER',
    expenses: [],
    bell: [
      { ...receipt, id: 'reminder:m1', money: { headline: 'SPENT', amountMinor: '500', currency: 'ILS', party: 'Aroma' } },
      { ...receipt, id: 'reminder:m2', money: { headline: 'TO_CHECK', amountMinor: null, currency: null, party: 'Paz' } },
      { ...row, id: 'money:p1', reminderKind: 'money_received', money: { headline: 'RECEIVED', amountMinor: '90000', currency: 'ILS', party: 'Dana Levi' }, target: { type: 'payment', profileId: FIRM, paymentId: 'p1' } },
    ],
  });
  const list = page.getByRole('dialog', { name: 'Notifications' });

  await step('As the owner, open Expenses with something new in the bell', async () => {
    await api.open(page, `/p/${FIRM}/expenses`);
    await expect(page.getByTestId('bell-dot')).toBeVisible();
  });
  await step('Press the bell', async () => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(list.getByText(/₪5.* spent at .*Aroma/)).toBeVisible();
    await expect(list.getByText(/Document from .*Paz.* to review/)).toBeVisible();
    await expect(list.getByText(/₪900.* collected from .*Dana Levi/)).toBeVisible();
  });
  await step('Press "Mark all read"', async () => {
    await list.getByRole('button', { name: 'Mark all read' }).click();
    await expect(list.getByRole('button', { name: 'Mark all read' })).toHaveCount(0);
    await expect(page.getByTestId('bell-dot')).toHaveCount(0);
  });
});
