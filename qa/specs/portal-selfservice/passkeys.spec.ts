import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { reachHome, address, chooseLanguage, chooseSignupPath, ageMomentLedger, newVisit, putOffReceiptAiAsk, lapsePasskeyPromptHide, mailTo, operatorAccount, passReceiptTour, setupLinkIn, signInThroughForm, skipSetupPasskey, submitSignup, declineMarketingAsk } from '../../support/selfService';
import { stubTurnstile } from '../../support/turnstile';
import { addVirtualAuthenticator, type VirtualAuthenticator } from '../../support/passkeys';
import { LANDING_HOME } from '../../support/landing';
import { openYou, openYouEnd, signOutButton, youRow } from '../../support/you';

/**
 * MUT-115: passkeys on the portal, against the live dev API's real WebAuthn checks (support/selfservice-live.mjs:
 * http://localhost:8791, WEBAUTHN_RP_ID=localhost). Chromium's virtual authenticator answers the system sheet
 * (support/passkeys.ts), so Add and Sign in with a passkey run end to end.
 *
 * The virtual authenticator also answers the email field's autofill at once, so signing out would sign straight back
 * in: the device is "away" (no presence) while a spec signs out, and back when it presses the button.
 */

const PASSWORD = 'the first long passphrase';

async function signedIn(page: Page, language: 'en' | 'ar' = 'en'): Promise<{ email: string; authenticator: VirtualAuthenticator }> {
  const email = address('passkey');
  await operatorAccount(email, language, PASSWORD);
  const authenticator = await addVirtualAuthenticator(page);
  await signInThroughForm(page, email, PASSWORD, language);
  await reachHome(page);
  return { email, authenticator };
}

async function addPasskey(page: Page) {
  await openYou(page, 'account');
  await youRow(page, 'Passkeys').click();
  const dialog = page.getByRole('dialog', { name: 'Passkeys' });
  await expect(dialog.getByText('No passkeys yet')).toBeVisible();
  await dialog.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(page.getByText('Passkey added')).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  return dialog;
}

async function signOut(page: Page, authenticator: VirtualAuthenticator) {
  await authenticator.setPresence(false);
  await page.goto('/');
  await openYouEnd(page);
  await signOutButton(page).click();
  // MUT-2548: a sign-out ends on the website; the portal then asks to sign in
  await expect(page).toHaveURL(LANDING_HOME.en);
  await page.goto('/sign-in');
}

/** MUT-2319 (ADR-724): the sign-in card asks for the email, then offers Email code, Passkey and Password. */
async function signInWithPasskey(page: Page, authenticator: VirtualAuthenticator, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await authenticator.setPresence(true);
  await page.getByRole('button', { name: 'Passkey', exact: true }).click();
}

/** Signed in on a visit where the passkey card is next. */
async function signedInForSuggestion(page: Page, language: 'en' | 'ar' = 'en') {
  const person = await signedIn(page, language);
  await putOffReceiptAiAsk(page);
  await newVisit(page, person.email);
  return person;
}

test.beforeEach(async ({ page }) => {
  await chooseLanguage(page, 'en');
});

test('Add a passkey from You › Account, right after signing in, with no password prompt', { tag: '@portal-selfservice.passkeys.add' }, async ({ page, step }) => {
  const { authenticator } = await signedIn(page);
  await step('Open You › Account › Passkeys and press Add a passkey; the device confirms', async () => {
    const dialog = await addPasskey(page);
    await expect(dialog.getByText(/^Added .* · Never used$/)).toBeVisible();
    await expect(dialog.getByLabel('Password')).toHaveCount(0);
  });
  await step('The device holds the new passkey', async () => {
    expect(await authenticator.count()).toBe(1);
  });
});

test('Sign in with a passkey, after signing out', { tag: '@portal-selfservice.passkeys.sign-in' }, async ({ page, step }) => {
  const { email, authenticator } = await signedIn(page);
  await step('Add a passkey', async () => {
    await addPasskey(page);
  });
  await step('Sign out', async () => {
    await signOut(page, authenticator);
  });
  await step('On sign-in type your email and press Passkey', async () => {
    await signInWithPasskey(page, authenticator, email);
  });
  await step('Signed in, on Home, with no password typed', async () => {
    await reachHome(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  });
  await step('Passkeys shows it was used today', async () => {
    await openYou(page, 'account');
    await youRow(page, 'Passkeys').click();
    await expect(page.getByRole('dialog', { name: 'Passkeys' }).getByText(/Last used today/)).toBeVisible();
  });
});

test('Removing a passkey stops it signing in', { tag: '@portal-selfservice.passkeys.remove' }, async ({ page, step }) => {
  const { email, authenticator } = await signedIn(page);
  await step('Add a passkey', async () => {
    await addPasskey(page);
  });
  await step('Press Remove on it and confirm', async () => {
    const dialog = page.getByRole('dialog', { name: 'Passkeys' });
    await dialog.getByRole('button', { name: /^Remove / }).click();
    await expect(dialog.getByText(/You won’t be able to sign in with it/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByText('Passkey removed', { exact: true })).toBeVisible();
    await expect(dialog.getByText('No passkeys yet')).toBeVisible();
  });
  await step('Sign out, then try Passkey on sign-in', async () => {
    await signOut(page, authenticator);
    await signInWithPasskey(page, authenticator, email);
  });
  await step('Refused: "That passkey didn’t work", still on sign-in', async () => {
    await expect(page.getByRole('alert')).toHaveText('That passkey didn’t work. Try again, or sign in with your password.');
    await expect(page).toHaveURL(/\/sign-in/);
  });
});

test('Changing the password keeps the passkey', { tag: '@portal-selfservice.passkeys.password-change-keeps' }, async ({ page, step }) => {
  const { email, authenticator } = await signedIn(page);
  await step('Add a passkey', async () => {
    await addPasskey(page);
    await page.getByRole('dialog', { name: 'Passkeys' }).getByRole('button', { name: 'Close' }).click();
  });
  await step('Change the password from You › Account', async () => {
    await youRow(page, 'Change password').click();
    const dialog = page.getByRole('dialog', { name: 'Change password' });
    await dialog.getByLabel('Current password').fill(PASSWORD);
    await dialog.getByLabel('New password').fill('a brand new long passphrase');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Password changed')).toBeVisible();
    // MUT-415: the passkey review follows; keeping the passkey is pressing Done.
    await page.getByRole('dialog', { name: 'Passkeys' }).getByRole('button', { name: 'Done' }).click();
  });
  await step('Sign out and sign in with Passkey', async () => {
    await signOut(page, authenticator);
    await signInWithPasskey(page, authenticator, email);
  });
  await step('Signed in with the passkey', async () => {
    await reachHome(page);
  });
});

test('Adding a passkey mails the account owner', { tag: '@portal-selfservice.passkeys.added-mail' }, async ({ page, step }) => {
  const { email } = await signedIn(page);
  await step('Add a passkey', async () => {
    await addPasskey(page);
  });
  await step('A "passkey added" mail arrives, naming it and saying what to do if it wasn’t you', async () => {
    const mail = await mailTo(email, 'passkey-added');
    expect(mail.subject).toBe('A passkey was added to your MTB3A account');
    const rename = await page.getByRole('dialog', { name: 'Passkeys' }).getByRole('button', { name: /^Rename / }).getAttribute('aria-label');
    // The mail frame (MUT-468) names the passkey in its details row, "Passkey: <name>", not in quotes.
    expect(mail.text).toContain(`Passkey: ${rename?.replace(/^Rename /, '')}`);
    expect(mail.text).toContain('Not you? Sign in, change your password, then remove this passkey');
  });
});

test('After a password change, your passkeys are listed and one is removed in place', { tag: '@portal-selfservice.passkeys.review-after-password' }, async ({ page, step }) => {
  await signedIn(page);
  await step('Add a passkey and close Passkeys', async () => {
    await addPasskey(page);
    await page.getByRole('dialog', { name: 'Passkeys' }).getByRole('button', { name: 'Close' }).click();
  });
  await step('Change the password from You › Account', async () => {
    await youRow(page, 'Change password').click();
    const dialog = page.getByRole('dialog', { name: 'Change password' });
    await dialog.getByLabel('Current password').fill(PASSWORD);
    await dialog.getByLabel('New password').fill('a brand new long passphrase');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Password changed')).toBeVisible();
  });
  const review = page.getByRole('dialog', { name: 'Passkeys' });
  await step('The passkey review lists the passkey', async () => {
    await expect(review.getByText('Your password is changed. These passkeys still sign in to your account. Remove any you don’t recognise.')).toBeVisible();
    await expect(review.getByRole('listitem')).toHaveCount(1);
    await expect(review.getByRole('button', { name: 'Add a passkey' })).toHaveCount(0);
  });
  await step('Press Remove on it and confirm', async () => {
    await review.getByRole('button', { name: /^Remove / }).click();
    await review.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByText('Passkey removed', { exact: true })).toBeVisible();
    await expect(review.getByRole('listitem')).toHaveCount(0);
  });
  await step('Done closes the review', async () => {
    await review.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test('After a recovery, your passkeys are listed', { tag: '@portal-selfservice.passkeys.review-after-recovery' }, async ({ page, step }) => {
  const { email, authenticator } = await signedIn(page);
  await stubTurnstile(page, 'pass');
  await step('Add a passkey, then sign out', async () => {
    await addPasskey(page);
    await signOut(page, authenticator);
  });
  await step('Forgot your password?: open the mail’s link and choose a new password', async () => {
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Password', exact: true }).click();
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Send link' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
    await page.goto(setupLinkIn(await mailTo(email, 'reset-password')));
    await page.getByLabel('New password').fill('a brand new long passphrase');
    await page.getByRole('checkbox', { name: /terms of service/ }).check();
    await page.getByRole('button', { name: 'Save and sign in' }).click();
  });
  await step('Signed in, the passkey review lists the passkey (no MUT-619 offer: the account holds one)', async () => {
    const review = page.getByRole('dialog', { name: 'Passkeys' });
    await expect(review.getByText('Your new password is set. These passkeys still sign in to your account. Remove any you don’t recognise.')).toBeVisible();
    await expect(review.getByRole('listitem')).toHaveCount(1);
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\?passkeys=true&review=recovery$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Create a passkey' })).toHaveCount(0);
  });
});

test('The email field offers the passkey (autofill)', { tag: '@portal-selfservice.passkeys.autofill' }, async ({ page, step }) => {
  const { authenticator } = await signedIn(page);
  await step('Add a passkey and sign out', async () => {
    await addPasskey(page);
    await signOut(page, authenticator);
  });
  await step('Open sign-in: the email field asks for passkeys too', async () => {
    await page.goto('/sign-in');
    await expect(page.getByLabel('Email')).toHaveAttribute('autocomplete', 'username webauthn');
  });
  await step('Pick the passkey the field offers (the virtual device answers the field at once), without pressing anything', async () => {
    await authenticator.setPresence(true);
    await page.reload();
    await reachHome(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  });
});

test('Passkeys in Arabic on a phone: مفاتيح المرور, right to left, the row actions under the name', { tag: '@portal-selfservice.passkeys.arabic-phone' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await chooseLanguage(page, 'ar');
  const email = address('passkey-ar');
  await operatorAccount(email, 'ar', PASSWORD);
  const authenticator = await addVirtualAuthenticator(page);
  await signInThroughForm(page, email, PASSWORD, 'ar');
  await reachHome(page);
  await step('Open أنت › الحساب › مفاتيح المرور and add one', async () => {
    await openYou(page, 'account');
    await youRow(page, 'مفاتيح المرور').click();
    const dialog = page.getByRole('dialog', { name: 'مفاتيح المرور' });
    await expect(dialog.getByText('لا توجد مفاتيح مرور بعد')).toBeVisible();
    await dialog.getByRole('button', { name: 'إضافة مفتاح مرور' }).click();
    await expect(page.getByText('أُضيف مفتاح المرور')).toBeVisible();
  });
  await step('The drawer reads right to left and fits the phone', async () => {
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const row = page.getByRole('dialog', { name: 'مفاتيح المرور' }).getByRole('listitem').first();
    await expect(row).toBeVisible();
    const box = await row.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
  });
  await step('Sign out and type your email: the sign-in page offers مفتاح المرور', async () => {
    await authenticator.setPresence(false);
    await page.goto('/');
    // On a phone a Settings group is its own page; openYouEnd goes from the list to Sign out or close account
    await openYouEnd(page);
    await youRow(page, 'تسجيل الخروج').click();
    await expect(page).toHaveURL(LANDING_HOME.ar);
    await page.goto('/sign-in');
    await page.getByLabel('البريد الإلكتروني', { exact: true }).fill(email);
    await expect(page.getByRole('button', { name: 'مفتاح المرور', exact: true })).toBeVisible();
  });
});

// ---- MUT-370: Home suggests a passkey after a sign-in ---------------------------------------------------------------

const SUGGESTION = 'Sign in more securely with a passkey.';
const suggestion = (page: Page, title = SUGGESTION) => page.getByRole('region', { name: title });

test('After signup, a Not now on the setup step means Home does not ask again right away', { tag: '@portal-selfservice.passkeys.suggest-first-sign-in' }, async ({ page, step }) => {
  await stubTurnstile(page, 'pass');
  const email = address('suggest-signup');
  await step('Sign up: ask for a link, open the mail, choose a password and create the account', async () => {
    await page.goto('/signup');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await submitSignup(page, 'en');
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
    await page.goto(setupLinkIn(await mailTo(email, 'finish-signup')));
    // MUT-788: the signup link opens on "What will you track?"; the private path is the shorter road to Home
    await chooseSignupPath(page, 'en', 'private');
    await page.getByLabel('New password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
  });
  await step('MUT-619: the setup page offers a passkey first; press Not now, then No thanks on the marketing ask', async () => {
    await skipSetupPasskey(page);
    await declineMarketingAsk(page);
  });
  await step('MUT-788: the receipt tour opens capture; Home is one press away', async () => {
    await passReceiptTour(page, 'en');
    // The marketing ask and the AI-reading ask spent the moment budget (MUT-1224): Home is opened on a later day.
    ageMomentLedger(email);
    await page.goto('/');
  });
  await step('Home opens on the free-trial step (MUT-1721); answer it with Continue: no passkey card, the offer was just answered', async () => {
    // Continue answers the step for good; closing it (Escape) leaves it due, and it would take the next visit's one moment.
    await expect(page.getByRole('dialog', { name: 'Your free trial' })).toBeVisible();
    await page.getByRole('dialog', { name: 'Your free trial' }).getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(page.getByText(SUGGESTION)).toHaveCount(0);
  });
  await step('30 days later, Home suggests a passkey (the second of three offers)', async () => {
    lapsePasskeyPromptHide(email);
    // The trial step shown a moment ago spent today's in-app moment; thirty days on, the ledger has aged too.
    ageMomentLedger(email);
    // One interrupting moment per tab (a reload keeps it): the visit thirty days on is a new tab.
    await page.evaluate(() => sessionStorage.removeItem('mut-moment-tab'));
    await page.reload();
    await expect(suggestion(page)).toBeVisible();
    await expect(suggestion(page).getByText('Your password still works.')).toBeVisible();
  });
});

test('Not now hides the suggestion for 30 days; after the third Not now it never comes back', { tag: '@portal-selfservice.passkeys.suggest-not-now' }, async ({ page, step }) => {
  const { email } = await signedInForSuggestion(page);
  await step('Press Not now: the card goes at once, and stays gone after a reload', async () => {
    await suggestion(page).getByRole('button', { name: 'Not now' }).click();
    await expect(suggestion(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(suggestion(page)).toHaveCount(0);
  });
  for (const offer of ['second', 'third']) {
    await step(`30 days later it is back (the ${offer} offer); press Not now again`, async () => {
      lapsePasskeyPromptHide(email);
      await newVisit(page, email);
      await expect(suggestion(page)).toBeVisible();
      await suggestion(page).getByRole('button', { name: 'Not now' }).click();
      await expect(suggestion(page)).toHaveCount(0);
    });
  }
  await step('30 days after the third Not now: no card, ever', async () => {
    lapsePasskeyPromptHide(email);
    await newVisit(page, email);
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(suggestion(page)).toHaveCount(0);
  });
});

test('Add a passkey from the suggestion, then sign in with it', { tag: '@portal-selfservice.passkeys.suggest-add' }, async ({ page, step }) => {
  const { email, authenticator } = await signedInForSuggestion(page);
  await step('Press Add a passkey on the card; the device confirms with no password asked', async () => {
    await suggestion(page).getByRole('button', { name: 'Add a passkey' }).click();
    await expect(page.getByText('Passkey added')).toBeVisible();
    await expect(suggestion(page)).toHaveCount(0);
    await expect(page.getByLabel('Password')).toHaveCount(0);
    expect(await authenticator.count()).toBe(1);
  });
  await step('Sign out', async () => {
    await signOut(page, authenticator);
  });
  await step('Sign in with a passkey: Home, and no card', async () => {
    await signInWithPasskey(page, authenticator, email);
    await reachHome(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(suggestion(page)).toHaveCount(0);
  });
});

test('Someone who already has a passkey is never shown the suggestion', { tag: '@portal-selfservice.passkeys.suggest-has-passkey' }, async ({ page, step }) => {
  await signedInForSuggestion(page);
  await step('Home suggests a passkey', async () => {
    await expect(suggestion(page)).toBeVisible();
  });
  await step('Add one from You › Account › Passkeys and close the drawer', async () => {
    const dialog = await addPasskey(page);
    await dialog.getByRole('button', { name: 'Close' }).click();
  });
  await step('Home: no card, then or after a reload', async () => {
    await page.goto('/');
    await reachHome(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(suggestion(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(suggestion(page)).toHaveCount(0);
  });
});

test('The passkey suggestion in Arabic on a 375 px phone', { tag: '@portal-selfservice.passkeys.suggest-arabic-phone' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await chooseLanguage(page, 'ar');
  await signedInForSuggestion(page, 'ar');
  await step('Home suggests a passkey in Arabic, right to left', async () => {
    const card = suggestion(page, 'سجّل الدخول بأمان أكبر بمفتاح مرور.');
    await expect(card).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(card.getByText('وتبقى كلمة المرور صالحة.')).toBeVisible();
    await expect(card.getByRole('button', { name: 'إضافة مفتاح مرور' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'ليس الآن' })).toBeVisible();
  });
  await step('The card fits the phone, nothing scrolls sideways', async () => {
    await expectNoHorizontalOverflow(page, 'the passkey suggestion at 375 px');
    const box = await suggestion(page, 'سجّل الدخول بأمان أكبر بمفتاح مرور.').boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
  });
});
