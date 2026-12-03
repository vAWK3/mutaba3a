import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { BUSINESS, LEILA, PayrollApi, SAMER } from '../../support/payrollApi';

/**
 * MUT-995 (epic MUT-989, pick A): the owner's Employees on an in-memory API that answers the way MUT-992 to MUT-994's
 * routes do. Add an employee, upload a document and confirm it, make and revoke the upload link, download a payslip.
 * Names, ID numbers and file names are fixtures.
 */

const PHONE = { width: 375, height: 812 };
const EMPLOYEES = `/p/${BUSINESS}/you/employees`;

test('An owner adds an employee and lands on their documents', { tag: '@portal.payroll.owner-add-employee' }, async ({ page, step }) => {
  const api = new PayrollApi({ employees: [] });

  await step('Open Employees with nobody added', async () => {
    await api.open(page, EMPLOYEES);
    await expect(page.getByRole('heading', { level: 1, name: 'Employees' })).toBeVisible();
    await expect(page.getByText('No employees yet')).toBeVisible();
  });

  await step('Add an employee with the required fields', async () => {
    await page.getByRole('button', { name: 'Add employee' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'New employee' });
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Required')).toHaveCount(3);
    await drawer.getByLabel('First name').fill('Samer');
    await drawer.getByLabel('Last name').fill('Haddad');
    await drawer.getByLabel('Start date').fill('2026-11-01');
    await drawer.getByRole('button', { name: 'Save' }).click();
  });

  await step('Land on the new employee with the start checklist', async () => {
    const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });
    await expect(drawer.getByRole('button', { name: 'Send upload link' })).toBeVisible();
    await expect(drawer.getByText('Form 101')).toBeVisible();
    await expect(drawer.getByText('Missing').first()).toBeVisible();
    const [post] = api.calls('POST', `/v1/profiles/${BUSINESS}/payroll/employees`);
    expect(post?.body).toEqual({ firstName: 'Samer', lastName: 'Haddad', startOn: '2026-11-01' });
  });

  await step('Set an end date: the leaving group appears', async () => {
    const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });
    await drawer.getByRole('radio', { name: 'Details' }).click();
    await drawer.getByLabel('End date').fill('2026-12-01');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await drawer.getByRole('radio', { name: 'Documents' }).click();
    await expect(drawer.getByRole('heading', { name: 'Leaving' })).toBeVisible();
    await expect(drawer.getByText('Form 161')).toBeVisible();
  });

  await step('Open the list in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    const arabic = new PayrollApi({ employees: [SAMER, LEILA] });
    await arabic.open(page, EMPLOYEES, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: 'الموظفون' })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Employees, Arabic, 375');
  });
});

test('An owner uploads a document and confirms it', { tag: '@portal.payroll.owner-upload-document' }, async ({ page, step }) => {
  const api = new PayrollApi({ employees: [SAMER] });
  await api.open(page, `${EMPLOYEES}?employee=${SAMER.id}`);
  const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });

  await step('Upload a PDF to Form 101', async () => {
    const row = drawer.getByTestId('item-il.form101');
    await expect(row).toContainText('Missing');
    await row.locator('input[type=file]').setInputFiles({ name: 'form101.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(row).toContainText('Received');
    expect(api.uploads).toHaveLength(1);
  });

  await step('Confirm it', async () => {
    const row = drawer.getByTestId('item-il.form101');
    await row.getByRole('button', { name: 'Confirm' }).click();
    await expect(row).toContainText('Confirmed');
  });

  await step('Set a document aside as not needed', async () => {
    const row = drawer.getByTestId('item-il.contract');
    await row.getByRole('button', { name: 'Not needed' }).click();
    await expect(row).toContainText('Not needed');
  });

  await step('A file of the wrong type is refused before it goes up', async () => {
    const row = drawer.getByTestId('item-il.bank_letter');
    await row.locator('input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await expect(row.getByRole('alert')).toContainText('PDF, JPG, PNG or HEIC only');
    expect(api.uploads).toHaveLength(1);
  });
});

test('An owner makes an upload link and revokes it', { tag: '@portal.payroll.owner-link' }, async ({ page, step }) => {
  const api = new PayrollApi({ employees: [SAMER] });
  await api.open(page, `${EMPLOYEES}?employee=${SAMER.id}`);
  const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });

  await step('Send upload link: the link has its token in the fragment', async () => {
    await drawer.getByRole('button', { name: 'Send upload link' }).click();
    const field = drawer.getByLabel('Upload link');
    await expect(field).toHaveValue(/\/u#k{43}$/);
    await expect(drawer.getByText(/Link active until/)).toBeVisible();
  });

  await step('Revoke it', async () => {
    await drawer.getByRole('button', { name: 'Revoke link' }).click();
    await expect(drawer.getByLabel('Upload link')).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Send upload link' })).toBeVisible();
    expect(api.calls('DELETE', `/v1/profiles/${BUSINESS}/payroll/employees/${SAMER.id}/upload-link`)).toHaveLength(1);
  });
});

test('An owner downloads a payslip the accountant filed', { tag: '@portal.payroll.owner-payslip-download' }, async ({ page, step }) => {
  const api = new PayrollApi({ employees: [LEILA] });
  await api.open(page, `${EMPLOYEES}?employee=${LEILA.id}`);
  const drawer = page.getByRole('dialog', { name: 'Leila Nasser' });

  await step('Open Payslips: the month is listed', async () => {
    await drawer.getByRole('radio', { name: 'Payslips' }).click();
    await expect(drawer.getByTestId('payslip-2026-10')).toContainText('October 2026');
  });

  await step('Download opens the signed link', async () => {
    await page.context().route('**/get/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'content-disposition': 'attachment; filename="payslip.pdf"' }, body: '%PDF-1.4 qa payslip' }));
    const opened = page.context().waitForEvent('request', (request) => request.url().includes('/get/p-leila-10.pdf'));
    await drawer.getByRole('button', { name: 'Download' }).click();
    await opened;
    await expect(page).toHaveURL(/\/you\/employees/);
  });
});

test('Employees is hidden where payroll is off', { tag: '@portal.payroll.owner-add-employee' }, async ({ page }) => {
  const api = new PayrollApi({ features: [] });
  await api.open(page, EMPLOYEES);
  await expect(page.getByRole('heading', { level: 1, name: 'Employees' })).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/p/${BUSINESS}/you`));
});
