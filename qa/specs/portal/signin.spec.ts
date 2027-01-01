import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { expectOnlyKnownAxeViolations } from '../../support/axe';
import { CANVAS_HEX, SCHEMES, bootMarkBox, computedFont, hexToRgb, loadedFaces, watchFontRequests } from '../../support/brand';
import { OFFICE_A, meBody, office, openSignedInPortal } from '../../support/portal';
import { FakeApi, apiError } from '../../support/portalApi';
import { stubTurnstile } from '../../support/turnstile';
import { LANDING_HOME } from '../../support/landing';
import { openYouEnd, signOutButton } from '../../support/you';

/**
 * The hosted portal's sign-in page in Brand v2 (MUT-102). Every /v1 call is
 * stubbed to 401, which is the signed-out portal, so no API has to run. The
 * portal remembers only an explicit language choice (PORTAL_LANGUAGE_KEY).
 */

/** PORTAL_LANGUAGE_KEY in src/hosted/i18n/HostedLanguageProvider.tsx */
const PORTAL_LANGUAGE_KEY = 'mutaba3a-portal-language';

/** The portal's own sign-in title, read from its translation files so a copy change needs no spec change. */
const portalI18n = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/hosted/i18n');
type AuthCopy = { hosted: { auth: { title: string; checking: string; connectingSlow: string; request: { lead: string; link: string } } } };
const auth = (language: 'en' | 'ar') => (JSON.parse(fs.readFileSync(path.join(portalI18n, `${language}.json`), 'utf8')) as AuthCopy).hosted.auth;
const AUTH = { en: auth('en'), ar: auth('ar') } as const;
const HEADING = { en: AUTH.en.title, ar: AUTH.ar.title } as const;
const TERMS_LINK = { en: 'Terms of service', ar: 'شروط الخدمة' } as const;
const REQUEST = { en: AUTH.en.request, ar: AUTH.ar.request } as const;
const AUTH_CHECKING = { en: AUTH.en.checking, ar: AUTH.ar.checking } as const;
const AUTH_CONNECTING_SLOW = { en: AUTH.en.connectingSlow, ar: AUTH.ar.connectingSlow } as const;

async function openSignIn(page: Page, language: 'en' | 'ar') {
  await page.route('**/v1/**', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }) }),
  );
  await page.addInitScript(
    ([key, value]) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        // storage blocked: the default language applies
      }
    },
    [PORTAL_LANGUAGE_KEY, language] as const,
  );
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { level: 1, name: HEADING[language] })).toBeVisible();
}

for (const language of ['en', 'ar'] as const) {
  test(
    `${language === 'en' ? 'English' : 'Arabic'}: sign-in is Thmanyah Sans with a Serif Display 700 heading, and loads no font from another origin`,
    { tag: '@portal.signin.type' },
    async ({ page, step }) => {
      const requests = watchFontRequests(page);
      await step('Open sign-in signed out', async () => {
        await openSignIn(page, language);
        await expect(page.locator('html')).toHaveAttribute('lang', language);
      });

      await step('Body text is Thmanyah Sans; the heading is Serif Display 700', async () => {
        expect((await computedFont(page.locator('body'))).family).toBe('Thmanyah Sans');
        expect(await computedFont(page.getByRole('heading', { level: 1 }))).toMatchObject({ family: 'Thmanyah Serif Display', weight: '700' });
        expect(await loadedFaces(page)).toEqual(expect.arrayContaining(['Thmanyah Sans 400', 'Thmanyah Serif Display 700']));
      });

      await step('No font or stylesheet came from another origin', async () => {
        const { offOrigin, fonts } = requests();
        expect(offOrigin).toEqual([]);
        expect(fonts.some((url) => /thmanyahsans-Regular/.test(url))).toBe(true);
      });
    },
  );
}

for (const scheme of SCHEMES) {
  test(`${scheme} mode: sign-in passes axe, colour contrast included`, { tag: '@portal.signin.contrast' }, async ({ page, step }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await step('Open sign-in signed out', async () => {
      await openSignIn(page, 'en');
    });
    await step('Check accessibility', async () => {
      await expectOnlyKnownAxeViolations(page, 'portalSignIn');
    });
  });
}

test('Sign-in leads with the Brand v2 mark and name lockup, and the tab icons load (MUT-104)', { tag: '@portal.signin.brand-chrome' }, async ({ page, request, step }) => {
  for (const scheme of SCHEMES) {
    await step(`${scheme} OS: the lockup shows the ${scheme === 'dark' ? 'dark ' : ''}mark beside the product name`, async () => {
      await page.emulateMedia({ colorScheme: scheme });
      await openSignIn(page, 'en');
      const lockup = page.locator('.hp-wordmark').first();
      await expect(lockup).toBeVisible();
      await expect(lockup.getByRole('img', { name: 'MTB3A' }), 'the logotype, named MTB3A').toBeVisible();
      const mark = lockup.locator('img.wordmark-mark');
      await expect(mark).toBeVisible();
      await expect(mark).toHaveAttribute('src', scheme === 'dark' ? /\/mark-dark[^/]*\.svg$/ : /\/mark(?!-dark)[^/]*\.svg$/);
    });
  }

  // The QA portal is Vite's dev server, so the head keeps hosted.html's own hrefs; the production build hashes them into /assets/.
  await step('The head links the SVG icon, the PNG fallbacks and the apple-touch icon, and each answers 200 with an image', async () => {
    const hrefs = await page.locator('head link[rel="icon"], head link[rel="apple-touch-icon"]').evaluateAll((links) => links.map((l) => (l as HTMLLinkElement).href));
    expect(hrefs.length).toBeGreaterThanOrEqual(4);
    for (const href of hrefs) {
      const response = await request.get(href);
      expect(response.status(), href).toBe(200);
      expect(response.headers()['content-type'], href).toMatch(/^image\//);
    }
  });
});

for (const language of ['en', 'ar'] as const) {
  test(
    `${language === 'en' ? 'English' : 'Arabic'}: sign-in offers one outward "Request one" link to /hosted (MUT-188)`,
    { tag: '@portal.signin.request-link' },
    async ({ page, step }) => {
      await step('Open sign-in signed out', async () => {
        await openSignIn(page, language);
      });

      await step('One outward link to /hosted, same tab, under the help line; the only other is the terms (MUT-324)', async () => {
        const link = page.getByRole('link', { name: REQUEST[language].link });
        await expect(link).toBeVisible();
        await expect(link).toHaveAttribute('href', /^https:\/\/[^/]+\/hosted$/);
        await expect(link).not.toHaveAttribute('target', /./);
        await expect(page.getByText(REQUEST[language].lead)).toBeVisible();
        // No self-service door: besides /hosted, the page links only the terms of service
        await expect(page.getByRole('link')).toHaveCount(2);
        await expect(page.getByRole('link', { name: TERMS_LINK[language] })).toHaveAttribute('href', new RegExp(`^https://[^/]+/terms\\?lang=${language}$`));
      });

      await step('Still accessible', async () => {
        await expectOnlyKnownAxeViolations(page, 'portalSignIn');
      });
    },
  );
}

test.describe('in an English browser where nobody chose a language', () => {
  test.use({ locale: 'en-US' });

  test('the portal\'s sign-in opens in Arabic, and a language chosen there sticks (MUT-209)', { tag: '@portal.signin.arabic-default' }, async ({ page, step }) => {
    // Signed out, as every portal spec stubs it: no API runs behind the preview
    await page.route('**/v1/**', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }) }),
    );
    const html = page.locator('html');
    const stored = () => page.evaluate((key) => localStorage.getItem(key), PORTAL_LANGUAGE_KEY);

    await step('With nothing chosen, sign-in opens in Arabic, right to left, and stores nothing', async () => {
      await page.goto('/sign-in');
      await expect(page.getByRole('heading', { level: 1, name: HEADING.ar })).toBeVisible();
      await expect(html).toHaveAttribute('lang', 'ar');
      await expect(html).toHaveAttribute('dir', 'rtl');
      expect(await stored()).toBeNull();
    });

    await step('Choosing English switches to English, and it stays English after a reload', async () => {
      await page.getByRole('radio', { name: 'English', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: HEADING.en })).toBeVisible();
      expect(await stored()).toBe('en');
      await page.reload();
      await expect(html).toHaveAttribute('lang', 'en');
      await expect(page.getByRole('heading', { level: 1, name: HEADING.en })).toBeVisible();
    });
  });
});


/**
 * The boot screen while /v1/me is slow (MUT-206, reshaped by MUT-207 D4): the
 * mark first (the static splash, then React's, in the same spot), blooming in
 * place once the check has taken 0.4 s from page start, saying what it is
 * doing, "Still connecting…" from 3 s (DR5), then sign-in. No wordmark text.
 * The loader's inline SVG and bundled CSS trip no Content Security Policy rule.
 */
/**
 * The session check's delay in the two slow-session specs: "Still connecting…" shows from 3 s (DR5) until the answer, so
 * the delay sets how long the caption can be seen. At 4 s that is under a second, narrower than Playwright's polling.
 */
const SLOW_SESSION_MS = 6_000;

async function openWithSlowSession(page: Page, ms: number) {
  const cspErrors: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text())) cspErrors.push(message.text());
  });
  await page.route('**/v1/**', async (route) => {
    if (new URL(route.request().url()).pathname.endsWith('/v1/me')) await new Promise((resolve) => setTimeout(resolve, ms));
    await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }) });
  });
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PORTAL_LANGUAGE_KEY, 'en'] as const);
  return () => cspErrors;
}

test(
  'a slow session check shows the mark, which blooms in place saying "Checking your session", then "Still connecting…", then sign-in',
  { tag: '@portal.signin.boot-slow-session' },
  async ({ page, step }) => {
    const cspErrors = await openWithSlowSession(page, SLOW_SESSION_MS);

    await step('Open the portal while the session check is slow', async () => {
      await page.goto('/');
      await expect(page.locator('.boot-splash').first()).toBeVisible();
      await expect(page.getByRole('img', { name: 'MTB3A' })).toHaveCount(0);
    });

    await step('The mark blooms in place and says it is checking the session', async () => {
      const status = page.getByRole('status');
      await expect(status).toHaveText(AUTH_CHECKING.en);
      await expect(status.locator('svg path')).toHaveCount(4);
      await expect(status).not.toHaveClass(/brand-loader--enter/);
    });

    await step('After 3 s it says it is still connecting', async () => {
      await expect(page.getByRole('status')).toHaveText(AUTH_CONNECTING_SLOW.en, { timeout: 5_000 });
    });

    await step('Then sign-in', async () => {
      await expect(page.getByRole('heading', { level: 1, name: HEADING.en })).toBeVisible({ timeout: 10_000 });
    });

    await step('No Content Security Policy violation', async () => {
      expect(cspErrors()).toEqual([]);
    });
  },
);

test(
  'reduced motion: the slow session check holds the still mark and writes what it is doing',
  { tag: '@portal.signin.boot-slow-session' },
  async ({ page, step }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openWithSlowSession(page, SLOW_SESSION_MS);

    await step('Open the portal while the session check is slow', async () => {
      await page.goto('/');
    });

    await step('The words show under the still mark, then the slow ones', async () => {
      const caption = page.locator('.boot-splash .brand-loader__caption');
      await expect(caption).toHaveText(AUTH_CHECKING.en);
      await expect(page.locator('.boot-splash animate, .boot-splash animateTransform')).toHaveCount(0);
      await expect(caption).toHaveText(AUTH_CONNECTING_SLOW.en, { timeout: 5_000 });
    });
  },
);

for (const scheme of SCHEMES) {
  test(`${scheme} mode: the boot screen passes axe`, { tag: '@portal.signin.boot-splash' }, async ({ page, step }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await openWithSlowSession(page, 10_000);
    await step('Open the portal while the session check is slow', async () => {
      await page.goto('/');
      await expect(page.getByRole('status')).toHaveText(AUTH_CHECKING.en);
    });
    await step('Check accessibility', async () => {
      await expectOnlyKnownAxeViolations(page, 'portalBoot');
    });
  });
}

/** MUT-207: before any JavaScript, the portal is the 80 px mark centred on the canvas, in the OS's scheme. */
test.describe('before JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const scheme of SCHEMES) {
    test(`${scheme} OS: the portal opens on the mark, centred on the canvas`, { tag: '@portal.signin.boot-splash' }, async ({ page, step }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await step('Open the portal with scripts off', async () => {
        await page.goto('/');
        const mark = page.locator('#root > .boot-splash img.boot-splash-mark');
        await expect(mark).toBeVisible();
        expect(await page.locator('.boot-splash').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(hexToRgb(CANVAS_HEX[scheme]));
        expect(await mark.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        const viewport = page.viewportSize()!;
        const { cx, cy, size } = await bootMarkBox(page);
        expect(Math.abs(cx - viewport.width / 2)).toBeLessThanOrEqual(1);
        expect(Math.abs(cy - viewport.height / 2)).toBeLessThanOrEqual(1);
        expect(size).toBe(80);
      });
    });
  }
});

test(
  'the hand-off: once React mounts, the mark (or the loader that replaced it) is the static mark, same place and size',
  { tag: '@portal.signin.boot-splash' },
  async ({ browser, page, step }) => {
    let still = { cx: 0, cy: 0, size: 0 };
    await step('Measure the static mark with scripts off', async () => {
      const context = await browser.newContext({ javaScriptEnabled: false, viewport: page.viewportSize() ?? undefined });
      const off = await context.newPage();
      await off.goto(new URL('/', test.info().project.use.baseURL).href);
      await expect(off.locator('.boot-splash img')).toBeVisible();
      still = await bootMarkBox(off);
      await context.close();
    });

    const cspErrors = await openWithSlowSession(page, 3_000);
    await step('Open the portal with /v1/me held 3 s', async () => {
      await page.goto('/');
      // React's boot screen has no aria-hidden; the static splash has
      await expect(page.locator('#root > .boot-splash:not([aria-hidden])')).toBeVisible();
    });

    await step('The mark has not moved or changed size', async () => {
      const mounted = await bootMarkBox(page);
      expect(Math.abs(mounted.cx - still.cx)).toBeLessThanOrEqual(1);
      expect(Math.abs(mounted.cy - still.cy)).toBeLessThanOrEqual(1);
      expect(Math.abs(mounted.size - still.size)).toBeLessThanOrEqual(1);
    });

    await step('After 0.4 s the bloom loader says it is checking the session', async () => {
      await expect(page.getByRole('status')).toHaveText(AUTH_CHECKING.en);
    });

    await step('No Content Security Policy violation', async () => {
      expect(cspErrors()).toEqual([]);
    });
  },
);

/** MUT-618: the copy the code step shows, from the portal's own translation files. */
type CodeCopy = { hosted: { auth: { email: string; forgot: string }; signInCode: { link: string; title: string; code: string; submit: string; resend: string; wrong: Record<string, string> } } };
const codeCopy = (language: 'en' | 'ar') => JSON.parse(fs.readFileSync(path.join(portalI18n, `${language}.json`), 'utf8')) as CodeCopy;

for (const language of ['en', 'ar'] as const) {
  test(`${language === 'en' ? 'English' : 'Arabic'}: Email me a sign-in code opens the code step and signs in with the mailed code`, { tag: '@portal.signin.email-code' }, async ({ page, step }) => {
    const copy = codeCopy(language).hosted;
    let signedIn = false;
    const codes: unknown[] = [];
    await stubTurnstile(page, 'pass');
    const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
    await openSignedInPortal(page, {
      profiles: [office(OFFICE_A, 'Haddad Studio')],
      language,
      path: '/sign-in',
      handle: async (route, request, url) => {
        const call = `${request.method()} ${url.pathname}`;
        if (call === 'GET /v1/me' && !signedIn) return (await route.fulfill(json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }, 401)), true);
        if (call === 'GET /v1/self-service') return (await route.fulfill(json({ signup: false, recovery: true, malafatSignIn: false, signInCode: true })), true);
        if (call === 'POST /v1/sign-in-codes') return (await route.fulfill(json({ status: 'sent' }, 202)), true);
        if (call === 'POST /v1/sessions/code') {
          codes.push(request.postDataJSON());
          if (codes.length === 1) return (await route.fulfill(json({ error: { code: 'SIGN_IN_CODE_WRONG', message: 'wrong', details: { triesLeft: 4 } } }, 401)), true);
          signedIn = true;
          return (await route.fulfill(json(meBody([office(OFFICE_A, 'Haddad Studio')], language), 201)), true);
        }
        return false;
      },
    });

    await step('Type your email and press Email me a sign-in code, beside Forgot your password?', async () => {
      await page.getByLabel(copy.auth.email).fill('nour@office.ps');
      const link = page.getByRole('button', { name: copy.signInCode.link });
      await expect(page.getByRole('link', { name: copy.auth.forgot }).locator('..')).toContainText(copy.signInCode.link);
      await link.click();
    });
    await step('The code step: a one-time-code field read left to right, and Resend waits its minute', async () => {
      await expect(page.getByRole('heading', { level: 1, name: copy.signInCode.title })).toBeVisible();
      await expect(page.getByText('nour@office.ps')).toBeVisible();
      const field = page.getByLabel(copy.signInCode.code);
      await expect(field).toHaveAttribute('autocomplete', 'one-time-code');
      await expect(field).toHaveAttribute('dir', 'ltr');
      await expect(page.getByRole('button', { name: copy.signInCode.resend, exact: true })).toHaveCount(0);
    });
    await step('A wrong code says how many tries are left', async () => {
      await page.getByLabel(copy.signInCode.code).fill('000000');
      await page.getByRole('button', { name: copy.signInCode.submit, exact: true }).click();
      await expect(page.getByRole('alert')).toContainText(language === 'en' ? '4 tries left' : 'بقيت 4 محاولات');
    });
    await step('The right code lands on Home', async () => {
      await page.getByLabel(copy.signInCode.code).fill('482913');
      await page.getByRole('button', { name: copy.signInCode.submit, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
      expect(codes.at(-1)).toEqual({ email: 'nour@office.ps', code: '482913' });
    });
  });
}

/** MUT-2319 (epic MUT-2316, option C): the email-first sign-in, behind the `emailFirstSignIn` door. */
const EMAIL_FIRST_DOORS = { signup: true, recovery: true, malafatSignIn: true, signInCode: true, emailFirstSignIn: true };

async function openEmailFirst(page: Page, api: FakeApi) {
  await stubTurnstile(page, 'pass');
  await api.open(page, '/sign-in', 'en', { chooseLanguage: true });
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
}

test('Email-first sign-in: type the email, the three ways appear, Email code signs in on the sixth digit', { tag: '@portal.signin.email-first' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], signedIn: false, doors: EMAIL_FIRST_DOORS });

  await step('Open /sign-in: one email field and no way in yet, and no Malafat button', async () => {
    await openEmailFirst(page, api);
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Email code' })).toHaveCount(0);
    await expect(page.getByLabel('Password')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Malafat/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Malafat/ })).toHaveCount(0);
  });

  await step('Type a valid email: Email code, Passkey and Password show as three buttons', async () => {
    await page.getByLabel('Email').fill('nour@office.ps');
    await expect(page.getByRole('button', { name: 'Email code' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Passkey' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Password' })).toBeVisible();
  });

  await step('Press Email code: the code step opens, with Another way and no button', async () => {
    await page.getByRole('button', { name: 'Email code' }).click();
    await expect(page.getByLabel('Sign-in code')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Another way' })).toBeVisible();
  });

  await step('Enter the six digits: signed in, on Home', async () => {
    await page.getByLabel('Sign-in code').fill('482913');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
    expect(api.last('POST', /^\/v1\/sessions\/code$/)?.body).toMatchObject({ email: 'nour@office.ps', code: '482913' });
  });
});

test('Email-first sign-in: Password opens its field in the card; a wrong password gets the generic message, the right one signs in', { tag: '@portal.signin.email-first-password' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], signedIn: false, doors: EMAIL_FIRST_DOORS });

  await step('Type an email and press Password: the field opens with Forgot your password? and Another way', async () => {
    await openEmailFirst(page, api);
    await page.getByLabel('Email').fill('nour@office.ps');
    await page.getByRole('button', { name: 'Password' }).click();
    await expect(page.getByLabel('Password')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Forgot your password?' })).toHaveAttribute('href', '/recover');
    await expect(page.getByRole('button', { name: 'Another way' })).toBeVisible();
  });

  await step('Forgot your password? has the email filled in, and Back to sign in keeps an edit', async () => {
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(page).toHaveURL(/\/recover$/);
    await expect(page.getByLabel('Email')).toHaveValue('nour@office.ps');
    await page.getByLabel('Email').fill('dana@office.ps');
    await page.getByRole('link', { name: 'Back to sign in' }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByLabel('Email')).toHaveValue('dana@office.ps');
    await page.getByLabel('Email').fill('nour@office.ps');
    await page.getByRole('button', { name: 'Password' }).click();
  });

  await step('A wrong password answers the same message every refusal gives', async () => {
    api.once('POST', /^\/v1\/sessions$/, apiError(401, 'INVALID_CREDENTIALS'));
    await page.getByLabel('Password').fill('not the password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText("That email and password don't match.");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  await step('The right password signs in and lands on Home', async () => {
    await page.getByLabel('Password').fill('a long enough passphrase');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
    expect(api.last('POST', /^\/v1\/sessions$/)?.body).toEqual({ email: 'nour@office.ps', password: 'a long enough passphrase' });
  });
});

/** MUT-2544, MUT-2548: written for QA to record; not run yet. The website is a stand-in page (qa/support/landing.ts). */
test('Sign out opens the website; a mail link then asks to sign in and opens what it named', { tag: '@portal.signin.sign-out' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], signedIn: true });

  await step('Open the portal signed in and sign out from Settings', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await openYouEnd(page);
    await signOutButton(page).click();
  });

  await step('The website opens, in English', async () => {
    await expect(page).toHaveURL(LANDING_HOME.en);
    await expect(page.getByRole('heading', { name: 'The website' })).toBeVisible();
    expect(api.calls('DELETE', /^\/v1\/sessions\/current$/)).toHaveLength(1);
  });

  await step('Back shows no page of the account', async () => {
    await page.goBack();
    await expect(page.getByText('Nour Studio')).toHaveCount(0);
  });

  await step("Open a mail's link to Billing: it asks to sign in", async () => {
    await page.goto('/?billing=true');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('next')).toBe('/?billing=true');
  });

  await step('Sign in: Billing is open over the profile', async () => {
    await page.getByLabel('Email').fill('nour@office.ps');
    await page.getByLabel('Password', { exact: true }).fill('qa-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}\\?billing=true`));
    await expect(page.getByRole('dialog', { name: 'Billing' })).toBeVisible();
  });
});
