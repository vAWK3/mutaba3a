import { describe, expect, it } from 'vitest';
import { read } from './helpers/accountants.js';
import { describePayrollHours } from './helpers/payroll-hours-contract.js';
import { hoursFor, hoursHarness, hoursWorld, MONTH } from './helpers/payroll-hours.js';

describePayrollHours('Memory', () => null);

describe('limits (docs/contracts/payroll-hours.md)', () => {
  /** A whole working month of 22 days, with this many shifts on each. */
  const month = (employeeId: string, shifts: number) => {
    const days = Array.from({ length: 22 }, (_, i) => String(i + 1).padStart(2, '0'));
    return hoursFor(employeeId, { days: 22, minutes: 22 * 480, perDay: days.map((d) => ({ date: `2026-11-${d}`, minutes: 480, sessions: shifts > 0 ? Array.from({ length: shifts }, (_, n) => ({ start: `2026-11-${d}T0${n}:02:00+02:00`, end: `2026-11-${d}T16:02:00+02:00`, autoClosed: false })) : null })) });
  };

  it('300 employees are filed in one call, all or nothing; 301 are refused; more than 1 MiB is a 413', async () => {
    const w = await hoursWorld(hoursHarness(null));
    const ids = await Promise.all(Array.from({ length: 301 }, async (_, i) => {
      const made = await w.h.store.payroll.createEmployee({ organizationId: w.profileId, firstName: 'E', lastName: `${i}`, idNumberSealed: null, idNumberDigest: null, idNumberLast4: null, position: null, startOn: '2026-01-01', endOn: null, jurisdiction: 'IL', createdByUserId: null as never, items: [], at: w.h.now(), audit: [] });
      if (made.kind !== 'ok') throw new Error(made.kind);
      return made.employee.id;
    }));
    expect((await w.put(ids.map((id) => month(id, 0)))).status).toBe(422);
    const filed = await w.file(ids.slice(0, 300).map((id) => month(id, 0)));
    expect(filed).toHaveLength(300);
    expect(new Set(filed.map((f) => f.outcome))).toEqual(new Set(['filed']));
    expect(w.h.serverEvents.events.find((e) => e.name === 'payroll_hours_received')!.properties).toEqual({ provider: 'mthool', employees: 'over_50', outcome: 'filed' });
    // One shift on every day fits; with two the size stops it first, and the app sends the month in two calls.
    expect((await w.put(ids.slice(0, 300).map((id) => ({ ...month(id, 1), version: 2 })))).status).toBe(200);
    expect((await w.put(ids.slice(0, 300).map((id) => ({ ...month(id, 2), version: 3 })))).status).toBe(413);
    expect((await w.put(ids.slice(0, 150).map((id) => ({ ...month(id, 2), version: 3 })))).status).toBe(200);
  });

  it('120 filings and 1,200 reads an hour per business, each on its own', async () => {
    const w = await hoursWorld(hoursHarness(null));
    const sent = [hoursFor(w.employees[0])];
    for (let i = 0; i < 120; i += 1) expect((await w.put(sent)).status).toBe(200);
    const over = await w.put(sent);
    expect([over.status, (await read(over)).error.code]).toEqual([429, 'RATE_LIMITED']);
    expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
    // The world's setup read the accountants once.
    for (let i = 0; i < 1199; i += 1) expect((await w.get('/accountants')).status).toBe(200);
    expect((await w.get(`/hours/${MONTH}`)).status).toBe(429);
    const other = await hoursWorld(w.h);
    expect((await other.put([hoursFor(other.employees[0])])).status).toBe(200);
    w.later(61);
    expect((await w.put(sent)).status).toBe(200);
  });
});
