import { test, expect } from '../../support/qa';
import { address, askSupport, liveSession, markOperator, operatorAccount, outbox, mailTo, runSupportSweep, seedSupportReplyBy } from '../../support/selfService';

/**
 * MUT-1374 (ADR-474): the support desk's mail and sweep on the live dev API (support/selfservice-live.mjs): no portal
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
