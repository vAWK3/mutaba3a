import { describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import type { LedgerStore, MailSendRecord } from '../ports.js';

/**
 * MUT-2052 storage contract (ADR-745): a campaign mail is recorded once per id, a click once per link (a person's click takes
 * the place of a scanner's), a conversion closes once, the counts are people, 13-month-old rows and an erased person's go.
 * Run against both stores. `mail` is unique per test: the counts and the open list are the whole store's.
 */
const DAY = 86_400_000;
const WINDOW = 7;

export function describeLedgerStoreMailMeasurementContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2033, 0, 1 + Math.floor(Math.random() * 200), 9, 0, 0));
  const later = (ms: number) => new Date(T0.getTime() + ms);

  async function personIn(store: LedgerStore) {
    const { user } = await store.users.create({
      email: `mail-${unique()}@shop${unique()}.ps`,
      displayName: 'Rana',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
      locale: 'ar',
      personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: T0,
    });
    return user;
  }
  const sendTo = (userId: string, mail: string, over: Partial<MailSendRecord> = {}) => ({ id: crypto.randomUUID(), userId, mail, campaign: '2033-01', feature: null as string | null, locale: 'ar', sentAt: T0, ...over });
  const rowsOf = async (store: LedgerStore, mail: string) => (await store.mailMeasurement.measurement(WINDOW)).filter((r) => r.mail === mail);
  const openOf = async (store: LedgerStore, mail: string) => {
    const found: MailSendRecord[] = [];
    let after: string | null = null;
    for (;;) {
      const page = await store.mailMeasurement.openConversions({ after, limit: 2 });
      if (page.length === 0) return found.filter((s) => s.mail === mail);
      found.push(...page);
      after = page[page.length - 1]!.id;
    }
  };

  describe(`${name} LedgerStore mail measurement contract (MUT-2052)`, () => {
    it('records a send once per id, and none for a person who is gone', async () => {
      const store = await makeStore();
      const user = await personIn(store);
      const send = sendTo(user.id, unique(), { feature: 'scan' });
      expect(await store.mailMeasurement.recordMailSend(send)).toBe(true);
      expect(await store.mailMeasurement.recordMailSend({ ...send, campaign: 'other' })).toBe(false);
      expect(await store.mailMeasurement.sendOf(send.id)).toEqual({ ...send, convertedAt: null, conversionClosedAt: null, optedOutAt: null });
      expect(await store.mailMeasurement.recordMailSend(sendTo(crypto.randomUUID(), unique()))).toBe(false);
      expect(await store.mailMeasurement.sendOf(crypto.randomUUID())).toBeNull();
    });

    it('a click counts once per link; a later real click replaces a scanner’s, never the other way round', async () => {
      const store = await makeStore();
      const user = await personIn(store);
      const mail = unique();
      const send = sendTo(user.id, mail);
      await store.mailMeasurement.recordMailSend(send);
      const click = (linkId: string, prefetch: boolean, ms: number) => store.mailMeasurement.recordClick({ sendId: send.id, linkId, at: later(ms), prefetch });
      expect(await click('1', true, 1_000)).toBe('new');
      expect(await click('1', true, 2_000)).toBe('repeat');
      expect((await rowsOf(store, mail))[0]).toMatchObject({ sent: 1, clicked: 0 });
      expect(await click('1', false, 90_000)).toBe('new');
      expect(await click('1', false, 95_000)).toBe('repeat');
      expect(await click('1', true, 96_000)).toBe('repeat');
      expect(await click('2', false, 97_000)).toBe('new');
      expect((await rowsOf(store, mail))[0]).toMatchObject({ sent: 1, clicked: 1 });
      expect(await store.mailMeasurement.recordClick({ sendId: crypto.randomUUID(), linkId: '1', at: T0, prefetch: false })).toBe('repeat');
    });

    it('lists open conversions a page at a time; converting or closing takes a send off the list, once', async () => {
      const store = await makeStore();
      const user = await personIn(store);
      const mail = unique();
      const [a, b, c, plain] = [sendTo(user.id, mail, { feature: 'scan' }), sendTo(user.id, mail, { feature: 'portal' }), sendTo(user.id, mail, { feature: 'claude' }), sendTo(user.id, mail)];
      for (const send of [a, b, c, plain]) await store.mailMeasurement.recordMailSend(send);
      expect((await openOf(store, mail)).map((s) => s.id).sort()).toEqual([a.id, b.id, c.id].sort());
      expect(await store.mailMeasurement.markConverted(a.id, later(DAY))).toBe(true);
      expect(await store.mailMeasurement.markConverted(a.id, later(2 * DAY))).toBe(false);
      await store.mailMeasurement.closeConversion(a.id, later(2 * DAY));
      await store.mailMeasurement.closeConversion(b.id, later(8 * DAY));
      expect(await store.mailMeasurement.markConverted(b.id, later(9 * DAY))).toBe(false);
      expect(await store.mailMeasurement.sendOf(a.id)).toMatchObject({ convertedAt: later(DAY), conversionClosedAt: null });
      expect(await store.mailMeasurement.sendOf(b.id)).toMatchObject({ convertedAt: null, conversionClosedAt: later(8 * DAY) });
      expect((await openOf(store, mail)).map((s) => s.id)).toEqual([c.id]);
      expect(await store.mailMeasurement.sentFeatures(user.id, mail)).toEqual(['claude', 'portal', 'scan']);
      expect(await store.mailMeasurement.sentFeatures(user.id, unique())).toEqual([]);
    });

    it('counts people per mail and campaign, bounces and mail opt-outs only within the days after each send', async () => {
      const store = await makeStore();
      const mail = unique();
      const [bounced, left, leftLate, switchedOff] = [await personIn(store), await personIn(store), await personIn(store), await personIn(store)];
      for (const user of [bounced, left, leftLate, switchedOff]) await store.mailMeasurement.recordMailSend(sendTo(user.id, mail));
      await store.mailMeasurement.recordMailSend(sendTo(left.id, mail, { campaign: '2033-02', sentAt: later(30 * DAY) }));
      await store.email.suppress({ email: bounced.email, reason: 'HARD_BOUNCE', eventId: unique(), at: later(60_000) });
      const no = (userId: string, source: 'unsubscribe' | 'settings', at: Date) => store.consents.recordWithHistory({ userId, consentId: 'marketing_email', version: 1, choice: 'no', source, surface: 'email', at });
      await no(left.id, 'unsubscribe', later(2 * DAY));
      await no(leftLate.id, 'unsubscribe', later(8 * DAY));
      await no(switchedOff.id, 'settings', later(DAY));
      expect(await rowsOf(store, mail)).toEqual([
        { mail, campaign: '2033-02', sent: 1, bounced: 0, clicked: 0, converted: 0, optedOut: 0, lastSentAt: later(30 * DAY) },
        { mail, campaign: '2033-01', sent: 4, bounced: 1, clicked: 0, converted: 0, optedOut: 1, lastSentAt: T0 },
      ]);
    });

    it('MUT-2053: a mail turned off from the mail is dated once, on the person’s last send of it, and counts within the days', async () => {
      const store = await makeStore();
      const mail = unique();
      const [stopped, tooLate] = [await personIn(store), await personIn(store)];
      const first = sendTo(stopped.id, mail, { campaign: '2033-W01' });
      const last = sendTo(stopped.id, mail, { campaign: '2033-W02', sentAt: later(7 * DAY) });
      for (const send of [first, last, sendTo(stopped.id, unique(), { sentAt: later(8 * DAY) }), sendTo(tooLate.id, mail, { campaign: '2033-W01' })]) await store.mailMeasurement.recordMailSend(send);
      await store.mailMeasurement.markOptedOut({ userId: stopped.id, mail, at: later(9 * DAY) });
      await store.mailMeasurement.markOptedOut({ userId: stopped.id, mail, at: later(10 * DAY) });
      await store.mailMeasurement.markOptedOut({ userId: tooLate.id, mail, at: later(8 * DAY) });
      await store.mailMeasurement.markOptedOut({ userId: crypto.randomUUID(), mail, at: later(8 * DAY) });
      expect(await store.mailMeasurement.sendOf(last.id)).toMatchObject({ optedOutAt: later(9 * DAY) });
      expect(await store.mailMeasurement.sendOf(first.id)).toMatchObject({ optedOutAt: null });
      expect(await rowsOf(store, mail)).toMatchObject([{ campaign: '2033-W02', sent: 1, optedOut: 1 }, { campaign: '2033-W01', sent: 2, optedOut: 0 }]);
    });

    it('prunes sends before a day with their clicks, and keeps the rest', async () => {
      const store = await makeStore();
      const user = await personIn(store);
      const mail = unique();
      // Far in the past, so no other test's rows are in reach.
      const old = sendTo(user.id, mail, { sentAt: new Date('2001-01-01T00:00:00Z') });
      const kept = sendTo(user.id, mail, { sentAt: new Date('2001-03-01T00:00:00Z') });
      for (const send of [old, kept]) {
        await store.mailMeasurement.recordMailSend(send);
        await store.mailMeasurement.recordClick({ sendId: send.id, linkId: '1', at: send.sentAt, prefetch: false });
      }
      expect(await store.mailMeasurement.prune(new Date('2001-02-01T00:00:00Z'))).toBe(1);
      expect(await store.mailMeasurement.sendOf(old.id)).toBeNull();
      expect(await rowsOf(store, mail)).toMatchObject([{ sent: 1, clicked: 1 }]);
      await store.mailMeasurement.prune(new Date('2001-04-01T00:00:00Z'));
    });

    it('erasing a person removes their sends and clicks', async () => {
      const store = await makeStore();
      const user = await personIn(store);
      const send = sendTo(user.id, unique());
      await store.mailMeasurement.recordMailSend(send);
      await store.mailMeasurement.recordClick({ sendId: send.id, linkId: '1', at: later(DAY), prefetch: false });
      const session = await store.sessions.create({ userId: user.id, tokenDigest: unique().padEnd(64, '0'), kind: 'cookie', at: T0, idleExpiresAt: later(DAY), absoluteExpiresAt: later(DAY), userAgent: null });
      await store.users.requestClosure({ userId: user.id, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = later(GRACE_MS + 1_000);
      await store.accountPurge.claim(user.id, due);
      await store.accountPurge.purge(user.id, due);
      expect(await store.users.getById(user.id)).toBeNull();
      expect(await store.mailMeasurement.sendOf(send.id)).toBeNull();
    });
  });
}
