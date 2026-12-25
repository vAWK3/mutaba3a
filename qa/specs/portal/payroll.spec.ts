import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { BAKERY, ClientBooksApi, LINA, RANA, STUDIO } from '../../support/clientBooksApi';
import { BUSINESS, LEILA, PayrollApi, SALARIES_CATEGORY, SAMER, employee } from '../../support/payrollApi';

/**
 * MUT-995 (epic MUT-989, pick A): the owner's Employees on an in-memory API that answers the way MUT-992 to MUT-994's
 * routes do. Add an employee, upload a document and confirm it, make and revoke the upload link, download a payslip.
 * Names, ID numbers and file names are fixtures.
 */

const PHONE = { width: 375, height: 812 };
// MUT-1657: Employees is a section of the profile's settings page; the old /you/employees address redirects to it.
const EMPLOYEES = `/p/${BUSINESS}/profiles/${BUSINESS}/employees`;
const OLD_EMPLOYEES = `/p/${BUSINESS}/you/employees`;
const employeesRow = (page: import('@playwright/test').Page) => page.getByTestId('profile-page').getByRole('link', { name: /^(Employees|الموظفون)/ });

test('An owner adds an employee and lands on their documents', { tag: '@portal.payroll.owner-add-employee' }, async ({ page, step }) => {
  const api = new PayrollApi({ employees: [] });

  await step('Open Employees with nobody added', async () => {
    await api.open(page, EMPLOYEES);
    await expect(employeesRow(page)).toHaveAttribute('aria-current', 'page');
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
    // At 375px the open section shows alone, under its own name
    await expect(page.getByRole('heading', { level: 2, name: 'الموظفون' })).toBeVisible();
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
    await expect(page).toHaveURL(/\/profiles\/[^/]+\/employees/);
  });
});

test('Employees is hidden where payroll is off', { tag: '@portal.payroll.owner-add-employee' }, async ({ page }) => {
  const api = new PayrollApi({ features: [] });
  await api.open(page, OLD_EMPLOYEES);
  await expect(page).toHaveURL(new RegExp(`/p/${BUSINESS}/profiles/${BUSINESS}$`));
  await expect(page.getByTestId('profile-page')).toBeVisible();
  await expect(employeesRow(page)).toHaveCount(0);
});

/** The accountant's payroll month: the previous month until the 15th (Israel's calendar), then the current one. */
function deskMonth(now = new Date()): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(now);
  const [year, month, day] = today.split('-').map(Number);
  if (day >= 15) return today.slice(0, 7);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
}
const monthName = (month: string) => new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
const longMonth = (month: string) => `${monthName(month)} ${month.slice(0, 4)}`;

function accountantApis() {
  const month = deskMonth();
  const staff = [
    employee({ id: SAMER.id, firstName: 'Samer', lastName: 'Haddad', startOn: '2020-01-01', payslips: [{ id: 'p-samer', month, scanStatus: 'CLEAN' }] }),
    employee({ id: LEILA.id, firstName: 'Leila', lastName: 'Nasser', startOn: '2020-01-01', payslips: [] }),
  ];
  const payroll = new PayrollApi({ employees: staff });
  payroll.clientId = STUDIO;
  payroll.deskMonth = month;
  const books = new ClientBooksApi({ clients: [RANA, LINA], features: ['payroll'], extend: (method, path, url, body) => payroll.respond(method, path, url, body) });
  return { month, payroll, books };
}

test('An accountant files a payslip and the desk count goes up', { tag: '@portal.payroll.accountant-payslip-upload' }, async ({ page, step }) => {
  const { month, payroll, books } = accountantApis();
  await payroll.routeStorage(page);

  await step('The desk shows the payslip column with 1 of 2', async () => {
    await books.open(page, '/client-books');
    const table = page.getByRole('table', { name: 'Client books' });
    await expect(table.getByRole('columnheader', { name: `Payslips ${monthName(month)}` })).toBeVisible();
    await expect(table.getByRole('link', { name: '1 of 2' })).toBeVisible();
  });

  await step('Open the client\'s Payroll from the count', async () => {
    await page.getByRole('table', { name: 'Client books' }).getByRole('link', { name: '1 of 2' }).click();
    await expect(page.getByRole('radio', { name: 'Payroll' })).toBeChecked();
    await expect(page.getByText(longMonth(month), { exact: true }).first()).toBeVisible();
    const table = page.getByRole('table', { name: 'Employees' });
    await expect(table.getByRole('row', { name: /Samer Haddad/ })).toContainText('Filed');
    await expect(table.getByRole('row', { name: /Leila Nasser/ })).toContainText('Missing');
  });

  await step('File Leila\'s payslip: the part\'s count goes to 2 of 2', async () => {
    const row = page.getByRole('table', { name: 'Employees' }).getByRole('row', { name: /Leila Nasser/ });
    await row.locator('input[type=file]').setInputFiles({ name: 'leila.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(row).toContainText('Filed');
    await expect(page.getByTestId('payroll-count')).toHaveText('2 of 2');
    expect(payroll.uploads).toHaveLength(1);
  });

  await step('Back on the desk the count went up', async () => {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Clients' }).click();
    await expect(page.getByRole('table', { name: 'Client books' }).getByRole('link', { name: '2 of 2' })).toBeVisible();
  });

  await step('The drawer files and withdraws a payslip for another month', async () => {
    await books.open(page, `/client-books/${STUDIO}?view=payroll&month=${month}&employee=${SAMER.id}`);
    const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });
    await drawer.getByRole('radio', { name: 'Payslips' }).click();
    await expect(drawer.getByTestId(`payslip-${month}`)).toBeVisible();
    await drawer.getByTestId(`payslip-${month}`).getByRole('button', { name: 'Withdraw' }).click();
    await expect(drawer.getByTestId(`payslip-${month}`)).toHaveCount(0);
  });
});

test('The desk\'s payslip count and the Payroll part in Arabic at 375 px', { tag: '@portal.payroll.accountant-desk-count' }, async ({ page, step }) => {
  const { payroll, books } = accountantApis();
  await payroll.routeStorage(page);
  await page.setViewportSize(PHONE);

  await step('The phone desk says the count under the client', async () => {
    await books.open(page, '/client-books', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText(/1 من 2/).first()).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Desk, payslips, Arabic, 375');
  });

  await step('The Payroll part has no horizontal overflow', async () => {
    await books.open(page, `/client-books/${STUDIO}?view=payroll`, 'ar');
    await expect(page.getByRole('radio', { name: 'الرواتب' })).toBeChecked();
    await expectNoHorizontalOverflow(page, 'Payroll, Arabic, 375');
  });
});

test('An ended grant shows no Payroll', { tag: '@portal.payroll.accountant-ended' }, async ({ page, step }) => {
  const { payroll, books } = accountantApis();

  await step('The ended client\'s book says it is no longer shared and has no Payroll', async () => {
    await books.open(page, `/client-books/${BAKERY}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Payroll' })).toHaveCount(0);
    expect(payroll.log.some((call) => call.path.includes(`/${BAKERY}/payroll`))).toBe(false);
  });

  await step('The desk shows no payslip count on the ended row', async () => {
    await books.open(page, '/client-books');
    const row = page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: 'Bakery' });
    await expect(row.getByRole('link', { name: /of/ })).toHaveCount(0);
  });

  await step('Where payroll is off for the accountant there is no column and no tab', async () => {
    const off = new ClientBooksApi({ clients: [RANA, LINA], features: [] });
    await off.open(page, `/client-books/${STUDIO}`);
    await expect(page.getByRole('radio', { name: 'Payroll' })).toHaveCount(0);
  });
});

/** MUT-1575 (ADR-628): the owner's payslip becomes a salary expense. The stub answers the read; the expense goes through POST /v1/expenses. */
const PDF = { name: 'payslip.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') };

test('An owner files a payslip, its net pay becomes a salary expense and says how it was paid', { tag: '@portal.payroll.owner-payslip-salary' }, async ({ page, step }) => {
  const month = deskMonth();
  const api = new PayrollApi({ employees: [employee({ id: SAMER.id, firstName: 'Samer', lastName: 'Haddad', startOn: '2020-01-01', payslips: [] })] });
  await api.open(page, `${EMPLOYEES}?employee=${SAMER.id}`);
  const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });

  await step('The owner files a PDF and sees the read net pay', async () => {
    await drawer.getByRole('radio', { name: 'Payslips' }).click();
    await drawer.locator('input[type=file]').setInputFiles(PDF);
    await expect(drawer.getByLabel('Net pay')).toHaveValue('7250.00');
  });

  await step('Cash and Confirm make one expense and link it', async () => {
    await drawer.getByRole('button', { name: 'Cash' }).click();
    await drawer.getByRole('button', { name: 'Confirm' }).click();
    await expect(drawer.getByTestId(`payslip-${month}`)).toContainText('Paid');
    const created = api.calls('POST', '/v1/expenses');
    expect(created).toHaveLength(1);
    expect(created[0]?.body).toMatchObject({ amount: '7250.00', currency: 'ILS', categoryId: SALARIES_CATEGORY, paidWith: 'CASH' });
    expect(api.log.filter((c) => c.method === 'PUT' && c.path.endsWith('/expense'))).toHaveLength(1);
    expect(api.expenses).toHaveLength(1);
  });

  await step('A read that found nothing leaves the amount to type; Later keeps the payslip filed', async () => {
    const none = new PayrollApi({ employees: [employee({ id: SAMER.id, firstName: 'Samer', lastName: 'Haddad', startOn: '2020-01-01', payslips: [] })], reading: { status: 'NONE', netMinor: null, currency: 'ILS', readMonth: null, monthAgrees: null, employeeAgrees: null, candidates: [] } });
    await none.open(page, `${EMPLOYEES}?employee=${SAMER.id}`);
    const again = page.getByRole('dialog', { name: 'Samer Haddad' });
    await again.getByRole('radio', { name: 'Payslips' }).click();
    await again.locator('input[type=file]').setInputFiles(PDF);
    await expect(again.getByLabel('Net pay')).toHaveValue('');
    await again.getByRole('button', { name: 'Confirm' }).click();
    await expect(again.getByText('Enter the amount')).toBeVisible();
    expect(none.calls('POST', '/v1/expenses')).toHaveLength(0);
    await again.getByRole('button', { name: 'Later' }).click();
    await expect(again.getByTestId(`payslip-${month}`)).toBeVisible();
    await expect(again.getByRole('button', { name: 'Add salary' })).toBeVisible();
  });
});

test('A matching Salaries expense is attached instead of making a second one', { tag: '@portal.payroll.owner-payslip-attach' }, async ({ page, step }) => {
  const reading = { status: 'READ', netMinor: '725000', currency: 'ILS', readMonth: null, monthAgrees: null, employeeAgrees: true, candidates: [{ expenseId: 'x0000000-0000-4000-8000-0000000000aa', occurredOn: '2026-11-28' }] };
  const api = new PayrollApi({ employees: [employee({ id: SAMER.id, firstName: 'Samer', lastName: 'Haddad', startOn: '2020-01-01', payslips: [] })], reading });
  await api.open(page, `${EMPLOYEES}?employee=${SAMER.id}`);
  const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });
  await drawer.getByRole('radio', { name: 'Payslips' }).click();

  await step('The match is offered and pre-chosen', async () => {
    await drawer.locator('input[type=file]').setInputFiles(PDF);
    await expect(drawer.getByRole('button', { name: /^Attach to/ })).toHaveAttribute('aria-pressed', 'true');
  });

  await step('Confirm links it and makes no expense', async () => {
    await drawer.getByRole('button', { name: 'Confirm' }).click();
    await expect.poll(() => api.log.filter((c) => c.method === 'PUT' && c.path.endsWith('/expense')).length).toBe(1);
    expect(api.calls('POST', '/v1/expenses')).toHaveLength(0);
  });
});

test('The accountant files the same way and the desk counts Paid', { tag: '@portal.payroll.accountant-payslip-paid' }, async ({ page, step }) => {
  const { payroll, books, month } = accountantApis();
  await payroll.routeStorage(page);

  await step('The accountant files for Leila and confirms the salary with Cash', async () => {
    await books.open(page, `/client-books/${STUDIO}?view=payroll&month=${month}&employee=${LEILA.id}`);
    const drawer = page.getByRole('dialog', { name: 'Leila Nasser' });
    await drawer.getByRole('radio', { name: 'Payslips' }).click();
    await drawer.locator('input[type=file]').setInputFiles(PDF);
    await drawer.getByRole('button', { name: 'Cash' }).click();
    await drawer.getByRole('button', { name: 'Confirm' }).click();
    await expect(drawer.getByTestId(`payslip-${month}`)).toContainText('Paid');
  });

  await step('The desk says how many are paid', async () => {
    await books.open(page, '/client-books');
    await expect(page.getByRole('table', { name: 'Client books' }).getByRole('link', { name: /2 of 2 · 1 paid/ })).toBeVisible();
  });
});
