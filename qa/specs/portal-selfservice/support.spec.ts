import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { address, askSupport, chooseLanguage, signInThroughForm, liveSession, markOperator, operatorAccount, outbox, mailTo, runSupportSweep, runSupportWeekly, seedSupportReplyAddress, seedSupportReplyBy, sendSupportMail, supportThreadOf } from '../../support/selfService';

/**
 * MUT-1374 (ADR-476): the support desk's mail and sweep on the live dev API (support/selfservice-live.mjs): no portal
 * screen, so each flow asks for help over the API as the app will, reads the memory outbox, and runs the job route.
 */
const PASSWORD = 'a long enough passphrase';
const QUESTION = 'How do I add an expense for invoice 5521?';

test('Asking for help gets an acknowledgement with the reply-by time, and none of the question', { tag: '@portal-selfservice.support.ack-mail' }, async ({ step }) => {
  const email = address('support-ack');
  const cookie = await step('A new Arabic account signs in and asks for help with how to add an expense', async () => {
    await operatorAccount(email, 'ar', PASSWORD);
    const session = await liveSession(email, PASSWORD);
    await askSupport(session, 'how_to', QUESTION);
    return session;
  });
  expect(cookie).toBeTruthy();
  await step('Open the acknowledgement mail: Arabic, the reply-by day and a 24-hour time, no words of the question', async () => {
    const mail = await mailTo(email, 'support-received');
    expect(mail.subject).toBe('وصلتنا رسالتك');
    expect(mail.html).toContain('dir="rtl"');
    expect(mail.text).toMatch(/الرد حتى .+ الساعة \d{2}:\d{2}/);
    expect(mail.text).not.toMatch(/\b(am|pm)\b/i);
    expect(mail.text).not.toContain('5521');
    expect(mail.text).not.toContain('expense');
    expect((await outbox(email)).filter((m) => m.template === 'support-received')).toHaveLength(1);
  });
});

test('An operator is nudged once when a reply is close to its time', { tag: '@portal-selfservice.support.nudge' }, async ({ step }) => {
  const operatorEmail = address('support-operator');
  const personEmail = address('support-nudge');
  const thread = await step('An operator exists and a person asks a how-to question', async () => {
    const operator = await operatorAccount(operatorEmail, 'en', PASSWORD);
    markOperator(operator.id);
    await operatorAccount(personEmail, 'en', PASSWORD);
    return askSupport(await liveSession(personEmail, PASSWORD), 'how_to', QUESTION);
  });
  await step('The thread is 20 minutes from its reply-by time', async () => {
    seedSupportReplyBy(thread.id, 20);
  });
  await step('The desk’s sweep runs: the operator gets one nudge with a console link and none of the question', async () => {
    const summary = await runSupportSweep();
    expect(summary.nudgedDueSoon).toBeGreaterThanOrEqual(1);
    const mail = await mailTo(operatorEmail, 'support-nudge');
    expect(mail.subject).toBe('Reply due soon · How to');
    expect(mail.text).toContain(`/operator/support/${thread.id}`);
    expect(mail.text).not.toContain('5521');
  });
  await step('The sweep runs again: no second nudge', async () => {
    await runSupportSweep();
    expect((await outbox(operatorEmail)).filter((m) => m.template === 'support-nudge')).toHaveLength(1);
  });
});

test('Answering a support email lands in the same thread, and a stranger cannot write into it', { tag: '@portal-selfservice.support.reply-by-email' }, async ({ step }) => {
  const email = address('support-reply');
  const { session, thread, replyTo } = await step('A person asked for help and the desk has answered by mail', async () => {
    await operatorAccount(email, 'en', PASSWORD);
    const session = await liveSession(email, PASSWORD);
    const thread = await askSupport(session, 'how_to', QUESTION);
    return { session, thread, replyTo: seedSupportReplyAddress(thread.id) };
  });
  await step('The person answers the mail from their mail app, with the old mail quoted underneath', async () => {
    const result = await sendSupportMail({ from: email, to: replyTo, body: `That worked, thanks.\n\nOn Tue, 8 Dec 2026 at 10:00, MTB3A Support <${replyTo}> wrote:\n> Open Settings.` });
    expect(result.outcome).toBe('appended');
  });
  await step('The thread shows their answer without the quoted mail', async () => {
    const view = await supportThreadOf(session, thread.id);
    expect(view.messages.at(-1)).toMatchObject({ from: 'you', body: 'That worked, thanks.' });
    expect(view.messages).toHaveLength(2);
  });
  await step('Someone else writes to the same address, so a new thread opens and this one stays as it was', async () => {
    const result = await sendSupportMail({ from: address('support-stranger'), to: replyTo, body: 'Let me in.' });
    expect(result.outcome).toBe('opened_unverified');
    expect((await supportThreadOf(session, thread.id)).messages).toHaveLength(2);
  });
});

test('Monday\'s support numbers reach an operator once, as numbers only', { tag: '@portal-selfservice.support.weekly-mail' }, async ({ step }) => {
  const operatorEmail = address('support-weekly-operator');
  const personEmail = address('support-weekly');
  await step('An operator exists and a person asked for help with a question', async () => {
    const operator = await operatorAccount(operatorEmail, 'en', PASSWORD);
    markOperator(operator.id);
    await operatorAccount(personEmail, 'en', PASSWORD);
    await askSupport(await liveSession(personEmail, PASSWORD), 'how_to', QUESTION);
  });
  await step('The weekly job runs', async () => {
    const summary = await runSupportWeekly();
    expect(summary.sent).toBeGreaterThanOrEqual(1);
  });
  await step('Open the operator\'s mail: the week\'s numbers, each beside the week before, and none of the question', async () => {
    const mail = await mailTo(operatorEmail, 'support-weekly');
    expect(mail.subject).toMatch(/^Support numbers · /);
    for (const row of ['Opened', 'Within promise', 'P1 median first reply', 'Threads per active customer', 'Cost per active customer', 'Fix · guide · answer']) expect(mail.text).toContain(`${row}: `);
    expect(mail.text).toContain(' · was ');
    expect(mail.text).not.toContain('5521');
    expect(mail.text).not.toContain('expense');
  });
  await step('The weekly job runs again: no second mail', async () => {
    await runSupportWeekly();
    expect((await outbox(operatorEmail)).filter((m) => m.template === 'support-weekly')).toHaveLength(1);
  });
});

// ---- MUT-1385 (S1d): Operator › Messages, the console's desk -----------------------------------------------------------

/** An operator (the mark set in the QA database: support writes need no passkey step-up) signed in on the page, in English. */
async function deskOperator(page: Page, name: string): Promise<{ id: string; email: string }> {
  const email = address(name);
  const { id } = await operatorAccount(email, 'en', PASSWORD);
  markOperator(id);
  await chooseLanguage(page, 'en');
  await signInThroughForm(page, email, PASSWORD, 'en');
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}$/);
  return { id, email };
}

/** A person with an account asks for help over the API, as the app does: their session and the thread. */
async function personAsks(name: string, category: string, body: string): Promise<{ email: string; session: string; thread: { id: string; replyBy: string } }> {
  const email = address(name);
  await operatorAccount(email, 'en', PASSWORD);
  const session = await liveSession(email, PASSWORD);
  return { email, session, thread: await askSupport(session, category, body) };
}

const queueRow = (page: Page, threadId: string) => page.locator('.hp-operator-support-row').filter({ has: page.locator(`a[href*="/operator/support/${threadId}"]`) });
const threadDrawer = (page: Page, title: string) => page.getByRole('dialog', { name: title });

test('An operator opens a thread from the queue, adds a note, inserts a saved reply and sends it; the person gets it in the app and by email', { tag: '@portal-selfservice.support.operator-reply' }, async ({ page, step }) => {
  const asked = await step('A person asks how to add an expense', () => personAsks('desk-reply-person', 'how_to', QUESTION));
  await step('The operator signs in and opens Operator › Messages', async () => {
    await deskOperator(page, 'desk-reply-operator');
    await page.goto('/operator/support');
    await expect(page.getByRole('link', { name: /^Messages/ })).toHaveAttribute('aria-current', 'page');
    const row = queueRow(page, asked.thread.id);
    await expect(row).toContainText('How do I…');
    await expect(row).toContainText('Unassigned');
    await expect(row).toContainText(/Reply by .*\d\d:\d\d/);
  });
  const dialog = threadDrawer(page, 'How do I…');
  await step('Open the thread', async () => {
    await queueRow(page, asked.thread.id).getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/operator/support/${asked.thread.id}$`));
    await expect(dialog.getByText(QUESTION)).toBeVisible();
    await expect(dialog.getByRole('region', { name: 'Context' })).toBeVisible();
    await expect(dialog.getByRole('region', { name: 'Account' }).getByRole('link', { name: 'Open account' })).toBeVisible();
  });
  await step('Add a note', async () => {
    await dialog.getByRole('radio', { name: 'Note' }).click();
    await dialog.getByRole('textbox', { name: 'Message' }).fill('Second time this week');
    await dialog.getByRole('button', { name: 'Add note' }).click();
    await expect(dialog.locator('[data-kind="note"]').getByText('Second time this week')).toBeVisible();
  });
  await step('Add a saved reply in Desk settings, insert it, and send', async () => {
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Desk settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Desk settings' });
    const replies = settings.getByRole('region', { name: 'Saved replies' });
    const title = `Add an expense ${Date.now()}`;
    await replies.getByRole('textbox', { name: 'Title' }).fill(title);
    await replies.getByRole('textbox', { name: 'English' }).fill('From Expenses, press Add.');
    await replies.getByRole('button', { name: 'Add' }).click();
    await expect(replies.getByText(title)).toBeVisible();
    await settings.getByRole('button', { name: 'Close', exact: true }).click();
    await queueRow(page, asked.thread.id).getByRole('link').click();
    await dialog.getByRole('radio', { name: 'Reply' }).click();
    await dialog.getByRole('combobox', { name: 'Saved replies' }).selectOption({ label: title });
    await expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveValue('From Expenses, press Add.');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(dialog.getByText('Sent in app and by email')).toBeVisible();
    await expect(dialog.getByText('Waiting on person')).toBeVisible();
  });
  await step('The person sees the reply and not the note; the reply mail reaches them', async () => {
    const view = await supportThreadOf(asked.session, asked.thread.id);
    expect(view.messages.at(-1)).toMatchObject({ from: 'staff', body: 'From Expenses, press Add.' });
    expect(view.messages.some((m) => m.body === 'Second time this week')).toBe(false);
    await mailTo(asked.email, 'support-reply');
  });
});

test('Closing a thread asks how it ended, and a closed thread can be reopened', { tag: '@portal-selfservice.support.operator-close-outcome' }, async ({ page, step }) => {
  const asked = await step('A person asks a question and the operator opens it', async () => {
    const result = await personAsks('desk-close-person', 'how_to', QUESTION);
    await deskOperator(page, 'desk-close-operator');
    await page.goto(`/operator/support/${result.thread.id}`);
    return result;
  });
  const dialog = threadDrawer(page, 'How do I…');
  await step('Press Close thread…', async () => {
    await dialog.getByRole('button', { name: 'Close thread…' }).click();
    await expect(dialog.getByRole('radiogroup', { name: 'How did it end?' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close thread', exact: true })).toBeDisabled();
  });
  await step('Choose Answered and close', async () => {
    await dialog.getByRole('radio', { name: 'Answered' }).check();
    await dialog.getByRole('button', { name: 'Close thread', exact: true }).click();
    await expect(dialog.getByText('Closed · Answered')).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveCount(0);
  });
  await step('Close the drawer and choose Closed above the queue', async () => {
    // The thread drawer covers the queue's filters, so it closes first (a person does the same).
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(queueRow(page, asked.thread.id)).toHaveCount(0);
    await page.getByRole('button', { name: 'Closed', exact: true }).click();
    await expect(queueRow(page, asked.thread.id)).toContainText('Closed · Answered');
  });
  await step('Open the closed thread and reopen it', async () => {
    await queueRow(page, asked.thread.id).locator('a').first().click();
    await dialog.getByRole('button', { name: 'Reopen' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Message' })).toBeVisible();
  });
});

test('A thread close to its reply-by says how long is left, and a late one by how much', { tag: '@portal-selfservice.support.due-soon-flag' }, async ({ page, step }) => {
  const threads = await step('Two people ask; one thread is 20 minutes from its reply-by, the other 30 minutes past it', async () => {
    const soon = await personAsks('desk-soon-person', 'how_to', QUESTION);
    const late = await personAsks('desk-late-person', 'billing', QUESTION);
    seedSupportReplyBy(soon.thread.id, 20);
    seedSupportReplyBy(late.thread.id, -30);
    return { soon: soon.thread.id, late: late.thread.id };
  });
  await step('The operator opens Operator › Messages', async () => {
    await deskOperator(page, 'desk-clock-operator');
    await page.goto('/operator/support');
    await expect(page.getByRole('link', { name: /^Messages · \d+$/ })).toBeVisible();
    await expect(queueRow(page, threads.soon)).toHaveAttribute('data-due', 'due_soon');
    await expect(queueRow(page, threads.soon)).toContainText(/0 h (1\d|20) m left/);
    await expect(queueRow(page, threads.late)).toHaveAttribute('data-due', 'late');
    await expect(queueRow(page, threads.late)).toContainText(/Late by 0 h (3\d) m/);
  });
});

test('An account security question is P1 and shows the incident procedure; Take makes the operator its owner', { tag: '@portal-selfservice.support.p1-security-link' }, async ({ page, step }) => {
  const asked = await step('A person asks about their account\'s security', () => personAsks('desk-p1-person', 'security', 'Someone signed in from another country'));
  const dialog = threadDrawer(page, 'Account security');
  await step('The operator filters the queue to P1 and opens the thread', async () => {
    await deskOperator(page, 'desk-p1-operator');
    await page.goto('/operator/support');
    await page.getByRole('radio', { name: 'P1' }).click();
    await expect(page).toHaveURL(/filter=p1/);
    await expect(queueRow(page, asked.thread.id)).toContainText('P1');
    await queueRow(page, asked.thread.id).getByRole('link').click();
    await expect(dialog.getByRole('combobox', { name: 'Priority' })).toHaveValue('P1');
    await expect(dialog.getByText(/Incident procedure/)).toBeVisible();
  });
  await step('Press Take', async () => {
    await dialog.getByRole('button', { name: 'Take' }).click();
    await expect(dialog.getByRole('button', { name: 'Unassign' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('radio', { name: 'Mine' }).click();
    await expect(queueRow(page, asked.thread.id)).toBeVisible();
  });
});

test('Draft puts an AI draft in the reply box with its sources; the reply sent from it is marked as drafted', { tag: '@portal-selfservice.support.ai-draft' }, async ({ page, step }) => {
  const DRAFT_TEXT = 'From Expenses, press Add, then photograph the receipt.';
  let refuse = false;
  // The QA API has no model key: the draft route answers here as MUT-1244's server does.
  await page.route(/\/v1\/operator\/support\/threads\/[0-9a-f-]+\/draft$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(refuse ? { text: null, sources: [], refused: 'tax_advice', locale: 'en' } : { text: DRAFT_TEXT, sources: [{ guideId: 'issue-first-invoice', title: 'Issue your first invoice' }], refused: null, locale: 'en' }) }),
  );
  const asked = await step('A person asks how to add an expense and the operator opens it', async () => {
    const result = await personAsks('desk-draft-person', 'how_to', QUESTION);
    await deskOperator(page, 'desk-draft-operator');
    await page.goto(`/operator/support/${result.thread.id}`);
    return result;
  });
  const dialog = threadDrawer(page, 'How do I…');
  await step('Press Draft', async () => {
    await dialog.getByRole('button', { name: 'Draft' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveValue(DRAFT_TEXT);
    await expect(dialog.getByRole('button', { name: 'Issue your first invoice' })).toBeVisible();
    expect((await supportThreadOf(asked.session, asked.thread.id)).messages).toHaveLength(1);
  });
  await step('Send the draft', async () => {
    const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/v1/operator/support/threads/${asked.thread.id}/messages`));
    await dialog.getByRole('button', { name: 'Send' }).click();
    expect((await sent).postDataJSON()).toEqual({ kind: 'reply', body: DRAFT_TEXT, draftUsed: true });
    await expect(dialog.getByText('Sent in app and by email')).toBeVisible();
    expect((await supportThreadOf(asked.session, asked.thread.id)).messages.at(-1)).toMatchObject({ from: 'staff', body: DRAFT_TEXT });
  });
  await step('Press Draft on a question it must refuse', async () => {
    refuse = true;
    await dialog.getByRole('button', { name: 'Draft' }).click();
    await expect(dialog.getByText('No draft: tax advice.')).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveValue('');
  });
});
