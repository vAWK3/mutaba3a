import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { ApprovalApi, FIRM, approvalExpense } from '../../support/approvalApi';

/** MUT-312 (firm-books §9, MUT-298 ux §3.3): Firm › Month close and the closed-month refusal, over an in-memory API. */

const PHONE = { width: 375, height: 812 };

test('An owner closes October, an October edit is refused, and reopening lets it save', { tag: '@portal.close.refuse-and-reopen' }, async ({ page, step }) => {
  const oct = approvalExpense(1, { title: 'Court fee', occurredOn: '2026-10-12', approval: 'APPROVED', createdByUserId: '11111111-aaaa-4aaa-8aaa-000000000001' });
  const api = new ApprovalApi({ viewer: 'OWNER', requireApproval: false, closedThrough: '2026-09', expenses: [oct] });

  await step('Close October from Firm › Month close', async () => {
    await api.open(page, `/p/${FIRM}/firm/close`);
    await expect(page.getByRole('heading', { level: 1, name: 'Month close' })).toBeVisible();
    await page.getByRole('button', { name: 'Close October 2026' }).click();
    await expect(page.getByText('Close October 2026?')).toBeVisible();
    await page.getByRole('button', { name: 'Close October 2026' }).last().click();
    await expect(page.getByTestId('close-latest')).toContainText('October 2026');
    await expect(page.getByTestId('close-latest')).toContainText('Closed');
    expect(api.calls('POST', '/v1/close')[0]!.body).toEqual({ month: '2026-10' });
  });

  await step('Change the October expense: the drawer names the month and keeps the title', async () => {
    await page.goto('about:blank');
    await api.open(page, `/p/${FIRM}/expenses`);
    await page.getByRole('region', { name: 'Expenses' }).getByRole('button', { name: /Court fee/ }).click();
    await page.getByLabel('Title').fill('Court fee (stamp)');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('closed-month-notice')).toContainText('October 2026 is closed.');
    await expect(page.getByLabel('Title')).toHaveValue('Court fee (stamp)');
  });

  await step('Reopen October with a reason', async () => {
    const notice = page.getByTestId('closed-month-notice');
    await notice.getByRole('button', { name: 'Reopen October 2026' }).click();
    await page.getByLabel('Reason').fill('Wrong date on a fee');
    await notice.getByRole('button', { name: /^Reopen/ }).click();
    await expect.poll(() => api.calls('POST', '/v1/close/reopen').map((c) => c.body)).toEqual([{ month: '2026-10', reason: 'Wrong date on a fee' }]);
  });

  await step('Save again: it goes through', async () => {
    await page.goto('about:blank');
    await api.open(page, `/p/${FIRM}/expenses?expense=${oct.id}`);
    await page.getByLabel('Title').fill('Court fee (stamp)');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('closed-month-notice')).toHaveCount(0);
    await expect.poll(() => api.calls('PATCH', `/v1/expenses/${oct.id}`).length).toBeGreaterThan(1);
  });

  await step('Open Month close in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await page.goto('about:blank');
    await api.open(page, `/p/${FIRM}/firm/close`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: 'إغلاق الشهر' })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Month close, Arabic, 375');
  });
});

test('A month with a waiting expense can\'t be closed', { tag: '@portal.close.blocked-pending' }, async ({ page, step }) => {
  const api = new ApprovalApi({ viewer: 'BOOKKEEPER', closedThrough: '2026-09', expenses: [approvalExpense(1, { title: 'Taxi', occurredOn: '2026-10-20' })] });

  await step('Open Month close: October lists the waiting expense and Close is off', async () => {
    await api.open(page, `/p/${FIRM}/firm/close`);
    const row = page.getByTestId('close-next');
    await expect(row).toContainText('1 waiting for approval');
    await expect(row.getByRole('button', { name: 'Close October 2026' })).toBeDisabled();
    await expect(row.getByRole('link', { name: 'Review' })).toHaveAttribute('href', `/p/${FIRM}/expenses/approve`);
  });
});
