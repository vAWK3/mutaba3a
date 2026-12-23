import { describe, expect, it } from 'vitest';
import type { Mailer, SendInput } from '../../email/ports.js';
import { renderMail } from '../../email/templates/index.js';
import type { MailTemplateId } from '../../email/ports.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { NOTICE_MAX_TITLES, planNotice, reviewItemLink, runReviewNotices, type OpenItemFact } from '../notify.js';
import { addVersion, createReview, decideAsReviewer, markSeen, recordMeetingAnswer, setReviewerRole } from '../service.js';

/** MUT-2259 AC3-AC5: one mail a day at 08:00 Jerusalem, none on Saturday, one reminder after three days. Winter: UTC+2. */
const at = (iso: string) => new Date(iso);
const fact = (over: Partial<OpenItemFact> = {}): OpenItemFact => ({ id: 'a', title: { he: 'פיקדון', en: 'Deposit' }, group: 1, openedAt: at('2026-12-21T14:30:00Z'), reason: 'new_item', seenAt: null, ...over });

describe('planNotice (MUT-2259)', () => {
  it('sends in 08:00–09:00 Jerusalem only', () => {
    expect(planNotice({ now: at('2026-12-22T06:00:00Z'), items: [fact()], last: null })).toMatchObject({ send: true, reason: 'new_item', day: '2026-12-22' });
    expect(planNotice({ now: at('2026-12-22T06:59:00Z'), items: [fact()], last: null }).send).toBe(true);
    expect(planNotice({ now: at('2026-12-22T05:59:00Z'), items: [fact()], last: null })).toEqual({ send: false, why: 'outside_window' });
    expect(planNotice({ now: at('2026-12-22T07:00:00Z'), items: [fact()], last: null })).toEqual({ send: false, why: 'outside_window' });
  });

  it('never on Saturday; Friday morning is before 14:00 and goes', () => {
    expect(planNotice({ now: at('2026-12-26T06:10:00Z'), items: [fact()], last: null })).toEqual({ send: false, why: 'shabbat' });
    expect(planNotice({ now: at('2026-12-25T06:10:00Z'), items: [fact()], last: null }).send).toBe(true);
  });

  it('nothing open, nothing sent', () => {
    expect(planNotice({ now: at('2026-12-22T06:10:00Z'), items: [], last: null })).toEqual({ send: false, why: 'nothing_open' });
  });

  it('at most one a day', () => {
    const last = { at: at('2026-12-22T06:00:00Z'), reason: 'new_item' as const };
    expect(planNotice({ now: at('2026-12-22T06:50:00Z'), items: [fact({ openedAt: at('2026-12-22T06:20:00Z') })], last })).toEqual({ send: false, why: 'already_today' });
  });

  it('only for an item opened since the last mail and not opened by him since', () => {
    const last = { at: at('2026-12-21T06:00:00Z'), reason: 'new_item' as const };
    expect(planNotice({ now: at('2026-12-22T06:00:00Z'), items: [fact({ openedAt: at('2026-12-20T10:00:00Z') })], last })).toEqual({ send: false, why: 'nothing_new' });
    expect(planNotice({ now: at('2026-12-22T06:00:00Z'), items: [fact({ seenAt: at('2026-12-21T15:00:00Z') })], last })).toEqual({ send: false, why: 'nothing_new' });
    expect(planNotice({ now: at('2026-12-22T06:00:00Z'), items: [fact({ reason: 'meeting_answer', group: 0 })], last })).toMatchObject({ send: true, reason: 'meeting_answer' });
  });

  it('one reminder when an item has waited three days, then none until something new', () => {
    const items = [fact({ openedAt: at('2026-12-18T10:00:00Z'), seenAt: at('2026-12-18T11:00:00Z') })];
    const first = { at: at('2026-12-19T06:00:00Z'), reason: 'new_item' as const };
    expect(planNotice({ now: at('2026-12-21T06:00:00Z'), items, last: first })).toEqual({ send: false, why: 'nothing_new' });
    expect(planNotice({ now: at('2026-12-22T06:00:00Z'), items, last: first })).toMatchObject({ send: true, reason: 'reminder' });
    const reminded = { at: at('2026-12-22T06:00:00Z'), reason: 'reminder' as const };
    expect(planNotice({ now: at('2026-12-28T06:00:00Z'), items, last: reminded })).toEqual({ send: false, why: 'nothing_new' });
  });

  it('lists To confirm first, then questions, then pages, newest first', () => {
    const plan = planNotice({
      now: at('2026-12-22T06:00:00Z'),
      items: [fact({ id: 'page', group: 2 }), fact({ id: 'q-old', openedAt: at('2026-12-20T10:00:00Z') }), fact({ id: 'q-new' }), fact({ id: 'confirm', group: 0, reason: 'meeting_answer' })],
      last: null,
    });
    expect(plan.send && plan.items.map((i) => i.id)).toEqual(['confirm', 'q-new', 'q-old', 'page']);
  });
});

describe('review-open mail (MUT-2259 AC1, AC2)', () => {
  const vars = { count: 10, titles: ['פיקדון', 'שיק חוזר'], more: 8, link: 'https://portal.test/client-books/reviews?item=x', offLink: 'https://portal.test/mail-off?mail=accountant-notices#t' };
  it.each(['he', 'ar', 'en'] as const)('names the count only in the subject, titles in the body, one button (%s)', (locale) => {
    const mail = renderMail('review-open', locale, vars);
    expect(mail.subject).toContain('10');
    expect(mail.subject).not.toContain('פיקדון');
    expect(mail.text).toContain('פיקדון');
    expect(mail.text).toContain('+ 8');
    expect(mail.html).toContain(vars.link);
    expect(mail.text).toContain('mail-off?mail=accountant-notices');
  });

  it('says questions when every open item is one, with the Arabic counted noun', () => {
    const q = (count: number, locale: 'he' | 'ar' | 'en') => renderMail('review-open', locale, { ...vars, count, allQuestions: true }).subject;
    expect(q(3, 'en')).toBe('3 questions from MTB3A');
    expect(q(1, 'en')).toBe('1 question from MTB3A');
    expect(q(4, 'he')).toBe('4 שאלות מ-MTB3A');
    expect([1, 2, 3, 10, 11].map((n) => q(n, 'ar'))).toEqual(['1 سؤال من متابعة', '2 سؤالان من متابعة', '3 أسئلة من متابعة', '10 أسئلة من متابعة', '11 سؤالًا من متابعة']);
    expect(renderMail('review-open', 'en', vars).subject).toBe('10 to review from MTB3A');
  });
});

function recordingMailer(): Mailer & { sent: SendInput<MailTemplateId>[] } {
  const sent: SendInput<MailTemplateId>[] = [];
  const keys = new Set<string>();
  return {
    kind: 'memory' as Mailer['kind'],
    sent,
    async send(input) {
      if (input.idempotencyKey && keys.has(input.idempotencyKey)) return { status: 'duplicate' };
      if (input.idempotencyKey) keys.add(input.idempotencyKey);
      sent.push(input as SendInput<MailTemplateId>);
      return { status: 'sent', id: String(sent.length) };
    },
  };
}

describe('runReviewNotices (MUT-2259)', () => {
  async function setup() {
    const store = new MemoryLedgerStore();
    let clock = at('2026-12-21T14:30:00Z');
    const deps = { store, now: () => clock };
    const person = async (name: string, locale: 'he' | 'ar' | 'en') =>
      (await store.users.create({ email: `${name}@review.test`, displayName: name, passwordHash: null, locale, personal: { name: 'Personal', slug: `p-${name}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: clock })).user.id;
    const operator = await person('basel', 'en');
    const reviewer = await person('samer', 'he');
    await setReviewerRole(deps, { userId: reviewer, on: true, operatorUserId: operator });
    const op = { kind: 'operator' as const, userId: operator };
    const mailer = recordingMailer();
    const events: Record<string, unknown>[] = [];
    const run = (now: string, deskOnForAll = false) => {
      clock = at(now);
      return runReviewNotices({ store, mailer, logger: { info: () => {}, warn: () => {} }, events: { info: (f) => events.push(f) }, now: clock, origin: 'https://portal.test/', pepper: 'pepper-for-tests-only-0123456789', deskOnForAll });
    };
    const question = async (title: string) => {
      const r = await createReview(deps, { kind: 'question', title: { he: title }, body: { he: 'גוף' }, reviewerUserId: reviewer, via: 'operator' }, op);
      if (!r.ok) throw new Error(r.refusal.refused);
      return r.state;
    };
    return { store, deps, run, mailer, events, reviewer, operator, op, question, tick: (iso: string) => (clock = at(iso)) };
  }

  it('mails the reviewer once in the morning, in his language, opening the first item', async () => {
    const { run, mailer, events, question, reviewer } = await setup();
    const q = await question('פיקדון');
    expect((await run('2026-12-21T20:00:00Z')).sent).toBe(0);
    expect((await run('2026-12-22T06:05:00Z')).sent).toBe(1);
    expect((await run('2026-12-22T06:15:00Z')).sent).toBe(0);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ template: 'review-open', locale: 'he', idempotencyKey: `review_open:${reviewer}:2026-12-22`, vars: { count: 1, allQuestions: true, titles: ['פיקדון'], more: 0, link: reviewItemLink('https://portal.test', q.item.id) } });
    expect(mailer.sent[0]!.headers).toHaveProperty('List-Unsubscribe');
    expect(events).toEqual([{ event: 'review_notice_sent', reason: 'new_item', open: 1 }]);
  });

  it('says nothing when nothing is open', async () => {
    const { run, mailer } = await setup();
    await run('2026-12-22T06:05:00Z');
    expect(mailer.sent).toHaveLength(0);
  });

  it('mails again for a meeting answer, not for an item he already opened', async () => {
    const { store, deps, run, mailer, events, question, operator, reviewer, tick } = await setup();
    const q1 = await question('ראשון');
    await run('2026-12-22T06:05:00Z');
    tick('2026-12-22T10:00:00Z');
    const q2 = await question('שני');
    await markSeen(deps, q2.item.id, reviewer);
    expect((await run('2026-12-23T06:05:00Z')).sent).toBe(0);
    tick('2026-12-23T18:00:00Z');
    await recordMeetingAnswer(deps, q1.item.id, { versionId: q1.versions[0]!.id, text: 'כן', saidOn: '2026-12-23' }, operator);
    expect((await run('2026-12-24T06:05:00Z')).sent).toBe(1);
    expect(events.at(-1)).toEqual({ event: 'review_notice_sent', reason: 'meeting_answer', open: 2 });
    expect(mailer.sent.at(-1)!.vars).toMatchObject({ count: 2, link: reviewItemLink('https://portal.test', q1.item.id) });
    expect(await store.reviewDesk.lastNotice(reviewer)).toMatchObject({ action: 'notice_sent', metadata: { reviewerUserId: reviewer, reason: 'meeting_answer', open: 2 } });
  });

  it('lists eight titles and counts the rest', async () => {
    const { run, mailer, question } = await setup();
    for (let i = 0; i < NOTICE_MAX_TITLES + 2; i++) await question(`שאלה ${i}`);
    await run('2026-12-22T06:05:00Z');
    expect(mailer.sent[0]!.vars).toMatchObject({ count: NOTICE_MAX_TITLES + 2, more: 2 });
    expect((mailer.sent[0]!.vars as { titles: string[] }).titles).toHaveLength(NOTICE_MAX_TITLES);
  });

  it('nothing for a reviewer whose desk is off (no grant, REVIEW_DESK off)', async () => {
    const { store, run, mailer, question, reviewer } = await setup();
    await question('פיקדון');
    await store.features.revoke({ userId: reviewer, feature: 'review_desk', at: at('2026-12-21T15:00:00Z'), audit: [] });
    await run('2026-12-22T06:05:00Z');
    expect(mailer.sent).toHaveLength(0);
    await run('2026-12-22T06:15:00Z', true);
    expect(mailer.sent).toHaveLength(1);
  });

  it('nothing for a reviewer who turned accountant notices off', async () => {
    const { store, mailer, question, reviewer } = await setup();
    await question('פיקדון');
    const users = { getById: async (id: string) => ({ ...(await store.users.getById(id))!, mailPrefs: { accountantNotices: 'OFF' } }) };
    const off = { reviewDesk: store.reviewDesk, features: store.features, users } as never;
    await runReviewNotices({ store: off, mailer, logger: { info: () => {}, warn: () => {} }, events: { info: () => {} }, now: at('2026-12-22T06:05:00Z'), origin: 'https://portal.test', pepper: 'pepper-for-tests-only-0123456789', deskOnForAll: true });
    expect(mailer.sent).toHaveLength(0);
    void reviewer;
  });

  it('a decided item is no longer open, so the count drops', async () => {
    const { deps, run, mailer, question, reviewer } = await setup();
    const q1 = await question('ראשון');
    await question('שני');
    await decideAsReviewer(deps, q1.item.id, { versionId: q1.versions[0]!.id, outcome: 'answered', text: 'כן' }, reviewer);
    await run('2026-12-22T06:05:00Z');
    expect(mailer.sent[0]!.vars).toMatchObject({ count: 1 });
  });

  it('a new version reopens a page and mails with reason new_version', async () => {
    const { deps, run, events, op, reviewer, operator } = await setup();
    void operator;
    const r = await createReview(deps, { kind: 'content', contentKind: 'help_page', title: { he: 'מספר הקצאה' }, body: { he: 'v1' }, contextUrl: 'https://mtb3a.com/help/allocation-number', reviewerUserId: reviewer, via: 'operator' }, op);
    if (!r.ok) throw new Error(r.refusal.refused);
    await run('2026-12-22T06:05:00Z');
    await run('2026-12-22T15:00:00Z'); // outside the window: mails nothing, moves the clock to the afternoon
    await decideAsReviewer(deps, r.state.item.id, { versionId: r.state.versions[0]!.id, outcome: 'changes_asked', text: 'שנה' }, reviewer);
    await addVersion(deps, r.state.item.id, { body: { he: 'v2' }, whatChanged: { he: 'תיקון' } }, op);
    await run('2026-12-23T06:05:00Z');
    expect(events.at(-1)).toEqual({ event: 'review_notice_sent', reason: 'new_version', open: 1 });
  });
});
