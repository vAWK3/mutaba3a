import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { momentEntry } from '../catalog.js';
import { DEFAULT_HOLDOUT, holdoutBucket, holdoutRow, inHoldout, NO_HOLDOUT } from '../holdout.js';

/** MUT-1232 (ADR-444): the hash-based holdout. */
describe('holdout', () => {
  it('holds out 10% ± 1 of 100,000 people', () => {
    let held = 0;
    for (let i = 0; i < 100_000; i += 1) if (inHoldout(randomUUID(), DEFAULT_HOLDOUT)) held += 1;
    const share = held / 1000;
    expect(share).toBeGreaterThan(9);
    expect(share).toBeLessThan(11);
  });

  it('puts people in all 100 buckets about evenly (a single byte mod 100 would not)', () => {
    const counts = new Array<number>(100).fill(0);
    for (let i = 0; i < 100_000; i += 1) counts[holdoutBucket(randomUUID(), 'salt-for-the-bucket-test')]! += 1;
    // Expected 1000 each; a byte mod 100 would give 1172 for buckets 0..55 and 781 for 56..99.
    expect(Math.min(...counts)).toBeGreaterThan(880);
    expect(Math.max(...counts)).toBeLessThan(1120);
  });

  it('is stable per person and salt, and a new salt re-draws', () => {
    const id = '5d1c6a0e-3b3a-4c61-9a45-0d3b5b6f3a10';
    expect(holdoutBucket(id, 'salt-one-salt')).toBe(holdoutBucket(id, 'salt-one-salt'));
    const people = Array.from({ length: 2000 }, () => randomUUID());
    const a = people.filter((p) => inHoldout(p, { pct: 10, salt: 'salt-one-salt' }));
    const b = people.filter((p) => inHoldout(p, { pct: 10, salt: 'salt-two-salt' }));
    expect(a.length).toBeGreaterThan(0);
    expect(a.filter((p) => b.includes(p)).length).toBeLessThan(a.length / 2);
  });

  it('holds nobody out at 0% and with no holdout configured; a larger share holds out a superset', () => {
    const people = Array.from({ length: 500 }, () => randomUUID());
    expect(people.some((p) => inHoldout(p, { pct: 0, salt: 'whatever-salt' }))).toBe(false);
    expect(people.some((p) => inHoldout(p, NO_HOLDOUT))).toBe(false);
    const ten = people.filter((p) => inHoldout(p, { pct: 10, salt: DEFAULT_HOLDOUT.salt }));
    const twenty = people.filter((p) => inHoldout(p, { pct: 20, salt: DEFAULT_HOLDOUT.salt }));
    expect(ten.every((p) => twenty.includes(p))).toBe(true);
  });

  it('writes one suppressed row, reason holdout, with the same id every time', () => {
    const entry = momentEntry('tip.scan')!;
    const user = randomUUID();
    const first = holdoutRow({ userId: user, entry, channel: 'portal', at: new Date('2026-12-05T10:00:00Z') });
    const later = holdoutRow({ userId: user, entry, channel: 'phone', at: new Date('2026-12-09T10:00:00Z') });
    expect(first).toMatchObject({ kind: 'suppressed', momentId: 'tip.scan', class: 'discovery', meta: { reason: 'holdout' } });
    expect(later.clientEventId).toBe(first.clientEventId);
    expect(first.clientEventId.length).toBeLessThanOrEqual(64);
    expect(holdoutRow({ userId: randomUUID(), entry, channel: 'portal', at: new Date() }).clientEventId).not.toBe(first.clientEventId);
  });
});
