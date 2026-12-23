import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Posting } from '../../general-ledger/journal.js';
import { receiveEvent, releaseHeldEvents, type NewPartnerEvent } from '../../general-ledger/partner-events/post.js';
import { eventTypeOf, type PartnerEventKind } from '../../general-ledger/partner-events/types.js';
import { openBooks, putMapping } from '../../general-ledger/service.js';
import { TestSources } from '../../general-ledger/__tests__/test-posting.js';
import type { LedgerStore } from '../ports.js';

/** MUT-1290 (ADR-565) contract, in memory and on Postgres: a partner app's event, its entry, its correction and its outbox. */
export function describePartnerEventsContract(name: string, makeStore: (posting: Posting) => Promise<LedgerStore>): void {
  const at = new Date('2026-12-22T08:00:00Z');
  const unique = () => randomUUID().slice(0, 8);

  async function setup() {
    const store = await makeStore(new TestSources().posting);
    const { user } = await store.users.create({ email: `t-${unique()}@books.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
    const made = await store.organizations.createOwned(user.id, { name: 'Shop', slug: `b-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', address: null, at }, 5, { actorId: user.id, requestId: null });
    if (made.kind === 'limit') throw new Error('no profile');
    const { organization } = made;
    await openBooks(store, organization, { at, status: 'ACTIVE' });
    await store.integrations.connect({ organizationId: organization.id, provider: 'SONDOK', externalTenantId: `s-${unique()}`, displayName: 'Shop', connectedByApiKeyId: null, at });
    const { accounts } = await store.generalLedger.read(organization.id);
    const codeOf = new Map(accounts.map((a) => [a.id, a.code]));
    const idOf = (code: string) => accounts.find((a) => a.code === code)!.id;
    const send = (type: PartnerEventKind, payload: unknown, over: Partial<NewPartnerEvent> = {}) =>
      store.generalLedger.partner(organization.id, (tx) =>
        receiveEvent(tx, {
          organizationId: organization.id, provider: 'SONDOK', eventId: `evt-${unique()}`, type, schemaVersion: 1, occurredOn: '2026-12-20', currency: 'ILS', externalId: 'Z-1', label: null, branchKey: 'main', deviceKey: null,
          payload: eventTypeOf(type).schema.parse(payload), fingerprint: JSON.stringify(payload).slice(0, 64), supersedes: null, credential: 'service', credentialId: null, ...over,
        }, at),
      );
    const map = (key: string, code: string) => putMapping(store, organization.id, { kind: 'PARTNER_EVENT', key: `SONDOK:${key}`, accountId: idOf(code), expectedVersion: null });
    const journal = async () => (await store.generalLedger.listEntries(organization.id, {}, { limit: 100, cursor: null })).items.sort((a, b) => a.number - b.number);
    const shown = async () => (await journal()).map((e) => [e.kind, ...e.lines.map((l) => `${l.debitMinor > 0n ? 'Dr' : 'Cr'} ${codeOf.get(l.accountId)} ${l.debitMinor + l.creditMinor}`)]);
    const balances = async () => {
      const sums = new Map<string, bigint>();
      for (const l of (await journal()).flatMap((e) => e.lines)) sums.set(codeOf.get(l.accountId)!, (sums.get(codeOf.get(l.accountId)!) ?? 0n) + l.debitMinor - l.creditMinor);
      return Object.fromEntries([...sums].filter(([, v]) => v !== 0n).sort());
    };
    const outbox = async () => (await store.partnerEvents.feed('SONDOK', { afterSeq: 0, limit: 500, at })).filter((e) => e.organizationId === organization.id && e.type.startsWith('ledger_event.')).map((e) => [e.type.slice('ledger_event.'.length), e.entityId, e.version]);
    return { store, organization, userId: user.id, send, map, journal, shown, balances, outbox };
  }
  type World = Awaited<ReturnType<typeof setup>>;

  const Z = { issuedThroughMtb3a: false, sales: [{ rate: '1800', netMinor: 10000, vatMinor: 1800 }, { rate: 'EXEMPT', netMinor: 500, vatMinor: 0 }], tenders: [{ method: 'CASH', amountMinor: 4250 }, { method: 'CARD', acquirer: 'isracard', amountMinor: 8000 }], overShortMinor: -50 };
  const payroll = { period: '2026-12', grossPayMinor: 10000, deductions: [{ kind: 'income_tax', amountMinor: 1500 }, { kind: 'pension', amountMinor: 600 }], employerCosts: [{ kind: 'pension', amountMinor: 650 }], netPayMinor: 7900 };
  const PAYROLL_ROLES = ['income_tax_due', 'net_pay_due', 'pension_due'].map((r) => `SONDOK:payroll.run_summary:${r}`);
  const mapPayroll = async (w: World) => {
    for (const role of ['income_tax_due', 'net_pay_due', 'pension_due']) await w.map(`payroll.run_summary:${role}`, '2900');
  };

  describe(`${name} partner events (MUT-1290)`, () => {
    it('posts a Z close as one balanced entry, once, whatever is sent again', async () => {
      const w = await setup();
      const { event, replayed } = await w.send('pos.daily_close', Z, { eventId: 'z-close-1' });
      expect(replayed).toBe(false);
      expect(event).toMatchObject({ status: 'POSTED', answer: { status: 'posted', entryNumber: 1, entryDate: '2026-12-20', roles: [] } });
      expect(await w.shown()).toEqual([['PARTNER', 'Dr 1100 4250', 'Dr 1250 8000', 'Cr 4000 10000', 'Cr 2200 1800', 'Cr 4100 500', 'Dr 5000 50']]);
      const [entry] = await w.journal();
      expect(entry).toMatchObject({ actorType: 'PARTNER', actorId: null, partnerEventId: event.id, sourceType: null, memo: 'Z-1' });
      expect(entry!.lines.every((l) => l.branchKey === 'main')).toBe(true);

      const again = await w.send('pos.daily_close', Z, { eventId: 'z-close-1' });
      expect(again).toMatchObject({ replayed: true, event: { id: event.id, answer: event.answer } });
      await expect(w.send('pos.daily_close', { ...Z, discountsMinor: 1 }, { eventId: 'z-close-1', fingerprint: 'another' })).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
      expect(await w.journal()).toHaveLength(1);
      expect(await w.outbox()).toEqual([['posted', event.id, 1]]);
    });

    it('sends of one event at once post it once', async () => {
      const w = await setup();
      const answers = await Promise.all([1, 2, 3, 4].map(() => w.send('pos.daily_close', Z, { eventId: 'z-close-1' })));
      expect(new Set(answers.map((a) => a.event.id)).size).toBe(1);
      expect(answers.filter((a) => !a.replayed)).toHaveLength(1);
      expect(await w.journal()).toHaveLength(1);
    });

    it('a day issued through MTB3A posts only the tenders; one with nothing to reconcile posts no entry', async () => {
      const w = await setup();
      await w.map('pos.daily_close:tips', '2900');
      await w.send('pos.daily_close', { ...Z, issuedThroughMtb3a: true, tenders: [{ method: 'CASH', amountMinor: 4250 }, { method: 'CARD', acquirer: 'isracard', amountMinor: 8300, tipsMinor: 300 }] });
      // Card money leaves the bank, where a card payment is recorded, for clearing; the tips were on no document.
      expect(await w.balances()).toEqual({ 1100: -50n, 1200: -8000n, 1250: 8300n, 2900: -300n, 5000: 50n });
      const quiet = await w.send('pos.daily_close', { issuedThroughMtb3a: true, sales: [{ rate: '1800', netMinor: 100, vatMinor: 18 }], tenders: [{ method: 'CASH', amountMinor: 118 }] });
      expect(quiet.event).toMatchObject({ status: 'POSTED', entryId: null, answer: { status: 'posted', entryNumber: null } });
      expect(await w.journal()).toHaveLength(1);
    });

    it('a settlement clears the account the Z close filled, mapped or not', async () => {
      const w = await setup();
      await w.map('pos.daily_close:card_isracard', '2900');
      await w.send('pos.daily_close', Z);
      await w.send('card.settlement', { acquirer: 'isracard', grossMinor: 8000, feeNetMinor: 100, feeVatMinor: 18, depositedMinor: 7882 });
      const balances = await w.balances();
      expect(balances['2900']).toBeUndefined();
      expect(balances).toMatchObject({ 1200: 7882n, 5500: 100n, 1400: 18n });
    });

    it('a day of more refunds than sales, and cash found over', async () => {
      const w = await setup();
      await w.send('pos.daily_close', { issuedThroughMtb3a: false, sales: [{ rate: '1800', netMinor: -1000, vatMinor: -180 }], tenders: [{ method: 'CASH', amountMinor: -1180 }] });
      await w.send('pos.cash_over_short', { direction: 'over', amountMinor: 70 });
      expect(await w.balances()).toEqual({ 1100: -1110n, 2200: 180n, 4000: 1000n, 5000: -70n });
    });

    it('holds an event with unmapped roles, posts it when the last one is mapped, and still replays "held"', async () => {
      const w = await setup();
      const { event } = await w.send('payroll.run_summary', payroll, { eventId: 'run-2026-12' });
      expect(event).toMatchObject({ status: 'HELD', heldRoles: PAYROLL_ROLES, answer: { status: 'held', entryNumber: null, roles: PAYROLL_ROLES } });
      expect(await w.journal()).toEqual([]);
      await w.map('payroll.run_summary:net_pay_due', '2900');
      expect(await releaseHeldEvents(w.store, w.organization.id, at)).toEqual([]);
      expect((await w.store.generalLedger.heldPartnerEvents(w.organization.id)).map((e) => e.heldRoles)).toEqual([PAYROLL_ROLES.filter((r) => !r.endsWith('net_pay_due'))]);
      await w.map('payroll.run_summary:income_tax_due', '2900');
      await w.map('payroll.run_summary:pension_due', '2900');
      expect(await releaseHeldEvents(w.store, w.organization.id, at)).toMatchObject([{ id: event.id, status: 'POSTED', version: 2 }]);
      expect(await releaseHeldEvents(w.store, w.organization.id, at)).toEqual([]);
      expect(await w.balances()).toEqual({ 2900: -10650n, 5400: 10000n, 5410: 650n });
      expect((await w.send('payroll.run_summary', payroll, { eventId: 'run-2026-12' })).event.answer).toEqual(event.answer);
      expect(await w.outbox()).toEqual([['held', event.id, 1], ['posted', event.id, 2]]);
    });

    it('a correction reverses the earlier entry and posts its own; only the latest can be corrected', async () => {
      const w = await setup();
      const first = (await w.send('pos.daily_close', Z, { eventId: 'z-close-1' })).event;
      const second = (await w.send('pos.daily_close', { ...Z, overShortMinor: 0, tenders: [{ method: 'CASH', amountMinor: 12300 }] }, { eventId: 'z-close-2', supersedes: 'z-close-1' })).event;
      expect((await w.shown()).map(([kind]) => kind)).toEqual(['PARTNER', 'REVERSAL', 'PARTNER']);
      expect(await w.balances()).toEqual({ 1100: 12300n, 2200: -1800n, 4000: -10000n, 4100: -500n });
      expect(await w.outbox()).toEqual([['posted', first.id, 1], ['reversed', first.id, 2], ['posted', second.id, 1]]);
      await expect(w.send('pos.daily_close', Z, { supersedes: 'z-close-1' })).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'ALREADY_SUPERSEDED', eventId: 'z-close-2' } });
      await expect(w.send('pos.daily_close', Z, { supersedes: 'no-such-event' })).rejects.toMatchObject({ details: { reason: 'UNKNOWN_EVENT' } });
      await expect(w.send('pos.cash_over_short', { direction: 'over', amountMinor: 1 }, { supersedes: 'z-close-2' })).rejects.toMatchObject({ details: { reason: 'OTHER_TYPE' } });
    });

    it('a held correction leaves the posted event in the books until it posts, also through a second correction', async () => {
      const w = await setup();
      await w.send('pos.daily_close', Z, { eventId: 'z-close-1' });
      const before = await w.balances();
      const withTips = { ...Z, tenders: [{ method: 'CASH', amountMinor: 4350, tipsMinor: 100 }, { method: 'CARD', acquirer: 'isracard', amountMinor: 8000 }] };
      const second = (await w.send('pos.daily_close', withTips, { eventId: 'z-close-2', supersedes: 'z-close-1' })).event;
      expect(second.status).toBe('HELD');
      expect(await w.balances()).toEqual(before);
      const third = (await w.send('pos.daily_close', { ...withTips, discountsMinor: 5 }, { eventId: 'z-close-3', supersedes: 'z-close-2' })).event;
      expect(third.status).toBe('HELD');
      await w.map('pos.daily_close:tips', '2900');
      expect((await releaseHeldEvents(w.store, w.organization.id, at)).map((e) => e.eventId)).toEqual(['z-close-3']);
      expect((await w.shown()).map(([kind]) => kind)).toEqual(['PARTNER', 'REVERSAL', 'PARTNER']);
      expect(await w.balances()).toEqual({ ...before, 1100: 4350n, 2900: -100n });
    });

    it('refuses a closed month and figures that do not add up, storing nothing, so the same id may be sent again', async () => {
      const w = await setup();
      const closed = await w.store.organizations.closeMonth(w.organization.id, '2026-11', null, at, { actorId: w.userId, requestId: null });
      expect(closed.kind).toBe('closed');
      await expect(w.send('pos.daily_close', Z, { eventId: 'z-close-1', occurredOn: '2026-11-30' })).rejects.toThrow(/2026-11/);
      await expect(w.send('pos.daily_close', { ...Z, overShortMinor: 0 }, { eventId: 'z-close-1' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'TENDERS_DIFFER' } });
      await expect(w.send('payroll.run_summary', { ...payroll, netPayMinor: 1 })).rejects.toMatchObject({ details: { reason: 'GROSS_DIFFERS' } });
      await expect(w.send('card.settlement', { acquirer: 'max', grossMinor: 10, feeNetMinor: 1, feeVatMinor: 0, depositedMinor: 8 })).rejects.toMatchObject({ details: { reason: 'SETTLEMENT_DIFFERS' } });
      expect([await w.journal(), await w.outbox()]).toEqual([[], []]);
      expect((await w.send('pos.daily_close', Z, { eventId: 'z-close-1' })).replayed).toBe(false);
    });

    it('an event held into a month that then closed keeps waiting, and never changes the closed month', async () => {
      const w = await setup();
      await w.send('payroll.run_summary', payroll, { occurredOn: '2026-11-30' });
      await w.store.organizations.closeMonth(w.organization.id, '2026-11', null, at, { actorId: w.userId, requestId: null });
      await mapPayroll(w);
      expect(await releaseHeldEvents(w.store, w.organization.id, at)).toEqual([]);
      expect(await w.journal()).toEqual([]);
      expect(await w.store.generalLedger.heldPartnerEvents(w.organization.id)).toHaveLength(1);
    });
  });
}
