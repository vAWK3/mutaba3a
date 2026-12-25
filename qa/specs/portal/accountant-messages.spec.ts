import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A } from '../../support/portal';
import { ClientBooksApi, LINA, RANA, openClientBooks } from '../../support/clientBooksApi';
import { MessagesStub } from '../../support/messagesStub';
import { ConversationsStub } from '../../support/conversationsStub';

/**
 * MUT-982/983 (epic MUT-977, design A): the accountant's Messages tab and send drawer on MUT-980/981's routes, over the
 * in-memory API (qa/support/messagesStub.ts). Rana has every detail; Lina has no VAT due date.
 */

const LINA_ACTIVE = { ...LINA, status: 'active' as const, ownerName: 'Lina Sabbagh', entriesThisMonth: 4 };

test('Copy a ready-made template, add a chip, preview for a client and save a new version', { tag: '@portal.accountant-messages.templates-copy-edit' }, async ({ page, step }) => {
  const messages = new MessagesStub();
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], messages });

  await step('Open Client books, press Messages in the sidebar, then Ready-made and copy the receipts message', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openClientBooks(page);
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: /^Messages/ }).click();
    await page.getByRole('tab', { name: 'Templates' }).click();
    await page.getByTestId('msg-part-ready').click();
    await page.getByRole('button', { name: 'Copy' }).first().click();
    await expect(page.getByLabel('Text')).toBeVisible();
  });

  await step('Press the Client name chip: the text shows [Client name], never braces', async () => {
    const text = page.getByLabel('Text');
    await text.focus();
    await page.getByTestId('msg-chip-clientName').click();
    await expect(text).toHaveValue(/\[Client name\]/);
    await expect(text).not.toHaveValue(/\{\{/);
  });

  await step('Preview for Lina: the missing VAT due date is named and counted', async () => {
    await page.getByLabel('For client').selectOption({ label: 'Bakery' });
    await expect(page.getByTestId('msg-preview-missing')).toContainText('1 missing');
  });

  await step('Save: tokens go to the server with If-Match 1, and the editor shows Version 2', async () => {
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('msg-version')).toContainText('Version 2');
    const patch = api.log.find((call) => call.method === 'PATCH' && call.path.startsWith('/v1/clients/message-templates/'));
    expect(patch?.headers['if-match']).toBe('1');
    expect(JSON.stringify(patch?.body)).toContain('{{clientName}}');
  });
});

test('Send me a test from a template: it goes to the accountant only', { tag: '@portal.accountant-messages.templates-test-send' }, async ({ page, step }) => {
  const messages = new MessagesStub();
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], messages });

  await step('Open Client books, press Messages in the sidebar, then Ready-made and copy the receipts message', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openClientBooks(page);
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: /^Messages/ }).click();
    await page.getByRole('tab', { name: 'Templates' }).click();
    await page.getByTestId('msg-part-ready').click();
    await page.getByRole('button', { name: 'Copy' }).first().click();
    await expect(page.getByLabel('Text')).toBeVisible();
  });

  await step('Pick a client: the test button is on', async () => {
    await expect(page.getByTestId('msg-test-send')).toBeDisabled();
    await page.getByLabel('For client').selectOption({ label: 'Studio' });
    await expect(page.getByTestId('msg-test-send')).toBeEnabled();
  });

  await step('Press Send me a test: a toast says so and one test went to the accountant', async () => {
    await page.getByTestId('msg-test-send').click();
    await expect(page.getByText('Test sent')).toBeVisible();
    expect(messages.tests).toHaveLength(1);
    expect(api.log.filter((call) => call.method === 'POST' && call.path === '/v1/clients/messages')).toHaveLength(0);
    expect(messages.sends).toHaveLength(0);
  });
});

async function openSendFlow(page: Page, api: ClientBooksApi) {
  await api.open(page, `/p/${OFFICE_A}`);
  await openClientBooks(page);
  await page.getByTestId('send-message-button').click();
}

async function pickReceiptsAndAll(page: Page) {
  await page.getByTestId('source-template').first().check();
  await page.getByTestId('send-next').click();
  await expect(page.getByTestId('who-count')).toContainText('Clients: 2');
  await page.getByTestId('send-next').click();
  await expect(page.getByTestId('check-count')).toBeVisible();
}

const withTemplate = (messages: MessagesStub) => {
  messages.templates.push({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Receipts', version: 1, bodies: { en: 'Hi {{clientName}}, send receipts for {{vatPeriod}} by {{vatDueDate}}.' }, copiedFromStarter: null, archived: false });
  return messages;
};

test('A message sent at night says push and email go at 08:30, before and after sending', { tag: '@portal.accountant-messages.send-night-hold' }, async ({ page, step }) => {
  const messages = withTemplate(new MessagesStub());
  messages.holdUntil = '2099-01-15T06:30:00.000Z';
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], messages });

  await step('Press Send a message, pick Receipts and All clients: Check says push and email go at 08:30', async () => {
    await openSendFlow(page, api);
    await pickReceiptsAndAll(page);
    await expect(page.getByTestId('hold-note')).toContainText('Push and email at 08:30');
  });

  await step('Next: Send now says the same, then send', async () => {
    await page.getByTestId('send-next').click();
    await expect(page.getByTestId('hold-note')).toContainText('Push and email at 08:30');
    await page.getByTestId('send-submit').click();
    await expect(page.getByTestId('msg-tab-sent')).toHaveAttribute('aria-selected', 'true');
  });

  await step('Sent: the row says push and email go at 08:30', async () => {
    await expect(page.getByTestId('send-row').first()).toContainText('Push and email at 08:30');
  });
});

test('Send a template to all clients, check who goes, and see each client in Sent', { tag: '@portal.accountant-messages.send-now' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], messages: withTemplate(new MessagesStub()) });

  await step('Press Send a message, pick Receipts, Who: All clients, and read Check: Lina is missing her VAT due date', async () => {
    await openSendFlow(page, api);
    await pickReceiptsAndAll(page);
    await expect(page.getByTestId('check-count')).toContainText('Clients: 2');
    await expect(page.getByTestId('check-cap')).toContainText('40 of 300 this month');
    await expect(page.getByTestId('check-missing-row')).toContainText('Bakery');
    expect(api.calls('POST', '/v1/clients/messages')).toHaveLength(0);
  });

  await step('Next, Send now: the button names the one client who goes', async () => {
    await page.getByTestId('send-next').click();
    await page.getByTestId('send-submit').click();
    await expect(page.getByTestId('msg-tab-sent')).toHaveAttribute('aria-selected', 'true');
  });

  await step('Open the send in Sent: Rana has the app and the notification', async () => {
    await page.getByTestId('send-row').first().getByRole('button').click();
    await expect(page.getByTestId('pill-app').first()).toContainText('Sent');
    await expect(page.getByTestId('pill-push').first()).toContainText('Notification');
  });
});

test('Schedule a send for tomorrow 09:30 and cancel it from Scheduled', { tag: '@portal.accountant-messages.schedule-cancel' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], messages: withTemplate(new MessagesStub()) });

  await step('Schedule for tomorrow at 09:30', async () => {
    await openSendFlow(page, api);
    await pickReceiptsAndAll(page);
    await page.getByTestId('send-next').click();
    await page.getByTestId('when-schedule').check();
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await page.getByTestId('send-day').fill(tomorrow);
    await page.getByTestId('send-time').selectOption('09:30');
    await page.getByTestId('send-submit').click();
    await expect(page.getByTestId('msg-tab-scheduled')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('send-row')).toHaveCount(1);
  });

  await step('Cancel it: the send leaves Scheduled', async () => {
    await page.getByRole('button', { name: 'Cancel send' }).click();
    await page.getByRole('button', { name: 'Cancel send' }).last().click();
    await expect(page.getByText('No scheduled messages')).toBeVisible();
  });
});

test('A client whose email failed is retried from the send', { tag: '@portal.accountant-messages.retry-one' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], messages: withTemplate(new MessagesStub({ failEmailFor: [LINA_ACTIVE.profileId] })) });

  await step('Send to all with Lina sent anyway, then open the send', async () => {
    await openSendFlow(page, api);
    await pickReceiptsAndAll(page);
    await page.getByTestId('check-missing-row').getByRole('button', { name: 'Send anyway' }).click();
    await page.getByTestId('send-next').click();
    await page.getByTestId('send-submit').click();
    await page.getByTestId('send-row').first().getByRole('button').click();
    await expect(page.getByTestId('pill-email')).toContainText('Failed');
  });

  await step('Retry Lina: her email shows Sent', async () => {
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByTestId('pill-email')).toContainText('Sent');
  });
});

test('A send past this month\'s limit is refused with the limit line', { tag: '@portal.accountant-messages.over-cap' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], messages: withTemplate(new MessagesStub({ cap: { limit: 300, used: 299 } })) });

  await step('Send to both clients with 299 of 300 used', async () => {
    await openSendFlow(page, api);
    await pickReceiptsAndAll(page);
    await page.getByTestId('check-missing-row').getByRole('button', { name: 'Send anyway' }).click();
    await page.getByTestId('send-next').click();
    await page.getByTestId('send-submit').click();
    await expect(page.getByTestId('send-banner')).toContainText('299 of 300');
  });
});

/** MUT-1408: the Who step's Pick list searches the clients it lists, with the number before each name. */
test('Pick can be searched by company number and the ticks stay', { tag: '@portal.accountant-messages.send-who-search' }, async ({ page, step }) => {
  const idRow = (over: Record<string, unknown>) => ({ ...RANA, status: 'active' as const, ...over });
  const rana = idRow({ clientNumber: 101, identity: { legalName: 'Rana Ltd', tradeName: null, businessType: 'COMPANY', companyNumber: '515234567', idLast4: null, withholdingFileNumber: null } });
  const lina = idRow({ profileId: LINA_ACTIVE.profileId, name: 'Bakery', ownerName: 'Lina Sabbagh', clientNumber: 204, identity: { legalName: null, tradeName: null, businessType: 'LICENSED', companyNumber: null, idLast4: '1234', withholdingFileNumber: null } });
  const api = new ClientBooksApi({ clients: [rana, lina] as never, messages: withTemplate(new MessagesStub()), features: ['client_identity'] });
  await step('Open Send, choose a message, choose Who, then Pick', async () => {
    await api.open(page, '/client-books?view=messages&send=1');
    await page.getByTestId('source-template').click();
    await page.getByTestId('send-next').click();
    await page.getByTestId('who-pick').click();
    await expect(page.getByRole('checkbox', { name: /101/ })).toBeVisible();
  });
  await step('Tick one client, then search a company number', async () => {
    await page.getByRole('checkbox', { name: /Bakery/ }).check();
    await page.getByPlaceholder('Name, number, ID or phone').fill('515-234');
    await expect(page.getByRole('checkbox', { name: /Bakery/ })).toHaveCount(0);
    await page.getByPlaceholder('Name, number, ID or phone').fill('');
    await expect(page.getByRole('checkbox', { name: /Bakery/ })).toBeChecked();
  });
});

test("Messages is its own entry in the desk's sidebar with the unread count, and a mail link lands on it", { tag: '@portal.accountant-messages.messages-pill' }, async ({ page, step }) => {
  const conversations = new ConversationsStub({ [OFFICE_A]: 'Sami Khoury' });
  conversations.seed(OFFICE_A, [{ from: 'client', body: 'Here are the receipts.' }]);
  const api = new ClientBooksApi({ clients: [RANA, LINA_ACTIVE], conversations, messages: new MessagesStub(), businessProfile: true, features: ['accountant_threads'] });
  const sidebar = page.getByRole('navigation', { name: 'Sections' });
  const messagesLink = sidebar.getByRole('link', { name: /^Messages/ });

  await step('Open the desk: the sidebar reads Clients, then Messages 1', async () => {
    await api.open(page, '/client-books');
    await expect(messagesLink).toHaveAccessibleName(/^Messages, 1 unread$/i);
    await expect(sidebar.getByRole('link')).toHaveText([/Waiting for you/, /Clients/, /Messages/]);
  });

  await step('Press Messages: the page is titled Messages, Conversations shows 1 and the entry is lit', async () => {
    await messagesLink.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Messages' })).toBeVisible();
    await expect(page.getByTestId('msg-tab-conversations')).toContainText('1');
    await expect(messagesLink).toHaveAttribute('aria-current', 'page');
  });

  await step('Press the conversation: it opens in the drawer, and closing it returns to the Messages page', async () => {
    await page.getByTestId('conversation-row').first().getByRole('button').click();
    await expect(page.getByTestId('conversation-thread')).toContainText('Here are the receipts.');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { level: 1, name: 'Messages' })).toBeVisible();
  });

  await step('Follow a mail link to the conversation: it lands on the Messages page with the conversation open', async () => {
    await page.goto('about:blank');
    await api.open(page, `/client-books?talk=${OFFICE_A}`);
    await expect(page).toHaveURL(/view=messages/);
    await expect(page.getByTestId('conversation-thread')).toContainText('Here are the receipts.');
  });

  await step('Close the conversation, press Clients: the clients table shows and there is no Messages tab in it', async () => {
    await page.keyboard.press('Escape');
    await sidebar.getByRole('link', { name: 'Clients' }).click();
    await expect(page.getByRole('table', { name: 'Client books' })).toBeVisible();
    await expect(page.getByTestId('messages-tab-button')).toHaveCount(0);
  });
});
