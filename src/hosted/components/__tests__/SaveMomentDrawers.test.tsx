import { ProfileProvider } from '../../session/me';
import type { ComponentProps } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { profile } from '../../__tests__/harness';
import { ToastProvider } from '../Toast';
import { ExpenseDrawer } from '../ExpenseDrawer';
import { IncomeCaptureDrawer } from '../IncomeCaptureDrawer';
import { SaveMomentHost } from '../SaveMoment/SaveMoment';
import { resetSaveMomentForTests } from '../SaveMoment/saveMomentStore';

// MUT-628: the drawers with the real save confirmation: the create is held, Undo sends nothing, Confirm sends, a closing tab sends.
const { trackPortal, trackSaveMoment } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}), trackSaveMoment: vi.fn() }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal, trackSaveMoment }));

const C1 = 'c1111111-1111-4111-8111-111111111111';
const PERSONAL = profile({
  writerOfRecord: null,
  isPersonalDefault: true,
  owned: true,
  type: 'PERSONAL',
  name: 'Personal',
  access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' },
  income: { received: true, owed: true, customer: 'optional' },
  timezone: 'Asia/Jerusalem',
  defaultCurrency: 'ILS',
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

interface Post {
  path: string;
  body: Record<string, unknown>;
  keepalive: boolean;
}

function stubFetch() {
  const posts: Post[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://portal.test');
      const method = (init.method ?? 'GET').toUpperCase();
      if (method === 'POST' && (url.pathname === '/v1/income' || url.pathname === '/v1/expenses')) {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        posts.push({ path: url.pathname, body, keepalive: init.keepalive === true });
        return json({ id: 'new-1', ...body, status: 'OPEN', title: null, notes: null, dueDate: null, projectId: null }, 201);
      }
      if (url.pathname === '/v1/customers') return json({ items: [{ id: C1, name: 'Nour Studio', status: 'ACTIVE' }], nextCursor: null });
      if (url.pathname === '/v1/projects') return json({ items: [], nextCursor: null });
      if (url.pathname === '/v1/expense-categories') return json({ items: [{ id: 'cat-1', name: 'Software', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] });
      return json({ error: { code: 'NOT_FOUND', message: 'NOT_FOUND', details: null, requestId: 'r' } }, 404);
    }),
  );
  return posts;
}

function shell(children: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          {children}
          <SaveMomentHost />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>
  );
}

function renderIncome(props: Partial<ComponentProps<typeof IncomeCaptureDrawer>> = {}) {
  const onClose = vi.fn();
  render(shell(<IncomeCaptureDrawer profile={PERSONAL} initialKind="received" onClose={onClose} {...props} />));
  return { onClose, user: userEvent.setup() };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
  trackSaveMoment.mockClear();
});
afterEach(() => {
  resetSaveMomentForTests();
  vi.unstubAllGlobals();
});

describe('Income drawer with the save confirmation (MUT-628)', () => {
  it('holds the request until Confirm, then sends once and closes', async () => {
    const posts = stubFetch();
    const { user, onClose } = renderIncome();
    await user.type(screen.getByLabelText('Amount'), '500');
    await user.click(screen.getByRole('button', { name: 'Save income' }));

    expect(await screen.findByTestId('save-moment')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: /500\.00.*Personal.*Income/ })).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
    expect(trackPortal).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('save-moment-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(posts[0]!.keepalive).toBe(false);
    expect(trackPortal).toHaveBeenCalledExactlyOnceWith('income_recorded', { currency: 'ILS', paid: true, method: 'cash' });
    expect(trackSaveMoment).toHaveBeenCalledExactlyOnceWith('income', 'confirmed');
    await waitFor(() => expect(screen.queryByTestId('save-moment')).toBeNull(), { timeout: 3000 });
  });

  it('Undo sends nothing, counts nothing as recorded, and leaves the drawer filled for another try', async () => {
    const posts = stubFetch();
    const { user, onClose } = renderIncome();
    await user.type(screen.getByLabelText('Amount'), '500');
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await user.click(await screen.findByTestId('save-moment-undo'));
    await waitFor(() => expect(screen.queryByTestId('save-moment')).toBeNull());

    expect(posts).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
    expect(trackPortal).not.toHaveBeenCalled();
    expect(trackSaveMoment).toHaveBeenCalledExactlyOnceWith('income', 'undone');
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toMatch(/500/);

    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await user.click(await screen.findByTestId('save-moment-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
  });

  it('Escape undoes, Enter confirms', async () => {
    const posts = stubFetch();
    const { user, onClose } = renderIncome();
    await user.type(screen.getByLabelText('Amount'), '500');
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await screen.findByTestId('save-moment');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('save-moment')).toBeNull());
    expect(posts).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await screen.findByTestId('save-moment');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
  });

  it('closing or reloading the tab mid-countdown still creates the entry, by keepalive, once', async () => {
    const posts = stubFetch();
    const { user } = renderIncome();
    await user.type(screen.getByLabelText('Amount'), '500');
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await screen.findByTestId('save-moment');
    expect(posts).toHaveLength(0);

    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.keepalive).toBe(true);
    expect(posts[0]!.body).toMatchObject({ kind: 'received', amount: '500.00', currency: 'ILS' });
    expect(trackSaveMoment).toHaveBeenCalledExactlyOnceWith('income', 'backgrounded');
  });

  it('a refused create takes the confirmation away and shows the refusal in the drawer, counting nothing', async () => {
    stubFetch();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = new URL(String(input), 'http://portal.test');
        if ((init.method ?? 'GET').toUpperCase() === 'POST' && url.pathname === '/v1/income') {
          return json({ error: { code: 'VALIDATION_FAILED', message: 'x', details: { fields: ['occurredOn'], reason: 'FUTURE_DATE' }, requestId: 'r' } }, 422);
        }
        return json({ items: [], nextCursor: null });
      }),
    );
    const { user, onClose } = renderIncome();
    await user.type(screen.getByLabelText('Amount'), '500');
    await user.click(screen.getByRole('button', { name: 'Save income' }));
    await user.click(await screen.findByTestId('save-moment-confirm'));
    await waitFor(() => expect(screen.queryByTestId('save-moment')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(trackPortal).not.toHaveBeenCalled();
    expect(trackSaveMoment).not.toHaveBeenCalled();
  });
});

describe('Expense drawer with the save confirmation (MUT-628)', () => {
  function renderExpense(props: Partial<ComponentProps<typeof ExpenseDrawer>> = {}) {
    const onClose = vi.fn();
    render(shell(<ExpenseDrawer profileId={PERSONAL.id} mode="create" onClose={onClose} {...props} />));
    return { onClose, user: userEvent.setup() };
  }

  it('holds the create until Confirm; a firm profile (a team) gets the restrained version', async () => {
    const posts = stubFetch();
    const onClose = vi.fn();
    const team = profile({ ...PERSONAL, isPersonalDefault: false, type: 'BUSINESS', firm: true, team: true, role: 'OWNER' });
    render(shell(<ProfileProvider profile={team}><ExpenseDrawer profileId={PERSONAL.id} mode="create" onClose={onClose} firm /></ProfileProvider>));
    const user = userEvent.setup();
    await user.type(await screen.findByPlaceholderText('0.00'), '12.50');
    await user.selectOptions(await screen.findByDisplayValue('Choose a category'), 'cat-1');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const dialog = await screen.findByTestId('save-moment');
    expect(dialog).toHaveAttribute('data-tone', 'restrained');
    expect(dialog).toHaveClass('sm--expense');
    expect(posts).toHaveLength(0);

    await user.click(screen.getByTestId('save-moment-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(trackPortal).toHaveBeenCalledWith('expense_recorded', { currency: expect.any(String), payee_source: 'none' });
    expect(trackSaveMoment).toHaveBeenCalledExactlyOnceWith('expense', 'confirmed');
  });

  it('Undo leaves the expense unsent and the drawer as it was', async () => {
    const posts = stubFetch();
    const { user, onClose } = renderExpense();
    await user.type(await screen.findByPlaceholderText('0.00'), '12.50');
    await user.selectOptions(await screen.findByDisplayValue('Choose a category'), 'cat-1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByTestId('save-moment')).toHaveAttribute('data-tone', 'playful');
    await user.click(screen.getByTestId('save-moment-undo'));
    await waitFor(() => expect(screen.queryByTestId('save-moment')).toBeNull());
    expect(posts).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByPlaceholderText('0.00') as HTMLInputElement).value).toBe('12.50');
  });
});
