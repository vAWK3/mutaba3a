import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../../__tests__/harness';
import { statementFormatKey } from '../../../data/statementFormat';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { openPdf } from '../../../data/issuedQueries';
import { saveBlobAs } from '../../../data/download';
import { C1, CUSTOMERS, PROJECTS, page } from '../../../pages/__tests__/fixtures';

vi.mock('../../../data/issuedQueries', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../data/issuedQueries')>()), openPdf: vi.fn() }));
vi.mock('../../../data/download', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../data/download')>()), saveBlobAs: vi.fn() }));
const mode = vi.hoisted(() => ({ local: false }));
vi.mock('../../../session/mode', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../session/mode')>();
  return { ...real, useIsLocalMode: () => mode.local };
});

/**
 * MUT-665 (ADR-355 point 9): the one Statement drawer grows two PDF formats beside MUT-9's spreadsheet. Format at the
 * top; the period shared; currency, language and note for the PDF only; the live link section for the owner on the PDF
 * formats only; signed out, only the spreadsheet.
 */

const STATEMENT = `GET /v1/customers/${C1}/statement`;
const PDF = `POST /v1/customers/${C1}/statement/pdf`;
const LINKS = `GET /v1/customers/${C1}/statement-links`;
const CREATE = `POST /v1/customers/${C1}/statement-links`;
const LINK_ID = '99999999-9999-4999-8999-999999999999';
const LINK = { id: LINK_ID, currency: 'ILS', language: 'en', url: 'https://portal.example.test/s#tok3n', createdAt: '2026-11-22T10:00:00.000Z', openCount: 3, lastOpenedAt: null };

const line = (o: Record<string, unknown>) => ({ projectId: null, debit: '0.00', credit: '0.00', documents: [], due: null, number: null, ...o });
function statementHandler(empty = false, opening = '0.00'): Handler {
  return (r: StubRequest) => {
    const currency = r.url.searchParams.get('currency')!;
    const lines = empty ? [] : [line({ id: 'a', kind: 'CHARGE', date: '2026-10-03', debit: '1700.00', runningBalance: '1700.00', receivableId: 'ra', origin: { type: 'ADJUSTMENT', title: null }, outstanding: '1700.00' })];
    return ok({ customerId: C1, currency, projectId: null, from: r.url.searchParams.get('from'), to: r.url.searchParams.get('to'), asOf: '2026-11-29', openingBalance: opening, totals: { debit: empty ? '0.00' : '1700.00', credit: '0.00' }, closingBalance: empty ? opening : '1700.00', lines, nextCursor: null });
  };
}
/** The signed-in person in the harness's `me()`; the remembered format is kept per person and profile. */
const USER_ID = '99999999-9999-4999-8999-999999999999';
const FORMAT_KEY = statementFormatKey(USER_ID, ORG_A);
const pdfResponse = () => new Response(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), { status: 200, headers: { 'Content-Type': 'application/pdf' } });

function portal(path: string, { owned = true, routes = {} as Record<string, Handler>, empty = false, opening = '0.00' } = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile({ owned, type: owned ? 'BUSINESS' : null, writerOfRecord: owned ? null : 'MALAFAT' })])),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/projects': () => ok(page(PROJECTS)),
    [`GET /v1/customers/${C1}`]: () => ok(CUSTOMERS[0]),
    [`GET /v1/summaries/customers/${C1}`]: () => ok({ customerId: C1, lastPaymentOn: null, currencies: [{ currency: 'ILS' }, { currency: 'USD' }] }),
    'GET /v1/customer-balances': () => ok({ asOf: '2026-11-29', balances: [{ customerId: C1, currency: 'ILS', balance: '1700.00' }] }),
    [STATEMENT]: statementHandler(empty, opening),
    [PDF]: pdfResponse,
    [LINKS]: () => ok({ links: [] }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const calls = (list: StubRequest[], method: string, pathname: string) => list.filter((c) => c.method === method && c.url.pathname === pathname);
const openDrawer = async () => screen.findByRole('dialog', { name: 'Statement' });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  mode.local = false;
  vi.mocked(openPdf).mockClear();
  vi.mocked(saveBlobAs).mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('one Statement button, three formats (ADR-355 point 9)', () => {
  it('the card carries one Statement button; the drawer offers For the client, For the accountant and Spreadsheet', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}`);
    await user.click(await screen.findByRole('button', { name: 'Statement' }));
    const dialog = await openDrawer();
    const formats = within(dialog).getByRole('radiogroup', { name: 'Format' });
    expect(within(formats).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['CLIENT', 'ACCOUNTANT', 'CSV']);
    expect(within(formats).getByRole('radio', { name: /For the client/ })).toBeChecked();
    expect(screen.queryByRole('button', { name: /Print/ })).toBeNull();
  });

  it('the PDF formats ask for currency, language (the UI language by default) and, for the client only, a note', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await openDrawer();
    expect(within(dialog).getByRole('combobox', { name: 'Currency' })).toHaveValue('ILS');
    const language = within(dialog).getByRole('combobox', { name: 'Statement language' });
    expect(language).toHaveValue('en');
    expect(within(language).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['ar', 'he', 'en']);
    expect(within(dialog).getByRole('textbox', { name: 'Note to the client' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('radio', { name: /For the accountant/ }));
    expect(within(dialog).queryByRole('textbox', { name: 'Note to the client' })).toBeNull();
    expect(within(dialog).getByRole('combobox', { name: 'Currency' })).toBeInTheDocument();
  });

  it('in Arabic the language defaults to Arabic', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'كشف حساب' });
    expect(within(dialog).getByRole('combobox', { name: 'لغة الكشف' })).toHaveValue('ar');
  });

  it('Spreadsheet hides currency, language, note and the link, and lists every currency as before', async () => {
    const { user, api } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await openDrawer();
    await user.click(within(dialog).getByRole('radio', { name: /Spreadsheet/ }));
    expect(within(dialog).queryByRole('combobox')).toBeNull();
    expect(within(dialog).queryByRole('textbox', { name: 'Note to the client' })).toBeNull();
    expect(within(dialog).queryByText('Live statement link')).toBeNull();
    expect(within(dialog).getByText('USD')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Download' })).toBeEnabled();
    expect(calls(api.calls, 'POST', `/v1/customers/${C1}/statement/pdf`)).toHaveLength(0);
  });

  it('signed out, only the spreadsheet: no format choice, no link section, no link request', async () => {
    mode.local = true;
    const { api } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await openDrawer();
    expect(within(dialog).queryByRole('radiogroup')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(within(dialog).queryByText('Live statement link')).toBeNull();
    expect(calls(api.calls, 'GET', `/v1/customers/${C1}/statement-links`)).toHaveLength(0);
  });
});

describe('making the PDF (MUT-665 AC1)', () => {
  it('posts the layout, currency, period, language and note, then opens the PDF named after the client and range', async () => {
    const { user, api } = portal(`/p/${ORG_A}/clients/${C1}?period=quarter&statement=true`);
    const dialog = await openDrawer();
    await user.type(within(dialog).getByRole('textbox', { name: 'Note to the client' }), 'Thanks');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Statement language' }), 'he');
    await user.click(within(dialog).getByRole('button', { name: 'Open PDF' }));
    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(1));

    const [request] = calls(api.calls, 'POST', `/v1/customers/${C1}/statement/pdf`);
    const body = request!.body as Record<string, string>;
    expect(body).toMatchObject({ layout: 'CLIENT', currency: 'ILS', language: 'he', note: 'Thanks' });
    expect(body.from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(body.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const [blob, name] = vi.mocked(openPdf).mock.calls[0]!;
    // Not toBeInstanceOf(Blob): fetch's Response and jsdom own different Blob classes.
    expect(Object.prototype.toString.call(blob)).toBe('[object Blob]');
    expect(blob.type).toBe('application/pdf');
    expect(name).toBe(`statement-Al-Quds-Bakery-${body.from}_${body.to}.pdf`);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('the accountant layout sends no note, and All movements sends no range', async () => {
    const { user, api } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await openDrawer();
    await user.type(within(dialog).getByRole('textbox', { name: 'Note to the client' }), 'Thanks');
    await user.click(within(dialog).getByRole('radio', { name: /For the accountant/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Open PDF' }));
    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(1));
    const body = calls(api.calls, 'POST', `/v1/customers/${C1}/statement/pdf`)[0]!.body as Record<string, unknown>;
    expect(body).toEqual({ layout: 'ACCOUNTANT', currency: 'ILS', language: 'en' });
    expect(vi.mocked(openPdf).mock.calls[0]![1]).toMatch(/^statement-Al-Quds-Bakery-all_\d{4}-\d{2}-\d{2}\.pdf$/);
  });

  it('a statement too long to print asks for a shorter period; the drawer stays', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { routes: { [PDF]: () => fail(422, 'STATEMENT_TOO_LONG', { limit: 3000 }) } });
    const dialog = await openDrawer();
    await user.click(within(dialog).getByRole('button', { name: 'Open PDF' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Too many movements for one file. Choose a shorter period.');
    expect(openPdf).not.toHaveBeenCalled();
  });

  it('a failure shows the banner and Open PDF is ready again', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { routes: { [PDF]: () => fail(500, 'INTERNAL') } });
    const dialog = await openDrawer();
    await user.click(within(dialog).getByRole('button', { name: 'Open PDF' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent("Couldn't prepare the statement. Try again.");
    expect(within(dialog).getByRole('button', { name: 'Open PDF' })).toBeEnabled();
  });

  it('no movements in the period: Open PDF is disabled and says so', async () => {
    portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { empty: true });
    const dialog = await openDrawer();
    expect(await within(dialog).findByText('No movements in this period')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Open PDF' })).toBeDisabled();
  });

  it('no movements but an opening balance: Open PDF works, and prints the opening balance alone (Basel, 2026-11-29)', async () => {
    const { user, api } = portal(`/p/${ORG_A}/clients/${C1}?period=month&statement=true`, { empty: true, opening: '1200.00' });
    const dialog = await openDrawer();
    await waitFor(() => expect(calls(api.calls, 'GET', `/v1/customers/${C1}/statement`).length).toBeGreaterThan(0));
    const open = within(dialog).getByRole('button', { name: 'Open PDF' });
    await waitFor(() => expect(open).toBeEnabled());
    expect(within(dialog).queryByText('No movements in this period')).toBeNull();
    await user.click(open);
    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(1));
    expect(calls(api.calls, 'POST', `/v1/customers/${C1}/statement/pdf`)).toHaveLength(1);
  });

  it('a slow PDF: after 400 ms the wait says it is making the statement, then the PDF opens', async () => {
    let release: (r: Response) => void = () => {};
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { routes: { [PDF]: () => new Promise<Response>((resolve) => (release = resolve)) } });
    const dialog = await openDrawer();
    await user.click(within(dialog).getByRole('button', { name: 'Open PDF' }));
    const status = within(dialog).getByTestId('statement-making');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toBeEmptyDOMElement();
    expect(await within(status).findByText('Making the statement…', undefined, { timeout: 1500 })).toBeInTheDocument();
    expect(status.querySelector('.hp-statement-making-bar')).toHaveAttribute('aria-hidden', 'true');
    expect(within(dialog).getByRole('button', { name: 'Open PDF' })).toBeDisabled();
    release(pdfResponse());
    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a quick PDF shows no wait at all', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await openDrawer();
    await user.click(within(dialog).getByRole('button', { name: 'Open PDF' }));
    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Making the statement…')).toBeNull();
  });

  it('a failure after the wait showed clears it and shows the banner', async () => {
    let release: (r: Response) => void = () => {};
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { routes: { [PDF]: () => new Promise<Response>((resolve) => (release = resolve)) } });
    const dialog = await openDrawer();
    await user.click(within(dialog).getByRole('button', { name: 'Open PDF' }));
    await within(dialog).findByText('Making the statement…', undefined, { timeout: 1500 });
    release(fail(500, 'INTERNAL'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent("Couldn't prepare the statement. Try again.");
    expect(within(dialog).getByTestId('statement-making')).toBeEmptyDOMElement();
  });
});

describe('the drawer remembers the last format per profile (Basel, 2026-11-29)', () => {
  it('opens on the format last used for this profile', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}`);
    await user.click(await screen.findByRole('button', { name: 'Statement' }));
    let dialog = await openDrawer();
    await user.click(within(dialog).getByRole('radio', { name: /For the accountant/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Open PDF' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(localStorage.getItem(FORMAT_KEY)).toBe('ACCOUNTANT');

    await user.click(screen.getByRole('button', { name: 'Statement' }));
    dialog = await openDrawer();
    expect(within(dialog).getByRole('radio', { name: /For the accountant/ })).toBeChecked();
  });

  it('a pick is kept even when the drawer closes without making anything', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await openDrawer();
    await user.click(within(dialog).getByRole('radio', { name: /Spreadsheet/ }));
    expect(localStorage.getItem(FORMAT_KEY)).toBe('CSV');
  });

  it('starts on the kept spreadsheet', async () => {
    localStorage.setItem(FORMAT_KEY, 'CSV');
    portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await openDrawer();
    expect(within(dialog).getByRole('radio', { name: /Spreadsheet/ })).toBeChecked();
    expect(within(dialog).getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it("another profile's format is not this one's", async () => {
    localStorage.setItem(statementFormatKey(USER_ID, '22222222-2222-4222-8222-222222222222'), 'CSV');
    portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await openDrawer();
    expect(within(dialog).getByRole('radio', { name: /For the client/ })).toBeChecked();
  });

  it('a viewer who does not own the profile lands on its kept format too', async () => {
    localStorage.setItem(FORMAT_KEY, 'CLIENT');
    portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { owned: false });
    const dialog = await openDrawer();
    expect(within(dialog).getByRole('radio', { name: /For the client/ })).toBeChecked();
    expect(within(dialog).queryByText('Live statement link')).toBeNull();
  });

  it('a kept value it does not know falls back to the role default', async () => {
    localStorage.setItem(FORMAT_KEY, 'LANDSCAPE');
    portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { owned: false });
    const dialog = await openDrawer();
    expect(within(dialog).getByRole('radio', { name: /For the accountant/ })).toBeChecked();
  });

  it('signed out, the spreadsheet only, whatever was kept', async () => {
    mode.local = true;
    localStorage.setItem(FORMAT_KEY, 'ACCOUNTANT');
    portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await openDrawer();
    expect(within(dialog).queryByRole('radiogroup')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });
});

describe('the live statement link (owner only, PDF formats only)', () => {
  it('a viewer who does not own the profile starts on For the accountant and never sees or asks for links', async () => {
    const { api } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { owned: false });
    const dialog = await openDrawer();
    expect(within(dialog).getByRole('radio', { name: /For the accountant/ })).toBeChecked();
    expect(within(dialog).queryByText('Live statement link')).toBeNull();
    expect(calls(api.calls, 'GET', `/v1/customers/${C1}/statement-links`)).toHaveLength(0);
  });

  it('no link yet: Create link makes one for the chosen currency and language, then shows it on', async () => {
    const { user, api } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { routes: { [CREATE]: () => ok({ ...LINK, openCount: 0 }, 201) } });
    const dialog = await openDrawer();
    const section = within(dialog).getByRole('region', { name: 'Live statement link' });
    expect(await within(section).findByText('No active link')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Create link' }));
    expect(await within(section).findByText('On')).toBeInTheDocument();
    expect(calls(api.calls, 'POST', `/v1/customers/${C1}/statement-links`)[0]!.body).toEqual({ currency: 'ILS', language: 'en' });
    expect(within(section).getByText(/Opened: 0/)).toBeInTheDocument();
  });

  it('Copy link puts the URL on the clipboard and says so', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { routes: { [LINKS]: () => ok({ links: [LINK] }) } });
    const dialog = await openDrawer();
    const section = within(dialog).getByRole('region', { name: 'Live statement link' });
    await user.click(await within(section).findByRole('button', { name: 'Copy link' }));
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(LINK.url);
    expect(within(section).getByText(/Opened: 3/)).toBeInTheDocument();
  });

  it('Turn off asks first, turns the link off, and Undo brings the same link back', async () => {
    const { user, api } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, {
      routes: {
        [LINKS]: () => ok({ links: [LINK] }),
        [`DELETE /v1/statement-links/${LINK_ID}`]: () => ok(LINK),
        [`POST /v1/statement-links/${LINK_ID}/restore`]: () => ok(LINK),
      },
    });
    const dialog = await openDrawer();
    const section = within(dialog).getByRole('region', { name: 'Live statement link' });
    await user.click(await within(section).findByRole('button', { name: 'Turn off' }));
    expect(within(section).getByText('Turn off the link?')).toBeInTheDocument();
    expect(calls(api.calls, 'DELETE', `/v1/statement-links/${LINK_ID}`)).toHaveLength(0);
    await user.click(within(section).getByRole('button', { name: 'Turn off' }));
    expect(await within(section).findByText('No active link')).toBeInTheDocument();
    expect(await screen.findByText('Link turned off')).toBeInTheDocument();
    // The wireframe's 6 s drain bar on the Undo toast (motion-statement-link), hidden from readers.
    expect(screen.getByTestId('toast-live').querySelector('.hp-toast-drain')).toHaveAttribute('aria-hidden', 'true');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await within(section).findByText('On')).toBeInTheDocument();
    expect(calls(api.calls, 'POST', `/v1/statement-links/${LINK_ID}/restore`)).toHaveLength(1);
  });

  it('the link follows the chosen currency', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { routes: { [LINKS]: () => ok({ links: [LINK] }) } });
    const dialog = await openDrawer();
    const section = within(dialog).getByRole('region', { name: 'Live statement link' });
    expect(await within(section).findByText('On')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Currency' }), 'USD');
    expect(within(section).getByText('No active link')).toBeInTheDocument();
  });

  it('is gone on the spreadsheet format', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, { routes: { [LINKS]: () => ok({ links: [LINK] }) } });
    const dialog = await openDrawer();
    await within(dialog).findByText('On');
    await user.click(within(dialog).getByRole('radio', { name: /Spreadsheet/ }));
    expect(within(dialog).queryByRole('region', { name: 'Live statement link' })).toBeNull();
  });
});
