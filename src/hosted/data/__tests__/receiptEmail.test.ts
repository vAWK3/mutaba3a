import { describe, it, expect } from 'vitest';
import type { ReceiptEmail, ReceiptEmailArrival, ReceiptEmailSender } from '../../api/client';
import { atSenderLimit, canRemove, canResend, localDayOf, orderedSenders, stripViewOf } from '../receiptEmail';

const email = (over: Partial<ReceiptEmail> = {}): ReceiptEmail => ({
  address: 'receipts@inbox.mtb3a.com',
  senders: [],
  maxSenders: 10,
  available: true,
  month: { used: 0, cap: 50, resetsOn: '2027-01-01' },
  lastReceivedAt: null,
  gmailConfirmations: [],
  introSeen: false,
  enabled: true,
  ...over,
});
const sender = (over: Partial<ReceiptEmailSender> = {}): ReceiptEmailSender => ({
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@shop.example',
  profileId: '22222222-2222-4222-8222-222222222222',
  status: 'verified',
  pausedReason: null,
  verifiedAt: '2026-12-01T10:00:00.000Z',
  isAccountEmail: false,
  mine: true,
  addedBy: null,
  ...over,
});
const arrival = (outcome: ReceiptEmailArrival['outcome']): ReceiptEmailArrival => ({
  id: '33333333-3333-4333-8333-333333333333',
  receivedAt: '2026-12-02T10:00:00.000Z',
  subject: 'Order',
  outcome,
  mode: 'manual',
  profileId: '22222222-2222-4222-8222-222222222222',
  receiptIds: [],
  ignored: 0,
  releasesOn: null,
});

describe('stripViewOf (MUT-1075 strip state machine)', () => {
  it('Starter has no strip', () => {
    expect(stripViewOf(email({ available: false, month: { used: 0, cap: 0, resetsOn: '2027-01-01' } }), [])).toBeNull();
  });
  it('is a card until the first email arrives, then one line', () => {
    expect(stripViewOf(email(), [])?.kind).toBe('card');
    expect(stripViewOf(email({ lastReceivedAt: '2026-12-02T10:00:00.000Z', month: { used: 3, cap: 50, resetsOn: '2027-01-01' } }), [])?.kind).toBe('line');
  });
  it('MUT-1141: switched off is one "off" line, before the card, Gmail or the cap; Starter still has none', () => {
    expect(stripViewOf(email({ enabled: false }), [])?.kind).toBe('off');
    expect(stripViewOf(email({ enabled: false, lastReceivedAt: '2026-12-02T10:00:00.000Z', month: { used: 50, cap: 50, resetsOn: '2027-01-01' } }), [arrival('held')])?.kind).toBe('off');
    expect(stripViewOf(email({ enabled: false, available: false, month: { used: 0, cap: 0, resetsOn: '2027-01-01' } }), [])).toBeNull();
  });
  it('collapses the card to the line once the person dismissed it, with no email yet', () => {
    expect(stripViewOf(email({ introSeen: true }), [])?.kind).toBe('line');
  });
  it('turns near the cap from 80%, at the cap when full', () => {
    const base = { lastReceivedAt: '2026-12-02T10:00:00.000Z' };
    expect(stripViewOf(email({ ...base, month: { used: 39, cap: 50, resetsOn: '2027-01-01' } }), [])?.kind).toBe('line');
    expect(stripViewOf(email({ ...base, month: { used: 40, cap: 50, resetsOn: '2027-01-01' } }), [])?.kind).toBe('near');
    expect(stripViewOf(email({ ...base, month: { used: 50, cap: 50, resetsOn: '2027-01-01' } }), [])?.kind).toBe('cap');
  });
  it('held mail shows with its count, over the cap line', () => {
    const view = stripViewOf(email({ lastReceivedAt: '2026-12-02T10:00:00.000Z', month: { used: 50, cap: 50, resetsOn: '2027-01-01' } }), [arrival('held'), arrival('held'), arrival('to_review')]);
    expect(view).toMatchObject({ kind: 'held', held: 2 });
  });
  it("Gmail's request wins over everything", () => {
    const gmail = [{ email: 'a@gmail.com', code: '1', url: 'https://mail.google.com/x', expiresAt: '2026-12-09T00:00:00.000Z' }];
    expect(stripViewOf(email({ gmailConfirmations: gmail, month: { used: 50, cap: 50, resetsOn: '2027-01-01' } }), [arrival('held')])?.kind).toBe('gmail');
  });
  it('never divides by a zero cap', () => {
    expect(stripViewOf(email({ lastReceivedAt: '2026-12-02T10:00:00.000Z', month: { used: 0, cap: 0, resetsOn: '2027-01-01' } }), [])?.kind).toBe('line');
  });
});

describe('address rules', () => {
  it('lists the account email first', () => {
    const rows = orderedSenders([sender({ id: 'a' }), sender({ id: 'b', isAccountEmail: true })]);
    expect(rows.map((r) => r.id)).toEqual(['b', 'a']);
  });
  it('resends only a pending or expired address that is not the account email', () => {
    expect(canResend(sender({ status: 'pending' }))).toBe(true);
    expect(canResend(sender({ status: 'expired' }))).toBe(true);
    expect(canResend(sender({ status: 'verified' }))).toBe(false);
    expect(canResend(sender({ status: 'pending', isAccountEmail: true }))).toBe(false);
  });
  it('never removes the account email', () => {
    expect(canRemove(sender({ isAccountEmail: true }))).toBe(false);
    expect(canRemove(sender())).toBe(true);
  });
  it("counts only your own added addresses against the maximum", () => {
    const rows = [sender({ isAccountEmail: true }), sender({ id: 'x' }), sender({ id: 'y', mine: false })];
    expect(atSenderLimit(rows, 2)).toBe(false);
    expect(atSenderLimit(rows, 1)).toBe(true);
  });
  it('names the local day of a timestamp', () => {
    expect(localDayOf(new Date(2026, 11, 2, 12, 0).toISOString())).toBe('2026-12-02');
  });
});
