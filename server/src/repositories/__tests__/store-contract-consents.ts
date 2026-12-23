import { describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import type { ConsentAnswerRecord, ConsentCountRecord, ConsentEventRecord, CreateUserInput, LedgerStore } from '../ports.js';

/**
 * MUT-1112 storage contract (ADR-386): a person's latest consent answer and the anonymous counters. A legacy answer only
 * fills an empty slot; a repeated answer changes nothing and counts nothing; a prompt answer counts once when new or
 * changed; a Settings answer never counts; device counts carry no person; the purge drops the answers and keeps the
 * counters. Run against both stores.
 */
export function describeLedgerStoreConsentsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2032, 0, 1 + Math.floor(Math.random() * 200), 9, 0, 0));
  const plus = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
  const userInput = (): CreateUserInput => ({
    email: `consent-${unique()}@shop${unique()}.ps`,
    displayName: 'Rana',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'ar',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });
  // Counters are shared by every test on a store, so each test uses a consent id of its own.
  const consentId = () => `test_${unique()}`;
  const answer = (userId: string, id: string, over: Partial<ConsentAnswerRecord> = {}): ConsentAnswerRecord => ({
    userId,
    consentId: id,
    version: 2,
    choice: 'yes',
    source: 'prompt',
    surface: 'ios',
    answeredAt: T0,
    ...over,
  });
  const countsOf = async (store: LedgerStore, id: string): Promise<Array<Omit<ConsentCountRecord, 'consentId'>>> =>
    (await store.consents.counts()).filter((c) => c.consentId === id).map((c) => ({ version: c.version, surface: c.surface, choice: c.choice, count: c.count }));

  describe(`${name} LedgerStore consents contract (MUT-1112)`, () => {
    it('stores a first answer and counts a prompt answer once', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const id = consentId();
      const first = await store.consents.recordAnswer(answer(user.id, id));
      expect(first).toEqual({ answer: answer(user.id, id), changed: true, counted: true });
      expect(await store.consents.answersOf(user.id)).toEqual([answer(user.id, id)]);
      expect(await countsOf(store, id)).toEqual([{ version: 2, surface: 'ios', choice: 'yes', count: 1 }]);
    });

    it('a repeated answer changes nothing and counts nothing, and keeps the first time', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const id = consentId();
      await store.consents.recordAnswer(answer(user.id, id));
      const again = await store.consents.recordAnswer(answer(user.id, id, { answeredAt: plus(5), surface: 'portal' }));
      expect(again).toEqual({ answer: answer(user.id, id), changed: false, counted: false });
      expect(await countsOf(store, id)).toEqual([{ version: 2, surface: 'ios', choice: 'yes', count: 1 }]);
    });

    it('a changed prompt answer replaces the row and counts under its own version, surface and choice', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const id = consentId();
      await store.consents.recordAnswer(answer(user.id, id, { version: 1, choice: 'no' }));
      const changed = await store.consents.recordAnswer(answer(user.id, id, { version: 2, choice: 'yes', surface: 'portal', answeredAt: plus(10) }));
      expect(changed.changed).toBe(true);
      expect(changed.counted).toBe(true);
      expect(await store.consents.answersOf(user.id)).toEqual([answer(user.id, id, { version: 2, choice: 'yes', surface: 'portal', answeredAt: plus(10) })]);
      expect(await countsOf(store, id)).toEqual([
        { version: 1, surface: 'ios', choice: 'no', count: 1 },
        { version: 2, surface: 'portal', choice: 'yes', count: 1 },
      ]);
    });

    it('a Settings answer is stored but never counted; changing only the source is a change', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const id = consentId();
      await store.consents.recordAnswer(answer(user.id, id, { choice: 'no' }));
      const off = await store.consents.recordAnswer(answer(user.id, id, { choice: 'no', source: 'settings', answeredAt: plus(1) }));
      expect(off).toMatchObject({ changed: true, counted: false });
      const on = await store.consents.recordAnswer(answer(user.id, id, { choice: 'yes', source: 'settings', answeredAt: plus(2) }));
      expect(on).toMatchObject({ changed: true, counted: false });
      expect((await store.consents.answersOf(user.id))[0]).toMatchObject({ choice: 'yes', source: 'settings' });
      expect(await countsOf(store, id)).toEqual([{ version: 2, surface: 'ios', choice: 'no', count: 1 }]);
    });

    it('a legacy answer fills only an empty slot and is never counted', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const id = consentId();
      const legacy = await store.consents.recordAnswer(answer(user.id, id, { version: 1, choice: 'no', source: 'legacy' }));
      expect(legacy).toMatchObject({ changed: true, counted: false });
      expect(await countsOf(store, id)).toEqual([]);

      const other = await store.users.create(userInput());
      await store.consents.recordAnswer(answer(other.user.id, id, { choice: 'yes' }));
      const late = await store.consents.recordAnswer(answer(other.user.id, id, { version: 1, choice: 'no', source: 'legacy', answeredAt: plus(3) }));
      expect(late).toEqual({ answer: answer(other.user.id, id, { choice: 'yes' }), changed: false, counted: false });
      expect(await store.consents.answersOf(other.user.id)).toEqual([answer(other.user.id, id, { choice: 'yes' })]);
    });

    it('two first answers racing count once', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const id = consentId();
      const results = await Promise.all([store.consents.recordAnswer(answer(user.id, id)), store.consents.recordAnswer(answer(user.id, id))]);
      expect(results.filter((r) => r.counted)).toHaveLength(1);
      expect(await countsOf(store, id)).toEqual([{ version: 2, surface: 'ios', choice: 'yes', count: 1 }]);
    });

    it('device counts carry no person, and add up', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const id = consentId();
      await store.consents.countAnswer({ consentId: id, version: 1, surface: 'android', choice: 'no' });
      await store.consents.countAnswer({ consentId: id, version: 1, surface: 'android', choice: 'no' });
      await store.consents.countAnswer({ consentId: id, version: 1, surface: 'ios', choice: 'yes' });
      expect(await countsOf(store, id)).toEqual([
        { version: 1, surface: 'android', choice: 'no', count: 2 },
        { version: 1, surface: 'ios', choice: 'yes', count: 1 },
      ]);
      expect(await store.consents.answersOf(user.id)).toEqual([]);
    });

    it('answers are each person’s own', async () => {
      const store = await makeStore();
      const a = await store.users.create(userInput());
      const b = await store.users.create(userInput());
      const id = consentId();
      await store.consents.recordAnswer(answer(a.user.id, id));
      expect(await store.consents.answersOf(b.user.id)).toEqual([]);
    });

    it('the purge drops the person’s answers and keeps the counters', async () => {
      const store = await makeStore();
      const created = await store.users.create(userInput());
      const id = consentId();
      await store.consents.recordAnswer(answer(created.user.id, id));
      const session = await store.sessions.create({ userId: created.user.id, tokenDigest: unique().padEnd(64, '0'), kind: 'cookie', at: T0, idleExpiresAt: plus(60), absoluteExpiresAt: plus(60), userAgent: null });
      await store.users.requestClosure({ userId: created.user.id, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = new Date(T0.getTime() + GRACE_MS + 1000);
      await store.accountPurge.claim(created.user.id, due);
      await store.accountPurge.purge(created.user.id, due);
      expect(await store.consents.answersOf(created.user.id)).toEqual([]);
      expect(await countsOf(store, id)).toEqual([{ version: 2, surface: 'ios', choice: 'yes', count: 1 }]);
    });

    // MUT-2318 (ADR-724): a consent with a history (marketing_email).
    const change = (userId: string, id: string, choice: 'yes' | 'no', at: Date, over: Partial<ConsentEventRecord> = {}): ConsentEventRecord => ({ userId, consentId: id, version: 1, choice, source: 'settings', surface: 'portal', at, ...over });

    it('MUT-2318: a change replaces the answer and appends one history row; the same choice again writes nothing; never counted', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const id = consentId();
      expect(await store.consents.recordWithHistory(change(user.id, id, 'yes', T0, { source: 'signup' }))).toMatchObject({ changed: true, answer: { choice: 'yes', source: 'signup' } });
      expect(await store.consents.recordWithHistory(change(user.id, id, 'yes', plus(1)))).toMatchObject({ changed: false, answer: { choice: 'yes', source: 'signup' } });
      expect(await store.consents.recordWithHistory(change(user.id, id, 'no', plus(2), { source: 'unsubscribe', surface: 'email' }))).toMatchObject({ changed: true });
      expect(await store.consents.answersOf(user.id)).toEqual([{ userId: user.id, consentId: id, version: 1, choice: 'no', source: 'unsubscribe', surface: 'email', answeredAt: plus(2) }]);
      expect(await store.consents.historyOf(user.id, id)).toEqual([change(user.id, id, 'yes', T0, { source: 'signup' }), change(user.id, id, 'no', plus(2), { source: 'unsubscribe', surface: 'email' })]);
      expect(await countsOf(store, id)).toEqual([]);
    });

    it('MUT-2375: a provisioner never replaces the person’s own answer; the person’s own always replaces a provisioner’s, the same choice included', async () => {
      const store = await makeStore();
      const recorder = (await store.users.create(userInput())).user.id;
      const { user } = await store.users.create(userInput());
      const id = consentId();
      const by = { source: 'by_accountant', recordedByUserId: recorder } as const;
      expect(await store.consents.recordWithHistory(change(user.id, id, 'yes', T0, by))).toMatchObject({ changed: true });
      expect(await store.consents.recordWithHistory(change(user.id, id, 'yes', plus(1), by))).toMatchObject({ changed: false });
      expect(await store.consents.recordWithHistory(change(user.id, id, 'yes', plus(2)))).toMatchObject({ changed: true, answer: { source: 'settings' } });
      expect(await store.consents.recordWithHistory(change(user.id, id, 'no', plus(3), by))).toMatchObject({ changed: false, answer: { choice: 'yes', source: 'settings' } });
      expect(await store.consents.historyOf(user.id, id)).toEqual([change(user.id, id, 'yes', T0, by), change(user.id, id, 'yes', plus(2))]);
    });

    it('MUT-2375: the recorder’s purge keeps the other person’s history, naming no one; an outside recorder’s reference is kept', async () => {
      const store = await makeStore();
      const recorder = (await store.users.create(userInput())).user.id;
      const { user } = await store.users.create({ ...userInput(), consentChange: { consentId: 'marketing_email', version: 1, choice: 'yes', source: 'by_malafat', surface: 'malafat', at: T0, recordedByRef: 'mal-admin' } });
      expect(await store.consents.historyOf(user.id, 'marketing_email')).toEqual([change(user.id, 'marketing_email', 'yes', T0, { source: 'by_malafat', surface: 'malafat', recordedByRef: 'mal-admin' })]);
      const id = consentId();
      await store.consents.recordWithHistory(change(user.id, id, 'yes', T0, { source: 'by_accountant', recordedByUserId: recorder }));
      const session = await store.sessions.create({ userId: recorder, tokenDigest: unique().padEnd(64, '0'), kind: 'cookie', at: T0, idleExpiresAt: plus(60), absoluteExpiresAt: plus(60), userAgent: null });
      await store.users.requestClosure({ userId: recorder, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = new Date(T0.getTime() + GRACE_MS + 1000);
      await store.accountPurge.claim(recorder, due);
      await store.accountPurge.purge(recorder, due);
      expect(await store.consents.historyOf(user.id, id)).toEqual([change(user.id, id, 'yes', T0, { source: 'by_accountant' })]);
    });

    it('MUT-2375: Product news leaves out a provisioner’s yes until the account has a password', async () => {
      const store = await makeStore();
      const yes = (source: 'by_operator' | 'pilot_offline') => ({ consentId: 'marketing_email', version: 1, choice: 'yes', source, surface: 'operator', at: T0 }) as const;
      const held = (await store.users.create({ ...userInput(), passwordHash: null, consentChange: yes('by_operator') })).user.id;
      const optedOut = async (userId: string) => {
        // The page after the id just below this one, so a shared test database doesn't matter.
        const before = userId.slice(0, -1) + (parseInt(userId.slice(-1), 16) === 0 ? '0' : (parseInt(userId.slice(-1), 16) - 1).toString(16));
        const rows = await store.productNews.recipientsPage({ after: before === userId ? null : before, limit: before === userId ? 100_000 : 5 });
        return rows.find((r) => r.userId === userId)?.optedOut;
      };
      expect(await optedOut(held)).toBe(true);
      await store.users.setPassword(held, 'hash', plus(1));
      expect(await optedOut(held)).toBe(false);
    });

    it('MUT-2053: the weekly guide sees each active person’s sign-in, marketing answer and own switch', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const of = () => store.productNews.guidePersonOf(user.id);
      expect(await of()).toEqual({ userId: user.id, email: user.email, locale: user.locale, createdAt: user.createdAt, signedIn: false, closing: false, accountant: false, marketing: false, optedOut: false });
      await store.consents.recordWithHistory(change(user.id, 'marketing_email', 'yes', T0));
      await store.users.setMailCategory(user.id, 'weeklyGuide', true, plus(1));
      await store.users.recordSignIn(user.id, plus(1));
      expect(await of()).toMatchObject({ signedIn: true, marketing: true, optedOut: true });
      await store.users.setMailCategory(user.id, 'weeklyGuide', false, plus(2));
      expect(await of()).toMatchObject({ optedOut: false });
      const seen: string[] = [];
      let after: string | null = null;
      for (;;) {
        const page = await store.productNews.guidePeople({ after, limit: 50 });
        if (page.length === 0) break;
        seen.push(...page.map((p) => p.userId));
        after = page[page.length - 1]!.userId;
      }
      expect(seen.filter((id) => id === user.id)).toHaveLength(1);
      await store.users.setStatus(user.id, 'DISABLED', plus(3));
      expect(await of()).toBeNull();
    });

    it('MUT-2375: Malafat’s value is held on a pending seat, kept when absent, and dropped when the seat is removed or linked', async () => {
      const store = await makeStore();
      const org = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const tenantId = `tenant-${unique()}`;
      const held = { on: true, askedAt: T0, bySubject: 'mal-admin' };
      const sync = (members: Array<{ marketingEmail?: typeof held }>) => store.externalIdentities.syncMembers({ organizationId: org.id, tenantId, members: members.map((m) => ({ subject: 's-1', email: 'rana@sader.law', role: 'PARTNER', ...m })), at: plus(1), audit: [] });
      const seat = async () => (await store.externalIdentities.findBySubject('MALAFAT', tenantId, 's-1'))!.marketingEmail;
      await sync([{ marketingEmail: held }]);
      expect(await seat()).toEqual(held);
      await sync([{}]);
      expect(await seat()).toEqual(held);
      await sync([]);
      expect(await seat()).toBeNull();
      await sync([{ marketingEmail: held }]);
      const { user } = await store.users.create(userInput());
      await store.externalIdentities.link({ provider: 'MALAFAT', tenantId, subject: 's-1', userId: user.id, email: 'rana@sader.law', malafatRole: 'PARTNER', organizationId: org.id, at: plus(2), audit: [] });
      expect(await seat()).toBeNull();
      await sync([{ marketingEmail: held }]);
      expect(await seat()).toBeNull();
    });

    it('MUT-2381: the marketing ask is spent once under a race; a yes is recorded once and only over the sign-up’s no', async () => {
      const store = await makeStore();
      const id = 'marketing_email';
      const row = (choice: 'yes' | 'no', source: ConsentEventRecord['source'], at: Date) => ({ consentId: id, version: 1, choice, source, surface: 'portal' as const, at });
      const signedUp = async () => {
        const { user } = await store.users.create(userInput());
        await store.consents.recordWithHistory({ userId: user.id, ...row('no', 'signup', T0) });
        return user.id;
      };
      const take = (userId: string, step: 'shown' | 'accept' | 'decline', minutes: number) => store.reminders.takeMarketingAsk({ userId, step, at: plus(minutes), change: row('yes', 'signup_ask', plus(minutes)) });
      const sources = async (userId: string) => (await store.consents.historyOf(userId, id)).map((e) => `${e.source}:${e.choice}`);

      const raced = await signedUp();
      const shown = await Promise.all([take(raced, 'shown', 1), take(raced, 'shown', 1)]);
      expect(shown.map((r) => r!.counted).sort()).toEqual([false, true]);
      expect(await sources(raced)).toEqual(['signup:no']);
      const yes = await Promise.all([take(raced, 'accept', 2), take(raced, 'accept', 2)]);
      expect(yes.map((r) => [r!.marketingEmail, r!.recorded]).sort()).toEqual([[true, false], [true, true]]);
      expect(await sources(raced)).toEqual(['signup:no', 'signup_ask:yes']);

      const declined = await signedUp();
      expect(await take(declined, 'decline', 1)).toEqual({ marketingEmail: false, counted: true, recorded: false, spent: true });
      expect(await take(declined, 'accept', 2)).toEqual({ marketingEmail: false, counted: false, recorded: false, spent: true });
      expect(await sources(declined)).toEqual(['signup:no']);

      const changed = await signedUp();
      await take(changed, 'shown', 1);
      await store.consents.recordWithHistory({ userId: changed, ...row('yes', 'settings', plus(2)) });
      await store.consents.recordWithHistory({ userId: changed, ...row('no', 'settings', plus(3)) });
      expect(await take(changed, 'accept', 4)).toMatchObject({ marketingEmail: false, recorded: false });
      expect(await sources(changed)).toEqual(['signup:no', 'settings:yes', 'settings:no']);

      // The ask's goal counts the yes given to the ask alone.
      const goal = await store.goalFacts.times({ kind: 'consent', consentId: id, source: 'signup_ask' }, [raced, declined, changed], T0, plus(10));
      expect(goal).toEqual([{ userId: raced, at: plus(2) }]);

      const { user: other } = await store.users.create(userInput());
      expect(await take(other.id, 'accept', 1)).toEqual({ marketingEmail: false, counted: false, recorded: false, spent: false });
      expect(await store.reminders.userPromptsOf(other.id)).toBeNull();
      expect(await take('00000000-0000-4000-8000-000000000000', 'shown', 1)).toBeNull();
    });

    it('MUT-2318: the history is the person’s own and goes with the purge', async () => {
      const store = await makeStore();
      const a = await store.users.create(userInput());
      const b = await store.users.create(userInput());
      const id = consentId();
      await store.consents.recordWithHistory(change(a.user.id, id, 'yes', T0));
      expect(await store.consents.historyOf(b.user.id, id)).toEqual([]);
      const session = await store.sessions.create({ userId: a.user.id, tokenDigest: unique().padEnd(64, '0'), kind: 'cookie', at: T0, idleExpiresAt: plus(60), absoluteExpiresAt: plus(60), userAgent: null });
      await store.users.requestClosure({ userId: a.user.id, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = new Date(T0.getTime() + GRACE_MS + 1000);
      await store.accountPurge.claim(a.user.id, due);
      await store.accountPurge.purge(a.user.id, due);
      expect(await store.consents.historyOf(a.user.id, id)).toEqual([]);
    });
  });
}
