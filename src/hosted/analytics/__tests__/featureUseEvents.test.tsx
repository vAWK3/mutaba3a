import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { CreateBillRequest, CreateConversionRequest, IssuerDetailsRequest } from '../../api/client';
import { useCreateBill } from '../../data/billQueries';
import { useCreateConversion } from '../../data/conversionQueries';
import { useCreateGroup } from '../../data/expenseGroupQueries';
import { useAnswerNumbering, useIssuingSetup, useSaveIssuer } from '../../data/issuingQueries';
import { keepEnrolment } from '../../twoFactor/enrolmentResume';
import { consentNavigation } from '../../pages/connect/consentSearch';

/**
 * MUT-1256: the events for features no ledger counts. Each leaves once, when the server confirms, with only its
 * contract properties; a refused save sends nothing. Opt-in and sign-out are `trackPortal`'s own (portalAnalytics.test.ts).
 */
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => undefined) }));
vi.mock('../portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../portalAnalytics')>()), trackPortal }));

const sent = (event: string) => (trackPortal.mock.calls as unknown as [string, unknown][]).filter(([name]) => name === event).map(([, properties]) => properties);

beforeEach(() => {
  trackPortal.mockClear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function hook<T>(use: () => T) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return renderHook(use, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider> }).result;
}

describe('a new record', () => {
  const conversion: CreateConversionRequest = { occurredOn: '2026-12-01', amount: '100.00', currency: 'USD', toAmount: '365.00', toCurrency: 'ILS', notes: 'private' };

  it('conversion_recorded carries the two currencies, never an amount or the note', async () => {
    stubApi({ 'POST /v1/conversions': () => ok({ id: 'c1' }, 201) });
    const create = hook(() => useCreateConversion(ORG_A));
    await act(() => create.current.mutateAsync({ body: conversion, idempotencyKey: 'k1' }));
    expect(sent('conversion_recorded')).toEqual([{ from_currency: 'USD', to_currency: 'ILS' }]);
  });

  it('a refused conversion sends nothing', async () => {
    stubApi({ 'POST /v1/conversions': () => fail(422, 'VALIDATION') });
    const create = hook(() => useCreateConversion(ORG_A));
    await act(() => create.current.mutateAsync({ body: conversion, idempotencyKey: 'k1' }).catch(() => undefined));
    expect(sent('conversion_recorded')).toEqual([]);
  });

  it('expense_event_created carries only whether it has an end', async () => {
    stubApi({ 'POST /v1/expense-groups': () => ok({ id: 'g1' }, 201) });
    const create = hook(() => useCreateGroup(ORG_A));
    await act(() => create.current.mutateAsync({ body: { name: 'Amman trip', startOn: '2026-10-01', endOn: '2026-10-05' }, idempotencyKey: 'k1' }));
    expect(sent('expense_event_created')).toEqual([{ has_end: true }]);
  });

  it('a refused group sends nothing', async () => {
    stubApi({ 'POST /v1/expense-groups': () => fail(422, 'VALIDATION') });
    const create = hook(() => useCreateGroup(ORG_A));
    await act(() => create.current.mutateAsync({ body: { name: 'x', startOn: '2026-10-01', endOn: '2026-10-05' }, idempotencyKey: 'k1' }).catch(() => undefined));
    expect(sent('expense_group_created')).toEqual([]);
  });

  it.each([undefined, 'r1'])('bill_created carries the currency only (receipt %s)', async (receiptId) => {
    stubApi({ 'POST /v1/bills': () => ok({ id: 'b1', currency: 'ILS' }, 201) });
    const create = hook(() => useCreateBill(ORG_A));
    await act(() => create.current.mutateAsync({ body: { currency: 'ILS', amount: '50.00', receiptId } as unknown as CreateBillRequest, idempotencyKey: 'k1' }));
    expect(sent('bill_created')).toEqual([{ currency: 'ILS' }]);
  });

  it('a refused bill sends nothing', async () => {
    stubApi({ 'POST /v1/bills': () => fail(422, 'VALIDATION') });
    const create = hook(() => useCreateBill(ORG_A));
    await act(() => create.current.mutateAsync({ body: { currency: 'ILS' } as unknown as CreateBillRequest, idempotencyKey: 'k1' }).catch(() => undefined));
    expect(sent('bill_created')).toEqual([]);
  });
});

describe('invoicing_setup_completed', () => {
  const setup = (canIssue: boolean) => ({ canIssue, missing: canIssue ? [] : ['NUMBERING'], introSeen: true, steps: {}, hasLogo: false });
  const useBoth = () => ({ setup: useIssuingSetup(ORG_A), numbering: useAnswerNumbering(ORG_A), details: useSaveIssuer(ORG_A) });

  it('leaves when the numbering answer opens issuing, and not again on a later save', async () => {
    stubApi({ 'GET /v1/issuing/setup': () => ok(setup(false)), 'PUT /v1/issuing/numbering': () => ok(setup(true)) });
    const both = hook(useBoth);
    await waitFor(() => expect(both.current.setup.data?.canIssue).toBe(false));
    await act(() => both.current.numbering.mutateAsync({ alreadyIssuing: false }));
    await waitFor(() => expect(sent('invoicing_setup_completed')).toEqual([{}]));
    await act(() => both.current.numbering.mutateAsync({ alreadyIssuing: false }));
    expect(sent('invoicing_setup_completed')).toHaveLength(1);
  });

  it('leaves when the details, saved last, open issuing', async () => {
    let saved = false;
    const save: Handler = () => {
      saved = true;
      return ok({ version: 1 });
    };
    // MUT-2791: a first save holds the contacts first.
    stubApi({ 'GET /v1/issuing/setup': () => ok(setup(saved)), 'PUT /v1/business-brand/contacts': () => ok({}), 'PUT /v1/issuer': save });
    const both = hook(useBoth);
    await waitFor(() => expect(both.current.setup.data?.canIssue).toBe(false));
    await act(() => both.current.details.mutateAsync({ version: null, body: {} as IssuerDetailsRequest }));
    await waitFor(() => expect(sent('invoicing_setup_completed')).toEqual([{}]));
  });

  it('a step that leaves a required one to do sends nothing', async () => {
    // MUT-2791: a first save holds the contacts first.
    stubApi({ 'GET /v1/issuing/setup': () => ok(setup(false)), 'PUT /v1/business-brand/contacts': () => ok({}), 'PUT /v1/issuer': () => ok({ version: 1 }) });
    const both = hook(useBoth);
    await waitFor(() => expect(both.current.setup.data?.canIssue).toBe(false));
    await act(() => both.current.details.mutateAsync({ version: null, body: {} as IssuerDetailsRequest }));
    expect(sent('invoicing_setup_completed')).toEqual([]);
  });
});

function portal(path: string, routes: Record<string, Handler>) {
  stubApi({ 'GET /v1/me': () => ok(me([profile()])), ...emptyProfileRoutes(), ...routes });
  return renderPortal(path);
}

it('home_view_changed names the view switched to; pressing the open view sends nothing', async () => {
  const { user } = portal(`/p/${ORG_A}`, {});
  const inOut = await screen.findByRole('button', { name: 'In & out' });
  await user.click(inOut);
  await waitFor(() => expect(inOut).toHaveAttribute('aria-pressed', 'true'));
  await user.click(inOut);
  expect(sent('home_view_changed')).toEqual([{ view: 'in_out' }]);
  await user.click(screen.getByRole('button', { name: /to-dos/ }));
  await waitFor(() => expect(sent('home_view_changed')).toEqual([{ view: 'in_out' }, { view: 'receipts' }]));
});

describe('connect_approved', () => {
  const ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const request = { id: ID, client: { name: 'Claude', kind: 'DCR', trust: 'VERIFIED', redirectHost: 'claude.ai' }, scopes: ['read'], expiresAt: '2099-10-25T10:30:00.000Z', agentAccess: true };
  const open = (decision: Handler) => {
    const assign = vi.spyOn(consentNavigation, 'assign').mockImplementation(() => undefined);
    return { assign, ...portal(`/connect/approve?request=${ID}`, { [`GET /v1/oauth/requests/${ID}`]: () => ok(request), [`POST /v1/oauth/requests/${ID}/decision`]: decision }) };
  };

  it('leaves before the browser goes to the app, with no app name', async () => {
    const { user, assign } = open(() => ok({ redirectTo: 'https://claude.ai/cb' }));
    await user.click(await screen.findByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(sent('connect_approved')).toEqual([{}]);
    const at = trackPortal.mock.calls.findIndex((call) => (call as unknown as [string])[0] === 'connect_approved');
    expect(trackPortal.mock.invocationCallOrder[at]).toBeLessThan(assign.mock.invocationCallOrder[0]);
  });

  it('Deny sends nothing', async () => {
    const { user, assign } = open(() => ok({ redirectTo: 'https://claude.ai/cb' }));
    await user.click(await screen.findByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(sent('connect_approved')).toEqual([]);
  });

  it('a refused Allow sends nothing', async () => {
    const { user } = open(() => fail(500, 'INTERNAL'));
    const allow = await screen.findByRole('button', { name: 'Allow' });
    await user.click(allow);
    await waitFor(() => expect(allow).toBeEnabled());
    expect(sent('connect_approved')).toEqual([]);
  });
});

describe('two_factor_enabled', () => {
  const enrolment = { enrolmentToken: 'enrol-1', method: 'totp', expiresAt: '2099-11-24T10:10:00.000Z', secret: 'JBSWY3DPEHPK3PXP7QMR', otpauthUri: 'otpauth://totp/x', qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"/>', emailCodeRequired: false };
  it('a change of method while it is on sends nothing', async () => {
    keepEnrolment(me().user.id, enrolment as Parameters<typeof keepEnrolment>[1]);
    const { user } = portal(`/p/${ORG_A}?twoFactor=true`, {
      'GET /v1/me/two-factor': () => ok({ enabled: true, method: 'email', recoveryCodesLeft: 8, requiredForIssuing: false }),
      'POST /v1/me/two-factor/enrolment/confirm': () => ok({ recoveryCodes: ['k7mq-2xdp'] }),
    });
    await user.type(await screen.findByLabelText('Code the app shows'), '123456');
    await user.click(screen.getByRole('button', { name: 'Turn on' }));
    await screen.findByRole('dialog', { name: 'Save your recovery codes' });
    expect(sent('two_factor_enabled')).toEqual([]);
  });

  async function prove(confirm: Handler) {
    const { user } = portal(`/p/${ORG_A}?twoFactor=true`, {
      'GET /v1/me/two-factor': () => ok({ enabled: false, method: null, recoveryCodesLeft: 0, requiredForIssuing: false }),
      'POST /v1/me/two-factor/enrolment': () => ok(enrolment, 201),
      'POST /v1/me/two-factor/enrolment/confirm': confirm,
    });
    await user.type(await screen.findByLabelText('Current password'), 'my password');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const pane = await screen.findByRole('dialog', { name: 'Authenticator app' });
    await user.type(within(pane).getByLabelText('Code the app shows'), '123456');
    await user.click(screen.getByRole('button', { name: 'Turn on' }));
  }

  it('leaves once the server confirms, with no method', async () => {
    await prove(() => ok({ recoveryCodes: ['k7mq-2xdp'] }));
    await screen.findByRole('dialog', { name: 'Save your recovery codes' });
    expect(sent('two_factor_enabled')).toEqual([{}]);
  });

  it('a wrong code sends nothing', async () => {
    await prove(() => fail(422, 'TWO_FACTOR_CODE_WRONG', { triesLeft: 4 }));
    await screen.findByRole('alert');
    expect(sent('two_factor_enabled')).toEqual([]);
  });
});
