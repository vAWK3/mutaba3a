import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Me } from '../../api/client';
import { ORG_B, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { trackPortal } from '../../analytics/portalAnalytics';

/**
 * MUT-1243: the "?" in a page head opens Help over the page (`?help=<feature>`): the feature's guides, then Ask for
 * help; a guide opens over it and returns to it; a feature with no guide shows Ask only. Through the real portal.
 */

vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal: vi.fn(async () => {}) }));

const personal = profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null });

function portal(path: string, features: string[] = ['support']) {
  const base = me([personal], 'en');
  const who = { ...base, user: { ...base.user, features } } as Me;
  stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(who), 'GET /v1/support/threads': () => ok({ threads: [], nextCursor: null }) });
  return renderPortal(path);
}
const at = (router: ReturnType<typeof portal>['router']) => locationOf(router);

beforeEach(() => {
  vi.mocked(trackPortal).mockClear();
  window.sessionStorage.clear();
});

describe('Help from a page head', () => {
  it('lists the feature guides and Ask, opens a guide over it, and goes back to Help, then to the page', async () => {
    const user = userEvent.setup();
    const { router } = portal(`/p/${ORG_B}/expenses`);
    await user.click(await screen.findByTestId('help-button'));
    const help = await screen.findByRole('dialog', { name: 'Help · Expenses' });
    expect(at(router)).toContain('help=expenses');
    await user.click(await within(help).findByRole('button', { name: 'Receipts by email' }));
    const guide = await screen.findByRole('dialog', { name: 'Receipts by email' });
    await user.click(within(guide).getByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('dialog', { name: 'Help · Expenses' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(at(router)).not.toContain('help=');
    expect(trackPortal).toHaveBeenCalledWith('help_opened', { feature: 'expenses' });
    expect(trackPortal).toHaveBeenCalledWith('help_topic_opened', { feature: 'expenses', guide: 'receipts_by_email' });
  });

  it('Ask for help opens Ask with the page door and the feature', async () => {
    const user = userEvent.setup();
    const { router } = portal(`/p/${ORG_B}/expenses`);
    await user.click(await screen.findByTestId('help-button'));
    const help = await screen.findByRole('dialog', { name: 'Help · Expenses' });
    await user.click(await within(help).findByRole('button', { name: 'Ask for help' }));
    expect(await screen.findByRole('dialog', { name: 'Ask for help' })).toBeInTheDocument();
    expect(at(router)).toContain('ask=page');
    expect(at(router)).toContain('askFeature=expenses');
  });

  it('a feature with no guide shows only Ask for help, and reports the gap once per tab session', async () => {
    const user = userEvent.setup();
    // The Add client drawer's topic: no guide lists `customer-drawer` (the Clients page's own topic has one since MUT-1455).
    const { router } = portal(`/p/${ORG_B}/clients?help=customer-drawer`);
    const help = await screen.findByRole('dialog', { name: 'Help · Customer' });
    await within(help).findByRole('button', { name: 'Ask for help' });
    expect(within(help).getAllByRole('button').filter((b) => b.className.includes('hp-help-row'))).toHaveLength(1);
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('help_topic_gap', { feature: 'customer_drawer' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(at(router)).not.toContain('help='));
    await router.navigate({ to: `/p/${ORG_B}/clients`, search: { help: 'customer-drawer' } } as never);
    await screen.findByRole('dialog', { name: 'Help · Customer' });
    expect(vi.mocked(trackPortal).mock.calls.filter(([event]) => event === 'help_topic_gap')).toHaveLength(1);
  });

  it('search filters every portal guide by title and lead', async () => {
    const user = userEvent.setup();
    portal(`/p/${ORG_B}/expenses`);
    await user.click(await screen.findByTestId('help-button'));
    await user.type(await screen.findByRole('searchbox', { name: 'Search guides' }), 'co-owner');
    expect(await screen.findByRole('button', { name: 'Add a co-owner' })).toBeInTheDocument();
  });
});
