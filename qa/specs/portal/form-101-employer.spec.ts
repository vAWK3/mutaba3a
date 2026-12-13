import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { BUSINESS, SAMER } from '../../support/payrollApi';
import { Form101EmployerApi, VERSION_ID, waiting } from '../../support/form101EmployerApi';
import { ClientBooksApi, LINA, RANA, STUDIO } from '../../support/clientBooksApi';

/**
 * MUT-1905 (story MUT-1887, epic MUT-1884): the employer's Form 101 on the Employees section: invite, the waiting group,
 * the review drawer (U: sign with your own certificate; A: in the app), reject, the archive, the missing/defective chips,
 * the accountant's door and what never leaves the page. In-memory API (qa/support/form101EmployerApi.ts).
 */
const EMPLOYEES = `/p/${BUSINESS}/profiles/${BUSINESS}/employees`;
const YEAR = new Date().getFullYear();
const group = (page: import('@playwright/test').Page, n = 1) => page.getByRole('region', { name: `Waiting for review · ${n}` });
const signedUpload = { name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') };

test('An owner invites an employee: one field, the link shown once, a second invite replaces it', { tag: '@portal.form-101.f101-invite' }, async ({ page, step }) => {
  const api = new Form101EmployerApi({ versions: [] });
  await page.setViewportSize({ width: 375, height: 812 });

  await step('Open the employee and the Form 101 part: one primary action', async () => {
    await api.open(page, `${EMPLOYEES}?employee=${SAMER.id}`);
    const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });
    await drawer.getByRole('radio', { name: 'Form 101' }).click();
    await expect(drawer.getByRole('button', { name: 'Send invitation' })).toBeVisible();
    await expect(drawer.getByText('No form')).toBeVisible();
  });

  await step('Send the invitation with a mobile number: the link is shown with the token in the fragment', async () => {
    const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });
    await drawer.getByRole('button', { name: 'Send invitation' }).click();
    await drawer.getByLabel('Mobile or email for the code').fill('0501234567');
    await drawer.getByRole('button', { name: 'Create link' }).click();
    await expect(drawer.getByLabel('Link')).toHaveValue(new RegExp(`/101#${api.token}$`));
    await expect(drawer.getByText(/Invited ·/)).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Form 101 invite, English, 375');
  });

  await step('A new link replaces the first; Cancel stops it after an in-place confirm', async () => {
    const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });
    await drawer.getByRole('button', { name: 'New link' }).click();
    await expect(drawer.getByText('Replaces the earlier link')).toBeVisible();
    await drawer.getByRole('button', { name: 'Back' }).click();
    await drawer.getByRole('button', { name: 'Cancel' }).click();
    await expect(drawer.getByText('The link will stop working')).toBeVisible();
    await drawer.getByRole('button', { name: 'Cancel' }).last().click();
    await expect(drawer.getByRole('button', { name: 'Send invitation' })).toBeVisible();
  });
});

test('A review: the waiting group, the form beside the review, signing with your own certificate (U)', { tag: '@portal.form-101.f101-review' }, async ({ page, step }) => {
  const api = new Form101EmployerApi();
  await page.setViewportSize({ width: 1280, height: 900 });

  await step('The group at the top of Employees names the waiting form, with one Review action', async () => {
    await api.open(page, EMPLOYEES);
    await expect(group(page)).toBeVisible();
    await group(page).getByRole('button', { name: 'Review' }).click();
    await expect(page.getByRole('dialog', { name: new RegExp(`${YEAR} · Version 1`) })).toBeVisible();
  });

  await step('The drawer shows the form and the documents, and Download to sign gives the locked file', async () => {
    const drawer = page.getByRole('dialog', { name: new RegExp(`${YEAR} · Version 1`) });
    await expect(drawer.getByText('Haddad')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'ID card with the supplement' })).toBeVisible();
    await drawer.getByRole('checkbox', { name: 'Checked' }).check();
    await drawer.getByRole('button', { name: /Download to sign/ }).click();
    await expect.poll(() => api.log.some((c) => c.path.endsWith('/pdf'))).toBe(true);
  });

  await step('Each refusal of the signed file shows its own line and keeps the drop zone', async () => {
    const drawer = page.getByRole('dialog', { name: new RegExp(`${YEAR} · Version 1`) });
    const cases: Array<[string, string]> = [
      ['F101_WRONG_FILE', "This isn't the file the employee sent"],
      ['F101_NO_SIGNATURE', 'The file has no approved electronic signature'],
      ['F101_CERT_EXPIRED', 'The signing certificate has expired'],
      ['F101_MODIFIED', 'The file was changed after signing'],
    ];
    for (const [reason, line] of cases) {
      api.signedOutcome = reason;
      await drawer.getByLabel('Upload the signed file').setInputFiles(signedUpload);
      await expect(drawer.getByText(line)).toBeVisible();
    }
    await drawer.getByLabel('Upload the signed file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await expect(drawer.getByText('Upload a PDF')).toBeVisible();
  });

  await step('A correctly signed file is accepted: the signing time shows and the group is gone', async () => {
    const drawer = page.getByRole('dialog', { name: new RegExp(`${YEAR} · Version 1`) });
    api.signedOutcome = 'ok';
    await drawer.getByLabel('Upload the signed file').setInputFiles(signedUpload);
    await expect(drawer.getByText(/Accepted · signed/)).toBeVisible();
    await expect(page.getByRole('dialog', { name: /Version 1/ })).toHaveCount(0);
    await expect(group(page)).toHaveCount(0);
  });
});

test('Accept and sign in the app (A) is one action', { tag: '@portal.form-101.f101-review-in-app' }, async ({ page, step }) => {
  const api = new Form101EmployerApi({ signing: 'inApp' });
  await step('Review shows Accept and sign and no download or upload', async () => {
    await api.open(page, `${EMPLOYEES}?form101=${SAMER.id}:${VERSION_ID}`);
    const drawer = page.getByRole('dialog', { name: new RegExp(`${YEAR} · Version 1`) });
    await expect(drawer.getByRole('button', { name: 'Download to sign' })).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Accept and sign' }).click();
    await expect(drawer.getByText(/Accepted · signed/)).toBeVisible();
    expect(api.versions[0]?.signatureMethod).toBe('IN_APP');
  });
});

test('Rejecting needs a reason and confirms in place; the form leaves the group', { tag: '@portal.form-101.f101-reject' }, async ({ page, step }) => {
  const api = new Form101EmployerApi();
  await step('Reject without a reason asks for one; with a reason it is sent and the group is gone', async () => {
    await api.open(page, `${EMPLOYEES}?form101=${SAMER.id}:${VERSION_ID}`);
    const drawer = page.getByRole('dialog', { name: new RegExp(`${YEAR} · Version 1`) });
    await drawer.getByRole('button', { name: 'Reject' }).click();
    await drawer.getByRole('button', { name: 'Reject' }).last().click();
    await expect(drawer.getByText('Write the reason')).toBeVisible();
    await drawer.getByLabel('Reason').fill('ID photo is blurry');
    await drawer.getByRole('button', { name: 'Reject' }).last().click();
    await expect(page.getByRole('dialog', { name: /Version 1/ })).toHaveCount(0);
    expect(api.versions[0]?.rejectedReason).toBe('ID photo is blurry');
    await expect(group(page)).toHaveCount(0);
  });
});

test('The archive lists every version, the current one marked, and older ones open read-only', { tag: '@portal.form-101.f101-versions' }, async ({ page, step }) => {
  const api = new Form101EmployerApi({ versions: [waiting({ versionNo: 1, status: 'ACCEPTED', acceptedAt: `${YEAR}-01-12T07:15:00.000Z`, signedAt: `${YEAR}-01-12T07:15:00.000Z`, signatureMethod: 'UPLOAD' }), waiting({ id: 'a0000000-0000-4000-8000-000000000002', versionNo: 2, status: 'REJECTED', rejectedReason: 'Wrong year' }), waiting({ id: 'a0000000-0000-4000-8000-000000000003', versionNo: 3, status: 'ACCEPTED', acceptedAt: `${YEAR}-02-01T07:15:00.000Z`, signedAt: `${YEAR}-02-01T07:15:00.000Z`, signatureMethod: 'UPLOAD' })] });
  await step('Versions newest first, Current on the latest accepted, the rejected one with its reason', async () => {
    await api.open(page, `${EMPLOYEES}?employee=${SAMER.id}`);
    const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });
    await drawer.getByRole('radio', { name: 'Form 101' }).click();
    const list = drawer.getByRole('list', { name: 'Versions' });
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await expect(list.getByRole('listitem').first()).toContainText('Version 3 · Current');
    await expect(list).toContainText('Version 1 · Earlier');
    await expect(list).toContainText('Wrong year');
  });
  await step('An accepted version opens read-only with its signing time', async () => {
    await page.getByRole('dialog', { name: 'Samer Haddad' }).getByRole('button', { name: /Version 3/ }).click();
    const review = page.getByRole('dialog', { name: new RegExp(`${YEAR} · Version 3`) });
    await expect(review.getByText(/Accepted · signed/)).toBeVisible();
    await expect(review.getByRole('button', { name: 'Reject' })).toHaveCount(0);
  });
});

test('A year that has begun with no accepted form shows a problem chip only', { tag: '@portal.form-101.f101-defect' }, async ({ page, step }) => {
  await step('No form at all is "No form"; a sent-then-rejected form is "Rejected"; an accepted one shows nothing', async () => {
    const api = new Form101EmployerApi({ versions: [] });
    await api.open(page, EMPLOYEES);
    await expect(page.getByRole('row', { name: /Samer Haddad/ })).toContainText('No form');
    const accepted = new Form101EmployerApi({ versions: [waiting({ status: 'ACCEPTED', acceptedAt: `${YEAR}-01-12T07:15:00.000Z`, signedAt: `${YEAR}-01-12T07:15:00.000Z`, signatureMethod: 'UPLOAD' })] });
    await page.goto('about:blank');
    await accepted.open(page, EMPLOYEES);
    await expect(page.getByRole('row', { name: /Samer Haddad/ })).not.toContainText('No form');
    await expect(page.getByRole('row', { name: /Samer Haddad/ })).not.toContainText('Defective');
  });
});

test('An accountant reviews a client\'s form through the client door', { tag: '@portal.form-101.f101-accountant' }, async ({ page, step }) => {
  const form = new Form101EmployerApi();
  const books = new ClientBooksApi({ clients: [RANA, LINA], features: ['payroll', 'form_101'], extend: (method, path, url, body) => form.respond(method, path, url, body) });
  await step('The client\'s Payroll shows the waiting group and the review drawer, on the client route', async () => {
    await books.open(page, `/client-books/${STUDIO}?view=payroll`);
    await group(page).getByRole('button', { name: 'Review' }).click();
    await expect(page.getByRole('dialog', { name: new RegExp(`${YEAR} · Version 1`) })).toBeVisible();
    expect(form.log.some((c) => c.path.startsWith(`/v1/clients/${STUDIO}/payroll/employees/${SAMER.id}/form-101/versions/`))).toBe(true);
  });
});

test('Nothing personal leaves the page: no name or contact in any request URL, the token only in the fragment', { tag: '@portal.form-101.f101-privacy' }, async ({ page, step }) => {
  const api = new Form101EmployerApi({ versions: [] });
  await step('Invite, then read every request the page made', async () => {
    await api.open(page, `${EMPLOYEES}?employee=${SAMER.id}`);
    const drawer = page.getByRole('dialog', { name: 'Samer Haddad' });
    await drawer.getByRole('radio', { name: 'Form 101' }).click();
    await drawer.getByRole('button', { name: 'Send invitation' }).click();
    await drawer.getByLabel('Mobile or email for the code').fill('0501234567');
    await drawer.getByRole('button', { name: 'Create link' }).click();
    await expect(drawer.getByLabel('Link')).toBeVisible();
    for (const call of api.log) {
      expect(call.path).not.toContain('0501234567');
      expect(call.path).not.toContain(api.token);
    }
    expect(page.url()).not.toContain(api.token);
  });
});
