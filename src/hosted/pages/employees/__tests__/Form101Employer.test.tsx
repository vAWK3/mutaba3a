import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const track = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()), trackForm101: track }));

/** MUT-1905 (story MUT-1887): the employer's Form 101: invite, the waiting group, the review drawer (U and A), reject, versions. */
const EMP = '33333333-3333-4333-8333-333333333333';
const VER = '44444444-4444-4444-8444-444444444444';
const BASE = `/v1/profiles/${ORG_A}/payroll`;
const F = `${BASE}/employees/${EMP}/form-101`;
const employee = { id: EMP, firstName: 'Samer', lastName: 'Haddad', idNumberLast4: '0018', position: 'Cook', startOn: '2026-11-01', endOn: null, status: 'ACTIVE', jurisdiction: 'IL', createdByUserId: null, createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z', idNumber: null, items: [], uploadLink: null };
const version = (over: Record<string, unknown> = {}) => ({ id: VER, taxYear: new Date().getFullYear(), versionNo: 1, status: 'EMPLOYEE_SIGNED', lockedAt: '2027-01-05T12:32:00.000Z', acceptedAt: null, rejectedAt: null, rejectedReason: null, signedAt: null, signatureMethod: null, ...over });
const review = (signing: 'upload' | 'inApp') => ({ version: version(), data: { employee: { firstName: 'Samer', lastName: 'Haddad', hasIlId: true, idNumber: '•••••0018' }, income: { startDate: '2027-01-02' } }, attachments: [{ id: 'a1', kind: 'ID_CARD', row: null }], declaration: { text: 't', hash: 'h', locale: 'he' }, signing });

function portal(routes: Record<string, Handler> = {}, features = ['payroll', 'form_101'], path = `/p/${ORG_A}/you/employees`) {
  const base = me([profile({ id: ORG_A, name: 'Café Nour', owned: true, type: 'BUSINESS', writerOfRecord: null })]);
  const stub = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok({ ...base, user: { ...base.user, features } }),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/accountants': () => ok({ items: [], limit: 3 }),
    [`GET ${BASE}/employees`]: () => ok({ items: [{ ...employee, checklist: { required: 0, done: 0 } }] }),
    [`GET ${BASE}/employees/${EMP}`]: () => ok(employee),
    [`GET ${BASE}/form-101/queue`]: () => ok({ items: [{ versionId: VER, employeeId: EMP, firstName: 'Samer', lastName: 'Haddad', taxYear: 2027, versionNo: 1, lockedAt: '2027-01-05T12:32:00.000Z' }], next: null }),
    [`GET ${F}`]: () => ok({ versions: [version()], missing: null }),
    [`GET ${F}/invitations`]: () => ok({ invitation: null }),
    [`GET ${F}/versions/${VER}`]: () => ok(review('upload')),
    ...routes,
  });
  return { ...renderPortal(path), stub };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.mockClear();
});

describe('the waiting group', () => {
  it('shows "Waiting for review · 1" at the top with Review, and opens the review drawer', async () => {
    const { user } = portal();
    const group = await screen.findByRole('region', { name: 'Waiting for review · 1' });
    await user.click(within(group).getByRole('button', { name: 'Review' }));
    expect(await screen.findByRole('dialog', { name: /Version 1/ })).toBeInTheDocument();
    await waitFor(() => expect(track).toHaveBeenCalledWith('form101_review_opened', { tax_year: expect.any(Number) }));
  });
  it('is not there when nothing waits, and not at all where Form 101 is off', async () => {
    portal({ [`GET ${BASE}/form-101/queue`]: () => ok({ items: [], next: null }) });
    await screen.findByRole('table', { name: 'Employees' });
    expect(screen.queryByText(/Waiting for review/)).not.toBeInTheDocument();
  });
  it('draws no Form 101 part and asks nothing when FORM_101 is off', async () => {
    const { stub } = portal({}, ['payroll']);
    await screen.findByRole('table', { name: 'Employees' });
    expect(stub.calls.some((c) => c.url.pathname.includes('form-101'))).toBe(false);
  });
});

describe('the review drawer, signing with your own certificate (U)', () => {
  const open = async (routes: Record<string, Handler> = {}) => {
    const out = portal(routes);
    await out.user.click(within(await screen.findByRole('region', { name: 'Waiting for review · 1' })).getByRole('button', { name: 'Review' }));
    await screen.findByRole('button', { name: /Download to sign/ });
    return out;
  };
  const upload = (name = 'signed.pdf', type = 'application/pdf') => fireEvent.change(screen.getByLabelText('Upload the signed file'), { target: { files: [new File(['%PDF'], name, { type })] } });

  it('downloads the locked file to sign, then accepts the signed upload', async () => {
    const { stub } = await open({
      [`GET ${F}/versions/${VER}/pdf`]: () => ok({ url: 'https://files.test/to-sign.pdf', expiresAt: '2027-01-05T12:40:00.000Z', filename: 'to-sign.pdf' }),
      [`POST ${F}/versions/${VER}/signed`]: () => ok(version({ status: 'ACCEPTED', acceptedAt: '2027-01-12T07:15:00.000Z', signedAt: '2027-01-12T07:15:00.000Z', signatureMethod: 'UPLOAD' })),
    });
    vi.stubGlobal('open', vi.fn(() => ({})));
    fireEvent.click(screen.getByRole('button', { name: /Download to sign/ }));
    await waitFor(() => expect(stub.calls.some((c) => c.url.searchParams.get('file') === 'to-sign')).toBe(true));
    upload();
    expect(await screen.findByText(/Accepted · signed January 12, 2027/)).toBeInTheDocument();
  });

  it.each([
    ['F101_WRONG_FILE', "This isn't the file the employee sent"],
    ['F101_NO_SIGNATURE', 'The file has no approved electronic signature'],
    ['F101_CERT_EXPIRED', 'The signing certificate has expired'],
    ['F101_MODIFIED', 'The file was changed after signing'],
  ])('shows the line for %s and keeps the drop zone', async (reason, line) => {
    await open({ [`POST ${F}/versions/${VER}/signed`]: () => fail(422, 'VALIDATION_FAILED', { reason }) });
    upload();
    expect(await screen.findByText(line)).toBeInTheDocument();
    expect(screen.getByLabelText('Upload the signed file')).toBeInTheDocument();
  });

  it('refuses a file that is not a PDF without sending it', async () => {
    const { stub } = await open();
    upload('a.txt', 'text/plain');
    expect(await screen.findByText('Upload a PDF')).toBeInTheDocument();
    expect(stub.calls.some((c) => c.url.pathname.endsWith('/signed'))).toBe(false);
  });
});

describe('the review drawer, accept and sign in the app (A)', () => {
  it('shows one "Accept and sign" action', async () => {
    const { user } = portal({
      [`GET ${F}/versions/${VER}`]: () => ok(review('inApp')),
      [`POST ${F}/versions/${VER}/accept`]: () => ok(version({ status: 'ACCEPTED', acceptedAt: '2027-01-12T07:15:00.000Z', signedAt: '2027-01-12T07:15:00.000Z', signatureMethod: 'IN_APP' })),
    });
    await user.click(within(await screen.findByRole('region', { name: 'Waiting for review · 1' })).getByRole('button', { name: 'Review' }));
    await user.click(await screen.findByRole('button', { name: 'Accept and sign' }));
    expect(await screen.findByText(/Accepted · signed/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Download to sign/ })).not.toBeInTheDocument();
  });
});

describe('rejecting', () => {
  it('needs a reason, confirms in place, and sends it', async () => {
    const { user, stub } = portal({ [`POST ${F}/versions/${VER}/reject`]: () => ok(version({ status: 'REJECTED', rejectedReason: 'Blurry' })) });
    await user.click(within(await screen.findByRole('region', { name: 'Waiting for review · 1' })).getByRole('button', { name: 'Review' }));
    await user.click(await screen.findByRole('button', { name: 'Reject' }));
    await user.click(screen.getAllByRole('button', { name: 'Reject' }).at(-1)!);
    expect(await screen.findByText('Write the reason')).toBeInTheDocument();
    expect(stub.calls.some((c) => c.url.pathname.endsWith('/reject'))).toBe(false);
    await user.type(screen.getByLabelText('Reason'), 'Blurry');
    await user.click(screen.getAllByRole('button', { name: 'Reject' }).at(-1)!);
    await waitFor(() => expect(stub.calls.find((c) => c.url.pathname.endsWith('/reject'))?.body).toEqual({ reason: 'Blurry' }));
  });
});

describe('the employee drawer\'s Form 101 part', () => {
  it('invites with a contact, shows the link once, and records the event without the contact', async () => {
    const { user, stub } = portal({ [`POST ${F}/invitations`]: () => ok({ taxYear: 2027, contactKind: 'MOBILE', contactMasked: '•• 1234', createdAt: '2027-01-05T12:00:00.000Z', expiresAt: '2027-01-19T12:00:00.000Z', passcodeSet: false, lockedUntil: null, token: 'TOK'.repeat(10) }, 201) }, ['payroll', 'form_101'], `/p/${ORG_A}/you/employees?employee=${EMP}`);
    await user.click(await screen.findByRole('radio', { name: 'Form 101' }));
    await user.click(await screen.findByRole('button', { name: 'Send invitation' }));
    await user.type(screen.getByLabelText('Mobile or email for the code'), '0501234567');
    await user.click(screen.getByRole('button', { name: 'Create link' }));
    expect(await screen.findByDisplayValue(/\/101#TOKTOK/)).toBeInTheDocument();
    expect(stub.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/invitations'))?.body).toMatchObject({ contact: '0501234567' });
    expect(track).toHaveBeenCalledWith('form101_invited', { tax_year: expect.any(Number), contact_kind: 'mobile' });
    expect(JSON.stringify(track.mock.calls)).not.toContain('0501234567');
  });
});
