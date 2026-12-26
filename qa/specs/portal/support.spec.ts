import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { OFFICE_A, office, openSignedInPortal } from '../../support/portal';
import { FakeApi, type SupportSeedThread } from '../../support/portalApi';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-1384 (epic MUT-1238, alternative 2 "Ask on the page"): Ask for help and a question's thread are drawers over the
 * page the person is on (`?ask=`, `?thread=`); You › Help lists the questions; the reply mail's `/support/<id>` opens
 * Home with the thread. Arabic first; one English and one Hebrew pass of Ask from Help.
 */

const HELP = `/p/${OFFICE_A}/you/help`;
const OPEN_ID = '55555555-5555-4555-8555-555555555555';
const CLOSED_ID = '66666666-6666-4666-8666-666666666666';
const HOUR = 3_600_000;

const seedThread = (id: string, over: Partial<SupportSeedThread> = {}): SupportSeedThread => {
  const at = new Date(Date.now() - 2 * HOUR).toISOString();
  return {
    id,
    category: 'money',
    status: 'open',
    replyBy: new Date(Date.now() + 20 * HOUR).toISOString(),
    unread: false,
    createdAt: at,
    lastMessageAt: at,
    messages: [{ id: 'm-1', from: 'you', staffName: null, fromTeam: false, body: 'The total is off by 40', createdAt: at }],
    ...over,
  };
};

const desk = (threads: SupportSeedThread[] = []) => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], support: { threads } });
const askDialog = (page: Page, name: RegExp = /^(اطلب المساعدة|Ask for help|בקשת עזרה)$/) => page.getByRole('dialog', { name });

test('Ask from You › Help, pick Money looks wrong, send, and see the reply-by time', { tag: '@portal.support.ask-from-help' }, async ({ page, step }) => {
  const api = desk();

  await step('Open You › Help in Arabic', async () => {
    await api.open(page, HELP, 'ar');
    await expect(page.getByRole('button', { name: 'اطلب المساعدة' })).toBeVisible();
  });

  await step('Press Ask for help', async () => {
    await page.getByRole('button', { name: 'اطلب المساعدة' }).click();
    await expect(askDialog(page)).toBeVisible();
    await expect(askDialog(page).locator('.hp-support-topic')).toHaveText(['تسجيل الدخول', 'مبالغ لا تبدو صحيحة', 'سلطة الضرائب', 'أمان الحساب', 'كيف يمكنني…', 'الاشتراك والدفع', 'فكرة أو اقتراح', 'شيء آخر']);
  });

  await step('Choose Money looks wrong', async () => {
    await askDialog(page).getByRole('button', { name: 'مبالغ لا تبدو صحيحة' }).click();
    await expect(askDialog(page).locator('.hp-support-chip')).toHaveText('مبالغ لا تبدو صحيحة');
    await expect(askDialog(page).getByText('مرفق: الشاشة وبرنامج الاشتراك ورقم الإصدار')).toBeVisible();
  });

  await step('Write the question', async () => {
    await askDialog(page).getByRole('textbox').fill('المجموع غلط بـ 40');
    await attachScreenshot(page, 'ar-portal-support-ask');
  });

  await step('Press Send', async () => {
    await askDialog(page).getByRole('button', { name: 'إرسال' }).click();
    await expect(askDialog(page).getByRole('heading', { name: 'وصلتنا رسالتك' })).toBeVisible();
    await expect(askDialog(page).getByText(/^الرد حتى .*\d\d:\d\d$/)).toBeVisible();
    await expect(askDialog(page).locator('[data-scene="support-sent"]')).toHaveAttribute('data-scene-art', 'support-sent-rtl');
    await attachScreenshot(page, 'ar-portal-support-received');
    await askDialog(page).getByRole('button', { name: 'تم' }).click();
    await expect(page.getByRole('region', { name: 'أسئلتك' })).toBeVisible();
  });
});

test('A list that fails to load offers Ask for help, and the question carries that request’s id', { tag: '@portal.support.ask-from-error' }, async ({ page, step }) => {
  const api = desk();
  // Every read of the list fails: the page reads it again as it settles, beyond the first load and its one retry.
  for (let read = 0; read < 8; read += 1) api.once('GET', /^\/v1\/payments$/, { status: 500, body: { error: { code: 'INTERNAL', message: 'boom', requestId: 'req-qa-1' } } });

  await step('Open Received while its list fails to load', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`, 'ar');
    await expect(page.getByRole('button', { name: 'اطلب المساعدة' })).toBeVisible();
  });

  await step('Press Ask for help on the error', async () => {
    await page.getByRole('button', { name: 'اطلب المساعدة' }).click();
    await expect(askDialog(page)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/p/${OFFICE_A}/owed`);
  });

  await step('Choose Money looks wrong and open the attached line', async () => {
    await askDialog(page).getByRole('button', { name: 'مبالغ لا تبدو صحيحة' }).click();
    await askDialog(page).getByRole('button', { name: 'مرفق: الشاشة والخطأ وبرنامج الاشتراك ورقم الإصدار' }).click();
    await expect(askDialog(page).getByRole('group')).toContainText('req-qa-1');
  });

  await step('Write and send', async () => {
    await askDialog(page).getByRole('textbox').fill('القائمة ما بتفتح');
    await askDialog(page).getByRole('button', { name: 'إرسال' }).click();
    await expect(askDialog(page).getByRole('heading', { name: 'وصلتنا رسالتك' })).toBeVisible();
    const sent = api.last('POST', '/v1/support/threads')!.body as { context: { route: string; lastRequestIds: string[] } };
    expect(sent.context.lastRequestIds).toContain('req-qa-1');
    expect(sent.context.route).toBe('/p/$profileId/owed');
  });
});

test('A guide’s Need help? opens Ask with How do I… chosen, and Back returns to the guide', { tag: '@portal.support.ask-from-guide' }, async ({ page, step }) => {
  const api = desk();

  await step('Open a guide from You › Help', async () => {
    await api.open(page, `${HELP}?guide=tax-authority`, 'ar');
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  await step('Press Need help?', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'تحتاج مساعدة؟' }).click();
    await expect(askDialog(page)).toBeVisible();
    await expect(askDialog(page).locator('.hp-support-chip')).toHaveText('كيف يمكنني…');
    await expect(askDialog(page).getByText('مرفق: الدليل والشاشة وبرنامج الاشتراك ورقم الإصدار')).toBeVisible();
  });

  await step('Press Back', async () => {
    await askDialog(page).getByRole('button', { name: 'رجوع' }).click();
    await expect(askDialog(page)).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('guide')).toBe('tax-authority');
  });
});

test('Remove sends the question with nothing attached; Undo brings the line back', { tag: '@portal.support.remove-context' }, async ({ page, step }) => {
  const api = desk();

  await step('Open Ask and choose a topic', async () => {
    await api.open(page, `${HELP}?ask=help&askCategory=other`, 'ar');
    await expect(askDialog(page).getByText('مرفق: الشاشة وبرنامج الاشتراك ورقم الإصدار')).toBeVisible();
  });

  await step('Press Remove, then Undo, then Remove again', async () => {
    await askDialog(page).getByRole('button', { name: 'إزالة' }).click();
    await expect(askDialog(page).getByText('لا توجد مرفقات')).toBeVisible();
    await askDialog(page).getByRole('button', { name: 'تراجع' }).click();
    await expect(askDialog(page).getByText('مرفق: الشاشة وبرنامج الاشتراك ورقم الإصدار')).toBeVisible();
    await askDialog(page).getByRole('button', { name: 'إزالة' }).click();
  });

  await step('Write and send', async () => {
    await askDialog(page).getByRole('textbox').fill('سؤال بلا مرفق');
    await askDialog(page).getByRole('button', { name: 'إرسال' }).click();
    await expect(askDialog(page).getByRole('heading', { name: 'وصلتنا رسالتك' })).toBeVisible();
    expect((api.last('POST', '/v1/support/threads')!.body as { context: unknown }).context).toBeNull();
  });
});

test('A team reply shows a dot on the Settings island and the Help row; opening the thread clears it', { tag: '@portal.support.see-reply' }, async ({ page, step }) => {
  const api = desk([seedThread(OPEN_ID)]);
  const island = page.locator('.hp-island');

  await step('The team replies on an open question', async () => {
    api.supportReply(OPEN_ID, 'شفنا المجموع، صار مصحح');
  });

  await step('Open the portal', async () => {
    await api.open(page, `/p/${OFFICE_A}`, 'ar');
    await expect(island.locator('.hp-island-dot')).toBeVisible();
  });

  await step('Open Settings › Help: its row carries the dot', async () => {
    await island.click();
    // MUT-1577: Help is a row of the Settings list
    const help = page.locator('nav.hp-settings-list a[href*="/settings/help"]');
    await expect(help.locator('.hp-section-tab-dot')).toBeVisible();
    await help.click();
    const row = page.getByRole('region', { name: 'أسئلتك' }).getByRole('button', { name: /مبالغ لا تبدو صحيحة/ });
    await expect(row).toHaveClass(/hp-support-row--unread/);
    await expect(row).toContainText('ردّ دعم متابعة');
  });

  await step('Open the question', async () => {
    await page.getByRole('region', { name: 'أسئلتك' }).getByRole('button', { name: /مبالغ لا تبدو صحيحة/ }).click();
    const thread = page.getByRole('dialog', { name: 'مبالغ لا تبدو صحيحة' });
    await expect(thread.getByText('شفنا المجموع، صار مصحح')).toBeVisible();
    await expect(thread.getByText('دعم متابعة')).toBeVisible();
    await attachScreenshot(page, 'ar-portal-support-thread');
    await expect(island.locator('.hp-island-dot')).toHaveCount(0);
  });
});

test('Answer on an open thread; a closed one offers Ask again with the same topic', { tag: '@portal.support.reply-and-reopen' }, async ({ page, step }) => {
  const api = desk([seedThread(OPEN_ID), seedThread(CLOSED_ID, { category: 'idea', status: 'closed' })]);

  await step('Open an open question and write an answer', async () => {
    await api.open(page, `${HELP}?thread=${OPEN_ID}`, 'ar');
    const thread = page.getByRole('dialog', { name: 'مبالغ لا تبدو صحيحة' });
    await thread.getByRole('textbox', { name: 'ردّ' }).fill('شكرًا، هاد هو الملف');
    await thread.getByRole('button', { name: 'إرسال' }).click();
    await expect(thread.getByText('شكرًا، هاد هو الملف')).toBeVisible();
    await expect(thread.getByText(/^الرد حتى /)).toBeVisible();
  });

  await step('Open a closed question', async () => {
    await api.open(page, `${HELP}?thread=${CLOSED_ID}`, 'ar');
    const thread = page.getByRole('dialog', { name: 'فكرة أو اقتراح' });
    await expect(thread.getByRole('textbox')).toHaveCount(0);
    await expect(thread.getByRole('button', { name: 'سؤال جديد' })).toBeVisible();
  });

  await step('Press Ask again', async () => {
    await page.getByRole('button', { name: 'سؤال جديد' }).click();
    await expect(askDialog(page).locator('.hp-support-chip')).toHaveText('فكرة أو اقتراح');
  });
});

test('The reply mail’s link opens Home with the thread', { tag: '@portal.support.mail-link' }, async ({ page, step }) => {
  const api = desk([seedThread(OPEN_ID)]);

  await step('Open /support/<id> for one of the person’s questions', async () => {
    await api.open(page, `/support/${OPEN_ID}`, 'ar');
    await expect(page.getByRole('dialog', { name: 'مبالغ لا تبدو صحيحة' })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/p/${OFFICE_A}`);
    expect(new URL(page.url()).searchParams.get('thread')).toBe(OPEN_ID);
  });
});

test.describe(() => {
  // the desk off: `support` off
  test.use({ releaseSwitches: false });

  test('With the desk off, Help is Guides only and a guide’s Need help? is the support mail', { tag: '@portal.support.desk-off' }, async ({ page, step }) => {
    const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });

    await step('Open You › Help with the desk off', async () => {
      await api.open(page, HELP, 'ar');
      await expect(page.getByRole('region', { name: 'الأدلة' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'اطلب المساعدة' })).toHaveCount(0);
    });

    await step('Open a guide', async () => {
      await page.getByRole('region', { name: 'الأدلة' }).getByRole('button').first().click();
      await expect(page.getByRole('dialog').getByRole('link', { name: 'تحتاج مساعدة؟' })).toHaveAttribute('href', /^mailto:/);
    });
  });
});

test('Ask from You › Help in English and Hebrew', { tag: '@portal.support.rtl' }, async ({ page, step }) => {
  const api = desk();

  await step('Open You › Help in English and send a question', async () => {
    await api.open(page, HELP, 'en');
    const ask = page.getByRole('button', { name: 'Ask for help' });
    await expect(ask.locator('[data-icon="help"]')).toBeVisible();
    await ask.click();
    await askDialog(page).getByRole('button', { name: 'How do I…' }).click();
    await askDialog(page).getByRole('textbox').fill('How do I add a client?');
    await askDialog(page).getByRole('button', { name: 'Send' }).click();
    await expect(askDialog(page).getByText(/^Reply by .*\d\d:\d\d$/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('ltr');
  });

  await step('Open You › Help in Hebrew and send a question', async () => {
    await api.open(page, HELP, 'he');
    const ask = page.getByRole('button', { name: 'בקשת עזרה' });
    await expect(ask.locator('[data-icon="help"]')).toBeVisible();
    await ask.click();
    await askDialog(page).getByRole('button', { name: 'רעיון' }).click();
    await askDialog(page).getByRole('textbox').fill('מצב כהה');
    await askDialog(page).getByRole('button', { name: 'שליחה' }).click();
    await expect(askDialog(page).getByText(/^מענה עד .*\d\d:\d\d$/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await attachScreenshot(page, 'he-portal-support-received');
  });
});

test('Signed out, Ask from the sign-in page asks for an email and the check, and answers by email', { tag: '@portal.support.signed-out' }, async ({ page, step }) => {
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const asked: Array<Record<string, unknown>> = [];
  await stubTurnstile(page, 'pass');

  await step('Open the sign-in page', async () => {
    await openSignedInPortal(page, {
      profiles: [office(OFFICE_A, 'Nour Studio')],
      language: 'en',
      path: '/sign-in',
      handle: async (route, request, url) => {
        const call = `${request.method()} ${url.pathname}`;
        if (call === 'GET /v1/me') return (await route.fulfill(json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }, 401)), true);
        if (call === 'GET /v1/self-service') return (await route.fulfill(json({ signup: false, recovery: true, malafatSignIn: false, signInCode: true, support: true })), true);
        if (call === 'POST /v1/support/public') {
          asked.push(request.postDataJSON() as Record<string, unknown>);
          return (await route.fulfill(json({ received: true, replyBy: new Date(Date.now() + 20 * HOUR).toISOString() }, 202)), true);
        }
        return false;
      },
    });
    await expect(page.getByRole('button', { name: 'Ask for help' })).toBeVisible();
  });

  await step('Press Ask for help, choose a topic and write', async () => {
    await page.getByRole('button', { name: 'Ask for help' }).click();
    const dialog = askDialog(page);
    await expect(dialog).toBeVisible();
    await dialog.locator('.hp-support-topic').first().click();
    await dialog.getByRole('textbox', { name: 'Your message' }).fill('I cannot get into my account');
  });

  await step('Give an email and pass the check', async () => {
    const dialog = askDialog(page);
    await dialog.getByLabel('Your email').fill('nour@office.ps');
    await expect(page.frameLocator('iframe[src*="state=pass"]').locator('body')).toBeAttached();
    await expect(dialog.getByRole('button', { name: 'Send' })).toBeEnabled();
    await attachScreenshot(page, 'en-portal-support-signed-out');
  });

  await step('Press Send', async () => {
    await askDialog(page).getByRole('button', { name: 'Send' }).click();
    await expect(askDialog(page).getByRole('heading', { name: 'Received' })).toBeVisible();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ email: 'nour@office.ps', body: 'I cannot get into my account' });
    expect(String(asked[0].turnstileToken)).toContain('DUMMY');
  });

  await step('Received adds by email to the address given and has no Your questions', async () => {
    await expect(askDialog(page).getByText(/by email to\s+nour@office\.ps/)).toBeVisible();
    await expect(askDialog(page).getByRole('button', { name: 'Your questions' })).toHaveCount(0);
  });
});
