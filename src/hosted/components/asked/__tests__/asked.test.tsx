import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-2690: the client answers an accountant's office on the website. Invented names and addresses. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

const R = 'aaaaaaaa-0000-4000-8000-000000000001';
const D1 = 'aaaaaaaa-0000-4000-8000-0000000000d1';
const D2 = 'aaaaaaaa-0000-4000-8000-0000000000d2';
const doc = (over: Record<string, unknown> = {}) => ({ id: D1, kind: 'UPLOAD', documentType: 'id_card', name: null, status: 'PENDING', rejectReason: null, problem: null, checking: false, submission: 0, tooLate: false, ...over });
const asked = (over: Record<string, unknown> = {}) => ({ id: R, officeName: 'Hanna Accounting', status: 'PENDING', dueOn: '2099-01-15', overdue: false, createdAt: '2026-12-01T10:00:00.000Z', toSign: false, signer: null, signerIsYou: false, documents: [doc(), doc({ id: D2, documentType: 'bank_confirmation' })], fresh: true, ...over });
const FILES = `/v1/document-requests/${R}/documents/${D1}/files`;

function portal(options: { request?: ReturnType<typeof asked>; routes?: Record<string, Handler>; state?: 'READ_ONLY' | 'LOCKED'; path?: string } = {}) {
  const request = options.request ?? asked();
  const shop = profile({ id: ORG_A, name: 'Olive Café', writerOfRecord: null, owned: true, ...(options.state ? { billing: { state: options.state } as never } : {}) });
  const session = me([shop]);
  session.user.features = ['document_requests'];
  if (options.state) session.billingStanding = {} as never;
  const api = stubApi({
    'GET /v1/me': () => ok(session),
    ...emptyProfileRoutes(),
    'GET /v1/document-requests': () => ok({ requests: [request] }),
    [`GET /v1/document-requests/${R}`]: () => ok(request),
    ...options.routes,
  });
  return { ...renderPortal(options.path ?? `/p/${ORG_A}?asked=${R}`), api };
}
const dialog = async () => within(await screen.findByRole('dialog', { name: /Hanna Accounting/ }));
const pdf = () => new File(['%PDF-1.4'], 'scan.pdf', { type: 'application/pdf' });
const choose = async (user: ReturnType<typeof portal>['user'], files: File[] = [pdf()]) => {
  const panel = await dialog();
  await user.upload((await panel.findAllByTestId('asked-file'))[0] as HTMLInputElement, files);
  return panel;
};
const keys = (api: ReturnType<typeof portal>['api'], path: string) => api.calls.filter((c) => c.method === 'POST' && c.url.pathname === path).map((c: StubRequest) => c.headers.get('idempotency-key'));
const confirmFirst: Handler = () => fail(409, 'CONFLICT', { reason: 'CONFIRM_FIRST', ways: ['EMAIL_CODE'], email: 'r•••@example.test' });

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('answering a document request (MUT-2690)', () => {
  it('names the office, the due day and each document with where it stands', async () => {
    portal({ request: asked({ documents: [doc({ status: 'REJECTED', rejectReason: 'Blurry photo' }), doc({ id: D2, documentType: 'bank_confirmation', checking: true })] }) });
    const panel = await dialog();
    expect((await panel.findAllByText('Sent back')).length).toBeGreaterThan(0);
    expect(panel.getByText('Blurry photo')).toBeInTheDocument();
    expect(panel.getAllByText('Being checked')[0]).toBeInTheDocument();
    expect(panel.getAllByText('Owner’s ID')[0]).toBeInTheDocument();
    expect(panel.getByText(/^Due /)).toBeInTheDocument();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('doc_request_opened', { from: 'list' }));
  });

  it('sends a chosen file with a key, and shows the answer', async () => {
    const { user, api } = portal({ routes: { [`POST ${FILES}`]: () => ok(asked({ documents: [doc({ checking: true })] })) } });
    const panel = await choose(user);
    expect((await panel.findAllByText('Being checked')).length).toBeGreaterThan(0);
    expect(keys(api, FILES)).toHaveLength(1);
    expect(trackPortal).toHaveBeenCalledWith('doc_request_document_sent', { source: 'file' });
  });

  it('refuses another kind before sending', async () => {
    const { api } = portal();
    const panel = await dialog();
    fireEvent.change((await panel.findAllByTestId('asked-file'))[0]!, { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } });
    expect(await panel.findByRole('alert')).toHaveTextContent('PDF, JPG or PNG');
    expect(keys(api, FILES)).toHaveLength(0);
  });

  it('a failed sending keeps the files and Try again uses the same key', async () => {
    let tries = 0;
    const { user, api } = portal({ routes: { [`POST ${FILES}`]: () => (++tries === 1 ? fail(503, 'SERVICE_UNAVAILABLE', { reason: 'MAKHZAN_BUSY' }) : ok(asked({ documents: [doc({ checking: true })] }))) } });
    const panel = await choose(user);
    expect((await panel.findAllByText('Not sent')).length).toBeGreaterThan(0);
    await user.click(panel.getByRole('button', { name: 'Try again' }));
    expect((await panel.findAllByText('Being checked')).length).toBeGreaterThan(0);
    const used = keys(api, FILES);
    expect(used[1]).toBe(used[0]);
  });

  it('the first answer to an office is confirmed by an emailed code, then sent under the same key', async () => {
    let confirmed = false;
    const { user, api } = portal({
      routes: {
        [`POST ${FILES}`]: (r) => (confirmed ? ok(asked({ documents: [doc({ checking: true })] })) : confirmFirst(r)),
        [`POST /v1/document-requests/${R}/confirmation/code`]: () => ok({ confirmed: false, email: 'r•••@example.test', minutes: 10 }),
        [`POST /v1/document-requests/${R}/confirmation`]: (r) => {
          if ((r.body as { code: string }).code !== '482913') return fail(422, 'VALIDATION_FAILED', { reason: 'CODE_WRONG', triesLeft: 4 });
          confirmed = true;
          return ok({ confirmed: true });
        },
      },
    });
    const panel = await choose(user);
    expect(await panel.findByText('Confirm it’s you', { exact: false })).toBeInTheDocument();
    expect(panel.getByText('r•••@example.test')).toBeInTheDocument();
    await user.click(panel.getByRole('button', { name: 'Send code' }));
    await user.type(await panel.findByLabelText('Code from the email'), '000000');
    await user.click(panel.getByRole('button', { name: 'Confirm' }));
    expect(await panel.findByRole('alert')).toHaveTextContent('4');
    await user.type(panel.getByLabelText('Code from the email'), '482913');
    await user.click(panel.getByRole('button', { name: 'Confirm' }));
    expect((await panel.findAllByText('Being checked')).length).toBeGreaterThan(0);
    const used = keys(api, FILES);
    expect(used).toHaveLength(2);
    expect(used[1]).toBe(used[0]);
  });

  it('Back without confirming leaves the file waiting', async () => {
    const { user } = portal({ routes: { [`POST ${FILES}`]: confirmFirst } });
    const panel = await choose(user);
    await user.click(await panel.findByRole('button', { name: 'Back' }));
    expect((await panel.findAllByText('Confirm to send')).length).toBeGreaterThan(0);
    expect(panel.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });

  it('with no email on the request, only the accountant’s link is left', async () => {
    const { user } = portal({ routes: { [`POST ${FILES}`]: () => fail(409, 'CONFLICT', { reason: 'CANNOT_CONFIRM' }) } });
    const panel = await choose(user);
    expect(await panel.findByText('Use the link from your accountant')).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Send code' })).toBeNull();
  });

  it('a read-only business sends and declines like any other (MUT-2869)', async () => {
    portal({ state: 'READ_ONLY' });
    const panel = await dialog();
    expect((await panel.findAllByTestId('asked-file')).length).toBeGreaterThan(0);
    expect(panel.getByRole('button', { name: 'Decline' })).toBeInTheDocument();
    expect(panel.queryByText('Your access is read-only')).toBeNull();
  });

  it('a locked business can send and decline nothing', async () => {
    portal({ state: 'LOCKED' });
    const panel = await dialog();
    expect(await panel.findByText('Your access is read-only')).toBeInTheDocument();
    expect(panel.getByText('Use the link from your accountant')).toBeInTheDocument();
    expect(panel.queryAllByTestId('asked-file')).toHaveLength(0);
    expect(panel.queryByRole('button', { name: 'Decline' })).toBeNull();
  });

  it('declines with a reason', async () => {
    const path = `/v1/document-requests/${R}/decline`;
    const { user, api } = portal({ routes: { [`POST ${path}`]: () => ok(asked({ status: 'DECLINED' })) } });
    const panel = await dialog();
    await user.click(await panel.findByRole('button', { name: 'Decline' }));
    await user.click(panel.getByRole('radio', { name: 'This request is not for me' }));
    await user.click(panel.getByRole('button', { name: 'Decline' }));
    expect(await panel.findByText('Request declined')).toBeInTheDocument();
    expect(api.calls.find((c) => c.url.pathname === path)?.body).toEqual({ reason: 'NOT_FOR_ME' });
    expect(trackPortal).toHaveBeenCalledWith('doc_request_declined', { reason: 'not_for_me' });
  });

  it.each([
    ['at once', false],
    ['after the code', true],
  ])('a decline that did not go %s says so, and goes under the same key when tried again', async (_when, coded) => {
    let confirmed = !coded;
    let refusals = 1;
    const path = `/v1/document-requests/${R}/decline`;
    const { user, api } = portal({
      routes: {
        [`POST ${path}`]: (r) => (!confirmed ? confirmFirst(r) : refusals-- > 0 ? fail(503, 'SERVICE_UNAVAILABLE', { reason: 'MAKHZAN_BUSY' }) : ok(asked({ status: 'DECLINED' }))),
        [`POST /v1/document-requests/${R}/confirmation/code`]: () => ok({ confirmed: false, email: 'r•••@example.test', minutes: 10 }),
        [`POST /v1/document-requests/${R}/confirmation`]: () => {
          confirmed = true;
          return ok({ confirmed: true });
        },
      },
    });
    const panel = await dialog();
    await user.click(await panel.findByRole('button', { name: 'Decline' }));
    await user.click(panel.getByRole('radio', { name: 'Another reason' }));
    await user.click(panel.getByRole('button', { name: 'Decline' }));
    if (coded) {
      await user.click(await panel.findByRole('button', { name: 'Send code' }));
      await user.type(await panel.findByLabelText('Code from the email'), '482913');
      await user.click(panel.getByRole('button', { name: 'Confirm' }));
    }
    expect(await panel.findByRole('alert')).toHaveTextContent('Not sent');
    await user.click(panel.getByRole('button', { name: 'Decline' }));
    expect(await panel.findByText('Request declined')).toBeInTheDocument();
    expect(new Set(keys(api, path)).size).toBe(1);
  });

  it('a decline backed out of at the code is not sent with a later file', async () => {
    let confirmed = false;
    const path = `/v1/document-requests/${R}/decline`;
    const { user, api } = portal({
      routes: {
        [`POST ${path}`]: confirmFirst,
        [`POST ${FILES}`]: (r) => (confirmed ? ok(asked({ documents: [doc({ checking: true })] })) : confirmFirst(r)),
        [`POST /v1/document-requests/${R}/confirmation/code`]: () => ok({ confirmed: false, email: 'r•••@example.test', minutes: 10 }),
        [`POST /v1/document-requests/${R}/confirmation`]: () => {
          confirmed = true;
          return ok({ confirmed: true });
        },
      },
    });
    const panel = await dialog();
    await user.click(await panel.findByRole('button', { name: 'Decline' }));
    await user.click(panel.getByRole('radio', { name: 'Another reason' }));
    await user.click(panel.getByRole('button', { name: 'Decline' }));
    await user.click(await panel.findByRole('button', { name: 'Back' }));
    await choose(user);
    await user.click(await panel.findByRole('button', { name: 'Send code' }));
    await user.type(await panel.findByLabelText('Code from the email'), '482913');
    await user.click(panel.getByRole('button', { name: 'Confirm' }));
    expect((await panel.findAllByText('Being checked')).length).toBeGreaterThan(0);
    expect(keys(api, path)).toHaveLength(1);
  });

  it('a document to sign names the signer; only the signer gets the button, and nobody declines', async () => {
    portal({ request: asked({ toSign: true, signer: 'Rami Khoury', documents: [doc({ kind: 'SIGN', documentType: 'custom', name: 'Engagement letter' })] }) });
    const panel = await dialog();
    expect(await panel.findByText(/Signer: .Rami Khoury/)).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Read and sign' })).toBeNull();
    expect(panel.queryByRole('button', { name: 'Decline' })).toBeNull();
  });

  it('reads in Arabic', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal();
    expect(await screen.findByRole('dialog', { name: /طلب مستندات من/ })).toBeInTheDocument();
    expect((await screen.findAllByText('مطلوب')).length).toBeGreaterThan(0);
  });
});

describe('Home › Your accountant (MUT-2690)', () => {
  it('lists up to two requests with something to do, and opens one over the page', async () => {
    const third = [1, 2, 3].map((n) => asked({ id: R.replace(/1$/, String(n)), officeName: `Office ${n}` }));
    const { user } = portal({ path: `/p/${ORG_A}`, routes: { 'GET /v1/document-requests': () => ok({ requests: third }) } });
    const section = within(await screen.findByRole('region', { name: 'Your accountant' }));
    expect(await section.findByText(/Document request from .Office 1/)).toBeInTheDocument();
    expect(section.queryByText(/Document request from .Office 3/)).toBeNull();
    expect(section.getByRole('link', { name: 'All' })).toBeInTheDocument();
    await user.click(section.getByText(/Document request from .Office 1/));
    expect(await screen.findByRole('dialog', { name: /Office 1|Hanna/ })).toBeInTheDocument();
  });
});
