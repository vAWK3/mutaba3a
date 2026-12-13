import { test, expect } from '../../support/qa';
import { api, businessSharedWith, clientWrites, daytimeZone, makePerson, sendToAllClients, setOfficeName } from '../../support/accountantMessagesApi';
import { mailTo } from '../../support/selfService';

/**
 * MUT-1815: the accountant-message mail names the other side, on the live dev API (support/selfservice-live.mjs) and its
 * memory outbox. Setup goes through the API as the portal and the phone make it; the mail is opened in the page as a mail
 * app would. The push says the same words (server/src/push/messages.ts) and has no page to open.
 */

const OFFICE = 'Khatib & Co';
const MESSAGE = { en: 'Please send the receipts for the month.', ar: 'أرسل لنا إيصالات الشهر من فضلك.' };

test('An accountant sets an office name and messages a client: the mail names the office, in English and in Arabic, and shows no amount', { tag: '@portal-selfservice.accountant-mail.client-mail-names-office' }, async ({ page, step }) => {
  const zone = daytimeZone();
  const accountant = await makePerson('acct-office', 'Hadi Khatib', 'en', zone);
  const english = await makePerson('owner-en', 'Nour Haddad', 'en', zone);
  const arabic = await makePerson('owner-ar', 'سامر حداد', 'ar', zone);
  await businessSharedWith(english, accountant, 'Haddad Studio', zone);
  await businessSharedWith(arabic, accountant, 'استوديو حداد', zone);

  await step('Set the office name for messages and send a message to every client', async () => {
    await setOfficeName(accountant, OFFICE);
    await sendToAllClients(accountant, MESSAGE);
  });

  await step('The English client opens the mail: the subject and headline name the office, not the accountant, and carry no amount', async () => {
    const mail = await mailTo(english.email, 'accountant-message');
    expect(mail.subject).toBe(`A message from ${OFFICE}`);
    await page.setContent(mail.html, { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1, name: `A message from ${OFFICE}` })).toBeVisible();
    expect(mail.subject).not.toMatch(/\d/);
    expect(mail.subject).not.toContain(accountant.name);
    await expect(page.getByText(MESSAGE.en).last()).toBeVisible();
  });

  await step('The Arabic client opens the mail: right to left, the subject and headline name the office', async () => {
    const mail = await mailTo(arabic.email, 'accountant-message');
    expect(mail.subject).toMatch(/^رسالة من .*Khatib & Co/);
    expect(mail.subject).not.toMatch(/\d/);
    await page.setContent(mail.html, { waitUntil: 'load' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: /^رسالة من .*Khatib & Co/ })).toBeVisible();
    await expect(page.getByText(MESSAGE.ar).last()).toBeVisible();
  });
});

test('A client writes in their conversation: the accountant’s mail names the client’s business and never the message', { tag: '@portal-selfservice.accountant-mail.accountant-mail-names-client' }, async ({ page, step }) => {
  const zone = daytimeZone();
  const accountant = await makePerson('acct-thread', 'Hadi Khatib', 'en', zone);
  const client = await makePerson('owner-thread', 'Nour Haddad', 'en', zone);
  const business = `Haddad Studio ${Date.now().toString(36)}`;
  const book = await businessSharedWith(client, accountant, business, zone);
  const text = 'Can you check the March invoice for 1200 ILS?';

  await step('The client opens the conversation with their accountant and writes', async () => {
    await clientWrites(client, book, text);
  });

  await step('The accountant opens the mail: the subject and headline name the client’s business', async () => {
    const mail = await mailTo(accountant.email, 'client-message');
    expect(mail.subject).toBe(`New message from ${business}`);
    await page.setContent(mail.html, { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1, name: `New message from ${business}` })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open the conversation' }).first()).toBeVisible();
  });

  await step('Nothing of what the client wrote, nor its amount, is in the mail', async () => {
    const mail = await mailTo(accountant.email, 'client-message');
    for (const part of [mail.subject, mail.text, mail.html]) {
      expect(part).not.toContain('March invoice');
      expect(part).not.toContain('1200');
    }
    expect((await api(accountant, 'GET', '/v1/clients/threads')).threads).toHaveLength(1);
  });
});
