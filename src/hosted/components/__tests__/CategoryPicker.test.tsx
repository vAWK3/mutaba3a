import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CategoryPicker } from '../categoryPicker/CategoryPicker';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-2138: the grouped category picker with New category inside it. */
const fetchMock = vi.fn();
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, code: string, details?: unknown) => ok({ error: { code, message: code, details: details ?? null, requestId: 'r' } }, status);

const group = (key: string, order: number, name: string) => ({ key, order, name });
const cat = (id: string, name: string, g: ReturnType<typeof group>, icon: string, otherNames: string[] = []) => ({ id, name, presetKey: null, otherNames, color: null, archived: false, group: g, icon, version: 1, createdAt: '', updatedAt: '' });
const workplace = group('workplace', 1, 'Workplace');
const animals = group('animals', 9, 'Animals');
const other = group('other', 99, 'Other');
const list = [cat('rent', 'Office Rent', workplace, 'workplace', ['إيجار المكتب', 'שכירות משרד']), cat('feed', 'Feed', animals, 'animals', ['أعلاف', 'מספוא']), cat('other', 'Other', other, 'tag', ['أخرى', 'אחר'])];

let posted: unknown = null;
const serve = (post?: () => Response) =>
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    if ((init.method ?? 'GET').toUpperCase() === 'POST' && String(input).includes('expense-categories')) {
      posted = JSON.parse(String(init.body));
      return post ? post() : ok({ ...cat('new-1', (posted as { name: string }).name, other, 'tag'), group: other }, 201);
    }
    return ok({ items: list });
  });

function renderPicker(props: { canCreate?: boolean; initial?: string } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onChange = vi.fn();
  function Harness() {
    const [value, setValue] = useState(props.initial ?? '');
    return (
      <form onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="cat">Category</label>
        <input aria-label="Amount" defaultValue="120" />
        <CategoryPicker id="cat" profileId="org-1" value={value} onChange={(v) => { setValue(v); onChange(v); }} place="expense_form" canCreate={props.canCreate} />
      </form>
    );
  }
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <Harness />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onChange };
}

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  posted = null;
});
afterEach(() => vi.unstubAllGlobals());

describe('CategoryPicker', () => {
  it('opens on the list under its group headers, with a New category row last', async () => {
    serve();
    const user = userEvent.setup();
    renderPicker();
    await user.click(await screen.findByRole('combobox', { name: 'Category' }));
    const groups = await screen.findAllByRole('group');
    expect(groups.map((g) => g.getAttribute('aria-labelledby') && within(g).getByText(/Workplace|Animals|Other/, { selector: 'span' }).textContent)).toEqual(['Workplace', 'Animals', 'Other']);
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Office Rent', 'Feed', 'Other', 'New category']);
    expect(options[1].getAttribute('aria-posinset')).toBe('2');
  });

  it('finds a category by its name in another language and offers no New row next to it', async () => {
    serve();
    const user = userEvent.setup();
    const { onChange } = renderPicker();
    await user.type(await screen.findByRole('combobox', { name: 'Category' }), 'أعلاف');
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Feedأعلاف']);
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('feed');
    expect(posted).toBeNull();
  });

  it('adds a missing name in place: selected at once, the rest of the form untouched', async () => {
    serve();
    const user = userEvent.setup();
    const { onChange } = renderPicker();
    const input = await screen.findByRole('combobox', { name: 'Category' });
    await user.type(input, 'Courier');
    await user.click(await screen.findByRole('option', { name: 'New category «Courier»' }));
    const name = await screen.findByRole('textbox', { name: 'Name' });
    expect((name as HTMLInputElement).value).toBe('Courier');
    await user.click(screen.getByRole('button', { name: 'Feed' }).closest('[role=group]')!.querySelector('button')!);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('new-1'));
    expect(posted).toMatchObject({ name: 'Courier', groupKey: 'animals' });
    expect((screen.getByRole('combobox', { name: 'Category' }) as HTMLInputElement).value).toBe('Courier');
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('120');
  });

  it('selects the existing category when the server says the name is taken (409 existingId)', async () => {
    serve(() => fail(409, 'CONFLICT', { reason: 'CATEGORY_NAME_TAKEN', existingId: 'rent' }));
    const user = userEvent.setup();
    const { onChange } = renderPicker();
    await user.type(await screen.findByRole('combobox', { name: 'Category' }), 'Rent office');
    await user.click(await screen.findByRole('option', { name: /New category/ }));
    await user.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('rent'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('has no New category for someone who may not write', async () => {
    serve();
    const user = userEvent.setup();
    renderPicker({ canCreate: false });
    await user.type(await screen.findByRole('combobox', { name: 'Category' }), 'Courier');
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull());
    expect(screen.queryByText(/New category/)).toBeNull();
  });

  it('Escape closes the New category field and keeps what is typed', async () => {
    serve();
    const user = userEvent.setup();
    renderPicker();
    await user.type(await screen.findByRole('combobox', { name: 'Category' }), 'Courier');
    await user.click(await screen.findByRole('option', { name: /New category/ }));
    await screen.findByRole('textbox', { name: 'Name' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(posted).toBeNull();
  });
});
