import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { BooksCheckFinding, BooksCheckLatest, Me, TaxIdentity } from '../../api/client';
import { resetBatches } from '../../data/booksCheckBatch';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-2553 (sidebar on): "Business type not set" opens Business details over Books check, so the list is never left;
 * a save checks again. Off, it goes to the profile's settings as before.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CHECK = `/p/${ORG_A}/check`;
const r9: BooksCheckFinding = { id: uuid(309), rule: 'R9', confidence: 'SUGGESTED', action: 'NONE', actionArgs: {}, receiptIds: [], expenseIds: [], candidates: [], subjectOn: null, status: 'OPEN' };
const run = { id: uuid(1), trigger: 'ON_DEMAND', status: 'DONE', startedAt: '2026-12-02T14:30:00Z', finishedAt: '2026-12-02T14:32:00Z', counts: { byRule: { R9: 1 }, exact: 0, suggested: 1 } } as const;
const identity: TaxIdentity = { legalName: null, tradeName: null, businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', activity: 'SERVICES', companyNumber: null, idNumber: { last4: '1234' }, withholdingFileNumber: '912345678', vatFileNumber: null, answeredAt: null, laterAt: null, fieldChanges: {}, changedByAccountant: [], version: 3, warnings: [] };

function portal(nav: boolean) {
  const m = me([profile({ type: 'BUSINESS', owned: true, writerOfRecord: null, access: { payments: 'read', expenses: 'read-write', capture: 'read-write' } })]);
  const account: Me = { ...m, booksCheck: { access: 'full' } };
  account.user.features = nav ? ['portal_nav', 'client_identity'] : ['client_identity'];
  let fixed = false;
  const save: Handler = () => {
    fixed = true;
    return ok({ ...identity, legalName: 'Sader Studio', version: 4 });
  };
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/books-check/latest': () => ok<BooksCheckLatest>({ access: 'full', window: 'M3', nextPlan: null, run, running: false, findings: fixed ? [] : [r9], dismissed: [], subjects: { receipts: {}, expenses: {} } }),
    'POST /v1/books-check/runs': () => ok({ run }, 202),
    [`GET /v1/profiles/${ORG_A}/tax-identity`]: () => ok(identity),
    [`PUT /v1/profiles/${ORG_A}/tax-identity`]: save,
    [`PATCH /v1/profiles/${ORG_A}/tax-identity`]: save,
  });
  return { ...renderPortal(CHECK), api };
}

const set = async () => within(await screen.findByRole('complementary')).getByRole('button', { name: 'Set' });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetBatches();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('fixing business details from Books check (MUT-2553)', () => {
  it('opens over the list; Back closes it and the list is still there, with nothing checked again', async () => {
    const { user, router, history, api } = portal(true);
    await user.click(await set());
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(locationOf(router)).toContain(`${CHECK}?`);
    expect(locationOf(router)).toContain('fix=business');
    history.back();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await set()).toBeInTheDocument();
    expect(api.count('POST /v1/books-check/runs')).toBe(0);
  });

  it('a save checks again and the fixed row is no longer listed', async () => {
    const { user, api } = portal(true);
    await user.click(await set());
    const dialog = await screen.findByRole('dialog');
    await user.type(await within(dialog).findByLabelText('Legal name'), 'Sader Studio');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.count('POST /v1/books-check/runs')).toBe(1));
    await waitFor(() => expect(screen.queryByText('Business type not set')).toBeNull());
  });

  it('with the sidebar off it goes to the profile’s Business details, as before', async () => {
    const { user, router } = portal(false);
    await user.click(await set());
    await waitFor(() => expect(locationOf(router)).toContain(`/p/${ORG_A}/profiles/${ORG_A}/business`));
  });
});
