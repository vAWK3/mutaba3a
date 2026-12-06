import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { address, liveSession, liveState, mailTo, requestSignupLink, setupLinkIn, skipSetupPasskey } from '../../support/selfService';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-788: the signup choice on /setup and its two paths, on the live dev API (support/selfservice-live.mjs) with the
 * memory mailer. Each test makes its own address. Copy comes from the wireframes' keys (en and ar only).
 * MUT-787/MUT-675 ride along: the choice is the person's `business` role on /v1/me, and the Get started steps follow it.
 */

const PASSWORD = 'a long enough passphrase';
const COPY = {
  en: { choice: 'What will you track?', business: 'For a business', private: 'For my own expenses', finish: 'Finish creating your account', password: 'New password', terms: /terms of service/, create: 'Create account', yours: 'Your business', name: 'Business name', line1: 'Address', city: 'City', postal: 'Postal code (optional)', country: 'Country', next: 'Continue', getStarted: 'Get started', addClient: 'Add a client', addExpense: 'Record an expense', scanNext: 'Next', scan1: 'Photograph a receipt', scan2: 'The amount and date are read for you', scan3: 'Every receipt lands in your month', count: '12 scans a month', scanCta: 'Scan a receipt', clientName: 'Client name', add: 'Add', done: 'Done', errors: ['Enter the business name.', 'Enter the address.', 'Enter the city.', 'Choose the country.'] },
  ar: { choice: 'ماذا ستتابع؟', business: 'لعمل تجاري', private: 'لمصروفاتي الشخصية', finish: 'أكمل إنشاء حسابك', password: 'كلمة المرور الجديدة', terms: /شروط الخدمة/, create: 'أنشئ الحساب', yours: 'عملك', name: 'اسم العمل', line1: 'العنوان', city: 'المدينة', postal: 'الرمز البريدي (اختياري)', country: 'البلد', next: 'متابعة', getStarted: 'ابدأ', addClient: 'أضف عميلًا', addExpense: 'سجّل مصروفًا', scanNext: 'التالي', scan1: 'صوّر إيصالًا', scan2: 'المبلغ والتاريخ يُقرآن لك', scan3: 'كل إيصال يدخل شهرك', count: '12 مسحًا في الشهر', scanCta: 'صوّر إيصالًا', clientName: 'اسم العميل', add: 'أضف', done: 'تم', errors: ['أدخل اسم العمل.', 'أدخل العنوان.', 'أدخل المدينة.', 'اختر البلد.'] },
} as const;
type Language = keyof typeof COPY;

/** The mail's link, the choice, the password, and the passkey offer pressed through (Not now). */
async function signUp(page: Page, email: string, language: Language, path: 'business' | 'private') {
  await requestSignupLink(email, language);
  const mail = await mailTo(email, 'finish-signup');
  await page.goto(setupLinkIn(mail));
  await expect(page.getByRole('heading', { level: 1, name: COPY[language].choice })).toBeVisible();
  // the choice comes before any password field
  await expect(page.getByLabel(COPY[language].password)).toHaveCount(0);
  await page.getByRole('button', { name: COPY[language][path] }).click();
  await expect(page.getByRole('heading', { level: 1, name: COPY[language].finish })).toBeVisible();
  await page.getByLabel(COPY[language].password).fill(PASSWORD);
  await page.getByRole('checkbox', { name: COPY[language].terms }).check();
  await page.getByRole('button', { name: COPY[language].create }).click();
  await skipSetupPasskey(page, language);
}

/** The business screen: name, the full address and the country; the postal code only when given. */
async function fillBusiness(page: Page, language: Language, postal?: string) {
  const c = COPY[language];
  await expect(page.getByRole('heading', { level: 1, name: c.yours })).toBeVisible();
  await page.getByLabel(c.name).fill('QA business');
  await page.getByLabel(c.line1).fill('1 Test Street');
  await page.getByLabel(c.city).fill('Ramallah');
  if (postal) await page.getByLabel(c.postal).fill(postal);
  await page.getByLabel(c.country, { exact: true }).selectOption('PS');
  await page.getByRole('button', { name: c.next }).click();
}

/** The signed-in person's /v1/me and Get started, read as the page reads them (the page's own session cookie). */
async function meOf(page: Page) {
  return (await (await page.request.get('/v1/me')).json()) as { user: { roles: { business: boolean; accountant: boolean; choiceMade: boolean } } };
}
const stepsOf = async (page: Page) => (await (await page.request.get('/v1/me/get-started')).json()) as { steps: Array<{ id: string; done: boolean }>; dismissed: boolean };

test.beforeEach(async ({ page }) => {
  await stubTurnstile(page, 'pass');
});

test('A person chooses a business, fills the business screen with a full address, and lands on Home with Get started', { tag: '@portal-selfservice.signup-path.signup-business-path' }, async ({ page, step }) => {
  const email = address('mut788-business');
  const c = COPY.en;
  await step('Open the link and press "For a business": the choice comes first, the password after it', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'business');
  });
  await step('Fill Business name, Address, City, Postal code and Country and press Continue', async () => {
    await fillBusiness(page, 'en', '12345');
  });
  await step('Home opens on the business; the Get started card leads with "Add a client" and "Record an expense"', async () => {
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 2, name: c.getStarted })).toBeVisible();
    await expect(page.getByRole('button', { name: c.addClient })).toBeVisible();
    await expect(page.getByRole('button', { name: c.addExpense })).toBeVisible();
  });
  await step('The account has the business role and no accountant role (MUT-787)', async () => {
    expect((await meOf(page)).user.roles).toEqual({ business: true, accountant: false, choiceMade: true });
  });
});

test('On the business screen a person turns on «We issue invoices in another system»; the new business starts with it on', { tag: '@portal-selfservice.signup-path.signup-issues-elsewhere' }, async ({ page, step }) => {
  const email = address('mut1296-elsewhere');
  const c = COPY.en;
  const toggle = page.getByRole('switch', { name: 'We issue invoices in another system' });
  await step('Open the link, press "For a business", set a password and skip the passkey', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'business');
  });
  await step('Fill the business screen, turn on «We issue invoices in another system» and press Continue', async () => {
    await expect(page.getByRole('heading', { level: 1, name: c.yours })).toBeVisible();
    await page.getByLabel(c.name).fill('QA business');
    await page.getByLabel(c.line1).fill('1 Test Street');
    await page.getByLabel(c.city).fill('Ramallah');
    await page.getByLabel(c.country, { exact: true }).selectOption('PS');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: c.next }).click();
  });
  await step('Home opens on the new business with no To issue group, and /v1/me says the switch is on', async () => {
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 2, name: c.getStarted })).toBeVisible();
    await expect(page.getByRole('region', { name: 'To issue' })).toHaveCount(0);
    const id = /\/p\/([0-9a-f-]{36})$/.exec(page.url())![1];
    const me = (await (await page.request.get('/v1/me')).json()) as { profiles: Array<{ id: string; issuesInvoicesElsewhere: boolean }> };
    expect(me.profiles.find((p) => p.id === id)?.issuesInvoicesElsewhere).toBe(true);
  });
});

test('A person chooses for their own expenses and walks the three receipt screens to capture', { tag: '@portal-selfservice.signup-path.signup-private-path' }, async ({ page, step }) => {
  const email = address('mut788-private');
  const c = COPY.en;
  await step('Open the link, press "For my own expenses", set the password and press Not now on the passkey offer', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'private');
  });
  const scene = page.locator('.hp-signup-scene');
  await step('Scan 1 has a neutral drawing; Next goes to scan 2, which keeps the left-to-right drawing in English', async () => {
    await expect(page.getByRole('heading', { level: 1, name: c.scan1 })).toBeVisible();
    await expect(scene).toHaveAttribute('data-dir', 'ltr');
    await expect(page.locator('[data-step-dot]')).toHaveCount(3);
    await expect(page.locator('[data-step-dot][data-active="true"]')).toHaveCount(1);
    await page.getByRole('button', { name: c.scanNext }).click();
    await expect(page.getByRole('heading', { level: 1, name: c.scan2 })).toBeVisible();
    await expect(scene).toHaveAttribute('data-scene', 'signup-scan-2');
    await expect(scene).toHaveAttribute('data-dir', 'ltr');
    await page.getByRole('button', { name: c.scanNext }).click();
  });
  await step('Scan 3 shows "12 scans a month"; "Scan a receipt" opens capture', async () => {
    await expect(page.getByRole('heading', { level: 1, name: c.scan3 })).toBeVisible();
    await expect(page.getByText(c.count, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: c.scanCta }).click();
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\/expenses/);
  });
  await step('The account has no business role, and its Get started steps have no client or expense step', async () => {
    expect((await meOf(page)).user.roles).toEqual({ business: false, accountant: false, choiceMade: true });
    const ids = (await stepsOf(page)).steps.map((s) => s.id);
    expect(ids).not.toContain('client');
    expect(ids).not.toContain('expense');
  });
});

test('In Arabic the receipt screens read right to left: scans 2 and 3 take the mirrored drawing', { tag: '@portal-selfservice.signup-path.signup-private-arabic' }, async ({ page, step }) => {
  const email = address('mut788-arabic');
  const c = COPY.ar;
  await step('Open the link, press "لمصروفاتي الشخصية" and set the password, in Arabic', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'ar', 'private');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
  const scene = page.locator('.hp-signup-scene');
  await step('Scan 1 is neutral; scan 2 uses the right-to-left drawing', async () => {
    await expect(page.getByRole('heading', { level: 1, name: c.scan1 })).toBeVisible();
    await expect(scene).toHaveAttribute('data-dir', 'ltr');
    await page.getByRole('button', { name: c.scanNext }).click();
    await expect(page.getByRole('heading', { level: 1, name: c.scan2 })).toBeVisible();
    await expect(scene).toHaveAttribute('data-scene', 'signup-scan-2');
    await expect(scene).toHaveAttribute('data-dir', 'rtl');
  });
  await step('Scan 3 uses the right-to-left drawing and says "12 مسحًا في الشهر"', async () => {
    await page.getByRole('button', { name: c.scanNext }).click();
    await expect(page.getByRole('heading', { level: 1, name: c.scan3 })).toBeVisible();
    await expect(scene).toHaveAttribute('data-scene', 'signup-scan-3');
    await expect(scene).toHaveAttribute('data-dir', 'rtl');
    await expect(page.getByText(c.count, { exact: true })).toBeVisible();
  });
});

test('The business screen asks for the name, address, city and country, and the postal code is optional', { tag: '@portal-selfservice.signup-path.signup-business-required' }, async ({ page, step }) => {
  const email = address('mut788-required');
  const c = COPY.en;
  const created: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/v1/profiles') created.push(request.url());
  });
  await step('Sign up on the business path and reach "Your business"', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'business');
    await expect(page.getByRole('heading', { level: 1, name: c.yours })).toBeVisible();
    await expect(page.getByLabel('Main currency')).toHaveValue('ILS');
  });
  await step('Press Continue empty: all four errors show, and no profile is created', async () => {
    await page.getByRole('button', { name: c.next }).click();
    for (const message of c.errors) await expect(page.getByText(message)).toBeVisible();
    expect(created).toHaveLength(0);
  });
  await step('Filling a field takes its own error away, and nothing else', async () => {
    await page.getByLabel(c.name).fill('QA business');
    await expect(page.getByText(c.errors[0])).toHaveCount(0);
    await expect(page.getByText(c.errors[1])).toBeVisible();
  });
  await step('Fill the rest and leave the postal code empty: the business is created and Home opens', async () => {
    await page.getByLabel(c.line1).fill('1 Test Street');
    await page.getByLabel(c.city).fill('Ramallah');
    await page.getByLabel(c.country, { exact: true }).selectOption('PS');
    await page.getByRole('button', { name: c.next }).click();
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}$/);
    expect(created).toHaveLength(1);
  });
});

test('The Get started card ticks "Add a client" once the business has a client, and keeps the expense open', { tag: '@portal-selfservice.signup-path.home-get-started' }, async ({ page, step }) => {
  const email = address('mut788-card');
  const c = COPY.ar;
  let home = '';
  await step('In Arabic: sign up on the business path and reach Home', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'ar', 'business');
    await fillBusiness(page, 'ar');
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
  await step('The server agrees: client done, expense not', async () => {
    const { steps } = await stepsOf(page);
    expect(steps.slice(0, 2)).toEqual([
      { id: 'client', done: true },
      { id: 'expense', done: false },
    ]);
  });
});

test('Hiding the Get started card on one device hides it on every device of the person', { tag: '@portal-selfservice.signup-path.get-started-dismiss-everywhere' }, async ({ page, step }) => {
  const email = address('mut788-dismiss');
  const c = COPY.en;
  await step('Sign up on the business path: the card is on Home, and the server lists client and expense first, both open', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'business');
    await fillBusiness(page, 'en');
    await expect(page.getByRole('heading', { level: 2, name: c.getStarted })).toBeVisible();
    const state = await stepsOf(page);
    expect(state.dismissed).toBe(false);
    expect(state.steps.slice(0, 2)).toEqual([
      { id: 'client', done: false },
      { id: 'expense', done: false },
    ]);
  });
  await step('Press Hide: the card goes at once', async () => {
    await page.getByRole('region', { name: c.getStarted }).getByRole('button', { name: 'Hide' }).click();
    await expect(page.getByRole('heading', { level: 2, name: c.getStarted })).toHaveCount(0);
  });
  await step('A second session of the same person (another device) reads it as hidden, with every step still listed', async () => {
    const { origin } = liveState();
    const cookie = await liveSession(email, PASSWORD);
    const read = async () => (await (await fetch(`${origin}/v1/me/get-started`, { headers: { cookie } })).json()) as { steps: Array<{ id: string }>; dismissed: boolean };
    // the Hide press is a write the page sends as it removes the card, so the read waits a moment for it
    await expect.poll(async () => (await read()).dismissed, { message: 'the dismissal reaches the server' }).toBe(true);
    expect((await read()).steps.map((s) => s.id).slice(0, 2)).toEqual(['client', 'expense']);
  });
});
