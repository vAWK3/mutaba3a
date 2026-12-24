import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InGroupsLine } from '../InGroupsLine';
import { ToastProvider } from '../../Toast';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { Expense } from '../../../api/client';

/** MUT-897: a menu holds menu items; with no other group the panel is a plain note, never an empty role=menu. */

const { groups } = vi.hoisted(() => ({ groups: { all: [] as { id: string; name: string }[] } }));
vi.mock('../../../data/expenseGroupQueries', async (original) => ({
  ...(await original<typeof import('../../../data/expenseGroupQueries')>()),
  useExpenseGroups: (_profileId: string, expenseId?: string) => ({ data: expenseId ? [] : groups.all }),
}));

function renderLine() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <HostedLanguageProvider>
        <ToastProvider>
          <InGroupsLine profileId="p1" expense={{ id: 'e1' } as Expense} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));

describe('InGroupsLine add menu (MUT-897)', () => {
  it('is a menu of menu items when there are other events', async () => {
    groups.all = [{ id: 'g1', name: 'Trip' }];
    renderLine();
    await userEvent.setup().click(screen.getByRole('button', { name: /event/i }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
  });

  it('is no menu at all when there is nothing to pick', async () => {
    groups.all = [];
    renderLine();
    // MUT-2472: no events anywhere, no line
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
