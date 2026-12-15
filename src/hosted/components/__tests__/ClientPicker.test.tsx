import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClientPicker } from '../ClientPicker';
import { ToastProvider } from '../Toast';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

const fetchMock = vi.fn();

function ok(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function renderPicker(value = '', canCreate = false, onHostSubmit?: () => void) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onChange = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          {onHostSubmit ? (
            <form onSubmit={(event) => { event.preventDefault(); onHostSubmit(); }}>
              <ClientPicker profileId="org-1" value={value} onChange={onChange} placeholder="Search client..." canCreate={canCreate} />
            </form>
          ) : (
            <ClientPicker profileId="org-1" value={value} onChange={onChange} placeholder="Search client..." canCreate={canCreate} />
          )}
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onChange, queryClient };
}

/** The directory answers GET; POST /v1/customers answers with `create`. */
function routeFetch(create: () => Response) {
  fetchMock.mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) => {
    if ((init.method ?? 'GET') === 'POST') return Promise.resolve(create());
    return Promise.resolve(ok({ items: [{ id: 'c1', name: 'Haddad & Partners' }], nextCursor: null }));
  });
}

const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(
    ok({
      items: [
        { id: 'c1', name: 'Haddad & Partners' },
        { id: 'c2', name: 'Nablus Textiles' },
      ],
      nextCursor: null,
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('ClientPicker', () => {
  it('lists directory clients and selects one', async () => {
    const user = userEvent.setup();
    const { onChange } = renderPicker();
    const input = await screen.findByPlaceholderText('Search client...');
    await user.click(input);
    const option = await screen.findByText('Nablus Textiles');
    await user.click(option);
    expect(onChange).toHaveBeenCalledWith('c2');
  });

  it('shows a business\'s contact name as the second line (MUT-1582)', async () => {
    fetchMock.mockResolvedValue(ok({ items: [{ id: 'c1', name: 'Acme Ltd', kind: 'BUSINESS', contactName: 'Dana Levi' }, { id: 'c2', name: 'Layla', kind: 'PERSON', contactName: null }], nextCursor: null }));
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByPlaceholderText('Search client...'));
    expect(await screen.findByText('Dana Levi')).toBeInTheDocument();
  });

  it('never offers a "create new" option where the person may not add clients', async () => {
    const user = userEvent.setup();
    renderPicker();
    const input = await screen.findByPlaceholderText('Search client...');
    await user.click(input);
    await waitFor(() => expect(screen.getByText('Haddad & Partners')).toBeInTheDocument());
    await user.type(input, 'Totally New Client Name');
    expect(screen.queryByText(/create/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Totally New Client Name')).not.toBeInTheDocument();
  });

  it('prefills the display name from an existing value', async () => {
    renderPicker('c1');
    expect(await screen.findByDisplayValue('Haddad & Partners')).toBeInTheDocument();
  });

  it('drops the pick when the text is typed over, and keeps it while the text still reads as the pick (MUT-848)', async () => {
    const user = userEvent.setup();
    const { onChange } = renderPicker('c1');
    const input = await screen.findByDisplayValue('Haddad & Partners');
    await user.click(input);
    await user.type(input, ' Ltd');
    expect(onChange).toHaveBeenCalledWith('');
    // The box keeps what was typed; the sync effect does not wipe it.
    expect(screen.getByDisplayValue('Haddad & Partners Ltd')).toBeInTheDocument();
  });

  describe('Add «name» opens the full Add client form (MUT-1969, was MUT-286)', () => {
    const saved = () => new Response(JSON.stringify({ id: 'c9', version: 1, name: 'Ramallah Bakery', kind: 'BUSINESS', taxId: '515234565', country: null, contactName: null, email: null, phone: null, address: null }), { status: 201, headers: { 'Content-Type': 'application/json' } });

    async function typeNew(name: string, value = '', onHostSubmit?: () => void) {
      const user = userEvent.setup();
      const rendered = renderPicker(value, true, onHostSubmit);
      const input = await screen.findByPlaceholderText('Search client...');
      await user.click(input);
      await user.type(input, name);
      await user.click(await screen.findByRole('option', { name: new RegExp(`Add client.*${name}`) }));
      return { user, input, ...rendered };
    }

    it('opens the form with the typed name and creates nothing until it is saved', async () => {
      routeFetch(saved);
      const { onChange } = await typeNew('Ramallah Bakery');
      expect(await screen.findByRole('heading', { name: 'Add a client' })).toBeInTheDocument();
      expect(screen.getByLabelText('Name')).toHaveValue('Ramallah Bakery');
      expect(posts()).toHaveLength(0);
      expect(onChange).not.toHaveBeenCalledWith(expect.stringMatching(/.+/));
    });

    it('saving selects the new client and keeps the typed text in the box', async () => {
      routeFetch(saved);
      const { user, input, onChange, queryClient } = await typeNew('Ramallah Bakery');
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      await user.click(screen.getByRole('radio', { name: 'Business' }));
      await user.click(screen.getByRole('button', { name: 'Add' }));

      await waitFor(() => expect(onChange).toHaveBeenCalledWith('c9'));
      const [[url, init]] = posts() as Array<[string, RequestInit]>;
      expect(url).toBe('/v1/customers');
      expect(JSON.parse(String(init.body))).toMatchObject({ name: 'Ramallah Bakery', kind: 'BUSINESS' });
      expect(new Headers(init.headers).get('X-Mutaba3a-Profile')).toBe('org-1');
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Add a client' })).toBeNull());
      expect(input).toHaveValue('Ramallah Bakery');
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['p', 'org-1', 'directory', 'customers'] });
    });

    it('saving the form never submits the host drawer\'s form the picker sits in', async () => {
      routeFetch(saved);
      const hostSubmit = vi.fn();
      const { user, onChange } = await typeNew('Ramallah Bakery', '', hostSubmit);
      await user.click(screen.getByRole('button', { name: 'Add' }));
      await waitFor(() => expect(onChange).toHaveBeenCalledWith('c9'));
      expect(hostSubmit).not.toHaveBeenCalled();
    });

    it('closing the form leaves the name typed and nothing picked', async () => {
      routeFetch(saved);
      const { user, input, onChange } = await typeNew('Ramallah Bakery');
      await user.click(await screen.findByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Add a client' })).toBeNull());
      expect(posts()).toHaveLength(0);
      expect(input).toHaveValue('Ramallah Bakery');
      expect(onChange).not.toHaveBeenCalledWith(expect.stringMatching(/.+/));
    });

    it('a 9-digit text fills the number and starts on Business', async () => {
      routeFetch(saved);
      await typeNew('515234565');
      expect(await screen.findByRole('radio', { name: 'Business' })).toBeChecked();
      expect(screen.getByLabelText('VAT file or company number')).toHaveValue('515234565');
    });

    it('drops a client picked earlier, so the form can\'t save under the old one', async () => {
      routeFetch(saved);
      const user = userEvent.setup();
      const { onChange } = renderPicker('c1', true);
      const input = await screen.findByDisplayValue('Haddad & Partners');
      await user.clear(input);
      onChange.mockClear();
      await user.type(input, 'Beta Studio');
      await user.click(await screen.findByRole('option', { name: /Add client.*Beta Studio/ }));
      expect(await screen.findByRole('heading', { name: 'Add a client' })).toBeInTheDocument();
      expect(onChange).toHaveBeenLastCalledWith('');
    });

    it('does not offer to add a name a client already has (any case)', async () => {
      routeFetch(() => ok({}));
      const user = userEvent.setup();
      renderPicker('', true);
      const input = await screen.findByPlaceholderText('Search client...');
      await user.click(input);
      await user.type(input, 'haddad & partners');
      expect(await screen.findByRole('option', { name: 'Haddad & Partners' })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /Add client/ })).toBeNull();
    });

    it('caps the input at 200 characters', async () => {
      renderPicker('', true);
      expect(await screen.findByPlaceholderText('Search client...')).toHaveAttribute('maxlength', '200');
    });
  });
});
