import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { address, mailTo, setupLinkIn, skipSetupPasskey } from '../../support/selfService';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-788: the signup choice on /setup and its two paths, on the live dev API (support/selfservice-live.mjs) with the
 * memory mailer. Each test makes its own address. Copy comes from the wireframes' keys (en and ar only).
 */

const PASSWORD = 'a long enough passphrase';
const COPY = {
  en: { choice: 'What will you track?', business: 'For a business', private: 'For my own expenses', finish: 'Finish creating your account', password: 'New password', terms: /terms of service/, create: 'Create account', yours: 'Your business', name: 'Business name', line1: 'Address', city: 'City', country: 'Country', next: 'Continue', getStarted: 'Get started', addClient: 'Add a client', addExpense: 'Record an expense', scanNext: 'Next', scan1: 'Photograph a receipt', scan2: 'The amount and date are read for you', scan3: 'Every receipt lands in your month', count: '12 scans a month', scanCta: 'Scan a receipt', clientName: 'Client name', add: 'Add', done: 'Done' },
  ar: { choice: 'ماذا ستتابع؟', business: 'لعمل تجاري', private: 'لمصروفاتي الشخصية', finish: 'أكمل إنشاء حسابك', password: 'كلمة المرور الجديدة', terms: /شروط الخدمة/, create: 'أنشئ الحساب', yours: 'عملك', name: 'اسم العمل', line1: 'العنوان', city: 'المدينة', country: 'البلد', next: 'متابعة', getStarted: 'ابدأ', addClient: 'أضف عميلًا', addExpense: 'سجّل مصروفًا', scanNext: 'التالي', scan1: 'صوّر إيصالًا', scan2: 'المبلغ والتاريخ يُقرآن لك', scan3: 'كل إيصال يدخل شهرك', count: '12 مسحًا في الشهر', scanCta: 'صوّر إيصالًا', clientName: 'اسم العميل', add: 'أضف', done: 'تم' },
} as const;
type Language = keyof typeof COPY;

/** The mail's link, the choice, the password, and the passkey offer pressed through (Not now). */
async function signUp(page: Page, email: string, language: Language, path: 'business' | 'private') {
  const mail = await mailTo(email, 'finish-signup');
  await page.goto(setupLinkIn(mail));
  await expect(page.getByRole('heading', { level: 1, name: COPY[language].choice })).toBeVisible();
  await page.getByRole('button', { name: COPY[language][path] }).click();
  await expect(page.getByRole('heading', { level: 1, name: COPY[language].finish })).toBeVisible();
  await page.getByLabel(COPY[language].password).fill(PASSWORD);
  await page.getByRole('checkbox', { name: COPY[language].terms }).check();
  await page.getByRole('button', { name: COPY[language].create }).click();
  await skipSetupPasskey(page, language);
}

test.beforeEach(async ({ page }) => {
  await stubTurnstile(page, 'pass');
});

test('A person chooses a business, fills the business screen with a full address, and lands on Home with Get started', { tag: '@portal.signup-path.signup-business-path' }, async ({ page, step }) => {
  const email = address('mut788-business');
  const c = COPY.en;
  await step('Open the link and press "For a business": the choice comes first, the password after it', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'business');
  });
  await step('Fill Business name, Address, City and Country and press Continue', async () => {
    await expect(page.getByRole('heading', { level: 1, name: c.yours })).toBeVisible();
    await page.getByLabel(c.name).fill('QA business');
    await page.getByLabel(c.line1).fill('1 Test Street');
    await page.getByLabel(c.city).fill('Ramallah');
    await page.getByLabel(c.country).selectOption('PS');
    await page.getByRole('button', { name: c.next }).click();
  });
  await step('Home opens on the business; the Get started card leads with "Add a client" and "Record an expense"', async () => {
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 2, name: c.getStarted })).toBeVisible();
    await expect(page.getByRole('button', { name: c.addClient })).toBeVisible();
    await expect(page.getByRole('button', { name: c.addExpense })).toBeVisible();
  });
});

test('A person chooses for their own expenses and walks the three receipt screens to capture', { tag: '@portal.signup-path.signup-private-path' }, async ({ page, step }) => {
  const email = address('mut788-private');
  const c = COPY.en;
  await step('Open the link, press "For my own expenses", set the password and press Not now on the passkey offer', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'private');
  });
  await step('Next on scan 1 and scan 2', async () => {
    await expect(page.getByRole('heading', { level: 1, name: c.scan1 })).toBeVisible();
    await page.getByRole('button', { name: c.scanNext }).click();
    await expect(page.getByRole('heading', { level: 1, name: c.scan2 })).toBeVisible();
    await page.getByRole('button', { name: c.scanNext }).click();
  });
  await step('Scan 3 shows "12 scans a month"; "Scan a receipt" opens capture', async () => {
    await expect(page.getByRole('heading', { level: 1, name: c.scan3 })).toBeVisible();
    await expect(page.getByText(c.count)).toBeVisible();
    await page.getByRole('button', { name: c.scanCta }).click();
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\/expenses/);
  });
});

test('The Get started card ticks "Add a client" once the business has a client, and keeps the expense open', { tag: '@portal.signup-path.home-get-started' }, async ({ page, step }) => {
  const email = address('mut788-card');
  const c = COPY.ar;
  let home = '';
  await step('In Arabic: sign up on the business path and reach Home', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'ar', 'business');
    await page.getByLabel(c.name).fill('QA business');
    await page.getByLabel(c.line1).fill('1 Test Street');
    await page.getByLabel(c.city).fill('Ramallah');
    await page.getByLabel(c.country).selectOption('PS');
    await page.getByRole('button', { name: c.next }).click();
    await expect(page.getByRole('heading', { level: 2, name: c.getStarted })).toBeVisible();
    home = page.url();
  });
  await step('Press "أضف عميلًا": the add-client drawer opens; type a name and press أضف', async () => {
    await page.getByRole('button', { name: c.addClient }).click();
    await page.getByLabel(c.clientName).fill('Layla');
    await page.getByRole('button', { name: c.add, exact: true }).click();
    await expect(page.getByLabel(c.clientName)).toHaveCount(0);
  });
  await step('Back on Home the client row reads done and the expense row stays open', async () => {
    await page.goto(home);
    await expect(page.getByRole('button', { name: `${c.addClient} ${c.done}` })).toBeVisible();
    await expect(page.getByRole('button', { name: c.addExpense, exact: true })).toBeVisible();
  });
});
