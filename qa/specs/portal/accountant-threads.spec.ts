import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A } from '../../support/portal';
import { ClientBooksApi, LINA, RANA } from '../../support/clientBooksApi';
import { ConversationsStub } from '../../support/conversationsStub';
import { MessagesStub } from '../../support/messagesStub';

/**
 * MUT-1712 (MUT-1427 S2): the client's and the accountant's conversation over the in-memory API
 * (qa/support/conversationsStub.ts). The signed-in person is both sides; they share nothing but the thread.
 */

/** MUT-2540: the client's door to the conversation is on the Business page. */
async function openFromBusiness(page: Page) {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Business' }).click();
  await page.getByTestId('business-page').getByRole('button', { name: 'Conversation' }).click();
}

const setup = () => {
  const conversations = new ConversationsStub({ [OFFICE_A]: 'Sami Khoury' });
  const messages = new MessagesStub();
  const api = new ClientBooksApi({ clients: [RANA, LINA], conversations, messages, businessProfile: true, features: ['accountant_threads'] });
  return { conversations, api };
};

test("A client's reply shows unread in Conversations and opening it clears the dot", { tag: '@portal.accountant-threads.reply-reaches-accountant' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Please send the receipts.' }]);

  await step('Open Business and Conversation: the conversation opens straight', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openFromBusiness(page);
    await expect(page.getByTestId('conversation-thread')).toContainText('Please send the receipts.');
  });

  await step('Write a reply and press Send: it is in the thread at once', async () => {
    await page.getByRole('textbox').fill('Sent today.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('conversation-bubble').filter({ hasText: 'Sent today.' })).toBeVisible();
  });

  await step("The accountant opens Conversations: the row has an unread dot; pressing it shows the reply and clears the dot", async () => {
    await page.goto('about:blank');
    await api.open(page, '/client-books?view=messages&tab=conversations');
    await expect(page.getByTestId('conversation-unread-dot')).toHaveCount(1);
    await page.getByTestId('conversation-row').first().getByRole('button').click();
    await expect(page.getByTestId('conversation-thread')).toContainText('Sent today.');
    await expect.poll(() => conversations.threads[0]!.accountantSeen).toBe(2);
  });
});

test('A client with an active accountant and no messages starts the conversation; the accountant sees it unread', { tag: '@portal.accountant-threads.client-starts-conversation' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  conversations.grantedProfiles.add(OFFICE_A);

  await step('Open Business and Conversation: an empty conversation opens with the composer', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openFromBusiness(page);
    await expect(page.getByTestId('conversation-thread')).toBeVisible();
    await expect(page.getByTestId('conversation-bubble')).toHaveCount(0);
  });

  await step('Write a message and press Reply: it is in the thread at once', async () => {
    await page.getByRole('textbox').fill('Can you check March?');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('conversation-bubble').filter({ hasText: 'Can you check March?' })).toBeVisible();
  });

  await step('The accountant opens Conversations: the row has an unread dot', async () => {
    await page.goto('about:blank');
    await api.open(page, '/client-books?view=messages&tab=conversations');
    await expect(page.getByTestId('conversation-unread-dot')).toHaveCount(1);
  });
});

test('Without an active accountant there is no Conversation button', { tag: '@portal.accountant-threads.no-grant-no-door' }, async ({ page, step }) => {
  const { api } = setup();

  await step('Open Business: no Conversation in the top bar', async () => {
    await api.open(page, `/p/${OFFICE_A}/business`);
    await expect(page.getByTestId('business-page')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Conversation' })).toHaveCount(0);
  });
});

test('Muting from the conversation menu keeps the conversation', { tag: '@portal.accountant-threads.mute-keeps-thread' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  const thread = conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Office closed on the 25th.' }]);

  await step('Open the conversation and turn off Notifications and email', async () => {
    await api.open(page, `/p/${OFFICE_A}?thread=${thread.id}`);
    await page.getByTestId('conversation-more').click();
    const toggle = page.getByRole('switch', { name: 'Notifications and email' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('conversation-thread')).toContainText('Office closed on the 25th.');
  });
});

test("Blocking is at once with Undo; the accountant's composer becomes one line", { tag: '@portal.accountant-threads.block-stops-writes' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  const thread = conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Hello.' }]);

  await step('Press Block in the menu: a toast with Undo, and the composer is replaced by the blocked line and Unblock', async () => {
    await api.open(page, `/p/${OFFICE_A}?thread=${thread.id}`);
    await page.getByTestId('conversation-more').click();
    await page.getByRole('button', { name: 'Block' }).click();
    await expect(page.getByText('Messages from Sami Khoury blocked')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect(page.getByTestId('conversation-blocked')).toContainText('Messages from Sami Khoury are blocked');
    await expect(page.getByRole('button', { name: 'Unblock' })).toBeVisible();
  });

  await step("The accountant opens the conversation: no composer, one line", async () => {
    await page.goto('about:blank');
    await api.open(page, `/client-books?view=messages&tab=conversations&talk=${OFFICE_A}`);
    await expect(page.getByTestId('conversation-not-reaching')).toContainText("Your messages don't reach this client");
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });
});

test('A message written in quiet hours says when push and email go', { tag: '@portal.accountant-threads.after-21-defers' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  const thread = conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Any news?' }]);
  // 08:30 in Asia/Jerusalem (UTC+2 in winter)
  const morning = new Date(Date.now() + 86_400_000);
  morning.setUTCHours(6, 30, 0, 0);
  conversations.holdUntil = morning.toISOString();

  await step('Write a reply: the bubble carries the 08:30 line', async () => {
    await api.open(page, `/p/${OFFICE_A}?thread=${thread.id}`);
    await page.getByRole('textbox').fill('Tomorrow.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('conversation-quiet')).toContainText('Push and email go at 08:30');
  });
});

test('Earlier broadcast messages show in the conversation, labelled on the accountant side only', { tag: '@portal.accountant-threads.old-messages-migrated' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  const thread = conversations.seed(OFFICE_A, [
    { from: 'accountant', body: 'Happy holidays.', broadcast: true },
    { from: 'accountant', body: 'Office closed on the 25th.', broadcast: true },
  ]);

  await step('The client reads both messages with no label', async () => {
    await api.open(page, `/p/${OFFICE_A}?thread=${thread.id}`);
    await expect(page.getByTestId('conversation-thread')).toContainText('Happy holidays.');
    await expect(page.getByTestId('conversation-thread')).toContainText('Office closed on the 25th.');
    await expect(page.getByTestId('conversation-broadcast')).toHaveCount(0);
  });

  await step('The accountant sees the label under the broadcast messages', async () => {
    await page.goto('about:blank');
    await api.open(page, `/client-books?view=messages&tab=conversations&talk=${OFFICE_A}`);
    await expect(page.getByTestId('conversation-broadcast').first()).toContainText('Sent to several clients');
  });
});

test("When the accountant's access ends the client keeps a read-only conversation", { tag: '@portal.accountant-threads.grant-ends-client-keeps' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  const thread = conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Goodbye.' }], { ended: true });

  await step('The client reads it labelled Access ended with no composer', async () => {
    await api.open(page, `/p/${OFFICE_A}?thread=${thread.id}`);
    await expect(page.getByTestId('conversation-ended')).toContainText('Access ended');
    await expect(page.getByTestId('conversation-thread')).toContainText('Goodbye.');
    await expect(page.getByRole('textbox')).toHaveCount(0);
  });

  await step("The accountant's Conversations does not list it", async () => {
    await page.goto('about:blank');
    await api.open(page, '/client-books?view=messages&tab=conversations');
    await expect(page.getByTestId('conversation-row')).toHaveCount(0);
  });
});

/** MUT-1999 (layout B): the plus, the large preview with one line for a message, the document picker. */
const pdf = (name = 'march.pdf', bytes = 2048) => ({ name, mimeType: 'application/pdf', buffer: Buffer.alloc(bytes, '%PDF-1.4') });

test('A file from the computer goes to a large preview with one line for a message and sends as one message', { tag: '@portal.accountant-threads.attach-file-from-computer' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  const thread = conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Please send the March receipt.' }]);

  await step('Open the conversation, press the plus and File from this computer, pick a PDF: the preview step opens with a line for a message', async () => {
    await api.open(page, `/p/${OFFICE_A}?thread=${thread.id}`);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByTestId('attach-input').setInputFiles(pdf());
    await expect(page.getByTestId('file-preview-step')).toContainText('march.pdf');
    await expect(page.getByTestId('file-preview-big')).toBeVisible();
    await expect(page.getByPlaceholder('Add a message')).toBeVisible();
  });

  await step('Type a line and press Send: the bubble carries the line and the file, still being checked', async () => {
    await page.getByPlaceholder('Add a message').fill('The March receipt');
    await page.getByTestId('preview-send').click();
    await expect(page.getByTestId('file-preview-step')).toHaveCount(0);
    // A regex, so case counts: a string also matches the accountant's «Please send the March receipt.»
    const bubble = page.getByTestId('conversation-bubble').filter({ hasText: /The March receipt/ });
    await expect(bubble).toContainText('march.pdf');
    await expect(bubble.getByTestId('conversation-file-checking')).toContainText('Checking this file…');
  });

  await step('The accountant opens the conversation: the file row is there; once checked it opens large', async () => {
    conversations.sentFileState = 'ready';
    conversations.threads[0]!.messages.at(-1)!.file!.state = 'ready';
    await page.goto('about:blank');
    await api.open(page, `/client-books?view=messages&tab=conversations&talk=${OFFICE_A}`);
    await page.getByTestId('conversation-file-open').click();
    await expect(page.getByTestId('conversation-file-viewer')).toBeVisible();
    await expect(page.getByTestId('conversation-viewer-download')).toBeVisible();
  });
});

test('A document already in MTB3A is picked from a list, previewed and sent without uploading', { tag: '@portal.accountant-threads.attach-document-from-mtb3a' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  const thread = conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Do you have the flour invoice?' }]);

  await step('Press the plus and Document in MTB3A: the list names each document with its type, day and size', async () => {
    await api.open(page, `/p/${OFFICE_A}?thread=${thread.id}`);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByTestId('attach-document').click();
    await expect(page.getByTestId('picker-row')).toContainText('Galilee Mills');
    await expect(page.getByTestId('picker-row')).toContainText('Receipt');
    await expect(page.getByTestId('picker-row')).toContainText('PDF');
  });

  await step('Press the document, then Send with no text: a bubble with only the file row', async () => {
    await page.getByTestId('picker-row').click();
    await expect(page.getByTestId('file-preview-step')).toContainText('Galilee Mills.pdf');
    await page.getByTestId('preview-send').click();
    await expect(page.getByTestId('file-preview-step')).toHaveCount(0);
    const bubble = page.getByTestId('conversation-bubble').last();
    await expect(bubble).toContainText('Galilee Mills.pdf');
    await expect(bubble.locator('span[dir="auto"]')).toHaveCount(0);
  });
});

test('Several files at once go as one message each, the text on the first', { tag: '@portal.accountant-threads.attach-several-files' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  const thread = conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Send the three bills.' }]);

  await step('Press the plus and File from this computer, pick three files: they sit in a strip under the preview', async () => {
    await api.open(page, `/p/${OFFICE_A}?thread=${thread.id}`);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByTestId('attach-input').setInputFiles([pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')]);
    await expect(page.getByTestId('file-strip').getByRole('listitem')).toHaveCount(3);
  });

  await step('Type a line and press Send: three bubbles in order, the line on the first only', async () => {
    await page.getByPlaceholder('Add a message').fill('All three');
    await page.getByTestId('preview-send').click();
    await expect(page.getByTestId('file-preview-step')).toHaveCount(0);
    const mine = page.getByTestId('conversation-bubble').filter({ has: page.getByTestId('conversation-file') });
    await expect(mine).toHaveCount(3);
    await expect(mine.nth(0)).toContainText('All three');
    await expect(mine.nth(0)).toContainText('a.pdf');
    await expect(mine.nth(1)).not.toContainText('All three');
    await expect(mine.nth(2)).toContainText('c.pdf');
  });
});

test('A file over 10 MB or of another type is refused with its name', { tag: '@portal.accountant-threads.attach-file-refused' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  const thread = conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Hello.' }]);

  await step('Pick a file over 10 MB: a line names it and nothing opens', async () => {
    await api.open(page, `/p/${OFFICE_A}?thread=${thread.id}`);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByTestId('attach-input').setInputFiles(pdf('big.pdf', 10 * 1024 * 1024 + 1));
    await expect(page.getByTestId('attach-notice')).toContainText('big.pdf: the file is larger than 10 MB.');
    await expect(page.getByTestId('file-preview-step')).toHaveCount(0);
  });

  await step('Pick a text file: a line says a PDF, JPEG or PNG is needed', async () => {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByTestId('attach-input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.getByTestId('attach-notice')).toContainText('notes.txt: choose a PDF, JPEG or PNG file.');
    await expect(page.getByTestId('file-preview-step')).toHaveCount(0);
  });
});

test("The accountant attaches a file in a client's conversation and the client reads it", { tag: '@portal.accountant-threads.accountant-attaches-file' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  conversations.seed(OFFICE_A, [{ from: 'client', body: 'Here are my questions.' }]);

  await step('Open the conversation as the accountant, press the plus and File from this computer, pick a PDF and press Send', async () => {
    await api.open(page, `/client-books?view=messages&tab=conversations&talk=${OFFICE_A}`);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByTestId('attach-input').setInputFiles(pdf('vat-statement.pdf'));
    await expect(page.getByTestId('file-preview-step')).toContainText('vat-statement.pdf');
    await page.getByTestId('preview-send').click();
    await expect(page.getByTestId('conversation-bubble').last()).toContainText('vat-statement.pdf');
  });

  await step('The client opens the conversation and reads the same bubble with the file row', async () => {
    await page.goto('about:blank');
    await api.open(page, `/p/${OFFICE_A}?thread=${conversations.threads[0]!.id}`);
    await expect(page.getByTestId('conversation-bubble').last()).toContainText('vat-statement.pdf');
  });
});
