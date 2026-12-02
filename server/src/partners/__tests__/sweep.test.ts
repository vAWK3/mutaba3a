import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { CreateUserInput, ReferralDraft } from '../../repositories/ports.js';
import { runReferralSweep } from '../sweep.js';

/** MUT-580 (AC6): the daily expiry, on a fake clock: day 89 stays, day 90 is the boundary, day 91 expires; PAYING never moves. */
const DAY = 86_400_000;
const START = new Date('2026-09-01T09:00:00Z');
const after = (days: number) => new Date(START.getTime() + days * DAY);
let n = 0;

async function setup() {
  const store = new MemoryLedgerStore();
  const make = async () => {
    const input: CreateUserInput = { email: `s${++n}@shop.example`, displayName: 'S', passwordHash: 'h', locale: 'en', personal: { name: 'P', slug: `p-sweep-${n}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: START };
    return (await store.users.create(input)).user.id;
  };
  const partnerId = await make();
  const draft: ReferralDraft = { partnerUserId: partnerId, partnerKey: 'k', partnerLinkId: null, source: 'PARTNER_LINK', status: 'SIGNED_UP', voidReason: null, expiresAt: after(90) };
  const refer = async () => {
    const id = await make();
    await store.partners.record({ ...draft, referredUserId: id, at: START });
    return id;
  };
  return { store, refer };
}

describe('MUT-580 referral sweep (AC6)', () => {
  it('expires only SIGNED_UP rows past their window; PAYING stays; a second run moves nothing', async () => {
    const { store, refer } = await setup();
    const waiting = await refer();
    const paying = await refer();
    expect(await store.partners.markPaying(paying, after(30))).toBe(true);

    expect(await runReferralSweep(store, after(89))).toEqual({ expired: 0, batches: 1 });
    expect(await runReferralSweep(store, after(90))).toEqual({ expired: 0, batches: 1 });
    expect(await runReferralSweep(store, after(91))).toEqual({ expired: 1, batches: 1 });
    expect((await store.partners.referralOf(waiting))?.status).toBe('EXPIRED');
    expect(await store.partners.referralOf(paying)).toMatchObject({ status: 'PAYING', paidAt: after(30) });
    expect(await runReferralSweep(store, after(92))).toEqual({ expired: 0, batches: 1 });
  });

  it('a first payment after the window does not revive an expired referral', async () => {
    const { store, refer } = await setup();
    const late = await refer();
    expect(await store.partners.markPaying(late, after(95))).toBe(false);
    await runReferralSweep(store, after(95));
    expect(await store.partners.markPaying(late, after(96))).toBe(false);
    expect((await store.partners.referralOf(late))?.status).toBe('EXPIRED');
  });
});
