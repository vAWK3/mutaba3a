import { describe, expect, it } from 'vitest';
import { keyDigestOf } from '../../email/key-digest.js';
import { keyOf } from '../earlier-accounts-mail.js';
import { effectTable, formatEffectTable, type EffectDelivery, type EffectPerson } from '../mail-effect-core.js';
import { readEffectInput, runMailEffect } from '../mail-effect.js';

/** MUT-2049: digest match per audience, the baseline, first vs any entry, the 7-day cut, "<3", and nothing personal on stdout. */
const SEND = new Date('2026-12-13T10:00:00Z');
const NOW = new Date('2027-01-05T10:00:00Z');
const day = (n: number) => new Date(SEND.getTime() + n * 86_400_000);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const person = (n: number, over: Partial<EffectPerson> = {}): EffectPerson => ({
  id: uuid(n), email: `person${n}@secret.test`, createdAt: new Date('2026-10-01T00:00:00Z'), lastSignInAt: null, lastSessionAt: null,
  setupUsedAt: null, firstEntryAt: null, lastEntryAt: null, suppressedAt: null, ...over,
});
const delivery = (audience: 'setup' | 'welcome', p: EffectPerson, over: Partial<EffectDelivery> = {}): EffectDelivery => ({
  keyDigest: keyDigestOf(keyOf(audience, p.id)), status: 'SENT', createdAt: SEND, ...over,
});
const cellOf = (rows: ReturnType<typeof effectTable>['rows'], metric: string) => rows.find((r) => r.metric === metric)!.cells;

describe('effectTable', () => {
  const setupPeople = [1, 2, 3].map((n) => person(n));
  const welcomePeople = [4, 5, 6, 7].map((n) => person(n));
  const baseline = [8, 9, 10].map((n) => person(n));
  const lateJoiner = person(11, { createdAt: day(2) });

  it('matches each audience by its key digest and keeps unmailed people as the baseline', () => {
    const people = [...setupPeople, ...welcomePeople, ...baseline, lateJoiner];
    const deliveries = [...setupPeople.map((p) => delivery('setup', p)), ...welcomePeople.map((p, i) => delivery('welcome', p, i === 0 ? { status: 'FAILED' } : {}))];
    const { rows, firstSendAt } = effectTable({ people, deliveries, now: NOW });
    expect(firstSendAt).toEqual(SEND);
    expect(cellOf(rows, 'people')).toEqual({ setup: 3, welcome: 4, baseline: 3 });
    expect(cellOf(rows, 'mailed (send-log row)')).toEqual({ setup: 3, welcome: 4, baseline: 0 });
    expect(cellOf(rows, 'sent')).toEqual({ setup: 3, welcome: 3, baseline: 0 });
  });

  it('counts a bounce only after the send', () => {
    const early = person(1, { suppressedAt: day(-1) });
    const late = person(2, { suppressedAt: day(1) });
    const { rows } = effectTable({ people: [early, late], deliveries: [delivery('setup', early), delivery('setup', late)], now: NOW });
    expect(cellOf(rows, 'bounced or complained after the send').setup).toBe(1);
  });

  it('cuts the 7-day window and keeps the to-now window', () => {
    const quick = person(1, { lastSignInAt: day(3) });
    const slow = person(2, { lastSessionAt: day(10) });
    const never = person(3);
    const { rows } = effectTable({ people: [quick, slow, never], deliveries: [quick, slow, never].map((p) => delivery('welcome', p)), now: NOW });
    expect(cellOf(rows, 'signed in after the send, 7 days').welcome).toBe(1);
    expect(cellOf(rows, 'signed in after the send, to now').welcome).toBe(2);
  });

  it('a first entry needs no entry before the send; any entry counts either way', () => {
    const fresh = person(1, { firstEntryAt: day(1), lastEntryAt: day(1) });
    const had = person(2, { firstEntryAt: day(-5), lastEntryAt: day(2) });
    const { rows } = effectTable({ people: [fresh, had], deliveries: [fresh, had].map((p) => delivery('welcome', p)), now: NOW });
    expect(cellOf(rows, 'first entry after the send (none before), 7 days').welcome).toBe(1);
    expect(cellOf(rows, 'any entry after the send, 7 days').welcome).toBe(2);
  });

  it('reads setup finished after the send, and the baseline uses the first send as its start', () => {
    const done = person(1, { setupUsedAt: day(1) });
    const base = person(2, { lastSignInAt: day(2), firstEntryAt: day(2), lastEntryAt: day(2) });
    const { rows } = effectTable({ people: [done, base], deliveries: [delivery('setup', done)], now: NOW });
    expect(cellOf(rows, 'finished account setup after the send, 7 days').setup).toBe(1);
    expect(cellOf(rows, 'signed in after the send, 7 days').baseline).toBe(1);
    expect(cellOf(rows, 'first entry after the send (none before), to now').baseline).toBe(1);
  });

  it('prints "<3" for small cells and nothing personal', () => {
    const two = setupPeople.slice(0, 2);
    const people = [...two, ...welcomePeople, ...baseline.slice(0, 2)];
    const deliveries = [...two.map((p) => delivery('setup', p)), ...welcomePeople.map((p) => delivery('welcome', p))];
    const lines = formatEffectTable(effectTable({ people, deliveries, now: NOW }), NOW);
    const text = lines.join('\n');
    expect(text).toContain('<3');
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(text).not.toMatch(/@|secret\.test/);
    const peopleLine = lines.find((l) => l.startsWith('people'))!;
    expect(peopleLine).toMatch(/<3\s*\|\s+4\s*\|\s*<3/);
  });
});

describe('readEffectInput', () => {
  it('joins sessions, setup, entries and suppressions per person from grouped reads, and only asks the earlier templates', async () => {
    let template: unknown;
    const u = person(1);
    const tx = {
      user: { findMany: async () => [{ id: u.id, email: u.email, createdAt: u.createdAt, lastSignInAt: null }] },
      session: { groupBy: async () => [{ userId: u.id, _max: { createdAt: day(1) } }] },
      accountSetupToken: { groupBy: async () => [{ userId: u.id, _max: { usedAt: day(2) } }] },
      emailSuppression: { findMany: async () => [{ email: u.email, createdAt: day(3) }] },
      emailDelivery: { findMany: async (args: { where: { template: unknown } }) => { template = args.where.template; return []; } },
      receivable: { groupBy: async () => [{ createdByUserId: u.id, _min: { createdAt: day(4) }, _max: { createdAt: day(6) } }] },
      expense: { groupBy: async () => [{ createdByUserId: u.id, _min: { createdAt: day(2) }, _max: { createdAt: day(5) } }] },
      issuedDocument: { groupBy: async () => [{ createdByUserId: u.id, _min: { issuedAt: day(8) }, _max: { issuedAt: day(9) } }] },
    };
    const { people } = await readEffectInput(tx as never);
    expect(template).toEqual({ in: ['earlier-setup', 'earlier-welcome'] });
    expect(people[0]).toMatchObject({ lastSessionAt: day(1), setupUsedAt: day(2), suppressedAt: day(3), firstEntryAt: day(2), lastEntryAt: day(9) });
  });
});

describe('runMailEffect', () => {
  it('refuses without --read-only-ack and without DATABASE_URL, printing nothing to stdout', async () => {
    const out: string[] = [];
    const err: string[] = [];
    expect(await runMailEffect([], { DATABASE_URL: 'postgresql://x' }, (l) => out.push(l), (l) => err.push(l))).toBe(2);
    expect(await runMailEffect(['--read-only-ack'], {}, (l) => out.push(l), (l) => err.push(l))).toBe(2);
    expect(out).toEqual([]);
    expect(err).toHaveLength(2);
  });
});
