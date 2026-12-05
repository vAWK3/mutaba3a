import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { Me, OperatorPilotEndingRow } from '../../../api/client';
import { me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1108 (epic MUT-1101): Operator › Pilot ending. The server is stubbed with the rows it would answer: the page shows
 * days left (or grace), the mail stage, the plan, the recap headline, co-owners, a WhatsApp link only when the server
 * gave one, and copies the message it gave.
 */
const NOW = new Date('2026-12-20T12:00:00.000Z');
const SIMA = '11111111-cccc-4ccc-8ccc-111111111111';
const AMAL = '22222222-cccc-4ccc-8ccc-222222222222';
const CO = '33333333-cccc-4ccc-8ccc-333333333333';

const operator = (): Me => {
  const account = me([profile()], 'en');
  return { ...account, user: { ...account.user, operator: true } };
};

const row = (over: Partial<OperatorPilotEndingRow> = {}): OperatorPilotEndingRow => ({
  userId: SIMA,
  email: 'sima@laundry.example',
  displayName: 'Sima Khoury',
  locale: 'ar',
  cohort: 'dec-2026',
  plan: 'business',
  state: 'running',
  endsAt: '2026-12-26T21:59:59.000Z',
  graceEndsAt: '2027-01-02T21:59:59.000Z',
  daysLeft: 6,
  stage: 'd7',
  mailReached: 'd14',
  mailPending: null,
  paid: false,
  recap: { transactions: 137, allocationNumbers: 41, minutesSaved: 1100 },
  lastSignInAt: '2026-12-19T08:00:00.000Z',
  coOwners: [{ userId: CO, displayName: 'Rami Khoury', email: 'rami@laundry.example' }],
  phone: '+972521234567',
  whatsapp: 'https://wa.me/972521234567?text=hello',
  message: 'مرحبًا سيما، تنتهي تجربة متابعة.',
  ...over,
});

function portal(items: OperatorPilotEndingRow[]) {
  const api = stubApi({
    'GET /v1/me': () => ok(operator()),
    'GET /v1/operator/signup-reviews': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/firm-requests': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/pilot-ending': () => ok({ items }),
  });
  return { ...renderPortal('/operator/pilot-ending'), api };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Operator › Pilot ending (MUT-1108)', () => {
  it('has its own tab and lists a tester with days left, plan, mail stage, recap, co-owners and a WhatsApp link', async () => {
    portal([row()]);
    expect(await screen.findByRole('link', { name: 'Pilot ending' })).toHaveAttribute('aria-current', 'page');
    const item = within(within(await screen.findByRole('list', { name: 'Pilots ending' })).getByRole('listitem'));
    expect(item.getByText('Sima Khoury')).toBeInTheDocument();
    expect(item.getByText(/6 days left/)).toBeInTheDocument();
    expect(item.getByText(/Business/)).toBeInTheDocument();
    expect(item.getByText(/Mailed: d14/)).toBeInTheDocument();
    expect(item.getByText(/about 18 hours/)).toBeInTheDocument();
    expect(item.getByText(/Rami Khoury/)).toBeInTheDocument();
    expect(item.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/972521234567?text=hello');
  });

  it('shows grace days, a paid tester, and a mail that waits; no WhatsApp link without a phone', async () => {
    portal([
      row({ state: 'grace', daysLeft: 3, stage: 'grace', whatsapp: null, phone: null, mailPending: 'capped', displayName: 'Amal Nasser', userId: AMAL, email: 'amal@x.example' }),
      row({ paid: true, displayName: 'Paid Person', userId: CO, email: 'paid@x.example', recap: null }),
    ]);
    const list = within(await screen.findByRole('list', { name: 'Pilots ending' }));
    const grace = within(list.getAllByRole('listitem')[0]!);
    expect(grace.getByText(/Grace · 3 days left/)).toBeInTheDocument();
    expect(grace.getByText(/mail waits/)).toBeInTheDocument();
    expect(grace.queryByRole('link', { name: 'WhatsApp' })).toBeNull();
    const paid = within(list.getAllByRole('listitem')[1]!);
    expect(paid.getByText(/^Paid ·/)).toBeInTheDocument();
    expect(paid.getByText('Nothing recorded')).toBeInTheDocument();
  });

  it('copies the short message', async () => {
    const { user } = portal([row()]);
    await user.click(await screen.findByRole('button', { name: 'Copy message' }));
    expect(await navigator.clipboard.readText()).toBe('مرحبًا سيما، تنتهي تجربة متابعة.');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('says so when no pilot ends in the next 30 days', async () => {
    portal([]);
    expect(await screen.findByRole('heading', { name: 'No pilots end in the next 30 days' })).toBeInTheDocument();
  });
});
