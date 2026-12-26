import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { reachHome, address, liveSession, liveState, mailTo, passSetupAiStep, requestSignupLink, setupLinkIn, skipSetupPasskey, SETUP_AI_STEP, SETUP_CATEGORIES_STEP } from '../../support/selfService';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-788: the signup choice on /setup and its two paths, on the live dev API (support/selfservice-live.mjs) with the
 * memory mailer. Each test makes its own address. Copy comes from the wireframes' keys (en and ar only).
 * MUT-787/MUT-675 ride along: the choice is the person's `business` role on /v1/me, and the Get started steps follow it.
 */

const PASSWORD = 'a long enough passphrase';
const COPY = {
  en: { choice: 'What will you track?', business: 'For a business', private: 'For my own expenses', finish: 'Finish creating your account', password: 'New password', terms: /terms of service/, create: 'Create account', yours: 'Your business', name: 'Business name', line1: 'Address', city: 'City', postal: 'Postal code (optional)', country: 'Country', next: 'Continue', later: 'Later', question: 'Do customers pay you by transfer?', yes: 'Yes', no: 'No', bank: 'Bank', branch: 'Branch', account: 'Account number', holder: 'Account holder', infoLabel: 'What does this mean?', info: 'MTB3A hides invoice issuing; you record here what your other program issues.', getStarted: 'Get started', addClient: 'Add a client', addExpense: 'Record an expense', scanNext: 'Next', scan1: 'Photograph a receipt', scan2: 'The amount and date are read for you', scan3: 'Every receipt lands in your month', count: '12 scans a month', scanCta: 'Scan a receipt', clientName: 'Name', add: 'Add', done: 'Done', errors: ['Enter the business name.', 'Enter the address.', 'Enter the city.', 'Choose the country.'] },
  ar: { choice: 'ماذا ستتابع؟', business: 'لمصلحة', private: 'لمصاريفي الشخصية', finish: 'أكمل إنشاء حسابك', password: 'كلمة المرور الجديدة', terms: /شروط الخدمة/, create: 'إنشاء الحساب', yours: 'مصلحتك', name: 'اسم المصلحة', line1: 'العنوان', city: 'المدينة', postal: 'الرمز البريدي (اختياري)', country: 'البلد', next: 'التالي', later: 'لاحقًا', getStarted: 'ابدأ', addClient: 'إضافة زبون', addExpense: 'تسجيل مصروف', scanNext: 'التالي', scan1: 'صوّر إيصالًا', scan2: 'المبلغ والتاريخ يُقرآن لك', scan3: 'كل إيصال يدخل شهرك', count: '12 مسحًا في الشهر', scanCta: 'مسح إيصال', clientName: 'الاسم', add: 'إضافة', done: 'تم', errors: ['أدخل اسم المصلحة.', 'أدخل العنوان.', 'أدخل المدينة.', 'اختر البلد.'] },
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
async function fillBusiness(page: Page, language: Language, postal?: string, transfer: 'later' | 'ask' = 'later') {
  const c = COPY[language];
  await expect(page.getByRole('heading', { level: 1, name: c.yours })).toBeVisible();
  await page.getByLabel(c.name).fill('QA business');
  await page.getByLabel(c.line1).fill('1 Test Street');
  await page.getByLabel(c.city).fill('Ramallah');
  if (postal) await page.getByLabel(c.postal).fill(postal);
  await page.getByLabel(c.country, { exact: true }).selectOption('PS');
  await page.getByRole('button', { name: c.next }).click();
  // MUT-1578 (BUSINESS_DETAILS on): the transfer question follows Your business; Later puts it off unless the flow answers it.
  if (transfer === 'later') await page.getByRole('button', { name: c.later }).click();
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
    await reachHome(page);
    await expect(page.getByRole('heading', { level: 2, name: c.getStarted })).toBeVisible();
    await expect(page.getByRole('button', { name: c.addClient })).toBeVisible();
    await expect(page.getByRole('button', { name: c.addExpense })).toBeVisible();
  });
  await step('The account has the business role and no accountant role (MUT-787)', async () => {
    expect((await meOf(page)).user.roles).toEqual({ business: true, accountant: false, choiceMade: true });
  });
});

test('On the business screen a person turns on «I issue my invoices in another program»; the new business starts with it on', { tag: '@portal-selfservice.signup-path.signup-issues-elsewhere' }, async ({ page, step }) => {
  const email = address('mut1296-elsewhere');
  const c = COPY.en;
  const toggle = page.getByRole('switch', { name: 'I issue my invoices in another program' });
  await step('Open the link, press "For a business", set a password and skip the passkey', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'business');
  });
  await step('Fill the business screen, turn on «I issue my invoices in another program» and press Continue', async () => {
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
    await reachHome(page);
    await expect(page.getByRole('heading', { level: 2, name: c.getStarted })).toBeVisible();
    await expect(page.getByRole('region', { name: 'To issue' })).toHaveCount(0);
    const id = /\/p\/([0-9a-f-]{36})$/.exec(page.url())![1];
    const me = (await (await page.request.get('/v1/me')).json()) as { profiles: Array<{ id: string; issuesInvoicesElsewhere: boolean }> };
    expect(me.profiles.find((p) => p.id === id)?.issuesInvoicesElsewhere).toBe(true);
  });
});

/** MUT-1578: the business screen filled and Continue pressed, leaving the transfer question open (or skipped by issuing elsewhere). */
async function toTransferStep(page: Page, email: string, elsewhere = false) {
  const c = COPY.en;
  await page.goto('/setup');
  await signUp(page, email, 'en', 'business');
  await expect(page.getByRole('heading', { level: 1, name: c.yours })).toBeVisible();
  await page.getByLabel(c.name).fill('QA business');
  await page.getByLabel(c.line1).fill('1 Test Street');
  await page.getByLabel(c.city).fill('Ramallah');
  await page.getByLabel(c.country, { exact: true }).selectOption('PS');
  if (elsewhere) await page.getByRole('switch', { name: 'I issue my invoices in another program' }).click();
  await page.getByRole('button', { name: c.next }).click();
}

/** The profile just created, as /v1/me carries it, and its payment accounts. */
async function createdBusiness(page: Page) {
  const id = /\/p\/([0-9a-f-]{36})$/.exec(page.url())![1]!;
  const me = (await (await page.request.get('/v1/me')).json()) as { profiles: Array<{ id: string; customersPayByTransfer?: boolean | null }> };
  const accounts = (await (await page.request.get('/v1/payment-accounts', { headers: { 'X-Mutaba3a-Profile': id } })).json()) as { items: Array<{ onDocuments?: boolean; bankCode?: string | null; accountNumber?: string | null; tail: string }> };
  return { answer: me.profiles.find((p) => p.id === id)?.customersPayByTransfer, accounts: accounts.items };
}

test('The (i) beside «I issue my invoices in another program» opens one line and closes it; the switch stays off', { tag: '@portal-selfservice.signup-path.signup-issues-elsewhere-info' }, async ({ page, step }) => {
  const c = COPY.en;
  const info = page.getByRole('button', { name: c.infoLabel });
  await step('Sign up a business and reach Your business', async () => {
    await page.goto('/setup');
    await signUp(page, address('mut1578-info'), 'en', 'business');
    await expect(page.getByRole('heading', { level: 1, name: c.yours })).toBeVisible();
  });
  await step('Tap the (i) beside «I issue my invoices in another program»', async () => {
    await info.click();
    await expect(info).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('note')).toHaveText(c.info);
  });
  await step('Tap it again', async () => {
    await info.click();
    await expect(info).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('switch', { name: 'I issue my invoices in another program' })).toHaveAttribute('aria-checked', 'false');
  });
});

test('Yes on the transfer question saves the printed account with the new business', { tag: '@portal-selfservice.signup-path.signup-transfer-yes' }, async ({ page, step }) => {
  const c = COPY.en;
  await step('Sign up a business and press Continue on Your business', async () => {
    await toTransferStep(page, address('mut1578-yes'));
    await expect(page.getByRole('heading', { level: 1, name: c.question })).toBeVisible();
  });
  await step('Answer Yes, pick Hapoalim 12, branch 532, account 284417 and press Continue', async () => {
    await page.getByRole('radio', { name: c.yes }).check();
    await page.getByLabel(c.bank, { exact: true }).selectOption('12');
    await page.getByLabel(c.branch).fill('532');
    await page.getByLabel(c.account).fill('284417');
    await expect(page.getByLabel(c.holder)).toHaveValue('QA business');
    await page.getByRole('button', { name: c.next }).click();
    await reachHome(page);
  });
  await step('The server holds the answer and one printed account (Business details shows it with Prints on invoices)', async () => {
    const business = await createdBusiness(page);
    expect(business.answer).toBe(true);
    expect(business.accounts).toEqual([expect.objectContaining({ onDocuments: true, bankCode: '12', accountNumber: '284417' })]);
  });
});

test('No on the transfer question continues at once and saves the answer', { tag: '@portal-selfservice.signup-path.signup-transfer-no' }, async ({ page, step }) => {
  const c = COPY.en;
  await step('Sign up a business and press Continue on Your business', async () => {
    await toTransferStep(page, address('mut1578-no'));
  });
  await step('Answer No and press Continue: Home opens', async () => {
    await page.getByRole('radio', { name: c.no }).check();
    await page.getByRole('button', { name: c.next }).click();
    await reachHome(page);
  });
  await step('The answer is false and no account was saved', async () => {
    const business = await createdBusiness(page);
    expect(business.answer).toBe(false);
    expect(business.accounts).toEqual([]);
  });
});

test('Later on the transfer question opens Home with nothing saved', { tag: '@portal-selfservice.signup-path.signup-transfer-later' }, async ({ page, step }) => {
  const c = COPY.en;
  await step('Sign up a business and press Continue on Your business', async () => {
    await toTransferStep(page, address('mut1578-later'));
  });
  await step('Press Later: Home opens', async () => {
    await page.getByRole('button', { name: c.later }).click();
    await reachHome(page);
  });
  await step('The answer is unanswered and no account was saved', async () => {
    const business = await createdBusiness(page);
    expect(business.answer ?? null).toBeNull();
    expect(business.accounts).toEqual([]);
  });
});

test('A business that issues elsewhere is not asked the transfer question', { tag: '@portal-selfservice.signup-path.signup-elsewhere-skips-transfer' }, async ({ page, step }) => {
  const c = COPY.en;
  await step('Turn «I issue my invoices in another program» on and press Continue', async () => {
    await toTransferStep(page, address('mut1578-skip'), true);
  });
  await step('Home opens with no transfer question', async () => {
    await reachHome(page);
    await expect(page.getByText(c.question)).toHaveCount(0);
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
    await passSetupAiStep(page, 'en');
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
  await step('Open the link, press "لمصاريفي الشخصية" and set the password, in Arabic', async () => {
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
    // MUT-1578: the transfer question follows Your business; Later puts it off
    await page.getByRole('button', { name: c.later }).click();
    await reachHome(page);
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
    await reachHome(page);
    await expect(page.getByRole('heading', { level: 2, name: c.getStarted })).toBeVisible();
    home = page.url();
  });
  await step('Press "إضافة زبون": the add-client drawer opens; type a name and press أضف', async () => {
    await page.getByRole('button', { name: c.addClient }).click();
    // MUT-1582: Get started opens the customer form; a person (the default kind) has a Name field
    await page.getByLabel(c.clientName, { exact: true }).fill('Layla');
    await page.getByRole('button', { name: c.add, exact: true }).click();
    await expect(page.getByLabel(c.clientName, { exact: true })).toHaveCount(0);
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
    await reachHome(page);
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

/**
 * MUT-1647 approach (a): with RECEIPT_AI on (the env runs the OCR sidecar, the fake model), both paths end on the AI
 * reading agreement while the server says the start ask is due. The server's own state is read back through the page's
 * session: `receiptAi.on` and the ask that comes next.
 */
const aiOf = async (page: Page) => ((await (await page.request.get('/v1/me')).json()) as { receiptAi: { on: boolean; ask: string | null } | null }).receiptAi;

test('A person on the private path sees the AI reading agreement after the third receipt screen; Agree turns reading on, then the camera opens', { tag: '@portal-selfservice.signup-path.signup-ai-agree' }, async ({ page, step }) => {
  expect(liveState().receiptAi, 'the env runs the receipt-ocr sidecar, which turns RECEIPT_AI on (brew install tesseract)').toBe(true);
  const email = address('mut1647-ai-agree');
  const c = COPY.en;
  const ai = SETUP_AI_STEP.en;
  await step('Open the link, press "For my own expenses", set the password, skip the passkey', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'private');
  });
  await step('Go through the three receipt screens and press "Scan a receipt"', async () => {
    await page.getByRole('button', { name: c.scanNext }).click();
    await page.getByRole('button', { name: c.scanNext }).click();
    await page.getByRole('button', { name: c.scanCta }).click();
  });
  await step('The AI reading agreement shows with its three points', async () => {
    await expect(page.getByRole('heading', { level: 2, name: ai.title })).toBeVisible();
    await expect(page.getByTestId('signup-ai-step').getByRole('listitem')).toHaveCount(3);
  });
  await step('Press «Agree and turn on»: the camera opens and AI reading is on', async () => {
    await page.getByRole('button', { name: ai.agree }).click();
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\/expenses/);
    expect(await aiOf(page)).toMatchObject({ on: true, ask: null });
  });
});

test('A person on the business path presses Not now on the AI reading agreement: Home opens, reading stays off, and the start ask is spent', { tag: '@portal-selfservice.signup-path.signup-ai-later' }, async ({ page, step }) => {
  expect(liveState().receiptAi, 'the env runs the receipt-ocr sidecar, which turns RECEIPT_AI on (brew install tesseract)').toBe(true);
  const email = address('mut1647-ai-later');
  const ai = SETUP_AI_STEP.en;
  await step('Open the link, press "For a business", set the password, skip the passkey, fill the business screen', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'business');
    await fillBusiness(page, 'en');
  });
  await step('Press Skip on "Your categories"', async () => {
    await expect(page.getByRole('heading', { level: 1, name: SETUP_CATEGORIES_STEP.en.title })).toBeVisible();
    await page.getByRole('button', { name: SETUP_CATEGORIES_STEP.en.skip }).click();
  });
  await step('The AI reading agreement is the last step', async () => {
    await expect(page.getByRole('heading', { level: 2, name: ai.title })).toBeVisible();
  });
  await step('Press «Not now»: Home opens, AI reading is off and no ask is due now', async () => {
    await page.getByRole('button', { name: ai.notNow }).click();
    await reachHome(page);
    expect(await aiOf(page)).toMatchObject({ on: false, ask: null });
  });
});

/** MUT-2139 (epic MUT-1402): Your categories after Your business. Needs the live API started with QA_CATEGORY_SETUP=true. */
const categoriesOn = process.env.QA_CATEGORY_SETUP === 'true';

test('Your categories: Farm & livestock, remove one, add one, Next, and the expense picker shows them', { tag: '@portal-selfservice.signup-path.categories-review' }, async ({ page, step }) => {
  test.skip(!categoriesOn, 'needs QA_CATEGORY_SETUP=true');
  const email = address('mut2139-review');
  await step('Sign up as a business and fill Your business', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'business');
    await fillBusiness(page, 'en');
  });
  await step('Your categories opens; start from Farm & livestock', async () => {
    await expect(page.getByRole('heading', { level: 1, name: 'Your categories' })).toBeVisible();
    await page.getByRole('button', { name: 'Farm & livestock' }).click();
    await expect(page.getByRole('region', { name: 'Animals' })).toBeVisible();
  });
  await step('Office Rent is already off for a farm; remove Utilities (struck, Undo shows) and add Stationery under Workplace', async () => {
    await expect(page.getByRole('button', { name: 'Undo: Office Rent' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove: Utilities' }).click();
    await expect(page.getByRole('button', { name: 'Undo: Utilities' })).toBeVisible();
    await page.getByRole('region', { name: 'Workplace' }).getByRole('button', { name: '+ Add' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Stationery');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Stationery', { exact: true })).toBeVisible();
  });
  await step('Next writes the review; Get started shows the row ticked', async () => {
    await page.getByRole('button', { name: 'Next' }).click();
    await reachHome(page);
    const steps = await stepsOf(page);
    expect(steps.steps.find((s) => s.id === 'categories')?.done).toBe(true);
  });
});

test('Your categories can be skipped in one tap and leaves the standard list', { tag: '@portal-selfservice.signup-path.categories-skip' }, async ({ page, step }) => {
  test.skip(!categoriesOn, 'needs QA_CATEGORY_SETUP=true');
  const email = address('mut2139-skip');
  await step('Sign up as a business and fill Your business', async () => {
    await page.goto('/setup');
    await signUp(page, email, 'en', 'business');
    await fillBusiness(page, 'en');
  });
  await step('Skip', async () => {
    await expect(page.getByRole('heading', { level: 1, name: 'Your categories' })).toBeVisible();
    await page.getByRole('button', { name: 'Skip' }).click();
    await reachHome(page);
  });
  await step('The standard list is untouched and the Get started row stays', async () => {
    const me = (await (await page.request.get('/v1/me')).json()) as { profiles: Array<{ id: string; isPersonalDefault: boolean }> };
    const headers = { 'x-mutaba3a-profile': me.profiles.find((p) => !p.isPersonalDefault)!.id };
    const list = (await (await page.request.get('/v1/expense-categories', { headers })).json()) as { items: Array<{ name: string }> };
    expect(list.items.some((c) => c.name === 'Office Rent')).toBe(true);
    expect((await stepsOf(page)).steps.find((s) => s.id === 'categories')?.done).toBe(false);
  });
});
