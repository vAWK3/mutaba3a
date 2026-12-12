import { test, expect } from '../../support/qa';
import { OFFICE_A } from '../../support/portal';
import { ClientBooksApi, LINA, RANA } from '../../support/clientBooksApi';
import { MessagesStub } from '../../support/messagesStub';

/**
 * MUT-984 (epic MUT-977): the client's "From your accountant" over the in-memory API (qa/support/messagesStub.ts).
 * The signed-in person is also the accountant of the stub's clients; the two sides share nothing but the messages.
 */

const LINA_ACTIVE = { ...LINA, status: 'active' as const, ownerName: 'Lina Sabbagh', entriesThisMonth: 4 };

test('The Settings row opens the list and an unread message opens and is marked read', { tag: '@portal.client-messages.read-from-list' }, async ({ page, step }) => {
  const messages = new MessagesStub();
  messages.received.push({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', accountantUserId: 'x', accountantName: 'Sami Khoury', body: 'Office closed', createdAt: new Date(Date.now() - 86_400_000).toISOString(), readAt: new Date().toISOString() });
  const unread = messages.receive('Please send receipts.\nThank you.');
  const api = new ClientBooksApi({ messages });

  await step('Open Settings: the row after Notifications shows one unread; the list shows the dot on the newest', async () => {
    await api.open(page, `/p/${OFFICE_A}/settings`);
    await expect(page.getByRole('link', { name: /From your accountant/ })).toContainText('Unread · 1');
    await page.getByRole('link', { name: /From your accountant/ }).click();
    await expect(page.getByTestId('unread-dot')).toHaveCount(1);
  });

  await step('Press the unread message: its text shows with its break, there is no reply box and the dot is gone', async () => {
    await page.getByTestId('client-message-row').first().getByRole('button').click();
    await expect(page.getByTestId('client-message')).toContainText('Please send receipts.');
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(page.getByTestId('unread-dot')).toHaveCount(0);
    expect(messages.received.find((m) => m.id === unread.id)?.readAt).not.toBeNull();
  });
});

test('A message opens from its own link', { tag: '@portal.client-messages.email-deep-link' }, async ({ page, step }) => {
  const messages = new MessagesStub();
  const message = messages.receive('Office closed on the 25th.');
  const api = new ClientBooksApi({ messages });

  await step('Open /messages/<id>: that message is shown beside the list', async () => {
    await api.open(page, `/messages/${message.id}`);
    await expect(page.getByTestId('client-message')).toContainText('Office closed on the 25th.');
    await expect(page.getByTestId('client-message-row')).toHaveCount(1);
  });
});

test('Muting one accountant skips their next email and keeps the app message', { tag: '@portal.client-messages.mute-stops-email' }, async ({ page, step }) => {
  const messages = new MessagesStub();
  messages.templates.push({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Holiday', version: 1, bodies: { en: 'Happy holidays from {{accountantName}}.' }, copiedFromStarter: null, archived: false });
  messages.receive('An earlier message');
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], messages });

  await step('Turn the accountant off under You › Notifications', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/notifications`);
    const toggle = page.getByRole('switch', { name: /Sami Khoury/ });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  await step('The accountant sends to Lina (email): her email is Skipped · Muted', async () => {
    await page.goto('about:blank');
    await api.open(page, `/p/${OFFICE_A}`);
    await page.getByRole('link', { name: 'Client books' }).click();
    await page.getByTestId('send-message-button').click();
    await page.getByTestId('source-template').first().check();
    await page.getByTestId('send-next').click();
    await expect(page.getByTestId('who-count')).toContainText('Clients: 2');
    await page.getByTestId('send-next').click();
    await page.getByTestId('send-next').click();
    await page.getByTestId('send-submit').click();
    await page.getByTestId('send-row').first().getByRole('button').click();
    await expect(page.getByTestId('pill-email')).toContainText('Skipped · Muted');
    expect(messages.received.length).toBeGreaterThan(1);
  });
});

test('The email\'s Stop these emails link asks first, then mutes that accountant', { tag: '@portal.client-messages.one-click-unsubscribe' }, async ({ page, step }) => {
  const messages = new MessagesStub();
  const api = new ClientBooksApi({ messages, signedIn: false });

  await step('Open the link: it names the accountant and asks; nothing is muted yet', async () => {
    await api.open(page, '/mail-off?mail=accountant-messages#good.token');
    await expect(page.getByRole('heading', { name: 'Stop emails from Sami Khoury?' })).toBeVisible();
    expect(messages.muted.size).toBe(0);
  });

  await step('Press Stop these emails: they stop', async () => {
    await page.getByRole('button', { name: 'Stop these emails' }).click();
    await expect(page.getByRole('heading', { name: 'Emails from Sami Khoury stopped' })).toBeVisible();
    expect(messages.muted.size).toBe(1);
  });
});
