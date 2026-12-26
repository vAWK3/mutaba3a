import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { B_HOLDER, CODE, Form101GuestApi, PASSWORD, type Options } from '../../support/form101GuestApi';
import { declarationText } from '../../../server/src/payroll/form101/declaration-text';

/**
 * MUT-1904 (story MUT-1887, epic MUT-1884; Basel's pick B): the employee's Form 101 page, `/101#token`, opened from the
 * invitation on a phone or a computer. In-memory API (qa/support/form101GuestApi.ts). Each test is one scenario of the
 * brief's §15: sign-in, fill, passport, attachments, carry-over, declaration, languages.
 */

const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1280, height: 900 };
const ID_ATTACHED = [{ kind: 'ID_CARD', row: null }];
const COMPLETE = { employer: {}, employee: B_HOLDER, income: { startDate: '2027-01-02', salaryType: 'MONTHLY' }, otherIncome: { has: 'NO' } };

/** A return visit, signed in with the password and the code, ending on the first screen of the form. */
async function signInReturning(page: Page, api: Form101GuestApi, language: 'en' | 'ar' | 'he' = 'en') {
  await api.open(page, undefined, language);
  await page.getByLabel(language === 'ar' ? 'كلمة المرور' : 'Password').fill(PASSWORD);
  await page.locator('.hp-guest-card .btn-primary').click();
  await page.getByLabel(language === 'ar' ? 'الرمز, 1 / 6' : 'Code, 1 / 6').fill(CODE);
}

const returning = (options: Options = {}) => new Form101GuestApi({ returning: true, ...options });

test('An employee signs in: the code first, then the password, and a locked door shows a clock time', { tag: '@portal.form-101.f101-signin' }, async ({ page, step }) => {
  const api = new Form101GuestApi();
  await page.setViewportSize(PHONE);

  await step('Open the link in Arabic: the employer, the year and where the code goes, and no code sent yet', async () => {
    await api.open(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: 'نموذج 101 · 2027' })).toBeVisible();
    await expect(page.getByText('Acme Ltd')).toBeVisible();
    await expect(page.getByText('•• ••• 1234')).toBeVisible();
    await expect(page.getByLabel('كلمة المرور')).toHaveCount(0);
    expect(api.calls('/v1/form-101/code')).toHaveLength(0);
    await expect(page).toHaveURL(/\/101$/);
    await expectNoHorizontalOverflow(page, 'Form 101 hello, Arabic, 375');
  });

  await step('Press Send code, then a wrong code: the field error', async () => {
    await page.getByRole('button', { name: 'إرسال الرمز' }).click();
    await page.getByLabel('الرمز, 1 / 6').fill('000000');
    await expect(page.getByText('الرمز غير صحيح')).toBeVisible();
  });

  await step('Type the right code: now the password is set (8 characters at least)', async () => {
    await page.getByLabel('الرمز, 1 / 6').fill(CODE);
    await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
    await page.getByLabel('تأكيد كلمة المرور').fill(PASSWORD);
    await page.getByRole('button', { name: 'التالي' }).click();
    await expect(page.getByRole('heading', { name: /بياناتك/ })).toBeVisible();
  });

  await step('Three wrong codes lock the door until a clock time, 24 hours, no countdown', async () => {
    const locked = new Form101GuestApi();
    await page.goto('about:blank');
    await locked.open(page);
    await page.getByRole('button', { name: 'إرسال الرمز' }).click();
    for (const wrong of ['111111', '222222', '333333']) await page.getByLabel('الرمز, 1 / 6').fill(wrong);
    await expect(page.getByText(/أُوقف الدخول حتى \d{2}:\d{2}/)).toBeVisible();
    await expect(page.getByText(/AM|PM|ص|م\b/)).toHaveCount(0);
  });

  await step('A link that does not work is one line', async () => {
    const dead = new Form101GuestApi({ dead: true });
    await page.goto('about:blank');
    await dead.open(page);
    await expect(page.getByText('هذا الرابط لا يعمل. اطلب رابطًا جديدًا من صاحب العمل.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'إرسال الرمز' })).toHaveCount(0);
  });
});

test('A return visit asks for the password and then the code', { tag: '@portal.form-101.f101-signin-return' }, async ({ page, step }) => {
  const api = returning({ data: COMPLETE, attachments: ID_ATTACHED });
  await page.setViewportSize(PHONE);
  await step('The password first, then the code: the code request carries the password', async () => {
    await signInReturning(page, api);
    await expect(page.getByRole('heading', { name: /Declaration/ })).toBeVisible();
    expect(api.calls('/v1/form-101/code')[0]!.body).toMatchObject({ password: PASSWORD });
  });
  await step('A wrong password is a field error, and no code is asked', async () => {
    const other = returning();
    await page.goto('about:blank');
    await other.open(page, undefined, 'en');
    await page.getByLabel('Password').fill('not it');
    await page.locator('.hp-guest-card .btn-primary').click();
    await expect(page.getByRole('alert').filter({ hasText: 'Wrong password' })).toBeVisible();
    expect(other.calls('/v1/form-101/sign-in')).toHaveLength(0);
  });
});

test('The steps follow the person and Continue goes to the first gap', { tag: '@portal.form-101.f101-fill' }, async ({ page, step }) => {
  const withoutName: Record<string, unknown> = { ...B_HOLDER };
  delete withoutName.firstName;
  const api = returning({ data: { employee: withoutName }, attachments: ID_ATTACHED });
  await page.setViewportSize(DESKTOP);

  await step('A single holder of an Israeli ID sees 6 steps, the rail beside the part', async () => {
    await signInReturning(page, api);
    await expect(page.getByRole('heading', { name: /Your details/ })).toBeVisible();
    await expect(page.locator('.stepper-rail li')).toHaveCount(6);
    await expect(page.locator('.stepper-rail [aria-current="step"]')).toContainText('Your details');
  });

  await step('Choosing Married adds the spouse step in place: 7 steps', async () => {
    await page.getByLabel('Married').check();
    await expect(page.locator('.stepper-rail li')).toHaveCount(7);
    await expect(page.getByRole('heading', { name: /Your details/ })).toBeVisible();
  });

  await step('Continue with a gap: focus goes to the first problem, its message under it, one banner', async () => {
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByLabel('First name')).toBeFocused();
    await expect(page.getByText('Required').first()).toBeVisible();
    await expect(page.getByText('Fill in the required fields')).toBeVisible();
  });

  await step('Fix it: Continue saves the part and opens the next step', async () => {
    await page.getByLabel('First name').fill('Samer');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { name: /Children/ })).toBeVisible();
    expect((api.data.employee as Record<string, unknown>).firstName).toBe('Samer');
    expect((api.data.employee as Record<string, unknown>).maritalStatus).toBe('MARRIED');
  });

  await step('A finished step carries a check and takes the person back; the phone shows the counter', async () => {
    await page.locator('.stepper-rail .stepper-step-done').first().click();
    await expect(page.getByRole('heading', { name: /Your details/ })).toBeVisible();
    await page.setViewportSize(PHONE);
    await expect(page.getByText('1 of 7')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Form 101 step, English, 375');
  });
});

test('The passport path forces the passport and the stay permit, and hides what only an ID holder fills', { tag: '@portal.form-101.f101-passport' }, async ({ page, step }) => {
  const passport = { hasIlId: false, passportNumber: 'AB12345', lastName: 'Haddad', firstName: 'Samer', birthDate: '1990-05-01', street: 'Main', houseNumber: '4', city: 'Haifa', phone: '0491234567', mobile: '0501234567', sex: 'M', maritalStatus: 'SINGLE', kibbutzMember: 'NO' };
  const api = returning({ data: { employee: passport } });
  await page.setViewportSize(PHONE);

  await step('A single passport holder sees 4 steps, the passport number and no ID number', async () => {
    await signInReturning(page, api);
    await expect(page.getByText('1 of 4')).toBeVisible();
    await expect(page.getByLabel('Passport number')).toBeVisible();
    await expect(page.getByLabel('ID number')).toHaveCount(0);
    await expect(page.getByLabel('Israeli resident')).toHaveCount(0);
  });

  await step('The passport and the stay permit are asked for, and Continue says so while they are missing', async () => {
    await expect(page.locator('[data-attachment="PASSPORT"]')).toBeVisible();
    await expect(page.locator('[data-attachment="STAY_PERMIT"]')).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Attach the required documents')).toBeVisible();
  });

  await step('Attach both: the next step opens and the steps for ID holders never appear', async () => {
    for (const kind of ['PASSPORT', 'STAY_PERMIT']) {
      await page.locator(`[data-attachment="${kind}"] input[type=file]`).last().setInputFiles({ name: `${kind}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
      await expect(page.locator(`[data-attachment="${kind}"]`)).toHaveAttribute('data-state', 'done');
    }
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { name: /Income/ })).toBeVisible();
    await expect(page.getByText('2 of 4')).toBeVisible();
  });
});

test('Documents: camera first, Unchanged for a document on record, Continue blocked while one is missing', { tag: '@portal.form-101.f101-attach' }, async ({ page, step }) => {
  const api = returning({ data: { employee: B_HOLDER }, reusableKinds: ['ID_CARD'] });
  await page.setViewportSize(PHONE);

  await step('The ID photo row offers a photo, a file and Unchanged; Continue is blocked without it', async () => {
    await signInReturning(page, api);
    const row = page.locator('[data-attachment="ID_CARD"]');
    await expect(row.getByRole('button', { name: 'Unchanged' })).toBeVisible();
    await expect(row.locator('input[capture]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Attach the required documents')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Your details/ })).toBeVisible();
  });

  await step('Unchanged keeps the earlier file: the row is done and Continue goes on', async () => {
    await page.locator('[data-attachment="ID_CARD"]').getByRole('button', { name: 'Unchanged' }).click();
    await expect(page.locator('[data-attachment="ID_CARD"]')).toHaveAttribute('data-state', 'done');
    expect(api.calls('/v1/form-101/attachments/reuse')).toHaveLength(1);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { name: /Children/ })).toBeVisible();
  });

  await step('A photo of the wrong kind of file is refused on the page, and a good one goes to the signed address', async () => {
    await page.getByRole('button', { name: 'Back' }).click();
    const row = page.locator('[data-attachment="ID_CARD"]');
    await row.locator('input[type=file]').last().setInputFiles({ name: 'id.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await expect(page.getByText('PDF, JPG, PNG or HEIC only')).toBeVisible();
    await row.locator('input[type=file]').last().setInputFiles({ name: 'id.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(row).toHaveAttribute('data-state', 'done');
    expect(api.puts).toHaveLength(1);
  });
});

test('A carried part is confirmed by its button, not a tick box, and an edit asks again', { tag: '@portal.form-101.f101-carry' }, async ({ page, step }) => {
  const api = returning({ data: { employee: B_HOLDER, children: [] }, attachments: ID_ATTACHED, carriedParts: ['B', 'C'] });
  await page.setViewportSize(DESKTOP);

  await step('Part ב arrives filled with the carried-over icon and no tick box', async () => {
    await signInReturning(page, api);
    await expect(page.getByRole('img', { name: 'Carried from 2026' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /confirm/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Confirm and continue' })).toBeVisible();
  });

  await step('Confirm and continue stores the confirmation of ב and opens ג, which is valid with no children', async () => {
    await page.getByRole('button', { name: 'Confirm and continue' }).click();
    await expect(page.getByRole('heading', { name: /Children/ })).toBeVisible();
    expect(api.confirmedParts).toEqual(['B']);
    await expect(page.getByRole('button', { name: 'Confirm and continue' })).toBeVisible();
    await page.getByRole('button', { name: 'Confirm and continue' }).click();
    expect(api.confirmedParts).toEqual(['B', 'C']);
  });

  await step('Going back and editing a confirmed carried part takes its confirmation away', async () => {
    await page.locator('.stepper-rail .stepper-step-done').first().click();
    await page.getByLabel('City').fill('Nazareth');
    await page.getByLabel('City').blur();
    await expect.poll(() => api.confirmedParts).toEqual(['C']);
    await expect(page.getByRole('button', { name: 'Confirm and continue' })).toBeVisible();
  });
});

test('The declaration: the form inline, the Hebrew exactly as worded, a tick, the password again, Send', { tag: '@portal.form-101.f101-declare' }, async ({ page, step }) => {
  const api = returning({ data: COMPLETE, attachments: ID_ATTACHED });
  await page.setViewportSize(PHONE);

  await step('The whole form is shown inline with Edit beside each part, before the declaration', async () => {
    await signInReturning(page, api);
    await expect(page.getByRole('heading', { name: /Declaration/ })).toBeVisible();
    const form = page.getByRole('region', { name: 'The whole form' });
    await expect(form.getByText('Haddad')).toBeVisible();
    expect(await form.getByRole('button', { name: 'Edit' }).count()).toBeGreaterThanOrEqual(3);
  });

  await step('The declaration is the Tax Authority\'s Hebrew with the employer\'s name, and the English is marked as an aid', async () => {
    await expect(page.getByTestId('declaration-he')).toHaveText(declarationText('Acme Ltd'));
    await expect(page.getByText('Translation, for help')).toBeVisible();
  });

  await step('Send without the tick: an inline error, nothing is locked', async () => {
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Tick the declaration')).toBeVisible();
    expect(api.calls('/v1/form-101/lock')).toHaveLength(0);
  });

  await step('Tick, password, Send: the form is locked and the sent screen waits for the employer', async () => {
    await page.getByLabel('I agree to the declaration above').check();
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Waiting for your employer')).toBeVisible();
    await expect(page.getByText('מסמך זה יהא תקף רק לאחר חתימתו בחתימה אלקטרונית של המעסיק')).toBeVisible();
    expect(api.calls('/v1/form-101/lock')[0]!.body).toMatchObject({ declarationAccepted: true, password: PASSWORD, locale: 'en' });
    await expect(page.getByRole('button', { name: 'Download copy' })).toBeVisible();
  });
});

test('After sending: accepted shows Download PDF and Update my details; rejected shows the reason and New version', { tag: '@portal.form-101.f101-result' }, async ({ page, step }) => {
  await page.setViewportSize(PHONE);
  await step('An accepted form: plain "Accepted", the signing time and the PDF; Update my details opens a new version', async () => {
    const api = returning({ data: COMPLETE, attachments: ID_ATTACHED, status: 'ACCEPTED' });
    await signInReturning(page, api);
    await expect(page.getByText('Accepted', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download PDF' })).toBeVisible();
    await page.getByRole('button', { name: 'Update my details' }).click();
    await expect(page.getByRole('heading', { name: /Your details/ })).toBeVisible();
  });
  await step('A rejected form: the chip, the employer\'s reason, and New version from the same data', async () => {
    const api = returning({ data: COMPLETE, attachments: ID_ATTACHED, status: 'REJECTED', rejectedReason: 'ID photo is blurry' });
    await page.goto('about:blank');
    await signInReturning(page, api);
    await expect(page.getByText('Reason: ID photo is blurry')).toBeVisible();
    await page.getByRole('button', { name: 'New version' }).click();
    expect(api.calls('/v1/form-101/new-version')).toHaveLength(1);
  });
});

test('The whole flow reads in Arabic, Hebrew and English, and the declaration\'s Hebrew is identical in all three', { tag: '@portal.form-101.f101-i18n' }, async ({ page, step }) => {
  const api = returning({ data: COMPLETE, attachments: ID_ATTACHED });
  await page.setViewportSize(PHONE);
  const declaration = () => page.getByTestId('declaration-he').textContent();

  await step('Arabic: right to left, the declaration in Hebrew with the Arabic aid marked as an aid', async () => {
    await signInReturning(page, api, 'ar');
    await expect(page.getByTestId('declaration-he')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('ترجمة للمساعدة')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Form 101 declaration, Arabic, 375');
  });
  const arabic = await declaration();

  await step('Hebrew: right to left, no aid, the same declaration', async () => {
    await page.getByRole('button', { name: 'עברית' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
    await expect(page.getByText('ترجمة للمساعدة')).toHaveCount(0);
    await expect(page.getByText('Translation, for help')).toHaveCount(0);
    expect(await declaration()).toBe(arabic);
    await expectNoHorizontalOverflow(page, 'Form 101 declaration, Hebrew, 375');
  });

  await step('English: left to right, the English aid, the same Hebrew', async () => {
    await page.getByRole('button', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByText('Translation, for help')).toBeVisible();
    expect(await declaration()).toBe(arabic);
    expect(arabic).toBe(declarationText('Acme Ltd'));
  });

  await step('Dark mode keeps the page legible', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Form 101 declaration, dark, 375');
  });
});
