import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { readBidi, readField } from '../../support/bidi';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, attachment, category, expense, expenseGroup, libraryReceipt, payment } from '../../support/portalApi';
import { ClientBooksApi, STUDIO } from '../../support/clientBooksApi';

/**
 * MUT-109 (TD-048, direction half) in the portal: an Arabic amount keeps the place
 * it had before, and what must read left to right (an email, a password, a payment
 * or invoice number) now does. Proved in a browser, since jsdom runs no cascade.
 */

/** PORTAL_LANGUAGE_KEY in src/hosted/i18n/HostedLanguageProvider.tsx */
const PORTAL_LANGUAGE_KEY = 'mutaba3a-portal-language';
const portalI18n = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/hosted/i18n');
const arTitle = (JSON.parse(fs.readFileSync(path.join(portalI18n, 'ar.json'), 'utf8')) as { hosted: { auth: { title: string } } }).hosted.auth.title;

/** Where a standalone Arabic shekel amount sits today, read left to right on screen: ₪, then the number. Kept by MUT-109. */
const ARABIC_SHEKELS_ON_SCREEN = /^₪ [\d,.]+$/;

async function openArabicSignIn(page: Page) {
  await page.route('**/v1/**', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }) }),
  );
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PORTAL_LANGUAGE_KEY, 'ar'] as const);
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { level: 1, name: arTitle })).toBeVisible();
}

test('Arabic: sign-in’s email and password are typed left to right, on the right as before', { tag: '@portal.direction.signin' }, async ({ page, step }) => {
  await step('Open sign-in in Arabic, signed out', async () => {
    await openArabicSignIn(page);
  });

  await step('Type an email: the fields are left to right and sit on the right', async () => {
    const email = page.locator('input[type="email"]');
    await email.fill('nour.haddad@example.com');
    expect(await readField(email)).toEqual({ direction: 'ltr', dir: 'ltr', side: 'right' });
    expect(await readField(page.locator('input[autocomplete="current-password"]'))).toEqual({ direction: 'ltr', dir: 'ltr', side: 'right' });
    await attachScreenshot(page, 'ar-portal-signin');
  });
});

test('Arabic: the expense form’s amount is typed left to right, on the right as before', { tag: '@portal.direction.amount-input' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });

  await step('Open a new expense in Arabic', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?newExpense=true`, 'ar');
  });

  await step('Type 1,200.50: the field is left to right and sits on the right', async () => {
    const amount = page.locator('#expense-amount');
    await amount.fill('1,200.50');
    await expect(amount).toHaveValue('1,200.50');
    expect(await readField(amount)).toEqual({ direction: 'ltr', dir: 'ltr', side: 'right' });
    await attachScreenshot(page, 'ar-portal-expense-form');
  });
});

test('Arabic: payment and invoice numbers read left to right, and amounts keep their place', { tag: '@portal.direction.ledger' }, async ({ page, step }) => {
  const C1 = customer(0).id;
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    payments: [payment(1, { customerId: C1, amount: '1500.00', number: 'PAY-2026-0001' })],
    attachments: [attachment(1, { filename: 'invoice-7.pdf', kind: 'INVOICE', customerId: C1, invoiceNumber: 'INV-2026-007' })],
  });

  await step('Open Payments in Arabic', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`, 'ar');
    await expect(page.getByRole('table').getByText('PAY-2026-0001')).toBeVisible();
  });

  await step('The payment number reads PAY-2026-0001; its amount reads ₪ 1,500.00 as before', async () => {
    const row = page.getByRole('table').getByRole('row').filter({ hasText: 'PAY-2026-0001' });
    expect(await readBidi(row.locator('bdi', { hasText: 'PAY-' }))).toMatchObject({ direction: 'ltr', visual: 'PAY-2026-0001' });
    const amount = await readBidi(row.locator('bdi.hp-amount').first());
    expect(amount.visual).toMatch(ARABIC_SHEKELS_ON_SCREEN);
    expect(amount).toMatchObject({ direction: 'rtl', dir: null });
    await attachScreenshot(page, 'ar-portal-payments');
  });

  await step('Documents: the invoice number reads INV-2026-007', async () => {
    await page.goto(`/p/${OFFICE_A}/documents`);
    const invoice = page.getByRole('table').locator('bdi', { hasText: 'INV-' });
    await expect(invoice).toBeVisible();
    expect(await readBidi(invoice)).toMatchObject({ direction: 'ltr', visual: 'INV-2026-007' });
    await attachScreenshot(page, 'ar-portal-documents');
  });
});

/** A phone, narrower than the drawer's 480px (--drawer-width in src/styles/theme.css). */
const PHONE = { width: 375, height: 812 };

/** Where the open drawer sits once its spring has settled, and whether the page scrolls sideways. */
async function readDrawerFit(page: Page) {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
  const box = await dialog.boundingBox();
  const sideScroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  return { box, sideScroll };
}

const LANGUAGE_NAME = { ar: 'Arabic', en: 'English', he: 'Hebrew' } as const;

for (const language of ['ar', 'en', 'he'] as const) {
  test(`${LANGUAGE_NAME[language]} on a phone: a drawer sits wholly on screen, with no sideways scroll`, { tag: `@portal.direction.drawer-phone-${language}` }, async ({ page, step }) => {
    const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });

    await step(`Open Change password in ${LANGUAGE_NAME[language]} on a 375px phone`, async () => {
      await page.setViewportSize(PHONE);
      await api.open(page, `/p/${OFFICE_A}/expenses?changePassword=true`, language);
    });

    await step('The drawer fills the screen edge to edge, and nothing scrolls sideways', async () => {
      const { box, sideScroll } = await readDrawerFit(page);
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(PHONE.width);
      expect(box!.width).toBe(PHONE.width);
      expect(sideScroll).toBe(false);
      await attachScreenshot(page, `${language}-portal-drawer-phone`);
    });
  });
}

test('Arabic: the receipt review page mirrors, the receipt on the right, and stacks on a phone', { tag: '@portal.direction.receipts-review-ar' }, async ({ page, step }) => {
  const arReview = (JSON.parse(fs.readFileSync(path.join(portalI18n, 'ar.json'), 'utf8')) as { hosted: { receipts: { review: { title: string; fromReceipt: string } } } }).hosted.receipts.review;
  const receipt = libraryReceipt(1, {
    filename: 'شوفرسال.jpg',
    suggested: { readerVersion: 'phone-1.4', totalMinor: { value: '8420', source: 'qr', confidence: 0.98 }, currency: { value: 'ILS', source: 'qr', confidence: 0.98 }, vendorName: { value: 'شوفرسال', source: 'ocr', confidence: 0.9 } },
  });
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [category(1, 'بقالة')], receipts: [receipt] });
  const preview = page.locator('.hp-receipt-review-preview');
  const form = page.locator('.hp-receipt-review-form');

  await step('Open a To-review receipt in Arabic on a desktop-wide window', async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await api.open(page, `/p/${OFFICE_A}/expenses/receipts/${receipt.id}`, 'ar');
    await expect(page.getByRole('heading', { level: 1, name: arReview.title })).toBeVisible();
  });

  await step('AC5: the page is right to left, Arabic, and the receipt sits to the right of the form', async () => {
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await expect(page.locator('[data-hint-for="amount"]')).toHaveText(arReview.fromReceipt);
    const p = (await preview.boundingBox())!;
    const f = (await form.boundingBox())!;
    expect(p.x).toBeGreaterThan(f.x);
    // The amount still types and reads left to right
    const amount = page.locator('#expense-amount');
    await expect(amount).toHaveValue('84.20');
    expect(await amount.evaluate((el) => getComputedStyle(el).direction)).toBe('ltr');
    await attachScreenshot(page, 'ar-portal-receipt-review');
  });

  await step('AC5: on a 375px phone the receipt stacks above the form, with no sideways scroll', async () => {
    await page.setViewportSize(PHONE);
    await expect.poll(async () => (await preview.boundingBox())!.y < (await form.boundingBox())!.y).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    await attachScreenshot(page, 'ar-portal-receipt-review-phone');
  });
});

/**
 * MUT-686: Hebrew, behind VITE_HEBREW_UI (the QA build sets it). The portal is right to left in Hebrew like Arabic, an
 * email and password still type left to right, and Hebrew letters and ₪ draw in IBM Plex Sans Hebrew, never the system face.
 * he.json is MUT-1033's; until it lands the portal reads English for Hebrew, so the title is read from whichever exists.
 */
const heFile = path.join(portalI18n, 'he.json');
const heAuthTitle = (JSON.parse(fs.readFileSync(fs.existsSync(heFile) ? heFile : path.join(portalI18n, 'en.json'), 'utf8')) as { hosted: { auth: { title: string } } }).hosted.auth.title;

test('Hebrew: sign-in is right to left, the switch offers all three languages in their own script, email and password type left to right', { tag: '@portal.direction.hebrew-signin' }, async ({ page, step }) => {
  await step('Open sign-in in Hebrew, signed out', async () => {
    await page.route('**/v1/**', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }) }),
    );
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PORTAL_LANGUAGE_KEY, 'he'] as const);
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: heAuthTitle })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  // MUT-1577, MUT-1626: the language control is a radio group of endonyms
  await step('The language control reads العربية · עברית · English, with Hebrew chosen', async () => {
    const options = page.getByRole('radiogroup', { name: 'שפה' }).getByRole('radio');
    await expect(options).toHaveText(['العربية', 'עברית', 'English']);
    await expect(page.getByRole('radio', { name: 'עברית' })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Type an email: the fields are left to right and sit on the right', async () => {
    const email = page.locator('input[type="email"]');
    await email.fill('nour.haddad@example.com');
    expect(await readField(email)).toEqual({ direction: 'ltr', dir: 'ltr', side: 'right' });
    expect(await readField(page.locator('input[autocomplete="current-password"]'))).toEqual({ direction: 'ltr', dir: 'ltr', side: 'right' });
  });

  await step('The page draws Hebrew and ₪ in IBM Plex Sans Hebrew, and the headings in Frank Ruhl Libre', async () => {
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily.split(',')[0].replace(/["']/g, '').trim())).toBe('IBM Plex Sans Hebrew');
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('h1')!).fontFamily.split(',')[0].replace(/["']/g, '').trim())).toBe('Frank Ruhl Libre');
    await page.evaluate(() => document.fonts.load('16px "IBM Plex Sans Hebrew"', 'שלום ₪'));
    expect(await page.evaluate(() => document.fonts.check('16px "IBM Plex Sans Hebrew"', 'שלום ₪'))).toBe(true);
    await attachScreenshot(page, 'he-portal-signin');
  });
});

test('Hebrew: payment and invoice numbers read left to right, and the amount reads in he-IL', { tag: '@portal.direction.hebrew-ledger' }, async ({ page, step }) => {
  const C1 = customer(0).id;
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    payments: [payment(1, { customerId: C1, amount: '1500.00', number: 'PAY-2026-0001' })],
    attachments: [attachment(1, { filename: 'invoice-7.pdf', kind: 'INVOICE', customerId: C1, invoiceNumber: 'INV-2026-007' })],
  });

  await step('Open Payments in Hebrew', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`, 'he');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('table').getByText('PAY-2026-0001')).toBeVisible();
  });

  await step('The payment number reads PAY-2026-0001 left to right; the amount has Western digits and ₪', async () => {
    const row = page.getByRole('table').getByRole('row').filter({ hasText: 'PAY-2026-0001' });
    expect(await readBidi(row.locator('bdi', { hasText: 'PAY-' }))).toMatchObject({ direction: 'ltr', visual: 'PAY-2026-0001' });
    const amount = await readBidi(row.locator('bdi.hp-amount').first());
    expect(amount.visual).toMatch(/1,500\.00/);
    expect(amount.visual).toContain('₪');
    expect(amount.visual).not.toMatch(/[٠-٩]/);
    await attachScreenshot(page, 'he-portal-payments');
  });
});

test('Hebrew: the core screens read in Hebrew, right to left, with no key showing and no sideways scroll', { tag: '@portal.direction.hebrew-core-screens' }, async ({ page, step }) => {
  const C1 = customer(0).id;
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 2,
    payments: [payment(1, { customerId: C1, amount: '1500.00', number: 'PAY-2026-0001' })],
    expenses: [expense(1, { amount: '84.20', vendor: 'Cafe Nour' })],
  });
  const screens = [
    ['Home', ''],
    ['Owed', '/owed'],
    ['Payments', '/payments'],
    ['Clients', '/clients'],
    ['Expenses', '/expenses'],
    ['Documents', '/documents'],
    ['Reports', '/reports'],
  ] as const;

  for (const [name, route] of screens) {
    await step(`Open ${name} in Hebrew`, async () => {
      await api.open(page, `/p/${OFFICE_A}${route}`, 'he');
      await expect(page.locator('html')).toHaveAttribute('lang', 'he');
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(/[\u0590-\u05FF]/);
    });

    await step(`${name}: no key shows and the page does not scroll sideways`, async () => {
      const body = (await page.locator('body').innerText()) ?? '';
      expect(body).not.toMatch(/\bhosted\.[a-z][A-Za-z]*\.[A-Za-z.]+/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      await attachScreenshot(page, `he-portal-${name.toLowerCase()}`);
    });
  }
});

test('Hebrew: a Hebrew browser with nothing stored opens in Hebrew, and an Arabic-first browser stays in Arabic', { tag: '@portal.direction.hebrew-default' }, async ({ browser, step }) => {
  const open = async (locale: string, languages: string[]) => {
    const context = await browser.newContext({ locale });
    const page = await context.newPage();
    await page.addInitScript((list) => Object.defineProperty(navigator, 'languages', { get: () => list }), languages);
    await page.route('**/v1/**', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }) }),
    );
    await page.goto('/sign-in');
    return { page, context };
  };

  await step('A browser whose first language is Hebrew: Hebrew, right to left, nothing stored', async () => {
    const { page, context } = await open('he-IL', ['he-IL', 'en-US']);
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    expect(await page.evaluate((key) => localStorage.getItem(key), PORTAL_LANGUAGE_KEY)).toBeNull();
    await context.close();
  });

  await step('Hebrew only second: Arabic', async () => {
    const { page, context } = await open('ar-PS', ['ar-PS', 'he-IL']);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await context.close();
  });

  await step('English first: Arabic, as before', async () => {
    const { page, context } = await open('en-US', ['en-US']);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await context.close();
  });
});

/** MUT-587: Arabic month names, Levantine (what every Arabic date must use) and Gregorian (what none may). */
const LEVANTINE_MONTH = /كانون|شباط|آذار|نيسان|أيار|حزيران|تموز|آب|أيلول|تشرين/;
const GREGORIAN_MONTH = /يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر/;
const ARABIC_INDIC_DIGIT = /[٠-٩]/;

async function expectLevantineDates(page: Page, shot: string) {
  const text = (await page.locator('main').innerText()).trim();
  expect(text).toMatch(LEVANTINE_MONTH);
  expect(text).not.toMatch(GREGORIAN_MONTH);
  expect(text).not.toMatch(ARABIC_INDIC_DIGIT);
  await attachScreenshot(page, shot);
}

test('Arabic: dates name the Levantine months (كانون الثاني, not يناير), with Latin digits', { tag: '@portal.direction.levantine-months' }, async ({ page, step }) => {
  await step('Open a client book in Arabic: its "since" day and period read Levantine months', async () => {
    await new ClientBooksApi().open(page, `/client-books/${STUDIO}`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    // the "since" day is the Read-only mark's title, the period's month names the totals: neither is page text
    await expect(page.getByTestId('client-book-read-only')).toHaveAttribute('title', LEVANTINE_MONTH);
    await expect(page.getByRole('region', { name: LEVANTINE_MONTH })).toBeVisible();
    const shown = await page.locator('main').innerText();
    expect(shown).not.toMatch(GREGORIAN_MONTH);
    expect(shown).not.toMatch(ARABIC_INDIC_DIGIT);
    await attachScreenshot(page, 'ar-portal-client-book-months');
  });

  await step('Open a trip group in Arabic: its day labels read Levantine months', async () => {
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const trip = expenseGroup(1, { name: 'Jordan trip', startOn: day(-15), endOn: day(-11) });
    const api = new FakeApi({
      profiles: [office(OFFICE_A, 'Nour Studio')],
      expenses: [expense(1, { amount: '18.000', currency: 'JOD', title: 'Airport taxi', occurredOn: day(-15) }), expense(2, { amount: '66.000', currency: 'JOD', title: 'Dead Sea day pass', occurredOn: day(-13) })],
      groups: [trip],
    });
    await api.open(page, `/p/${OFFICE_A}/events/${trip.id}`, 'ar');
    await expect(page.getByRole('group', { name: 'إجمالي المصروف' })).toBeVisible();
    await expectLevantineDates(page, 'ar-portal-group-months');
  });

  await step('Close the account in Arabic: the closing page names the deletion day with a Levantine month', async () => {
    const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], currentPassword: 'the-current-password' });
    await api.open(page, `/p/${OFFICE_A}?closeAccount=true`, 'ar');
    const dialog = page.getByRole('dialog', { name: 'إغلاق حسابي' });
    await dialog.getByLabel('كلمة المرور').fill('the-current-password');
    await dialog.getByRole('button', { name: 'إغلاق حسابي' }).click();
    await expect(page.getByRole('heading', { name: 'حسابك قيد الإغلاق' })).toBeVisible();
    await expectLevantineDates(page, 'ar-portal-closing-day');
  });
});

/** The date field's shown text and where its icon sits, read from the browser (the native text must be invisible). */
async function readDateField(page: Page, id: string) {
  return page.locator(`#${id}`).evaluate((input) => {
    const wrap = input.closest('.date-input')!;
    const face = wrap.querySelector('.date-input-face')!;
    const icon = wrap.querySelector('.date-input-icon')!.getBoundingClientRect();
    const box = input.getBoundingClientRect();
    return {
      value: (input as HTMLInputElement).value,
      face: (face.textContent ?? '').replace(/[‎‏]/g, ''),
      nativeText: getComputedStyle(input).color,
      icon: icon.left - box.left < box.right - icon.right ? 'left' : 'right',
    };
  });
}

test('A date field shows its day in the portal’s language, never the browser’s', { tag: '@portal.direction.date-fields' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });

  await step('Open a new expense in Arabic and set its date to 24 November 2026: it reads 24/11/2026, icon on the left', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?newExpense=true`, 'ar');
    await page.locator('#expense-date').fill('2026-11-24');
    // While it is edited the ISO text is left to right, and starts clear of the calendar button on the left
    const clear = await page.locator('#expense-date').evaluate((input) => {
      const icon = input.closest('.date-input')!.querySelector('.date-input-icon')!.getBoundingClientRect();
      return input.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(input).paddingLeft) >= icon.right;
    });
    expect(clear).toBe(true);
    // MUT-588: the field shows the ISO text while it is edited, the face once focus leaves it
    await page.locator('#expense-date').blur();
    await expect(page.locator('#expense-date').locator('xpath=..').getByTestId('date-input-face')).toHaveText(/24.?\/11.?\/2026/);
    expect(await readDateField(page, 'expense-date')).toEqual({ value: '24/11/2026', face: '24/11/2026', nativeText: 'rgba(0, 0, 0, 0)', icon: 'left' });
    await attachScreenshot(page, 'ar-portal-date-field');
  });

  await step('Open a new expense in English and set the same date: it reads 24/11/2026, icon on the right', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?newExpense=true`, 'en');
    await page.locator('#expense-date').fill('2026-11-24');
    // MUT-588: the field shows the ISO text while it is edited, the face once focus leaves it
    await page.locator('#expense-date').blur();
    await expect(page.locator('#expense-date').locator('xpath=..').getByTestId('date-input-face')).toHaveText('24/11/2026');
    expect(await readDateField(page, 'expense-date')).toEqual({ value: '24/11/2026', face: '24/11/2026', nativeText: 'rgba(0, 0, 0, 0)', icon: 'right' });
    await attachScreenshot(page, 'en-portal-date-field');
  });
});
