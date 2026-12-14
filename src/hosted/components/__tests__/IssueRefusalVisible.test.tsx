import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup } from '../../api/client';

/** MUT-1952: a refused issue is always on screen, takes focus, and keeps what was typed. */

const READY: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const CLIENT = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Acme', version: 1 };

function portal(issue: Handler) {
  const shop: HostedProfile = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false }) as HostedProfile;
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', 'business_details', 'client_identity'];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(READY),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/payment-accounts': () => ok({ items: [] }),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    'GET /v1/customers': () => ok({ items: [CLIENT], nextCursor: null }),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], totals: {}, allocation: null }),
    'POST /v1/issued-documents': issue,
  });
  return { ...renderPortal(`/p/${ORG_A}/owed`), api };
}
type User = ReturnType<typeof renderPortal>['user'];
const open = async (user: User) => {
  await user.click(await screen.findByTestId('issue-open'));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};
const fill = async (user: User, drawer: ReturnType<typeof within>) => {
  await user.type(drawer.getByLabelText('Client'), 'Acme');
  await user.click(await drawer.findByRole('option', { name: /Acme/ }));
  await user.type(drawer.getByLabelText('Description'), 'Work');
  await user.type(drawer.getByLabelText('Price'), '100');
};

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

describe('a refused issue is visible (MUT-1952)', () => {
  it('a Tax Authority refusal shows its own line, in focus, and keeps the draft', async () => {
    const { user, api } = portal(() => fail(422, 'VALIDATION_FAILED', { reason: 'ALLOCATION_REFUSED', errors: [] }));
    const drawer = await open(user);
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    const line = await drawer.findByTestId('issue-refusal');
    expect(line).toHaveTextContent("The Tax Authority refused the allocation number. Check the client's number and the amounts.");
    expect(line).toHaveAttribute('aria-live', 'assertive');
    await waitFor(() => expect(line).toHaveFocus());
    // Nothing typed is lost.
    expect(drawer.getByLabelText('Description')).toHaveValue('Work');
    expect(drawer.getByLabelText('Price')).toHaveValue('100');
    expect(drawer.getByLabelText('Client')).toHaveValue('Acme');
    expect(api.count('POST /v1/issued-documents')).toBe(1);
  });

  it('a code with its own message shows that message', async () => {
    const { user } = portal(() => fail(422, 'VALIDATION_FAILED', { reason: 'EXEMPT_DEALER_TAX_INVOICE' }));
    const drawer = await open(user);
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByTestId('issue-refusal')).toHaveTextContent('An exempt dealer issues receipts only.');
  });

  it('a tax-details refusal whose card is not on screen falls back to the line', async () => {
    // The setup the drawer read says it can issue, so no card shows: the refusal must not vanish.
    const { user } = portal(() => fail(409, 'CONFLICT', { reason: 'ISSUING_SETUP_INCOMPLETE', missing: ['TAX_IDENTITY'], fields: [], taxIdentityFields: ['legalName'] }));
    const drawer = await open(user);
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByTestId('issue-refusal')).toHaveTextContent('Finish the invoicing setup before issuing.');
  });

  it('a Tax Authority outage (502) is on screen too', async () => {
    const { user } = portal(() => fail(502, 'TAX_AUTHORITY_UNAVAILABLE'));
    const drawer = await open(user);
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByTestId('issue-refusal')).toHaveTextContent("The Tax Authority isn't answering. Nothing was issued.");
  });

  it('a code the map does not know shows the server-fault line', async () => {
    const { user } = portal(() => fail(500, 'SOMETHING_NEW'));
    const drawer = await open(user);
    await fill(user, drawer);
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByTestId('issue-refusal')).toHaveTextContent("Something went wrong on our side. Trying again won't issue it twice.");
  });
});
