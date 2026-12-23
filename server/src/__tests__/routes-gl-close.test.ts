import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { receiveEvent } from '../general-ledger/partner-events/post.js';
import { putMapping } from '../general-ledger/service.js';
import { enableMemoryPosting, memoryJournalOf } from '../repositories/memory-gl-posting.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type Person } from './helpers/accountants.js';

/** MUT-1285: who closes what while the books and the records disagree. Today is 2026-11-06, so October is the last ended month. */
async function setup(posting = true) {
  const serverEvents = memoryServerEvents();
  const h = accountantHarness({ generalLedger: { activateWithoutReplay: true }, accountantWrite: true, serverEvents });
  if (posting) enableMemoryPosting(h.store, { now: h.now });
  else h.store.generalLedger.journal = memoryJournalOf(h.store);
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  const accountant = await shared(h, owner, profileId);
  const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
  expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${(grants.items ?? grants)[0].id}/write`, json({ canWrite: true }, owner.auth, 'PUT'))).status).toBe(200);
  const base = `/v1/clients/${profileId}/ledger`;
  const ledger = (method: string, path: string, body?: unknown, who: Person = accountant) => h.app.request(`${base}${path}`, body === undefined ? { method, headers: { ...who.auth, ...idem() } } : json(body, { ...who.auth, ...idem() }, method));
  expect((await ledger('POST', '/books', {})).status).toBe(201);
  const customerId = ((await h.store.customers.create({ organizationId: profileId, name: 'Acme', email: null, phone: null, notes: null }, h.now())) as { id: string }).id;
  const income = (occurredOn: string) => h.app.request('/v1/income', json({ kind: 'received', amount: '100.00', currency: 'ILS', occurredOn, customerId }, { ...owner.on(profileId), ...idem() }));
  const close = (who: Person, month: string) => h.app.request('/v1/close', json({ month }, { ...who.on(profileId), ...idem() }));
  const reopen = (who: Person, month: string) => h.app.request('/v1/close/reopen', json({ month, reason: 'late invoice' }, { ...who.on(profileId), ...idem() }));
  return { h, owner, accountant, profileId, ledger, income, close, reopen, serverEvents };
}
const refusal = async (res: Response) => {
  const { error } = await read(res);
  return [res.status, error.code, error.details?.reason ?? error.details?.rules ?? null];
};

describe('month close on open books', () => {
  it('stops the accountant while a record is not in the books, never the owner', async () => {
    const s = await setup(false);
    expect((await s.income('2026-09-10')).status).toBe(201);
    expect(await refusal(await s.close(s.accountant, '2026-10'))).toEqual([409, 'LEDGER_FINDINGS_OPEN', { R23: 1 }]);
    // What is wrong in November does not hold October back; September's still does.
    expect((await s.close(s.owner, '2026-10')).status).toBe(200);
    expect(s.serverEvents.events.filter((e) => e.name === 'gl_period_closed').map((e) => e.properties)).toEqual([{ as: 'owner' }]);
  });

  it('lets the accountant close once the books agree, or the gap is later than the month or was accepted', async () => {
    const s = await setup();
    await s.income('2026-09-10');
    expect((await s.close(s.accountant, '2026-09')).status).toBe(200);
    expect(s.serverEvents.events.find((e) => e.name === 'gl_period_closed')?.properties).toEqual({ as: 'accountant' });

    const late = await setup(false);
    await late.income('2026-11-02');
    expect((await late.close(late.accountant, '2026-10')).status).toBe(200);
  });

  it('holds the month while an app’s event waits in it, and a reopened month takes the event', async () => {
    const s = await setup();
    const send = () =>
      s.h.store.generalLedger.partner(s.profileId, (tx) =>
        receiveEvent(tx, {
          organizationId: s.profileId, provider: 'MTHOOL', eventId: 'run-2026-10', type: 'payroll.run_summary', schemaVersion: 1, occurredOn: '2026-10-31', currency: 'ILS', externalId: 'run-10', label: null, branchKey: null, deviceKey: null,
          payload: { period: '2026-10', grossPayMinor: 10000, deductions: [], employerCosts: [], netPayMinor: 10000 }, fingerprint: 'f', supersedes: null, credential: 'service', credentialId: null,
        }, s.h.now()),
      );
    expect((await send()).event.status).toBe('HELD');
    expect((await s.close(s.accountant, '2026-09')).status).toBe(200);
    expect(await refusal(await s.close(s.accountant, '2026-10'))).toEqual([409, 'LEDGER_FINDINGS_OPEN', { R25: 1 }]);
    expect((await s.close(s.owner, '2026-10')).status).toBe(200);

    const suspense = (await s.h.store.generalLedger.read(s.profileId)).accounts.find((a) => a.systemRole === 'SUSPENSE')!;
    await putMapping(s.h.store, s.profileId, { kind: 'PARTNER_EVENT', key: 'MTHOOL:payroll.run_summary:net_pay_due', accountId: suspense.id, expectedVersion: null });
    expect(await s.h.store.generalLedger.heldPartnerEvents(s.profileId)).toHaveLength(1);
    expect((await s.reopen(s.owner, '2026-10')).status).toBe(200);
    expect(await s.h.store.generalLedger.heldPartnerEvents(s.profileId)).toEqual([]);
    expect((await read(await s.ledger('GET', '/entries?from=2026-10-31&to=2026-10-31'))).items).toMatchObject([{ kind: 'PARTNER', entryDate: '2026-10-31' }]);
  });
});

describe('year close', () => {
  it('closes and reopens a year for the accountant only, audited with the reason', async () => {
    const s = await setup();
    await s.income('2025-06-10');
    expect(await read(await s.ledger('GET', '/years'))).toEqual({ items: [], next: 2025, closedThrough: null });
    expect(await refusal(await s.ledger('POST', '/years/2025/close'))).toEqual([409, 'YEAR_OPEN_MONTHS', null]);
    expect((await s.close(s.owner, '2025-12')).status).toBe(200);
    expect(await refusal(await s.ledger('POST', '/years/2025/close', undefined, s.owner))).toEqual([403, 'LEDGER_ACCOUNTANT_ONLY', null]);
    const closed = await s.ledger('POST', '/years/2025/close');
    expect(closed.status, await closed.clone().text()).toBe(200);
    expect(await read(closed)).toMatchObject({ items: [{ year: 2025, closingEntryId: expect.any(String) }], next: 2026, closedThrough: '2025-12' });

    // The month belongs to a closed year now: the owner is told, and the accountant reopens the year first.
    expect(await refusal(await s.reopen(s.owner, '2025-12'))).toEqual([409, 'YEAR_CLOSED', null]);
    expect((await s.ledger('POST', '/years/2025/reopen', {})).status).toBe(422);
    expect((await s.ledger('POST', '/years/2025/reopen', { reason: 'late invoice' })).status).toBe(200);
    expect((await s.reopen(s.owner, '2025-12')).status).toBe(200);
    const audit = (await s.h.store.audit.listByOrganization(s.profileId, 100)).filter((a) => a.entityType === 'gl_fiscal_year');
    expect(audit.map((a) => [a.action, a.actorId, (a.metadata as { reason?: string }).reason ?? null]).sort()).toEqual([['general_ledger.period_reopened', s.accountant.userId, 'late invoice'], ['general_ledger.year_closed', s.accountant.userId, null]]);
    expect(s.serverEvents.events.filter((e) => e.name === 'gl_year_closed').map((e) => e.properties)).toEqual([{ action: 'close', as: 'accountant' }, { action: 'reopen', as: 'accountant' }]);
    expect((await s.ledger('POST', '/years/x/close')).status).toBe(422);
  });
});
