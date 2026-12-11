import { test, expect } from '../../support/qa';
import { OFFICE_A } from '../../support/portal';
import { ClientBooksApi, LINA, RANA } from '../../support/clientBooksApi';
import { ConversationsStub } from '../../support/conversationsStub';
import { MessagesStub } from '../../support/messagesStub';

/**
 * MUT-1712 (MUT-1427 S2): the client's and the accountant's conversation over the in-memory API
 * (qa/support/conversationsStub.ts). The signed-in person is both sides; they share nothing but the thread.
 */

const setup = () => {
  const conversations = new ConversationsStub({ [OFFICE_A]: 'Sami Khoury' });
  const messages = new MessagesStub();
  const api = new ClientBooksApi({ clients: [RANA, LINA], conversations, messages, businessProfile: true, features: ['accountant_threads'] });
  return { conversations, api };
};

test("A client's reply shows unread in Conversations and opening it clears the dot", { tag: '@portal.accountant-threads.reply-reaches-accountant' }, async ({ page, step }) => {
  const { conversations, api } = setup();
  conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Please send the receipts.' }]);

  await step('Open the chip and From your accountant: the conversation opens straight', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await page.locator('#hp-profile-chip').click();
    await page.getByRole('button', { name: /From your accountant/ }).click();
    await expect(page.getByTestId('conversation-thread')).toContainText('Please send the receipts.');
  });

  await step('Write a reply and press Reply: it is in the thread at once', async () => {
    await page.getByRole('textbox').fill('Sent today.');
    await page.getByRole('button', { name: 'Reply' }).click();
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

  await step('Open the chip and From your accountant: an empty conversation opens with the composer', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await page.locator('#hp-profile-chip').click();
    await page.getByRole('button', { name: /From your accountant/ }).click();
    await expect(page.getByTestId('conversation-thread')).toBeVisible();
    await expect(page.getByTestId('conversation-bubble')).toHaveCount(0);
  });

  await step('Write a message and press Reply: it is in the thread at once', async () => {
    await page.getByRole('textbox').fill('Can you check March?');
    await page.getByRole('button', { name: 'Reply' }).click();
    await expect(page.getByTestId('conversation-bubble').filter({ hasText: 'Can you check March?' })).toBeVisible();
  });

  await step('The accountant opens Conversations: the row has an unread dot', async () => {
    await page.goto('about:blank');
    await api.open(page, '/client-books?view=messages&tab=conversations');
    await expect(page.getByTestId('conversation-unread-dot')).toHaveCount(1);
  });
});

test('Without an active accountant the sheet has no From your accountant row', { tag: '@portal.accountant-threads.no-grant-no-door' }, async ({ page, step }) => {
  const { api } = setup();

  await step('Open the chip: no From your accountant row', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await page.locator('#hp-profile-chip').click();
    await expect(page.getByRole('button', { name: /From your accountant/ })).toHaveCount(0);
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
    await page.getByRole('button', { name: 'Reply' }).click();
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
