import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { REVIEW_ID, reviewItem } from './reviewFixtures';
import { firmProfile } from './billFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-1809 (pick A): a supplier's credit note applies inside the To review drawer. */

const REVIEW = `/p/${ORG_A}/review`;
const BILL = ['', 'b1111111-1111-4111-8111-111111111111', 'b2222222-2222-4222-8222-222222222222', 'b3333333-3333-4333-8333-333333333333', 'b4444444-4444-4444-8444-444444444444'];
const CN = reviewItem({ id: `receipt:${REVIEW_ID[1]}`, kind: 'CREDIT_NOTE', documentKind: 'CREDIT_NOTE', read: { party: 'Bezeq', amountMinor: '23400', currency: 'ILS', date: '2026-12-01' }, opens: { kind: 'RECEIPT', id: REVIEW_ID[1] } });
const NEXT = reviewItem({ id: `receipt:${REVIEW_ID[2]}`, read: { party: 'Shufersal', amountMinor: '4500', currency: 'ILS', date: '2026-12-02' }, opens: { kind: 'RECEIPT', id: REVIEW_ID[2] } });

const suggestion = (n: number, matchedBy: 'reference' | 'vendor_amount' | 'filed', over: Record<string, unknown> = {}) => ({
  target: { kind: 'bill', id: BILL[n] },
  matchedBy,
  left: '936.00',
  vendor: 'Bezeq',
  reference: `44${70 + n}`,
  date: '2026-11-01',
  amount: '1170.00',
  title: null,
  ...over,
});
const read = { vendor: 'Bezeq', vendorId: null, currency: 'ILS', amount: '234.00', issueDate: '2026-12-01', reference: 'CN-1043', referencedNumber: '4471' };
const credit = (over: Record<string, unknown> = {}) => ({
  id: 'c1111111-1111-4111-8111-111111111111',
  vendorId: 'v1',
  vendor: 'Bezeq',
  currency: 'ILS',
  amount: '234.00',
  applied: '234.00',
  left: '0.00',
  issueDate: '2026-12-01',
  reference: 'CN-1043',
  referencedNumber: '4471',
  status: 'APPLIED',
  receiptId: REVIEW_ID[1],
  applications: [{ id: 'a1111111-1111-4111-8111-111111111111', target: { kind: 'bill', id: BILL[1] }, amount: '234.00', appliedOn: '2026-12-01', createdAt: '2026-12-12T10:00:00Z', reversedAt: null }],
  version: 2,
  createdAt: '2026-12-12T10:00:00Z',
  updatedAt: '2026-12-12T10:00:00Z',
  ...over,
});

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, suggestions: ReturnType<typeof suggestion>[], routes: Record<string, Handler> = {}, opts: { features?: string[]; profiles?: Parameters<typeof me>[0]; read?: typeof read } = {}) {
  const account = me(opts.profiles ?? [firmProfile()]);
  account.user.features = opts.features ?? ['review_inbox', 'supplier_credits'];
  const items = [CN, NEXT];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/review': () => ok({ items, nextCursor: null }),
    'GET /v1/review/counts': () => ok({ total: items.length, unknownDirection: 0, byDirection: { IN: 0, OUT: items.length } }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/supplier-credits/suggest': () => ok({ read: opts.read ?? read, creditId: null, suggestions }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const open = `${REVIEW}?item=${encodeURIComponent(CN.id)}`;
const lastCall = (api: ReturnType<typeof stubApi>, key: string) => [...api.calls].reverse().find((c) => `${c.method} ${c.url.pathname}` === key);

describe('the credit note drawer (pick A)', () => {
  it('lists up to three suggestions and chooses only the bill whose number the note names', async () => {
    portal(open, [suggestion(2, 'vendor_amount'), suggestion(1, 'reference'), suggestion(3, 'vendor_amount'), suggestion(4, 'vendor_amount')]);
    const group = await screen.findByRole('radiogroup');
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios.filter((r) => (r as HTMLInputElement).checked)).toHaveLength(1);
    expect(within(group).getByRole('radio', { name: /Bill 4471/ })).toBeChecked();
    expect(within(group).getByText('Ref 4471')).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveValue('234.00');
    expect(screen.getByRole('button', { name: 'Apply ₪234.00' })).toBeEnabled();
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_suggested', { match: 'reference', candidates: 3, place: 'review' });
  });

  it('applies in one write, says so with Undo, and walks on', async () => {
    const reverse = vi.fn(() => ok(credit({ applied: '0.00', left: '234.00', status: 'OPEN' })));
    const { api, router, user } = portal(open, [suggestion(1, 'reference')], {
      'POST /v1/supplier-credits': () => ok(credit(), 201),
      [`POST /v1/supplier-credits/c1111111-1111-4111-8111-111111111111/applications/a1111111-1111-4111-8111-111111111111/reverse`]: reverse,
    });
    await user.click(await screen.findByRole('button', { name: 'Apply ₪234.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    const call = lastCall(api, 'POST /v1/supplier-credits')!;
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
    expect(call.body).toEqual({ receiptId: REVIEW_ID[1], vendor: 'Bezeq', currency: 'ILS', amount: '234.00', issueDate: '2026-12-01', reference: 'CN-1043', referencedNumber: '4471', apply: { billId: BILL[1], amount: '234.00' } });
    expect(await screen.findByText('Applied to bill 4471')).toBeInTheDocument();
    await waitFor(() => expect(locationOf(router)).toContain(`item=${encodeURIComponent(NEXT.id)}`));
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_applied', { match: 'reference', target: 'bill', place: 'review', currency: 'ILS', partial: false, settled: false });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(reverse).toHaveBeenCalledTimes(1));
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_unapplied', { via: 'toast', target: 'bill', age_days_bucket: 'today' });
  });

  it('chooses nothing without a number match: Keep as credit is the one action until a pick', async () => {
    const { user } = portal(open, [suggestion(1, 'vendor_amount'), suggestion(2, 'vendor_amount')]);
    const group = await screen.findByRole('radiogroup');
    within(group).getAllByRole('radio').forEach((r) => expect(r).not.toBeChecked());
    expect(screen.queryByLabelText('Amount')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Apply/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep as credit' })).toBeEnabled();
    await user.click(within(group).getByRole('radio', { name: /Bill 4472/ }));
    expect(screen.getByRole('button', { name: 'Apply ₪234.00' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Keep as credit' })).toBeEnabled();
  });

  it('caps the amount at what fits: more is refused at the field, less is applied', async () => {
    const { api, user } = portal(open, [suggestion(1, 'reference', { left: '100.00' })], { 'POST /v1/supplier-credits': () => ok(credit({ applied: '60.00', left: '174.00', status: 'OPEN' }), 201) });
    const amount = await screen.findByLabelText('Amount');
    expect(amount).toHaveValue('100.00');
    await user.clear(amount);
    await user.type(amount, '150');
    expect(await screen.findByText('No more than ₪100.00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply ₪150.00' })).toBeDisabled();
    await user.clear(amount);
    await user.type(amount, '60');
    await user.click(screen.getByRole('button', { name: 'Apply ₪60.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    expect(lastCall(api, 'POST /v1/supplier-credits')!.body).toMatchObject({ amount: '234.00', apply: { billId: BILL[1], amount: '60.00' } });
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_applied', expect.objectContaining({ partial: true }));
  });

  it('shows the server’s refusal at the field and counts it', async () => {
    const { user } = portal(open, [suggestion(1, 'reference')], { 'POST /v1/supplier-credits': () => fail(409, 'CONFLICT', { reason: 'AMOUNT_OVER_LEFT', left: '120.00' }) });
    await user.click(await screen.findByRole('button', { name: 'Apply ₪234.00' }));
    expect(await screen.findByText('No more than ₪120.00')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_refused', { reason: 'over_outstanding', place: 'review' });
  });

  it('shows another refusal in the drawer’s banner', async () => {
    const { user } = portal(open, [suggestion(1, 'reference')], { 'POST /v1/supplier-credits': () => fail(409, 'CONFLICT', { reason: 'ALREADY_APPLIED' }) });
    await user.click(await screen.findByRole('button', { name: 'Apply ₪234.00' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Already applied');
  });

  it('keeps the credit on the supplier with nothing applied, and counts it', async () => {
    const { api, user } = portal(open, [suggestion(1, 'vendor_amount')], { 'POST /v1/supplier-credits': () => ok(credit({ applied: '0.00', left: '234.00', status: 'OPEN', applications: [] }), 201) });
    await user.click(await screen.findByRole('button', { name: 'Keep as credit' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    expect(lastCall(api, 'POST /v1/supplier-credits')!.body).not.toHaveProperty('apply');
    expect(await screen.findByText('Kept as credit')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('credit_note_kept', { source: 'scan', currency: 'ILS', had_suggestions: true });
  });

  it('with no suggestion says so and offers Keep as credit', async () => {
    portal(open, []);
    expect(await screen.findByText('No open bill from Bezeq')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep as credit' })).toBeEnabled();
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_suggested', { match: 'none', candidates: 0, place: 'review' });
  });

  it('lists an expense with its Paid tag and sends it as expenseId', async () => {
    const { api, user } = portal(open, [{ ...suggestion(1, 'vendor_amount'), target: { kind: 'expense', id: 'e1111111-1111-4111-8111-111111111111' }, reference: null, title: 'Router' }], { 'POST /v1/supplier-credits': () => ok(credit(), 201) });
    const group = await screen.findByRole('radiogroup');
    expect(within(group).getByText('Paid')).toBeInTheDocument();
    await user.click(within(group).getByRole('radio', { name: /Router/ }));
    await user.click(screen.getByRole('button', { name: 'Apply ₪234.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    expect(lastCall(api, 'POST /v1/supplier-credits')!.body).toMatchObject({ apply: { expenseId: 'e1111111-1111-4111-8111-111111111111', amount: '234.00' } });
  });

  it('falls back to the receipt’s own review when the read lacks a part a credit needs', async () => {
    portal(open, [], {}, { read: { ...read, vendor: null as unknown as string } });
    expect(await within(await screen.findByRole('dialog', { name: 'Bezeq' })).findByRole('link', { name: 'Review' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keep as credit' })).not.toBeInTheDocument();
  });
});

describe('where it is not offered', () => {
  it('leaves the plain Open while the server has supplier credits off, and asks for nothing', async () => {
    const { api } = portal(open, [], {}, { features: ['review_inbox'] });
    expect(await within(await screen.findByRole('dialog', { name: 'Bezeq' })).findByRole('link', { name: 'Review' })).toBeInTheDocument();
    expect(api.count('GET /v1/supplier-credits/suggest')).toBe(0);
    expect(screen.queryByRole('button', { name: 'Keep as credit' })).not.toBeInTheDocument();
  });

  it('leaves the plain Open for a role that only reads bills', async () => {
    const { api } = portal(open, [], {}, { profiles: [firmProfile('read')] });
    expect(await within(await screen.findByRole('dialog', { name: 'Bezeq' })).findByRole('link', { name: 'Review' })).toBeInTheDocument();
    expect(api.count('GET /v1/supplier-credits/suggest')).toBe(0);
  });

  it('leaves the plain Open on a profile without bills', async () => {
    const { api } = portal(open, [], {}, { profiles: [profile()] });
    expect(await within(await screen.findByRole('dialog', { name: 'Bezeq' })).findByRole('link', { name: 'Review' })).toBeInTheDocument();
    expect(api.count('GET /v1/supplier-credits/suggest')).toBe(0);
  });
});
