import { describe, expect, it } from 'vitest';
import { GRACE_MS } from '../../accounts/closure.js';
import type { AuditEventInput, CreateUserInput, LedgerStore } from '../ports.js';
import { promptPolicy } from '../../prompts/policy.js';

/**
 * MUT-782 storage contract (ADR-343): a client's chosen VAT period, each period announced exactly once, the client's
 * Done and the accountant's review as guarded transitions, the follow-up queue, and the profiles the daily sweep walks.
 * Run against the memory store and Postgres.
 */
export function describeLedgerStoreVatPeriodContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore VAT period contract`, () => {
    const unique = () => Math.random().toString(36).slice(2, 10);
    const at = (minute: number) => new Date(Date.UTC(2026, 10, 28, 9, minute, 0));
    const userInput = (prefix: string, passwordHash: string | null = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA'): CreateUserInput => ({
      email: `${prefix}-${unique()}@firm-${unique()}.ps`,
      displayName: prefix,
      passwordHash,
      locale: 'ar',
      personal: { name: `Personal ${prefix}`, slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: at(0),
    });
    /** A client: a claimed owner and their profile. */
    async function client(store: LedgerStore) {
      const { user, personalOrganization } = await store.users.create(userInput('owner'));
      return { ownerId: user.id, organizationId: personalOrganization.id, email: user.email };
    }
    /** An accountant with an ACTIVE grant on the profile. */
    async function accountantOn(store: LedgerStore, organizationId: string, ownerId: string) {
      const { user } = await store.users.create(userInput('acct'));
      const tokenDigest = `t-${unique()}${unique()}`;
      const invited = await store.accountantGrants.invite({ organizationId, inviteEmail: user.email, locale: 'ar', invitedByUserId: ownerId, tokenDigest, at: at(1), expiresAt: at(60 * 24 * 14), max: 5, auditFor: () => [] });
      expect(invited.kind).toBe('created');
      const accepted = await store.accountantGrants.accept({ tokenDigest, accountantUserId: user.id, at: at(2), auditFor: () => [] });
      expect(accepted?.kind).toBe('accepted');
      return { accountantId: user.id };
    }
    const audit = (organizationId: string, action: string): AuditEventInput[] => [{ organizationId, actorType: 'SYSTEM', actorId: null, action, entityType: 'vat_period', entityId: null, requestId: null }];

    it('remembers the accountant\'s chosen kind and replaces it', async () => {
      const store = await makeStore();
      const { organizationId, ownerId } = await client(store);
      expect(await store.vatPeriods.settingOf(organizationId)).toBeNull();
      await store.vatPeriods.setKind({ organizationId, kind: 'MONTHLY', userId: ownerId, at: at(3) });
      expect(await store.vatPeriods.settingOf(organizationId)).toBe('MONTHLY');
      await store.vatPeriods.setKind({ organizationId, kind: 'NONE', userId: ownerId, at: at(4), audit: audit(organizationId, 'vat_period.kind_set') });
      expect(await store.vatPeriods.settingOf(organizationId)).toBe('NONE');
    });

    it('MUT-603: an existing accountant row reads setBy ACCOUNTANT; the owner may not overwrite it, the accountant keeps the owner\'s day', async () => {
      const store = await makeStore();
      const { organizationId, ownerId } = await client(store);
      expect(await store.vatPeriods.rhythmOf(organizationId)).toBeNull();
      expect(await store.vatPeriods.setOwnerRhythm({ organizationId, kind: 'BIMONTHLY', setBy: 'OWNER', recordsDueDay: 20, userId: ownerId, at: at(3), audit: audit(organizationId, 'vat_period.rhythm_set') })).toBe('ok');
      expect(await store.vatPeriods.rhythmOf(organizationId)).toMatchObject({ kind: 'BIMONTHLY', setBy: 'OWNER', recordsDueDay: 20 });
      expect(await store.vatPeriods.setOwnerRhythm({ organizationId, kind: 'NONE', setBy: 'OWNER_UNSURE', recordsDueDay: 20, userId: ownerId, at: at(4) })).toBe('ok');
      expect((await store.vatPeriods.viewsOf([organizationId])).get(organizationId)).toMatchObject({ chosenKind: null, setBy: 'OWNER_UNSURE', recordsDueDay: 20 });
      await store.vatPeriods.setKind({ organizationId, kind: 'MONTHLY', userId: ownerId, at: at(5) });
      expect(await store.vatPeriods.rhythmOf(organizationId)).toMatchObject({ kind: 'MONTHLY', setBy: 'ACCOUNTANT', recordsDueDay: 20 });
      expect(await store.vatPeriods.setOwnerRhythm({ organizationId, kind: 'YEARLY', setBy: 'OWNER', recordsDueDay: null, userId: ownerId, at: at(6) })).toBe('set_by_accountant');
      expect(await store.vatPeriods.rhythmOf(organizationId)).toMatchObject({ kind: 'MONTHLY', setBy: 'ACCOUNTANT' });
    });

    it('MUT-603: the sweep walks owner-set profiles without an accountant (accountants empty), not "Not sure" ones', async () => {
      const store = await makeStore();
      const solo = await client(store);
      const unsure = await client(store);
      await store.vatPeriods.setOwnerRhythm({ organizationId: solo.organizationId, kind: 'MONTHLY', setBy: 'OWNER', recordsDueDay: null, userId: solo.ownerId, at: at(3) });
      await store.vatPeriods.setOwnerRhythm({ organizationId: unsure.organizationId, kind: 'NONE', setBy: 'OWNER_UNSURE', recordsDueDay: null, userId: unsure.ownerId, at: at(3) });
      const targets = await store.vatPeriods.sweepTargets({ limit: 1000 });
      expect(targets.find((t) => t.organizationId === solo.organizationId)).toMatchObject({ chosenKind: 'MONTHLY', accountants: [] });
      expect(targets.find((t) => t.organizationId === unsure.organizationId)).toBeUndefined();
    });

    it('MUT-603: prompts and reminder preferences round-trip on the person and the profile; racing answers spend one show', async () => {
      const store = await makeStore();
      const { organizationId, ownerId } = await client(store);
      const notifications = promptPolicy('notifications')!;
      const raced = await Promise.all([1, 2, 3].map(() => store.reminders.answerUserPrompt({ userId: ownerId, key: 'notifications', policy: notifications, answer: 'later', at: at(3) })));
      expect(raced.every((r) => r?.timesShown === 1)).toBe(true);
      expect(await store.reminders.userPromptsOf(ownerId)).toMatchObject({ notifications: { timesShown: 1, lastAnswer: 'later' } });
      const invite = await store.reminders.answerProfilePrompt({ organizationId, key: 'inviteAccountant', policy: promptPolicy('inviteAccountant')!, answer: 'stop', at: at(4), audit: audit(organizationId, 'prompt.answered') });
      expect(invite).toMatchObject({ timesShown: 1, stoppedAt: at(4).toISOString() });
      expect(await store.reminders.profilePromptsOf(organizationId)).toMatchObject({ inviteAccountant: { lastAnswer: 'stop' } });
      expect(await store.reminders.prefsOf(ownerId)).toBeNull();
      expect(await store.reminders.updatePrefs({ userId: ownerId, patch: { kinds: { owed: false }, daysOff: ['sat'] }, at: at(5) })).toMatchObject({ kinds: { owed: false, period: true }, bestTime: 'learn', daysOff: ['sat'] });
      expect(await store.reminders.updatePrefs({ userId: ownerId, patch: { bestTime: 'evening' }, at: at(6) })).toMatchObject({ kinds: { owed: false }, bestTime: 'evening', daysOff: ['sat'] });
      expect(await store.reminders.answerUserPrompt({ userId: '00000000-0000-4000-8000-000000000000', key: 'notifications', policy: notifications, answer: 'later', at: at(7) })).toBeNull();
    });

    it('MUT-603: period counts, unsorted, overdue clients and the newest phone session, without amounts', async () => {
      const store = await makeStore();
      const { organizationId, ownerId } = await client(store);
      expect(await store.reminders.periodCounts(organizationId, [{ startDate: '2026-11-01', endDate: '2026-11-30' }])).toEqual([{ expenses: 0, withReceipt: 0, waived: 0 }]);
      expect(await store.reminders.unsortedCount(ownerId)).toBe(0);
      expect(await store.reminders.overdueCustomerCount(organizationId, '2026-11-28')).toBe(0);
      expect(await store.reminders.latestDeviceSessionId(ownerId, at(3))).toBeNull();
    });

    it('MUT-611: expense entry counts split typed in by hand from shared in, ignore others and deleted ones, without amounts', async () => {
      const store = await makeStore();
      const { organizationId, ownerId } = await client(store);
      const since = at(0);
      expect(await store.reminders.expenseEntryCounts(ownerId, [organizationId], since)).toEqual({ byHand: 0, shared: 0 });
      const make = (captureSource: string | null) =>
        store.expenses.create(
          { organizationId, occurredOn: '2026-11-01', amountMinor: 1200n, currency: 'ILS', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: ownerId, captureSource, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null } as Parameters<typeof store.expenses.create>[0],
          at(1),
        );
      await make(null);
      await make('app');
      await make('share');
      await make('widget');
      expect(await store.reminders.expenseEntryCounts(ownerId, [organizationId], since)).toEqual({ byHand: 2, shared: 1 });
      expect(await store.reminders.expenseEntryCounts(ownerId, [organizationId], at(2))).toEqual({ byHand: 0, shared: 0 });
      expect(await store.reminders.expenseEntryCounts('00000000-0000-4000-8000-000000000000', [organizationId], since)).toEqual({ byHand: 0, shared: 0 });
    });

    it('MUT-1229: ladder usage counts phone entries, widget entries, receipts, browser sessions, grants and closed periods, nothing else', async () => {
      const store = await makeStore();
      const { organizationId, ownerId } = await client(store);
      const none = { phoneEntries: 0, widgetEntries: 0, scanReceipts: 0, portalSessions: 0, accountantGrants: 0, periodsClosed: 0, malafatLinks: 0, coOwners: 0, taxAuthorityConnections: 0, agentGrants: 0, issuedDocuments: 0, emailReceipts: 0, clients: 0, payments: 0, bills: 0, conversions: 0 };
      expect(await store.reminders.ladderUsage(ownerId, [organizationId])).toEqual(none);
      const make = (captureSource: string | null) =>
        store.expenses.create(
          { organizationId, occurredOn: '2026-11-01', amountMinor: 1200n, currency: 'ILS', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: ownerId, captureSource, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null } as Parameters<typeof store.expenses.create>[0],
          at(1),
        );
      for (const source of [null, 'app', 'share', 'widget', 'siri', 'mcp']) await make(source);
      // null (no surface) and mcp are not phone captures; app, share, widget and siri are, the last two the widget kind.
      expect(await store.reminders.ladderUsage(ownerId, [organizationId])).toEqual({ ...none, phoneEntries: 4, widgetEntries: 2 });
      expect(await store.reminders.ladderUsage('00000000-0000-4000-8000-000000000000', [organizationId])).toEqual(none);
      expect(await store.reminders.ladderUsage(ownerId, [])).toEqual(none);
    });

    it('MUT-1209: ladder usage counts a Tax Authority connection on their profile, and only theirs', async () => {
      const store = await makeStore();
      const { organizationId, ownerId } = await client(store);
      const other = await client(store);
      const none = { phoneEntries: 0, widgetEntries: 0, scanReceipts: 0, portalSessions: 0, accountantGrants: 0, periodsClosed: 0, malafatLinks: 0, coOwners: 0, taxAuthorityConnections: 0, agentGrants: 0, issuedDocuments: 0, emailReceipts: 0, clients: 0, payments: 0, bills: 0, conversions: 0 };
      await store.issuing.putTaxConnection({ organizationId, environment: 'sandbox', accessTokenSealed: 'x', accessExpiresAt: at(1), refreshTokenSealed: null, refreshExpiresAt: at(1), connectedByUserId: ownerId, connectedAt: at(1) });
      expect(await store.reminders.ladderUsage(ownerId, [organizationId])).toEqual({ ...none, taxAuthorityConnections: 1 });
      expect(await store.reminders.ladderUsage(other.ownerId, [other.organizationId])).toEqual(none);
    });

    it('MUT-2053: ladder usage counts clients, applied payments, bills, conversions and receipts by email, on their profiles only', async () => {
      const store = await makeStore();
      const { organizationId, ownerId } = await client(store);
      const other = await client(store);
      const customer = await store.customers.create({ organizationId, name: 'Haddad', email: null, phone: null, notes: null }, at(1));
      await store.conversions.create({ organizationId, occurredOn: '2026-11-01', amountMinor: 100n, currency: 'USD', toAmountMinor: 360n, toCurrency: 'ILS', notes: null, createdByUserId: ownerId }, at(1));
      expect(customer.organizationId).toBe(organizationId);
      expect(await store.reminders.ladderUsage(ownerId, [organizationId])).toMatchObject({ clients: 1, conversions: 1, bills: 0, payments: 0, emailReceipts: 0 });
      expect(await store.reminders.ladderUsage(other.ownerId, [other.organizationId])).toMatchObject({ clients: 0, conversions: 0 });
    });

    it('announces a period once: the second call inserts nothing, even raced', async () => {
      const store = await makeStore();
      const { organizationId } = await client(store);
      const input = { organizationId, periodKey: '2026-B5', at: at(5), followUpDueAt: at(60 * 24 * 5), audit: audit(organizationId, 'vat_period.announced') };
      const results = await Promise.all([store.vatPeriods.announce(input), store.vatPeriods.announce(input), store.vatPeriods.announce(input)]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await store.vatPeriods.recordOf(organizationId, '2026-B5')).toMatchObject({ state: 'OPEN', followUpDueAt: at(60 * 24 * 5), followUpSentAt: null, note: null });
      expect(await store.vatPeriods.recordOf(organizationId, '2026-B4')).toBeNull();
    });

    it('latestOf answers each profile\'s most recently announced period in one call', async () => {
      const store = await makeStore();
      const a = await client(store);
      const b = await client(store);
      const none = await client(store);
      await store.vatPeriods.announce({ organizationId: a.organizationId, periodKey: '2026-B4', at: at(5), followUpDueAt: at(100) });
      await store.vatPeriods.announce({ organizationId: a.organizationId, periodKey: '2026-B5', at: at(10), followUpDueAt: at(200) });
      await store.vatPeriods.announce({ organizationId: b.organizationId, periodKey: '2026-M10', at: at(6), followUpDueAt: at(100) });
      const latest = await store.vatPeriods.latestOf([a.organizationId, b.organizationId, none.organizationId]);
      expect(latest.get(a.organizationId)?.periodKey).toBe('2026-B5');
      expect(latest.get(b.organizationId)?.periodKey).toBe('2026-M10');
      expect(latest.has(none.organizationId)).toBe(false);
      expect((await store.vatPeriods.latestOf([])).size).toBe(0);
    });

    it('viewsOf answers each profile\'s chosen kind, issuer facts and latest period together', async () => {
      const store = await makeStore();
      const a = await client(store);
      const b = await client(store);
      await store.vatPeriods.setKind({ organizationId: a.organizationId, kind: 'YEARLY', userId: a.ownerId, at: at(3) });
      await store.vatPeriods.announce({ organizationId: a.organizationId, periodKey: '2026-Y', at: at(5), followUpDueAt: at(100) });
      const views = await store.vatPeriods.viewsOf([a.organizationId, b.organizationId]);
      expect(views.get(a.organizationId)).toMatchObject({ chosenKind: 'YEARLY', dealerType: null, country: null, latest: { periodKey: '2026-Y', state: 'OPEN' } });
      expect(views.get(b.organizationId)).toEqual({ chosenKind: null, setBy: null, recordsDueDay: null, dealerType: null, country: null, latest: null });
      expect((await store.vatPeriods.viewsOf([])).size).toBe(0);
    });

    it('MUT-2519: a yearly filer keeps its year as the latest period when a month is recorded after it', async () => {
      const store = await makeStore();
      const a = await client(store);
      const b = await client(store);
      for (const c of [a, b]) {
        await store.vatPeriods.announce({ organizationId: c.organizationId, periodKey: '2025-Y', at: at(5), followUpDueAt: at(100) });
        await store.vatPeriods.announce({ organizationId: c.organizationId, periodKey: '2026-M3', at: at(50), followUpDueAt: null });
      }
      await store.vatPeriods.setKind({ organizationId: a.organizationId, kind: 'YEARLY', userId: a.ownerId, at: at(3) });
      await store.vatPeriods.setKind({ organizationId: b.organizationId, kind: 'MONTHLY', userId: b.ownerId, at: at(3) });
      const views = await store.vatPeriods.viewsOf([a.organizationId, b.organizationId]);
      expect(views.get(a.organizationId)?.latest?.periodKey).toBe('2025-Y');
      expect(views.get(b.organizationId)?.latest?.periodKey).toBe('2026-M3');
      expect((await store.vatPeriods.latestOf([a.organizationId], { yearly: true })).get(a.organizationId)?.periodKey).toBe('2025-Y');
      expect((await store.vatPeriods.recordsOf(a.organizationId)).map((r) => [r.periodKey, r.followUpDueAt]).sort()).toEqual([['2025-Y', at(100)], ['2026-M3', null]]);
    });

    describe('transitions', () => {
      async function open(store: LedgerStore) {
        const c = await client(store);
        await store.vatPeriods.announce({ organizationId: c.organizationId, periodKey: '2026-B5', at: at(5), followUpDueAt: at(60 * 24 * 5) });
        return c;
      }
      const key = '2026-B5';

      it('Done moves OPEN to CLIENT_DONE; Done again changes nothing', async () => {
        const store = await makeStore();
        const { organizationId, ownerId } = await open(store);
        expect(await store.vatPeriods.markDone({ organizationId, periodKey: key, userId: ownerId, at: at(10) })).toBe('done');
        expect(await store.vatPeriods.recordOf(organizationId, key)).toMatchObject({ state: 'CLIENT_DONE', doneAt: at(10), doneByUserId: ownerId });
        expect(await store.vatPeriods.markDone({ organizationId, periodKey: key, userId: ownerId, at: at(11) })).toBe('unchanged');
        expect((await store.vatPeriods.recordOf(organizationId, key))?.doneAt).toEqual(at(10));
      });

      it('Done on an unknown period is not_found', async () => {
        const store = await makeStore();
        const { organizationId, ownerId } = await client(store);
        expect(await store.vatPeriods.markDone({ organizationId, periodKey: '2026-B1', userId: ownerId, at: at(10) })).toBe('not_found');
      });

      it('the accountant confirms from OPEN or CLIENT_DONE; CONFIRMED is final', async () => {
        const store = await makeStore();
        const { organizationId, ownerId } = await open(store);
        await store.vatPeriods.markDone({ organizationId, periodKey: key, userId: ownerId, at: at(10) });
        expect(await store.vatPeriods.review({ organizationId, periodKey: key, userId: ownerId, decision: 'CONFIRMED', note: null, at: at(12), followUpDueAt: null })).toBe('ok');
        expect(await store.vatPeriods.recordOf(organizationId, key)).toMatchObject({ state: 'CONFIRMED', reviewedAt: at(12), reviewedByUserId: ownerId, followUpDueAt: null });
        expect(await store.vatPeriods.markDone({ organizationId, periodKey: key, userId: ownerId, at: at(13) })).toBe('state');
        expect(await store.vatPeriods.review({ organizationId, periodKey: key, userId: ownerId, decision: 'MORE_NEEDED', note: 'x', at: at(14), followUpDueAt: at(900) })).toBe('state');
      });

      it('the accountant can confirm straight from OPEN', async () => {
        const store = await makeStore();
        const { organizationId, ownerId } = await open(store);
        expect(await store.vatPeriods.review({ organizationId, periodKey: key, userId: ownerId, decision: 'CONFIRMED', note: null, at: at(12), followUpDueAt: null })).toBe('ok');
      });

      it('Ask for more keeps the note, re-arms the follow-up, and the client can say Done again', async () => {
        const store = await makeStore();
        const { organizationId, ownerId } = await open(store);
        await store.vatPeriods.markFollowUpSent(organizationId, key, at(20));
        await store.vatPeriods.markDone({ organizationId, periodKey: key, userId: ownerId, at: at(21) });
        expect(await store.vatPeriods.review({ organizationId, periodKey: key, userId: ownerId, decision: 'MORE_NEEDED', note: 'October fuel', at: at(22), followUpDueAt: at(60 * 24 * 5) })).toBe('ok');
        expect(await store.vatPeriods.recordOf(organizationId, key)).toMatchObject({ state: 'MORE_NEEDED', note: 'October fuel', followUpDueAt: at(60 * 24 * 5), followUpSentAt: null });
        expect(await store.vatPeriods.markDone({ organizationId, periodKey: key, userId: ownerId, at: at(23) })).toBe('done');
        expect((await store.vatPeriods.recordOf(organizationId, key))?.state).toBe('CLIENT_DONE');
      });

      it('review on an unknown period is not_found', async () => {
        const store = await makeStore();
        const { organizationId, ownerId } = await client(store);
        expect(await store.vatPeriods.review({ organizationId, periodKey: key, userId: ownerId, decision: 'CONFIRMED', note: null, at: at(12), followUpDueAt: null })).toBe('not_found');
      });
    });

    describe('follow-ups', () => {
      it('markFollowUpSent stamps the period; Ask for more re-arms it; Done and Confirm leave nothing due', async () => {
        const store = await makeStore();
        const c = await client(store);
        const key = '2026-M10';
        await store.vatPeriods.announce({ organizationId: c.organizationId, periodKey: key, at: at(5), followUpDueAt: at(100) });
        await store.vatPeriods.markFollowUpSent(c.organizationId, key, at(101));
        expect(await store.vatPeriods.recordOf(c.organizationId, key)).toMatchObject({ followUpDueAt: at(100), followUpSentAt: at(101) });
        await store.vatPeriods.review({ organizationId: c.organizationId, periodKey: key, userId: c.ownerId, decision: 'MORE_NEEDED', note: null, at: at(110), followUpDueAt: at(200) });
        expect(await store.vatPeriods.recordOf(c.organizationId, key)).toMatchObject({ followUpDueAt: at(200), followUpSentAt: null });
        await store.vatPeriods.review({ organizationId: c.organizationId, periodKey: key, userId: c.ownerId, decision: 'CONFIRMED', note: null, at: at(120), followUpDueAt: null });
        expect((await store.vatPeriods.recordOf(c.organizationId, key))?.followUpDueAt).toBeNull();
      });
    });

    it('forgets who acted when that person is purged, keeping the profile\'s records', async () => {
      const store = await makeStore();
      const c = await client(store);
      const { accountantId } = await accountantOn(store, c.organizationId, c.ownerId);
      await store.vatPeriods.announce({ organizationId: c.organizationId, periodKey: '2026-B5', at: at(5), followUpDueAt: at(100) });
      await store.vatPeriods.markDone({ organizationId: c.organizationId, periodKey: '2026-B5', userId: c.ownerId, at: at(10) });
      await store.vatPeriods.review({ organizationId: c.organizationId, periodKey: '2026-B5', userId: accountantId, decision: 'CONFIRMED', note: null, at: at(12), followUpDueAt: null });
      const closeAt = at(20);
      const due = new Date(closeAt.getTime() + GRACE_MS + 1000);
      const session = await store.sessions.create({ userId: accountantId, tokenDigest: `s-${unique()}${unique()}`, kind: 'cookie', at: closeAt, idleExpiresAt: due, absoluteExpiresAt: due, userAgent: null });
      await store.users.requestClosure({ userId: accountantId, at: closeAt, deleteAfter: new Date(closeAt.getTime() + GRACE_MS), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      expect(await store.accountPurge.claim(accountantId, due)).not.toBeNull();
      expect(await store.accountPurge.purge(accountantId, due)).not.toBeNull();
      const record = await store.vatPeriods.recordOf(c.organizationId, '2026-B5');
      expect(record).toMatchObject({ state: 'CONFIRMED', doneByUserId: c.ownerId, reviewedByUserId: null });
    });

    describe('sweepTargets', () => {
      it('walks profiles that have an ACTIVE accountant and a claimed owner, with both sides\' addresses', async () => {
        const store = await makeStore();
        const shared = await client(store);
        const { accountantId } = await accountantOn(store, shared.organizationId, shared.ownerId);
        const alone = await client(store);
        await store.vatPeriods.setKind({ organizationId: shared.organizationId, kind: 'MONTHLY', userId: accountantId, at: at(3) });

        const all: string[] = [];
        let after: string | undefined;
        for (;;) {
          const page = await store.vatPeriods.sweepTargets({ limit: 1, after });
          if (page.length === 0) break;
          const row = page[0]!;
          all.push(row.organizationId);
          if (row.organizationId === shared.organizationId) {
            expect(row.chosenKind).toBe('MONTHLY');
            expect(row.dealerType).toBeNull();
            expect(row.country).toBeNull();
            expect(row.timezone).toBe('Asia/Jerusalem');
            expect(row.owners.map((o) => o.userId)).toEqual([shared.ownerId]);
            expect(row.accountants.map((a) => a.userId)).toEqual([accountantId]);
            expect(row.owners[0]).toMatchObject({ email: shared.email, locale: 'ar' });
          }
          after = row.organizationId;
        }
        expect(all).toContain(shared.organizationId);
        expect(all).not.toContain(alone.organizationId);
        expect([...all].sort()).toEqual(all);
      });
    });

    /** MUT-762 (desk v2): the desk's reads and the two phone writes, whatever the store. */
    describe('the desk v2 reads and phone writes', () => {
      it('confirmedOf answers each profile\'s CONFIRMED periods only, in one read', async () => {
        const store = await makeStore();
        const a = await client(store);
        const b = await client(store);
        const { accountantId } = await accountantOn(store, a.organizationId, a.ownerId);
        for (const key of ['2026-B4', '2026-B5']) await store.vatPeriods.announce({ organizationId: a.organizationId, periodKey: key, at: at(3), followUpDueAt: at(4) });
        await store.vatPeriods.announce({ organizationId: b.organizationId, periodKey: '2026-B5', at: at(3), followUpDueAt: at(4) });
        expect(await store.vatPeriods.review({ organizationId: a.organizationId, periodKey: '2026-B4', userId: accountantId, decision: 'CONFIRMED', note: null, at: at(5), followUpDueAt: null })).toBe('ok');
        const got = await store.vatPeriods.confirmedOf([a.organizationId, b.organizationId]);
        expect(got.get(a.organizationId)?.map((r) => r.periodKey)).toEqual(['2026-B4']);
        expect(got.has(b.organizationId)).toBe(false);
        expect((await store.vatPeriods.confirmedOf([])).size).toBe(0);
      });

      it('handedOverOf answers each profile\'s periods nobody took yet, the old ones too (MUT-2527)', async () => {
        const store = await makeStore();
        const a = await client(store);
        const b = await client(store);
        const { accountantId } = await accountantOn(store, a.organizationId, a.ownerId);
        for (const key of ['2026-B3', '2026-B4', '2026-B5']) {
          await store.vatPeriods.announce({ organizationId: a.organizationId, periodKey: key, at: at(3), followUpDueAt: at(4) });
          await store.vatPeriods.markDone({ organizationId: a.organizationId, periodKey: key, userId: a.ownerId, at: at(4) });
        }
        await store.vatPeriods.announce({ organizationId: b.organizationId, periodKey: '2026-B5', at: at(3), followUpDueAt: at(4) });
        await store.vatPeriods.review({ organizationId: a.organizationId, periodKey: '2026-B4', userId: accountantId, decision: 'CONFIRMED', note: null, at: at(5), followUpDueAt: null });
        const got = await store.vatPeriods.handedOverOf([a.organizationId, b.organizationId]);
        expect(got.get(a.organizationId)?.map((r) => r.periodKey).sort()).toEqual(['2026-B3', '2026-B5']);
        expect(got.has(b.organizationId)).toBe(false);
        expect((await store.vatPeriods.handedOverOf([])).size).toBe(0);
      });

      it('clientDeskCounts counts what arrived after the cutoff, every window answered', async () => {
        const store = await makeStore();
        const a = await client(store);
        const empty = await client(store);
        const result = await store.entries.clientDeskCounts([
          { organizationId: a.organizationId, after: '2026-10-31', firm: true },
          { organizationId: empty.organizationId, after: null, firm: false },
        ]);
        expect(result.get(a.organizationId)).toEqual({ invoices: 0, receipts: 0, cantClaim: 0, writtenOffInvoiced: 0 });
        expect(result.get(empty.organizationId)).toEqual({ invoices: 0, receipts: 0, cantClaim: 0, writtenOffInvoiced: 0 });
        expect((await store.entries.clientDeskCounts([])).size).toBe(0);
      });

      it('setPhone stores and clears a person\'s phone, null for an unknown user', async () => {
        const store = await makeStore();
        const { ownerId } = await client(store);
        expect((await store.users.setPhone(ownerId, '+972 50 123 4567', at(5)))?.phone).toBe('+972 50 123 4567');
        expect((await store.users.getById(ownerId))?.phone).toBe('+972 50 123 4567');
        expect((await store.users.setPhone(ownerId, null, at(6)))?.phone).toBeNull();
        expect(await store.users.setPhone('00000000-0000-4000-8000-000000000999', '0501234567', at(6))).toBeNull();
      });

      it('setContactPhone writes the accountant\'s note on their ACTIVE grant only', async () => {
        const store = await makeStore();
        const a = await client(store);
        const { accountantId } = await accountantOn(store, a.organizationId, a.ownerId);
        expect(await store.accountantGrants.setContactPhone(accountantId, a.organizationId, '052-765-4321')).toBe(true);
        expect((await store.accountantGrants.listForAccountant(accountantId))[0]?.contactPhone).toBe('052-765-4321');
        expect(await store.accountantGrants.setContactPhone(accountantId, a.organizationId, null)).toBe(true);
        expect((await store.accountantGrants.listForAccountant(accountantId))[0]?.contactPhone).toBeNull();
        expect(await store.accountantGrants.setContactPhone(a.ownerId, a.organizationId, '0521234567')).toBe(false);
      });
    });
  });
}
