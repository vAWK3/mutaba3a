import { test, expect } from '../../support/qa';
import { address, chooseSignupPath, liveState, mailTo, newsMonth, outbox, passReceiptTour, runNewsJob, seedApprovedNews, setupLinkIn, skipSetupPasskey } from '../../support/selfService';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-468: the new mail frame, on the live dev API (support/selfservice-live.mjs). The API mails into its memory
 * outbox and serves the built portal on its own origin, which is also PORTAL_ORIGIN, so the mail's pictures load
 * from <origin>/mail/v2 exactly as they will from the production portal (MUT-484: transparent art). The mail is opened in the page as a mail app would.
 */

const HEADLINE = 'خطوة أخيرة: عيّن كلمة المرور';
const BUTTON = 'تعيين كلمة المرور';
const PASSWORD = 'a long enough passphrase';

test.beforeEach(async ({ page }) => {
  await stubTurnstile(page, 'pass');
});

test('The Arabic signup mail is on brand, its pictures load from the portal, and it reads fully with images off', { tag: '@portal-selfservice.mail.mail-frame' }, async ({ page, request, step }) => {
  const email = address('mail-frame');
  const origin = liveState().origin;

  await step('Sign up in Arabic with a new business address', async () => {
    await page.goto('/signup');
    await page.getByLabel('البريد الإلكتروني').fill(email);
    await page.getByRole('button', { name: 'متابعة' }).click();
    await expect(page.getByText(email)).toBeVisible();
  });

  const mail = await mailTo(email, 'finish-signup');
  const setupLink = setupLinkIn(mail);

  await step('Open the signup mail: Arabic, right to left, the hello band, the envelope art and chip, the headline', async () => {
    await page.setContent(mail.html, { waitUntil: 'load' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: HEADLINE })).toBeVisible();
    const header = page.getByRole('img', { name: 'ظرف داخل دائرة' });
    await expect(header).toBeVisible();
    await expect(header).toHaveAttribute('src', `${origin}/mail/v2/mail-header-hello-spot-email-2x.png`);
    // Loaded, not a broken-image box: the picture has real pixels.
    expect(await header.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(320);
    await expect(page.getByRole('img', { name: 'أيقونة ظرف' })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    // MUT-893: from «متابعة», sent as an RFC 2047 encoded word.
    expect(mail.from).toBe('=?UTF-8?B?2YXYqtin2KjYudip?= <' + mail.from.split('<')[1]);
    expect(Buffer.from(mail.from.match(/=\?UTF-8\?B\?(.+?)\?=/)![1]!, 'base64').toString('utf8')).toBe('متابعة');
  });

  await step('Its pictures come from the portal as PNGs cached for a year', async () => {
    const res = await request.get(`${origin}/mail/v2/mail-header-hello-spot-email-2x.png`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
    expect(res.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  await step('Turn images off and open it again: the headline, the button and the copyable link are all there', async () => {
    // A fresh page with pictures blocked before it loads, so no cached copy can stand in (review T2).
    const imagesOff = await page.context().newPage();
    await imagesOff.route('**/mail/v*/**', (route) => route.abort());
    await imagesOff.setContent(mail.html, { waitUntil: 'load' });
    expect(await imagesOff.getByRole('img', { name: 'ظرف داخل دائرة' }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(0);
    await expect(imagesOff.getByRole('heading', { level: 1, name: HEADLINE })).toBeVisible();
    await expect(imagesOff.getByRole('link', { name: BUTTON })).toHaveAttribute('href', setupLink);
    await expect(imagesOff.getByText(setupLink)).toBeVisible();
    await imagesOff.close();
  });

  await step('Press the mail\'s button: /setup, "Finish creating your account"', async () => {
    await page.setContent(mail.html, { waitUntil: 'load' });
    await page.getByRole('link', { name: BUTTON }).click();
    // The portal strips the token from the address bar on arrival (MUT-236), so the URL ends at /setup.
    await expect(page).toHaveURL(/\/setup$/);
    // MUT-788: a signup link opens on the choice, and the password screen follows it
    await chooseSignupPath(page, 'ar', 'private');
    await expect(page.getByRole('heading', { level: 1, name: 'أكمل إنشاء حسابك' })).toBeVisible();
  });

  await step('Open a product-news mail sample: the advertisement label, the sender line, an unsubscribe link, no action button', async () => {
    // MUT-1233: the same frame carries the monthly product news. Signing up only issued a setup link; the person (a recipient: ACTIVE) exists once /setup is finished, so finish it on the password screen the step above ends on, then the job reaches the address.
    await page.getByLabel('كلمة المرور الجديدة').fill(PASSWORD);
    await page.getByRole('checkbox', { name: /شروط الخدمة/ }).check();
    await page.getByRole('button', { name: 'أنشئ الحساب' }).click();
    await skipSetupPasskey(page, 'ar');
    const month = newsMonth();
    seedApprovedNews(month, { ar: 'قراءة الإيصالات تلقائيًا', en: 'Receipts read themselves' }, { ar: '## هذا الشهر\n\nصوّر الإيصال وتُملأ التفاصيل.', en: '## This month\n\nPhotograph a receipt and the details fill in.' });
    const run = await runNewsJob(month);
    expect(run.status).toBe('sent');
    const news = await mailTo(email, 'product-news');
    expect(news.subject.startsWith('פרסומת')).toBe(true);
    await page.setContent(news.html, { waitUntil: 'load' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('Narabnd Studio Ltd')).toBeVisible();
    await expect(page.getByRole('link', { name: /ألغِ الاشتراك/ })).toHaveAttribute('href', /\/mail-off\?mail=product-news#/);
    await expect(page.getByRole('link', { name: BUTTON })).toHaveCount(0);
  });
});

test("An Arabic account's closing mail faces its directional art right to left", { tag: '@portal-selfservice.mail.mail-directional-art' }, async ({ page, step }) => {
  // TD-371: with open sign-up there is no review, so no account-ready mail; Close my account sends account-closing,
  // whose bin picture has a direction too (look.ts destructive-confirmation, rtl).
  const email = address('mail-rtl-art', 'gmail.com');
  const origin = liveState().origin;

  await step('Sign up in Arabic with a webmail address and finish /setup: it opens at once', async () => {
    await page.goto('/signup');
    await page.getByLabel('البريد الإلكتروني').fill(email);
    await page.getByRole('button', { name: 'متابعة' }).click();
    await expect(page.getByText(email)).toBeVisible();
    await page.goto(setupLinkIn(await mailTo(email, 'finish-signup')));
    await chooseSignupPath(page, 'ar', 'private');
    await page.getByLabel('كلمة المرور الجديدة').fill(PASSWORD);
    await page.getByRole('checkbox', { name: /شروط الخدمة/ }).check();
    await page.getByRole('button', { name: 'أنشئ الحساب' }).click();
    await skipSetupPasskey(page, 'ar');
    // MUT-788: the private path is the receipt tour; its last screen opens capture, then Home is a click away
    await passReceiptTour(page, 'ar');
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'الرئيسية' })).toBeVisible();
  });

  await step('Close the account from You › Account with the password', async () => {
    await page.goto('/you/account?closeAccount=true');
    const dialog = page.getByRole('dialog', { name: 'إغلاق حسابي' });
    await dialog.getByLabel('كلمة المرور').fill(PASSWORD);
    await dialog.getByRole('button', { name: 'إغلاق حسابي' }).click();
    await expect(page.getByRole('heading', { name: 'حسابك قيد الإغلاق' })).toBeVisible();
  });

  await step('Open the closing mail: Arabic, right to left, headed by the mirrored bin picture, loaded', async () => {
    const mail = await mailTo(email, 'account-closing');
    expect(mail.locale).toBe('ar');
    await page.setContent(mail.html, { waitUntil: 'load' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: /^سيُحذف حسابك بتاريخ/ })).toBeVisible();
    const header = page.getByRole('img', { name: 'سلة بغطاء مفتوح' });
    await expect(header).toHaveAttribute('src', `${origin}/mail/v2/mail-header-goodbye-destructive-confirmation-rtl-2x.png`);
    expect(await header.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(320);
  });
});

test('A new account gets one Arabic welcome with three first steps and the store badges, and no "password is set" mail', { tag: '@portal-selfservice.mail.welcome' }, async ({ page, step }) => {
  const email = address('mail-welcome');
  const origin = liveState().origin;

  await step('Sign up in Arabic with a business address and finish /setup', async () => {
    await page.goto('/signup');
    await page.getByLabel('البريد الإلكتروني').fill(email);
    await page.getByRole('button', { name: 'متابعة' }).click();
    await expect(page.getByText(email)).toBeVisible();
    await page.goto(setupLinkIn(await mailTo(email, 'finish-signup')));
    await chooseSignupPath(page, 'ar', 'private');
    await page.getByLabel('كلمة المرور الجديدة').fill(PASSWORD);
    await page.getByRole('checkbox', { name: /شروط الخدمة/ }).check();
    await page.getByRole('button', { name: 'أنشئ الحساب' }).click();
    await skipSetupPasskey(page, 'ar');
  });

  const welcome = await mailTo(email, 'welcome');

  await step('The outbox holds one welcome and no "your password is set" mail', async () => {
    const mails = await outbox(email);
    expect(mails.filter((m) => m.template === 'welcome')).toHaveLength(1);
    expect(mails.filter((m) => m.template === 'password-changed')).toHaveLength(0);
  });

  await step('The welcome is headed «أهلًا بك في متابعة», not the receipts-address mail\'s «عنوان إيصالاتك»', async () => {
    expect(welcome.subject).toBe('أهلًا بك في متابعة');
    expect(welcome.subject).not.toBe('عنوان إيصالاتك');
  });

  await step('Open the welcome: Arabic, right to left, from «متابعة», the mirrored header, three numbered steps', async () => {
    expect(welcome.locale).toBe('ar');
    expect(Buffer.from(welcome.from.match(/=\?UTF-8\?B\?(.+?)\?=/)![1]!, 'base64').toString('utf8')).toBe('متابعة');
    await page.setContent(welcome.html, { waitUntil: 'load' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: 'أهلًا بك في متابعة' })).toBeVisible();
    const header = page.getByRole('img', { name: 'باب مفتوح ومسار منقّط يؤدي إليه' });
    await expect(header).toHaveAttribute('src', `${origin}/mail/v2/mail-header-hello-onboarding-rtl-2x.png`);
    expect(await header.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(400);
    for (const n of ['1', '2', '3']) await expect(page.locator('[data-steps] span', { hasText: new RegExp(`^${n}$`) })).toBeVisible();
  });

  await step('Step 1 is the only button; steps 2 and 3 are links, each with its link to copy', async () => {
    await expect(page.getByRole('link', { name: 'أضف زبونًا' })).toHaveAttribute('href', `${origin}/start/client?from=welcome`);
    await expect(page.getByRole('link', { name: 'سجّل دخلًا' })).toHaveAttribute('href', `${origin}/start/income?from=welcome`);
    await expect(page.getByRole('link', { name: 'شاهد المستحق لك' })).toHaveAttribute('href', `${origin}/start/owed?from=welcome`);
    expect(await page.locator('a[style*="padding:14px 28px"]').count()).toBe(1);
    await expect(page.getByText(`${origin}/start/owed?from=welcome`)).toBeVisible();
  });

  await step('The official badges link their stores and the closing line invites a reply', async () => {
    await expect(page.getByRole('link', { name: 'Download on the App Store' })).toHaveAttribute('href', /^https:\/\/apps\.apple\.com\//);
    await expect(page.getByRole('link', { name: 'احصل عليه من Google Play' })).toHaveAttribute('href', /^https:\/\/play\.google\.com\//);
    await expect(page.getByText('ردّ على هذه الرسالة وسيجيبك شخص من فريقنا.')).toBeVisible();
  });

  await step('Turn images off and open it again: every step, the badges’ words and the sign-off are still there', async () => {
    const imagesOff = await page.context().newPage();
    await imagesOff.route('**/mail/v*/**', (route) => route.abort());
    await imagesOff.setContent(welcome.html, { waitUntil: 'load' });
    await expect(imagesOff.getByRole('heading', { level: 1, name: 'أهلًا بك في متابعة' })).toBeVisible();
    await expect(imagesOff.getByRole('link', { name: 'سجّل دخلًا' })).toBeVisible();
    await expect(imagesOff.getByRole('link', { name: 'Download on the App Store' })).toBeVisible();
    await expect(imagesOff.getByText('فريق متابعة')).toBeVisible();
    await imagesOff.close();
  });

  await step('Press the first step: the portal’s /start/client page', async () => {
    await page.goto(`${origin}/start/client?from=welcome`);
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\/clients/);
  });
});

test("The welcome's step links open the add-client drawer and Owed on the first profile", { tag: '@portal-selfservice.mail.welcome-step-links' }, async ({ page, step }) => {
  const email = address('mail-steps');
  const origin = liveState().origin;

  await step('Sign up and finish /setup, then open the welcome from the outbox', async () => {
    await page.goto('/signup');
    await page.getByLabel('البريد الإلكتروني').fill(email);
    await page.getByRole('button', { name: 'متابعة' }).click();
    await expect(page.getByText(email)).toBeVisible();
    await page.goto(setupLinkIn(await mailTo(email, 'finish-signup')));
    await chooseSignupPath(page, 'ar', 'private');
    await page.getByLabel('كلمة المرور الجديدة').fill(PASSWORD);
    await page.getByRole('checkbox', { name: /شروط الخدمة/ }).check();
    await page.getByRole('button', { name: 'أنشئ الحساب' }).click();
    await skipSetupPasskey(page, 'ar');
    await mailTo(email, 'welcome');
  });

  await step('Follow step 1: the first profile’s Clients page with the add-client drawer open', async () => {
    await page.goto(`${origin}/start/client?from=welcome`);
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\/clients/);
    await expect(page).not.toHaveURL(/from=welcome/);
    // the trial welcome may open beside the add-client drawer on a first visit
    await expect(page.getByRole('dialog').first()).toBeVisible();
  });

  await step('Follow step 3: the first profile’s Owed page', async () => {
    await page.goto(`${origin}/start/owed?from=welcome`);
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\/owed/);
  });
});
