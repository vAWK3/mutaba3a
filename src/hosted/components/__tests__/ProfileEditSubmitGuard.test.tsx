import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { findProfilePage, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-899: Save is guarded by a synchronous ref, so a double-click sends one PATCH (not two with the same version). */

const HOME = 'd3333333-3333-4333-8333-333333333333';
const home = profile({ id: HOME, name: 'Home', writerOfRecord: null, owned: true, type: 'PERSONAL', version: 1 });

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

describe('profile edit Save guard (MUT-899)', () => {
  it('sends one PATCH for two clicks in the same tick', async () => {
    const api = stubApi({
      'GET /v1/me': () => ok(me([home])),
      ...emptyProfileRoutes(),
      'GET /v1/expense-categories': () => ok([]),
      'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
      [`PATCH /v1/profiles/${HOME}`]: () => ok({ profile: { ...home, name: 'Home 2', version: 2 }, typeChange: null }),
    });
    const { user } = renderPortal(`/p/${HOME}?editProfile=${HOME}`);
    const dialog = await findProfilePage();
    const field = within(dialog).getByLabelText('Name');
    await user.clear(field);
    await user.type(field, 'Home 2');
    const save = within(dialog).getByRole('button', { name: 'Save' });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
  });
});
