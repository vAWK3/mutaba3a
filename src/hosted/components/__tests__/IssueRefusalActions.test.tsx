import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup } from '../../api/client';

/**
 * MUT-1952 part 2 (option A): what the issue drawer's refusal banner offers. A held number: Cancel, Ask the accountant,
 * Enter a number by hand, never issue without a number until the accountant approved; Show original error is collapsed;
 * Ask for help goes to the accountant, or support, or both on a system fault, and only on the person's tap.
 */

const READY: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'done' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const CLIENT = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Acme', version: 1 };
const HELD_KEY = 'held-key-1111-2222';
const AUTHORITY_TEXT = 'החשבונית הוחזקה';
const PREVIEW = {
  net: '100.00',
  vat: '18.00',
  gross: '118.00',
  vatRateBasisPoints: 1800,
  vatTreatment: 'STANDARD',
  lines: [],
  allocation: { mode: 'AUTOMATIC', automaticOn: null, nextNumber: 7, documentDate: '2026-12-14', net: '100.00', customerTaxId: '516123452', requestUrl: 'https://example.test/allocation', automaticAvailable: true },
};
const HELD = () => fail(409, 'CONFLICT', { reason: 'ALLOCATION_HELD', heldKey: HELD_KEY, choices: ['CANCEL'], accountantChoices: ['CANCEL', 'CONTINUE', 'FURTHER_OBJECTION'], authorityMessage: AUTHORITY_TEXT });

function portal(issue: Handler, extra: Record<string, Handler> = {}, features: string[] = []) {
  const shop: HostedProfile = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false }) as HostedProfile;
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', 'business_details', 'client_identity', ...features];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(READY),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/payment-accounts': () => ok({ items: [] }),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    'GET /v1/customers': () => ok({ items: [CLIENT], nextCursor: null }),
    'POST /v1/issued-documents/preview': () => ok(PREVIEW),
    'GET /v1/issuing/allocation-holds': () => ok({ holds: [] }),
    'POST /v1/issued-documents': issue,
    ...extra,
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
const refuse = async (user: User) => {
  const drawer = await open(user);
  await fill(user, drawer);
  await user.click(drawer.getByTestId('issue-submit'));
  await drawer.findByTestId('issue-refusal');
  return drawer;
};
const accountantOn = { 'GET /v1/threads': () => ok({ threads: [], nextCursor: null, startable: [{ grantId: 'g-1', accountantName: 'Sami' }] }) };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('a held allocation number (ADR-560)', () => {
  it('offers Cancel and Enter a number by hand, never Issue without a number; the original error is collapsed', async () => {
    const { user } = portal(HELD);
    const drawer = await refuse(user);
    expect(drawer.getByTestId('issue-refusal')).toHaveTextContent('The Tax Authority put the allocation number on hold. Nothing was issued.');
    expect(drawer.getByRole('button', { name: 'Cancel the invoice' })).toBeInTheDocument();
    expect(await drawer.findByRole('button', { name: 'Enter a number by hand' })).toBeInTheDocument();
    expect(drawer.queryByRole('button', { name: 'Issue without a number' })).toBeNull();
    expect(drawer.queryByRole('button', { name: 'Ask for a review' })).toBeNull();
    const original = drawer.getByTestId('issue-original');
    expect(original).not.toHaveAttribute('open');
    expect(drawer.getByText('Show original error')).toBeInTheDocument();
    expect(drawer.getByTestId('issue-original-text')).toHaveTextContent(AUTHORITY_TEXT);
  });

  it('Cancel asks once, then reports CANCEL for the held key and closes', async () => {
    const { user, api } = portal(HELD, { 'POST /v1/issuing/allocation-decisions': () => new Response(null, { status: 204 }) });
    const drawer = await refuse(user);
    await user.click(drawer.getByRole('button', { name: 'Cancel the invoice' }));
    expect(api.count('POST /v1/issuing/allocation-decisions')).toBe(0);
    expect(drawer.getByTestId('issue-refusal-confirm')).toHaveTextContent('Cancel the invoice?');
    await user.click(drawer.getByTestId('issue-action-cancel_invoice-confirm'));
    await waitFor(() => expect(api.count('POST /v1/issuing/allocation-decisions')).toBe(1));
    expect(api.calls.find((c) => c.url.pathname === '/v1/issuing/allocation-decisions')?.body).toEqual({ heldKey: HELD_KEY, choice: 'CANCEL' });
  });

  it('Enter a number by hand shows the number field though MTB3A could request it', async () => {
    const { user } = portal(HELD);
    const drawer = await refuse(user);
    expect(drawer.queryByTestId('issue-allocation')).toBeNull();
    await user.click(await drawer.findByRole('button', { name: 'Enter a number by hand' }));
    expect(await drawer.findByTestId('issue-allocation')).toBeInTheDocument();
    expect(drawer.queryByRole('button', { name: 'Enter a number by hand' })).toBeNull();
  });

  it('with an accountant the Ask button says Ask the accountant, and nothing is sent until the tap', async () => {
    const { user, api } = portal(HELD, accountantOn, ['accountant_threads']);
    const drawer = await refuse(user);
    await user.click(await drawer.findByRole('button', { name: 'Ask the accountant' }));
    expect(await drawer.findByTestId('issue-help')).toBeInTheDocument();
    expect(drawer.getByTestId('issue-help-to-accountant')).toHaveTextContent('To your accountant');
    expect((drawer.getByTestId('issue-help-text') as HTMLTextAreaElement).value).toContain('Code: ALLOCATION_HELD');
    expect((drawer.getByTestId('issue-help-text') as HTMLTextAreaElement).value).toContain('Reference: req-test');
    expect(api.count('POST /v1/threads')).toBe(0);
    expect(api.count('POST /v1/threads/t-1/messages')).toBe(0);
  });

  it('sends the edited text to the accountant as a help request with the code and the request id', async () => {
    const { user, api } = portal(
      HELD,
      {
        ...accountantOn,
        'POST /v1/threads': () => ok({ id: 't-1', messages: [] }),
        'POST /v1/threads/t-1/messages': () => ok({ message: {}, deferredUntil: null }),
      },
      ['accountant_threads'],
    );
    const drawer = await refuse(user);
    await user.click(await drawer.findByRole('button', { name: 'Ask the accountant' }));
    const text = await drawer.findByTestId('issue-help-text');
    await user.type(text, '{Control>}{End}{/Control} Please advise.');
    await user.click(drawer.getByTestId('issue-help-send'));
    await waitFor(() => expect(api.count('POST /v1/threads/t-1/messages')).toBe(1));
    const sent = api.calls.find((c) => c.url.pathname === '/v1/threads/t-1/messages')!.body as { body: string; help: unknown };
    expect(sent.help).toEqual({ code: 'ALLOCATION_HELD', requestId: 'req-test' });
    expect(sent.body).toContain('Please advise.');
    expect(sent.body).toContain('Code: ALLOCATION_HELD');
    expect(api.calls.find((c) => c.url.pathname === '/v1/threads' && c.method === 'POST')?.body).toEqual({ profileId: ORG_A, grantId: 'g-1' });
    expect(await drawer.findByTestId('issue-help-sent')).toBeInTheDocument();
  });

  it('after the accountant approved, one tap (and one confirm) sends the issue again with the held key', async () => {
    const approved = { heldKey: HELD_KEY, docType: 'TAX_INVOICE', documentDate: '2026-12-14', currency: 'ILS', grossMinor: '11800', customerName: 'Acme', authorityMessage: AUTHORITY_TEXT, status: 'CONTINUE_APPROVED', decidedVia: 'ACCOUNTANT', decidedAt: '2026-12-14T10:00:00Z', createdAt: '2026-12-14T09:00:00Z' };
    let first = true;
    const { user, api } = portal(
      (request) => {
        if (first) {
          first = false;
          return HELD();
        }
        return ok({ id: 'd1', docType: 'TAX_INVOICE', allocationSource: null, vatTreatment: 'STANDARD', number: 1, request: request.body });
      },
      { 'GET /v1/issuing/allocation-holds': () => ok({ holds: [approved] }) },
    );
    const drawer = await refuse(user);
    expect(await drawer.findByText('Your accountant approved issuing the held invoice without a number.')).toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'Issue without a number' }));
    expect(api.count('POST /v1/issued-documents')).toBe(1);
    await user.click(drawer.getByTestId('issue-action-issue_without-confirm'));
    await waitFor(() => expect(api.count('POST /v1/issued-documents')).toBe(2));
    const resent = api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')[1]!;
    expect((resent.body as { withoutAllocation: unknown }).withoutAllocation).toEqual({ heldKey: HELD_KEY });
    expect(resent.headers.get('idempotency-key')).not.toBe(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')!.headers.get('idempotency-key'));
  });

  it('after an edit, issuing without a number sends the form as it is now (MUT-2829)', async () => {
    const approved = { heldKey: HELD_KEY, docType: 'TAX_INVOICE', documentDate: '', currency: 'ILS', grossMinor: '11800', customerName: 'Acme', authorityMessage: AUTHORITY_TEXT, status: 'CONTINUE_APPROVED', decidedVia: 'ACCOUNTANT', decidedAt: '2026-12-14T10:00:00Z', createdAt: '2026-12-14T09:00:00Z' };
    let first = true;
    let date = '';
    const { user, api } = portal(
      (request) => {
        date = (request.body as { documentDate: string }).documentDate;
        if (first) {
          first = false;
          return HELD();
        }
        return ok({ id: 'd1', docType: 'TAX_INVOICE', allocationSource: null, vatTreatment: 'STANDARD', number: 1, request: request.body });
      },
      { 'GET /v1/issuing/allocation-holds': () => ok({ holds: [{ ...approved, documentDate: date }] }) },
    );
    const drawer = await refuse(user);
    expect(await drawer.findByText('Your accountant approved issuing the held invoice without a number.')).toBeInTheDocument();
    // One change, and the total stays: the approval still stands for it.
    await user.type(drawer.getByLabelText('Description'), 's');
    await user.click(await drawer.findByRole('button', { name: 'Issue without a number' }));
    await user.click(drawer.getByTestId('issue-action-issue_without-confirm'));
    await waitFor(() => expect(api.count('POST /v1/issued-documents')).toBe(2));
    const resent = api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')[1]!;
    expect(resent.body).toMatchObject({ withoutAllocation: { heldKey: HELD_KEY }, lines: [{ description: 'Works' }] });
  });
});

describe('an answer that is missing (MUT-2829)', () => {
  const sent = (api: ReturnType<typeof portal>['api']) => api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents');
  const keys = (api: ReturnType<typeof portal>['api']) => sent(api).map((c) => c.headers.get('idempotency-key'));
  const ISSUED = () => ok({ id: 'd1', docType: 'TAX_INVOICE', allocationSource: null, vatTreatment: 'STANDARD', number: 1 });
  const answers = (...list: Handler[]): Handler => (request) => (list.length > 1 ? list.shift()! : list[0]!)(request);

  it('locks the form, and only the same request goes again, a 429 in between included', async () => {
    const { user, api } = portal(answers(() => fail(503, 'UNAVAILABLE'), () => fail(429, 'RATE_LIMITED'), ISSUED));
    const drawer = await refuse(user);
    expect(drawer.getByLabelText('Description')).toBeDisabled();
    expect(drawer.getByLabelText('Price')).toBeDisabled();
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(sent(api)).toHaveLength(2));
    expect(drawer.getByLabelText('Description')).toBeDisabled();
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(sent(api)).toHaveLength(3));
    expect(new Set(keys(api)).size).toBe(1);
    expect(new Set(sent(api).map((c) => JSON.stringify(c.body))).size).toBe(1);
  });

  it('a refusal opens the form again, the Tax Authority’s silence too: nothing was issued', async () => {
    const { user } = portal(() => fail(502, 'TAX_AUTHORITY_UNAVAILABLE'));
    const drawer = await refuse(user);
    expect(drawer.getByLabelText('Description')).toBeEnabled();
  });

  it('after a refusal the same form goes under a new key: the server keeps the refusal under the old one', async () => {
    const { user, api } = portal(answers(() => fail(409, 'CONFLICT', { reason: 'ORIGINAL_CHANGED' }), ISSUED));
    const drawer = await refuse(user);
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(sent(api)).toHaveLength(2));
    expect(new Set(keys(api)).size).toBe(2);
  });

  it('"Try again" pressed twice, its preview failing, still hears the answer', async () => {
    let give: (r: Response) => void = () => {};
    const waiting = new Promise<Response>((resolve) => { give = resolve; });
    let down = false;
    const { user, api } = portal(answers(() => fail(503, 'UNAVAILABLE'), () => waiting), { 'POST /v1/issued-documents/preview': () => (down ? fail(503, 'UNAVAILABLE') : ok(PREVIEW)) });
    const drawer = await refuse(user);
    down = true;
    await user.click(drawer.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(sent(api)).toHaveLength(2));
    const again = await drawer.findByRole('button', { name: 'Try again' });
    await user.click(again);
    give(await ISSUED());
    await waitFor(() => expect(screen.queryByTestId('issue-submit')).toBeNull());
    expect(sent(api)).toHaveLength(2);
  });
});

describe('Ask for help (ADR-560)', () => {
  it('a system fault goes to support and to the accountant, both only on the tap', async () => {
    const { user, api } = portal(
      () => fail(500, 'INTERNAL'),
      {
        ...accountantOn,
        'POST /v1/threads': () => ok({ id: 't-1', messages: [] }),
        'POST /v1/threads/t-1/messages': () => ok({ message: {}, deferredUntil: null }),
        'POST /v1/support/threads': () => ok({ id: 's-1', messages: [] }),
      },
      ['accountant_threads', 'support'],
    );
    const drawer = await refuse(user);
    await user.click(await drawer.findByRole('button', { name: 'Ask for help' }));
    expect(await drawer.findByTestId('issue-help-to-support')).toHaveTextContent('To MTB3A support');
    expect(drawer.getByTestId('issue-help-to-accountant')).toBeInTheDocument();
    expect(api.count('POST /v1/support/threads')).toBe(0);
    await user.click(drawer.getByTestId('issue-help-send'));
    await waitFor(() => expect(api.count('POST /v1/support/threads')).toBe(1));
    await waitFor(() => expect(api.count('POST /v1/threads/t-1/messages')).toBe(1));
    const support = api.calls.find((c) => c.url.pathname === '/v1/support/threads' && c.method === 'POST')!.body as { category: string; context: { errorCode: string; requestId: string }; profileId: string };
    expect(support.context).toMatchObject({ errorCode: 'INTERNAL', requestId: 'req-test' });
    expect(support.category).toBe('money');
    expect(support.profileId).toBe(ORG_A);
  });

  it('with no accountant it goes to support only, in the tax_authority category for a Tax Authority code', async () => {
    const { user, api } = portal(() => fail(502, 'TAX_AUTHORITY_UNAVAILABLE'), { 'POST /v1/support/threads': () => ok({ id: 's-1', messages: [] }) }, ['support']);
    const drawer = await refuse(user);
    await user.click(await drawer.findByRole('button', { name: 'Ask for help' }));
    expect(drawer.queryByTestId('issue-help-to-accountant')).toBeNull();
    await user.click(drawer.getByTestId('issue-help-send'));
    await waitFor(() => expect(api.count('POST /v1/support/threads')).toBe(1));
    expect((api.calls.find((c) => c.url.pathname === '/v1/support/threads' && c.method === 'POST')!.body as { category: string }).category).toBe('tax_authority');
  });

  it('turning the draft off leaves the code and the reference', async () => {
    const { user } = portal(() => fail(502, 'TAX_AUTHORITY_UNAVAILABLE'), {}, ['support']);
    const drawer = await refuse(user);
    await user.click(await drawer.findByRole('button', { name: 'Ask for help' }));
    expect((drawer.getByTestId('issue-help-text') as HTMLTextAreaElement).value).toContain('Work');
    await user.click(drawer.getByTestId('issue-help-attach'));
    expect(drawer.getByTestId('issue-help-text')).toHaveValue('Code: TAX_AUTHORITY_UNAVAILABLE\nReference: req-test');
  });

  it('offers nothing where there is nobody to ask (no desk, no accountant)', async () => {
    const { user } = portal(() => fail(502, 'TAX_AUTHORITY_UNAVAILABLE'));
    const drawer = await refuse(user);
    expect(drawer.queryByRole('button', { name: 'Ask for help' })).toBeNull();
    expect(drawer.getByTestId('issue-reference')).toHaveTextContent('req-test');
  });

  it('a failed send says Not sent and keeps the text; a send again retries only what failed', async () => {
    let attempts = 0;
    const { user, api } = portal(() => fail(500, 'INTERNAL'), { 'POST /v1/support/threads': () => (++attempts === 1 ? fail(500, 'INTERNAL') : ok({ id: 's-1', messages: [] })) }, ['support']);
    const drawer = await refuse(user);
    await user.click(await drawer.findByRole('button', { name: 'Ask for help' }));
    await user.click(drawer.getByTestId('issue-help-send'));
    expect(await drawer.findByTestId('issue-help-failed')).toBeInTheDocument();
    expect((drawer.getByTestId('issue-help-text') as HTMLTextAreaElement).value).toContain('Code: INTERNAL');
    await user.click(drawer.getByTestId('issue-help-send'));
    await waitFor(() => expect(api.count('POST /v1/support/threads')).toBe(2));
    expect(await drawer.findByTestId('issue-help-sent')).toBeInTheDocument();
  });
});

describe('the other refusals', () => {
  it('a Tax Authority outage offers Try again, which sends the same request again (same key)', async () => {
    let calls = 0;
    const { user, api } = portal(() => (++calls === 1 ? fail(502, 'TAX_AUTHORITY_UNAVAILABLE') : ok({ id: 'd1', docType: 'TAX_INVOICE', allocationSource: null, vatTreatment: 'STANDARD', number: 1 })));
    const drawer = await refuse(user);
    await user.click(drawer.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.count('POST /v1/issued-documents')).toBe(2));
    const keys = api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents').map((c) => c.headers.get('idempotency-key'));
    expect(keys[0]).toBe(keys[1]);
  });

  it('a closed month names the month in the line', async () => {
    const { user } = portal(() => fail(409, 'PERIOD_CLOSED', { month: '2026-11' }));
    const drawer = await refuse(user);
    expect(drawer.getByTestId('issue-refusal')).toHaveTextContent('November 2026 is closed. Choose a later date.');
  });

  it('an expired Tax Authority connection offers Connect (a link in a new tab, so the draft stays) and the manual number', async () => {
    const { user } = portal(() => fail(409, 'CONFLICT', { reason: 'TAX_AUTHORITY_NOT_CONNECTED' }));
    const drawer = await refuse(user);
    const connect = drawer.getByRole('link', { name: 'Connect to the Tax Authority' });
    expect(connect).toHaveAttribute('target', '_blank');
    expect(await drawer.findByRole('button', { name: 'Enter a number by hand' })).toBeInTheDocument();
    expect(drawer.getByLabelText('Description')).toHaveValue('Work');
  });
});
