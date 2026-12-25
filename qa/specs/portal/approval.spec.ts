import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { ApprovalApi, FIRM, approvalExpense } from '../../support/approvalApi';

/**
 * MUT-307 (firm-books §5, MUT-298 ux §3.2): the owner's switch, Spent › To approve, and a submitter's resubmit, over
 * the approval routes in an in-memory API.
 */

const PHONE = { width: 375, height: 812 };

test('An owner turns approval on; a bookkeeper approves from To approve', { tag: '@portal.approval.flow' }, async ({ page, step }) => {
  await step('As the owner, turn on "Approve submitters\' expenses" on Firm', async () => {
    const owner = new ApprovalApi({ viewer: 'OWNER', requireApproval: false });
    await owner.open(page, `/p/${FIRM}/firm`);
    const toggle = page.getByRole('switch', { name: "Approve submitters' expenses" });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect.poll(() => owner.calls('PUT', '/v1/firm/approval').map((c) => c.body)).toEqual([{ requireApproval: true }]);
  });

  const api = new ApprovalApi({ viewer: 'BOOKKEEPER', expenses: [approvalExpense(1, { title: 'Court fee', amount: '150.00' }), approvalExpense(2, { title: 'Taxi', amount: '32.00' })] });

  await step('As the bookkeeper, Home counts the waiting expenses with no amount', async () => {
    await page.goto('about:blank');
    await api.open(page, `/p/${FIRM}`);
    const line = page.getByRole('region', { name: 'Needs you' }).getByRole('link', { name: /Expenses to approve/ });
    await expect(line).toContainText('2');
    await expect(line).not.toContainText('150');
    await line.click();
  });

  await step('To approve lists the waiting rows oldest first, with who and when', async () => {
    // MUT-2542: the queue is Waiting for you's Approve
    await expect(page).toHaveURL(new RegExp(`/p/${FIRM}/waiting\\?filter=approve`));
    await expect(page.getByRole('group', { name: 'Waiting for you' }).getByRole('button', { name: /^Approve\D*2$/ })).toBeVisible();
    const rows = page.getByTestId('approval-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Court fee');
    await expect(rows.nth(0)).toContainText('Sami Khoury');
  });

  await step('Approve the first: it leaves, focus moves to the next Approve, the count is announced', async () => {
    await page.getByTestId('approval-row').nth(0).getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('approval-row')).toHaveCount(1);
    await expect(page.getByTestId('approval-row').nth(0).getByRole('button', { name: 'Approve' })).toBeFocused();
    await expect(page.getByRole('status').filter({ hasText: 'Approved. 1 left.' })).toBeAttached();
    expect(api.calls('POST', `/v1/expenses/${approvalExpense(1).id}/decision`)[0]!.body).toEqual({ decision: 'APPROVED' });
  });

  await step('Open the queue in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await page.goto('about:blank');
    await api.open(page, `/p/${FIRM}/expenses/approve`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('button', { name: 'موافقة', exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'To approve, Arabic, 375');
  });
});

test('A rejection needs a reason; the submitter sees it and resubmits', { tag: '@portal.approval.reject-resubmit' }, async ({ page, step }) => {
  const waiting = approvalExpense(1, { title: 'Stationery', amount: '48.00' });
  const bookkeeper = new ApprovalApi({ viewer: 'BOOKKEEPER', expenses: [waiting] });

  await step('Save rejection with no reason: the field asks why and nothing is sent', async () => {
    await bookkeeper.open(page, `/p/${FIRM}/expenses/approve`);
    await page.getByRole('button', { name: 'Reject' }).click();
    await page.getByRole('button', { name: 'Save rejection' }).click();
    await expect(page.getByText('Say why')).toBeVisible();
    expect(bookkeeper.calls('POST', `/v1/expenses/${waiting.id}/decision`)).toHaveLength(0);
  });

  await step('Type a reason and save', async () => {
    await page.getByLabel('Reason').fill('Receipt unreadable');
    await page.getByRole('button', { name: 'Save rejection' }).click();
    await expect(page.getByRole('heading', { name: 'Nothing here. All done.' })).toBeVisible();
    expect(bookkeeper.calls('POST', `/v1/expenses/${waiting.id}/decision`)[0]!.body).toEqual({ decision: 'REJECTED', reason: 'Receipt unreadable' });
  });

  const submitter = new ApprovalApi({ viewer: 'SUBMITTER', expenses: bookkeeper.expenses });

  await step('As the submitter, the row reads Rejected and the drawer shows the reason', async () => {
    await page.goto('about:blank');
    await submitter.open(page, `/p/${FIRM}/expenses`);
    await expect(page.getByTestId('expense-approval-rejected')).toHaveText('Rejected');
    await page.getByRole('cell', { name: /Stationery/ }).click();
    await expect(page.getByTestId('expense-rejected-banner')).toHaveText('Rejected: Receipt unreadable');
  });

  await step('Resubmit: it waits for approval again', async () => {
    await page.getByLabel('Title').fill('Stationery (clear photo)');
    await page.getByRole('button', { name: 'Resubmit' }).click();
    await expect(page.getByTestId('expense-approval-pending')).toHaveText('Waiting for approval');
    expect(submitter.calls('PATCH', `/v1/expenses/${waiting.id}`)).toHaveLength(1);
  });
});
