import { test, expect } from '../../support/qa';
import { address, isoWeekNow, liveSession, mailOffPage, operatorAccount, outbox, putMailPref, runWeeklyGuide, runWeeklyGuideJob, seedGuideSent, setAccountAge } from '../../support/selfService';

/**
 * MUT-2053 (epic MUT-2048): the weekly guide's run, over the live API and Postgres. The order is approved (MUT-2055), so the
 * real run mails the due owners and the dry run is where the choice shows first.
 */
const PASSWORD = 'a long enough passphrase';

test('The weekly guide: who gets which guide, every way out, and nobody is mailed before the order is approved', { tag: '@portal-selfservice.weekly-guide.job' }, async ({ step }) => {
  const owner = async (label: string, marketingEmail = true) => {
    const email = address(`guide-${label}`);
    const { id } = await operatorAccount(email, 'ar', PASSWORD, 'Nour Haddad', { marketingEmail });
    const cookie = await liveSession(email, PASSWORD);
    setAccountAge(id, 14);
    return { id, email, cookie };
  };
  const [first, noAnswer, off, second, thisWeek] = [await owner('first'), await owner('no-answer', false), await owner('off'), await owner('second'), await owner('this-week')];
  await putMailPref(off.cookie, 'weeklyGuide', false);
  seedGuideSent(second.id, '2020-W01', 'scan');
  seedGuideSent(thisWeek.id, isoWeekNow(), 'scan');
  const rowsOf = async () => {
    const { text, run } = await runWeeklyGuide(true);
    expect(text).not.toContain('@');
    return (id: string) => run.rows.find((r) => r.userId === id);
  };

  await step('The operator’s dry run: the first guide for one, another for who already got it, a reason for the rest', async () => {
    const row = await rowsOf();
    expect(row(first.id)).toMatchObject({ action: 'send', guideId: 'scan-a-receipt', locale: 'ar', outcome: null });
    expect(row(second.id)).toMatchObject({ action: 'send' });
    expect(row(second.id)?.guideId).not.toBe('scan-a-receipt');
    expect(row(noAnswer.id)).toMatchObject({ action: 'skip', skip: 'no-consent' });
    expect(row(off.id)).toMatchObject({ action: 'skip', skip: 'opted-out' });
    expect(row(thisWeek.id)).toMatchObject({ action: 'skip', skip: 'already-sent' });
  });

  await step('Stop all marketing mail from the mail’s link: passed over for no-consent; back on: due again', async () => {
    expect(await mailOffPage(first.id, 'marketing-off')).toEqual({ on: false });
    expect((await rowsOf())(first.id)).toMatchObject({ skip: 'no-consent' });
    expect(await mailOffPage(first.id, 'category', { category: 'productNews', on: true })).toMatchObject({ on: true });
    expect((await rowsOf())(first.id)).toMatchObject({ action: 'send' });
  });

  await step('The real run, from the Sunday job: the first owner gets the first guide in Arabic, and the owner who already got it gets another', async () => {
    expect(await runWeeklyGuideJob()).toMatchObject({ skipped: null });
    const mail = (await outbox(first.email)).filter((m) => m.template === 'weekly-guide');
    expect(mail).toHaveLength(1);
    expect(mail[0]!.subject).toBe('امسح إيصالًا في ثوانٍ');
    expect((await outbox(second.email)).filter((m) => m.template === 'weekly-guide')).toHaveLength(1);
    for (const { email } of [noAnswer, off, thisWeek]) expect((await outbox(email)).filter((m) => m.template === 'weekly-guide')).toEqual([]);
  });
});
