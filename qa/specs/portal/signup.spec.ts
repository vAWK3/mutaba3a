import { test, expect } from '../../support/qa';
import { OFFICE_A, QA_TERMS_VERSION, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { stubTurnstile } from '../../support/turnstile';

/** MUT-2319 (epic MUT-2316, ADR-724): sign-up with the terms box and the marketing box, behind the `emailFirstSignIn` door. */

const SIGNUP = /^\/v1\/signups$/;
const TERMS_MISSING = 'Tick to agree to the Terms of service and Privacy policy.';

test('Sign-up asks for the terms and, separately, for marketing email; Next waits for the terms', { tag: '@portal.signup.consent' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], signedIn: false, doors: { signup: true, recovery: true, signInCode: true, emailFirstSignIn: true } });

  await step('Open /signup: email, the terms box and the optional marketing box, both unticked', async () => {
    await stubTurnstile(page, 'pass');
    await api.open(page, '/signup', 'en', { chooseLanguage: true, mode: 'remote' });
    await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /I agree to the Terms of service and Privacy policy/ })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: /I agree to receive marketing emails/ })).not.toBeChecked();
    await expect(page.getByRole('link', { name: 'Terms of service' })).toHaveAttribute('target', '_blank');
    await expect(page.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('target', '_blank');
  });

  await step('Type an email and tap the dimmed Next: the terms box takes the focus and says what is missing', async () => {
    await page.getByLabel('Email', { exact: true }).fill('rana@studio.example');
    await expect(page.getByRole('button', { name: 'Next' })).toHaveAttribute('aria-disabled', 'true');
    // aria-disabled, not disabled: a tap on the dimmed button must reach the form (Playwright would wait for it to enable)
    await page.getByRole('button', { name: 'Next' }).click({ force: true });
    await expect(page.getByRole('checkbox', { name: /Terms of service/ })).toBeFocused();
    await expect(page.getByText(TERMS_MISSING)).toBeVisible();
  });

  await step('Tick the terms and leave marketing unticked, then Next: the check-your-email notice', async () => {
    await page.getByRole('checkbox', { name: /Terms of service/ }).check();
    await expect(page.getByText(TERMS_MISSING)).toHaveCount(0);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  });

  await step('The request carried the terms version and marketing off', async () => {
    const real = api.calls('POST', SIGNUP).filter((c) => (c.body as { email?: string } | null)?.email === 'rana@studio.example');
    expect(real).toHaveLength(1);
    expect(real[0]?.body).toMatchObject({ consent: { termsVersion: QA_TERMS_VERSION, marketingEmail: false } });
  });
});

/** MUT-2378: the one more marketing-email ask after a self-service sign-up whose box was left off. */
const TOKEN = 'qa-marketing-ask-token-0123456789abcdefghijkl';
const signupWorld = (due: boolean) =>
  new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], signedIn: false, marketingEmailAsk: due, setupLink: { state: 'valid', email: 'nour@example.com', locale: 'en', purpose: 'SIGNUP', termsAccepted: true } });
const ASK = /^\/v1\/me\/marketing-email-ask$/;

test('The marketing ask shows once after a sign-up with the box off, and either button goes on', { tag: '@portal.signup.marketing-ask' }, async ({ page, step }) => {
  const createAccount = async (api: FakeApi) => {
    await page.goto('about:blank');
    await api.open(page, `/setup#${TOKEN}`, 'en', { chooseLanguage: false });
    await page.getByRole('button', { name: 'For my own expenses' }).click();
    await page.getByLabel('New password').fill('a long passphrase for QA');
    await page.getByRole('button', { name: 'Create account' }).click();
  };
  const ask = page.getByRole('heading', { level: 1, name: 'Don’t miss our news and offers' });
  const next = page.getByRole('heading', { level: 1, name: 'Photograph a receipt' });
  const steps = (api: FakeApi) => api.calls('POST', ASK).map((c) => (c.body as { step: string }).step);

  await step('Box left off: the ask shows after the password, and No thanks goes on', async () => {
    const api = signupWorld(true);
    await createAccount(api);
    await expect(ask).toBeFocused();
    await expect(page.getByText('Offers on plans')).toBeVisible();
    await expect(page.getByText('Marketing emails to nour@example.com')).toBeVisible();
    await page.getByRole('button', { name: 'No thanks' }).click();
    await expect(next).toBeVisible();
    await expect.poll(() => steps(api)).toEqual(['shown', 'decline']);
  });

  await step('Again, with Yes, email me', async () => {
    const api = signupWorld(true);
    await createAccount(api);
    await page.getByRole('button', { name: 'Yes, email me' }).click();
    await expect(next).toBeVisible();
    await expect.poll(() => steps(api)).toEqual(['shown', 'accept']);
  });

  await step('Box ticked at sign-up: no ask', async () => {
    const api = signupWorld(false);
    await createAccount(api);
    await expect(next).toBeVisible();
    await expect(ask).toHaveCount(0);
  });
});
