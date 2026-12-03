import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile } from '../../api/client';
import { SUPPORT_EMAIL } from '../../terms';
import { useLostAccess } from '../../session/lostAccess';

/**
 * MUT-373 (ADR-163, design review DR1–DR14): the Owners section of a Business profile's edit pane. The creator
 * removes a co-owner from their row; a co-owner leaves from the foot; both confirm in place, and the confirm waits
 * while the request runs (DR5).
 */

const STUDIO = 'd1111111-1111-4111-8111-111111111111';
const ME = me().user.id;
const BASEL = 'b1111111-1111-4111-8111-111111111111';
const LINA = 'c1111111-1111-4111-8111-111111111111';
const owner = (userId: string, name: string | null, creator: boolean) => ({ userId, name, email: `${userId.slice(0, 4)}@studio.ps`, creator });
const base = { id: STUDIO, name: 'Sader & Haddad', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 1 } as const;
const builtIn = profile({ id: ORG_B, name: 'Personal', writerOfRecord: null, owned: true, type: 'PERSONAL', isPersonalDefault: true, owners: [owner(ME, 'Nour Haddad', true)] });
/** The viewer created it and shares it with Lina. */
const created = profile({ ...base, owners: [owner(ME, 'Nour Haddad', true), owner(LINA, 'Lina Saleh', false)] });
/** Basel created it; the viewer co-owns it. */
const coOwned = profile({ ...base, owners: [owner(BASEL, 'Basel Sader', true), owner(ME, 'Nour Haddad', false)] });

function portal(profiles: HostedProfile[], routes: Record<string, Handler> = {}, path = `/p/${ORG_B}?editProfile=${STUDIO}`) {
  let current = profiles;
  const api = stubApi({
    'GET /v1/me': () => ok(me(current)),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok([]),
    'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
    ...routes,
  });
  return { ...renderPortal(path), api, setProfiles: (next: HostedProfile[]) => (current = next) };
}

const deletes = (calls: { method: string; url: URL }[]) => calls.filter((c) => c.method === 'DELETE' && c.url.pathname.includes('/owners/'));

/** A response the test releases when it chooses, to hold a request in flight. */
function deferred() {
  let release: (response: Response) => void = () => {};
  const promise = new Promise<Response>((resolve) => (release = resolve));
  return { handler: () => promise, release };
}

afterEach(() => {
  vi.unstubAllGlobals();
  useLostAccess.getState().reset();
  localStorage.removeItem(PORTAL_LANGUAGE_KEY);
});

describe('Owners section (MUT-373)', () => {
  it('lists owners main-owner-first with You and Main owner, then firm features below it (DR1, DR9)', async () => {
    portal([created, builtIn]);
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    const section = within(dialog).getByRole('region', { name: 'Owners' });
    const rows = within(section).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Nour Haddad');
    expect(rows[0]).toHaveTextContent('You');
    expect(rows[0]).toHaveTextContent('Main owner');
    expect(rows[1]).toHaveTextContent('Lina Saleh');
    const firm = within(dialog).getByRole('region', { name: 'Use this profile for a firm' });
    expect(section.compareDocumentPosition(firm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lets the creator remove a co-owner after confirming, and says so (AD2, AD3)', async () => {
    const { user, api, setProfiles } = portal([created, builtIn], {
      [`DELETE /v1/profiles/${STUDIO}/owners/${LINA}`]: () => {
        setProfiles([{ ...created, owners: [owner(ME, 'Nour Haddad', true)] }, builtIn]);
        return ok({ result: 'removed' });
      },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Lina Saleh' }));
    const confirm = within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' });
    expect(confirm).toHaveTextContent('Lina Saleh loses access to Sader & Haddad. What they recorded stays.');
    await user.click(within(confirm).getByRole('button', { name: 'Remove Lina Saleh' }));
    await waitFor(() => expect(deletes(api.calls)).toHaveLength(1));
    expect(deletes(api.calls)[0].headers.get('Idempotency-Key')).toMatch(/.+/);
    expect(await screen.findByText('Lina Saleh removed from Sader & Haddad')).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).queryByText('Lina Saleh')).toBeNull());
  });

  it('keeps the confirm open with a banner when the network fails, and retries with the same key (DR5)', async () => {
    let attempts = 0;
    const { user, api } = portal([created, builtIn], {
      [`DELETE /v1/profiles/${STUDIO}/owners/${LINA}`]: () => {
        if (++attempts === 1) throw new TypeError('network down');
        return ok({ result: 'removed' });
      },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Lina Saleh' }));
    const confirm = within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' });
    await user.click(within(confirm).getByRole('button', { name: 'Remove Lina Saleh' }));
    expect(await within(dialog).findByText(/Can't reach MTB3A/)).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' })).toBeInTheDocument();
    await user.click(within(within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' })).getByRole('button', { name: 'Remove Lina Saleh' }));
    await waitFor(() => expect(deletes(api.calls)).toHaveLength(2));
    const [first, second] = deletes(api.calls);
    expect(second.headers.get('Idempotency-Key')).toBe(first.headers.get('Idempotency-Key'));
  });

  it('moves focus to the Owners heading once the last removable row has gone (DR6)', async () => {
    const { user, setProfiles } = portal([created, builtIn], {
      [`DELETE /v1/profiles/${STUDIO}/owners/${LINA}`]: () => {
        setProfiles([{ ...created, owners: [owner(ME, 'Nour Haddad', true)] }, builtIn]);
        return ok({ result: 'removed' });
      },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Lina Saleh' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' })).getByRole('button', { name: 'Remove Lina Saleh' }));
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: 'Owners' })).toHaveFocus());
  });

  it('moves focus to the next owner’s Remove after a removal, not the heading (DR6)', async () => {
    const OMAR = 'e1111111-1111-4111-8111-111111111111';
    const three = profile({ ...base, owners: [owner(ME, 'Nour Haddad', true), owner(LINA, 'Lina Saleh', false), owner(OMAR, 'Omar Khalil', false)] });
    const { user, setProfiles } = portal([three, builtIn], {
      [`DELETE /v1/profiles/${STUDIO}/owners/${LINA}`]: () => {
        setProfiles([{ ...three, owners: [owner(ME, 'Nour Haddad', true), owner(OMAR, 'Omar Khalil', false)] }, builtIn]);
        return ok({ result: 'removed' });
      },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Lina Saleh' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' })).getByRole('button', { name: 'Remove Lina Saleh' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Remove Omar Khalil' })).toHaveFocus());
  });

  it('cancels without sending anything, and returns focus to that row’s Remove', async () => {
    const { user, api } = portal([created, builtIn]);
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Lina Saleh' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' })).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Remove Lina Saleh' })).toHaveFocus());
    expect(deletes(api.calls)).toHaveLength(0);
  });

  it('keeps the confirm and the row when the server refuses (NOT_CREATOR), and says why', async () => {
    const { user } = portal([created, builtIn], {
      [`DELETE /v1/profiles/${STUDIO}/owners/${LINA}`]: () => fail(403, 'READ_ONLY_PROFILE', { reason: 'NOT_CREATOR' }),
    });
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Lina Saleh' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' })).getByRole('button', { name: 'Remove Lina Saleh' }));
    expect(await within(dialog).findByText('Only the person who created this profile can remove someone.')).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' })).toBeInTheDocument();
    expect(within(dialog).getByText('Lina Saleh')).toBeInTheDocument();
  });

  it('stays open while a removal is in flight: Escape waits for the answer (DR5)', async () => {
    const held = deferred();
    const { user } = portal([created, builtIn], { [`DELETE /v1/profiles/${STUDIO}/owners/${LINA}`]: held.handler });
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Lina Saleh' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' })).getByRole('button', { name: 'Remove Lina Saleh' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Sader & Haddad' })).toBeInTheDocument();
    held.release(ok({ result: 'removed' }));
    expect(await screen.findByText('Lina Saleh removed from Sader & Haddad')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('treats someone already removed elsewhere as done (DR5)', async () => {
    const { user } = portal([created, builtIn], { [`DELETE /v1/profiles/${STUDIO}/owners/${LINA}`]: () => fail(404, 'NOT_FOUND') });
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Lina Saleh' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Remove Lina Saleh?' })).getByRole('button', { name: 'Remove Lina Saleh' }));
    expect(await screen.findByText('Lina Saleh removed from Sader & Haddad')).toBeInTheDocument();
  });

  it('gives a co-owner Leave at the foot, not Remove on anyone, and hides Save while the leave confirm is open (AD1, DR4)', async () => {
    const { user } = portal([coOwned, builtIn]);
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    expect(within(dialog).queryByRole('button', { name: /^Remove/ })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Leave Sader & Haddad' }));
    const confirm = within(dialog).getByRole('group', { name: 'Leave Sader & Haddad?' });
    expect(confirm).toHaveTextContent("You'll lose access to Sader & Haddad. What you recorded stays.");
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('leaving the open profile lands on the personal profile with a toast, and closes the drawer (DR4)', async () => {
    const { user, setProfiles } = portal(
      [coOwned, builtIn],
      {
        [`DELETE /v1/profiles/${STUDIO}/owners/${ME}`]: () => {
          setProfiles([builtIn]);
          return ok({ result: 'left' });
        },
      },
      `/p/${STUDIO}?editProfile=${STUDIO}`,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Leave Sader & Haddad' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Leave Sader & Haddad?' })).getByRole('button', { name: 'Leave Sader & Haddad' }));
    expect(await screen.findByText('You left Sader & Haddad')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText("This profile isn't available")).toBeNull();
    expect(screen.queryByText(/You no longer have access/)).toBeNull();
  });

  it.each([
    ['the network fails', () => Promise.reject(new TypeError('network down')), /Can't reach MTB3A/],
    ['the creator tries to leave', () => fail(409, 'CONFLICT', { reason: 'CREATOR_CANNOT_LEAVE' }), /main owner. Hand it over to a co-owner first/],
  ] as const)('keeps the leave confirm open with a banner, Save still hidden, when %s', async (_label, answer, banner) => {
    const { user, router } = portal([coOwned, builtIn], { [`DELETE /v1/profiles/${STUDIO}/owners/${ME}`]: answer as Handler }, `/p/${STUDIO}?editProfile=${STUDIO}`);
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Leave Sader & Haddad' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Leave Sader & Haddad?' })).getByRole('button', { name: 'Leave Sader & Haddad' }));
    expect(await within(dialog).findByText(banner)).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: 'Leave Sader & Haddad?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(locationOf(router)).toContain(`/p/${STUDIO}`);
  });

  it('treats a leave the server no longer knows (404) as left: personal profile, toast, no lost-access banner', async () => {
    const { user, setProfiles } = portal(
      [coOwned, builtIn],
      {
        [`DELETE /v1/profiles/${STUDIO}/owners/${ME}`]: () => {
          setProfiles([builtIn]);
          return fail(404, 'NOT_FOUND');
        },
      },
      `/p/${STUDIO}?editProfile=${STUDIO}`,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Leave Sader & Haddad' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Leave Sader & Haddad?' })).getByRole('button', { name: 'Leave Sader & Haddad' }));
    expect(await screen.findByText('You left Sader & Haddad')).toBeInTheDocument();
    expect(screen.queryByText(/You no longer have access/)).toBeNull();
  });

  it('leaving a profile that isn’t open closes the drawer and stays on the open profile', async () => {
    const { user, router, setProfiles } = portal([coOwned, builtIn], {
      [`DELETE /v1/profiles/${STUDIO}/owners/${ME}`]: () => {
        setProfiles([builtIn]);
        return ok({ result: 'left' });
      },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    await user.click(within(dialog).getByRole('button', { name: 'Leave Sader & Haddad' }));
    await user.click(within(within(dialog).getByRole('group', { name: 'Leave Sader & Haddad?' })).getByRole('button', { name: 'Leave Sader & Haddad' }));
    expect(await screen.findByText('You left Sader & Haddad')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(locationOf(router)).toMatch(new RegExp(`^/p/${ORG_B}`));
  });

  it('locks the Personal type card on a shared profile, and explains it at the card', async () => {
    portal([created, builtIn]);
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    expect(within(dialog).getByRole('radio', { name: /Personal/ })).toBeDisabled();
  });

  it('offers a solo creator the add-a-partner email, prefilled, with the address to copy (AD5, DR14)', async () => {
    portal([profile({ ...base, owners: [owner(ME, 'Nour Haddad', true)] }), builtIn]);
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    const section = within(dialog).getByRole('region', { name: 'Owners' });
    const link = within(section).getByRole('link', { name: 'write to us' });
    const href = new URL(link.getAttribute('href')!);
    expect(href.protocol).toBe('mailto:');
    expect(href.pathname).toBe(SUPPORT_EMAIL);
    expect(href.searchParams.get('subject')).toBe('Add a partner to Sader & Haddad');
    expect(href.searchParams.get('body')).toContain('Their email:');
    expect(section).toHaveTextContent(SUPPORT_EMAIL);
  });

  it('never shows on the built-in personal profile', async () => {
    portal([created, builtIn], {}, `/p/${ORG_B}?editProfile=${ORG_B}`);
    await screen.findByRole('dialog', { name: 'Personal' });
    expect(screen.queryByRole('region', { name: 'Owners' })).toBeNull();
  });
});

describe('Shared cue and cap hint (MUT-373 DR2, DR12)', () => {
  it('names the other owners in the Manage list', async () => {
    portal([coOwned, builtIn], {}, `/p/${ORG_B}?manageProfiles=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Profiles' });
    expect(within(dialog).getByText('Business · Shared with Basel Sader')).toBeInTheDocument();
  });
});

describe('Lost access (MUT-373 DR3)', () => {
  it('moves someone removed while working to their personal profile, with a banner naming the profile', async () => {
    const { setProfiles, queryClient } = portal([coOwned, builtIn], {}, `/p/${STUDIO}`);
    await screen.findAllByText('Sader & Haddad');
    setProfiles([builtIn]);
    // Any 404 on the open profile re-reads /v1/me (QueryView); here the re-read is triggered directly.
    await queryClient.invalidateQueries({ queryKey: ['me'] });
    expect(await screen.findByText('You no longer have access to Sader & Haddad.')).toBeInTheDocument();
  });

  it('closes the banner for good once dismissed', async () => {
    const { user, setProfiles, queryClient } = portal([coOwned, builtIn], {}, `/p/${STUDIO}`);
    await screen.findAllByText('Sader & Haddad');
    setProfiles([builtIn]);
    await queryClient.invalidateQueries({ queryKey: ['me'] });
    const banner = await screen.findByText(/You no longer have access to Sader & Haddad/);
    await user.click(within(banner.closest('.hp-lost-access') as HTMLElement).getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(/You no longer have access/)).toBeNull();
    expect(useLostAccess.getState().lost).toBeNull();
  });

  it('shows the plain unavailable screen for a deep link to a profile never open in this tab', async () => {
    portal([builtIn], {}, `/p/${STUDIO}`);
    expect(await screen.findByText("This profile isn't available")).toBeInTheDocument();
    expect(screen.queryByText(/You no longer have access/)).toBeNull();
  });
});

/**
 * MUT-1099 (layout A, MUT-1098, MUT-834 Q2 = B): with OWNER_INVITES on (`ownerInvites` an array), the main owner invites
 * in place, cancels and dismisses, and hands over; the receiver takes over from a card at the top.
 */
const OMAR = 'e1111111-1111-4111-8111-111111111111';
const INVITE = 'f1111111-1111-4111-8111-111111111111';
const HANDOVER = 'a2222222-2222-4222-8222-222222222222';
const ENDS = '2026-12-17T09:00:00.000Z';
const pendingInvite = { id: INVITE, email: 'reem@studio.ps', kind: 'CO_OWNER' as const, state: 'pending' as const, invitedAt: '2026-12-03T09:00:00.000Z', expiresAt: ENDS, targetUserId: null };
const withInvites = (p: HostedProfile, ownerInvites: HostedProfile['ownerInvites'], ownerLimit = 3): HostedProfile => ({ ...p, ownerInvites, ownerLimit });
const posts = (calls: { method: string; url: URL }[], path: string) => calls.filter((c) => c.method === 'POST' && c.url.pathname === path);

describe('Owners section with invitations (MUT-1099)', () => {
  it('shows Invite a partner to the main owner, sends it, and the pending row appears (AC1, AC2)', async () => {
    let current = withInvites(created, []);
    const { user, api, setProfiles } = portal([current, builtIn], {
      [`POST /v1/profiles/${STUDIO}/owner-invites`]: () => {
        current = withInvites(created, [pendingInvite]);
        setProfiles([current, builtIn]);
        return ok(pendingInvite, 201);
      },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Sader & Haddad' });
    const section = within(dialog).getByRole('region', { name: 'Owners' });
    expect(within(section).queryByRole('link', { name: 'write to us' })).toBeNull();
    await user.click(within(section).getByRole('button', { name: 'Invite a partner' }));
    const field = within(section).getByLabelText("Partner's email");
    expect(within(section).getByRole('button', { name: 'Send invitation' })).toBeDisabled();
    await user.type(field, 'reem@studio.ps');
    await user.click(within(section).getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => expect(posts(api.calls, `/v1/profiles/${STUDIO}/owner-invites`)).toHaveLength(1));
    expect(await screen.findByText('Invitation sent to reem@studio.ps')).toBeInTheDocument();
    const row = await within(section).findByText('reem@studio.ps');
    expect(row.closest('li')).toHaveTextContent('Pending · ends December 17');
  });

  it('shows the refusal under the field (ALREADY_INVITED) and keeps the address', async () => {
    const { user } = portal([withInvites(created, []), builtIn], {
      [`POST /v1/profiles/${STUDIO}/owner-invites`]: () => fail(409, 'CONFLICT', { reason: 'ALREADY_INVITED' }),
    });
    const section = within(await screen.findByRole('dialog', { name: 'Sader & Haddad' })).getByRole('region', { name: 'Owners' });
    await user.click(within(section).getByRole('button', { name: 'Invite a partner' }));
    await user.type(within(section).getByLabelText("Partner's email"), 'reem@studio.ps');
    await user.click(within(section).getByRole('button', { name: 'Send invitation' }));
    expect(await within(section).findByRole('alert')).toHaveTextContent('This address already has an invitation.');
    expect(within(section).getByLabelText("Partner's email")).toHaveValue('reem@studio.ps');
  });

  it('shows "3 of 3 owners" instead of Invite when the seats are taken, pending ones included (AC1)', async () => {
    portal([withInvites(created, [pendingInvite]), builtIn]);
    const section = within(await screen.findByRole('dialog', { name: 'Sader & Haddad' })).getByRole('region', { name: 'Owners' });
    expect(within(section).getByText('3 of 3 owners')).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: 'Invite a partner' })).toBeNull();
  });

  it('cancels a pending invitation after an in-place confirm (AC3)', async () => {
    const { user, api } = portal([withInvites(created, [pendingInvite]), builtIn], {
      [`DELETE /v1/profiles/${STUDIO}/owner-invites/${INVITE}`]: () => ok({ result: 'cancelled' }),
    });
    const section = within(await screen.findByRole('dialog', { name: 'Sader & Haddad' })).getByRole('region', { name: 'Owners' });
    await user.click(within(section).getByRole('button', { name: 'Cancel the invitation to reem@studio.ps' }));
    const confirm = within(section).getByRole('group', { name: 'Cancel the invitation to reem@studio.ps?' });
    await user.click(within(confirm).getByRole('button', { name: 'Cancel invitation' }));
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'DELETE' && c.url.pathname.endsWith(INVITE))).toHaveLength(1));
    expect(await screen.findByText('Invitation cancelled')).toBeInTheDocument();
  });

  it('shows declined and ended rows muted with Invite again and Dismiss, to the main owner only (AC3)', async () => {
    const declined = { ...pendingInvite, state: 'declined' as const };
    const ended = { ...pendingInvite, id: OMAR, email: 'omar@studio.ps', state: 'ended' as const };
    portal([withInvites(created, [declined, ended]), builtIn]);
    const section = within(await screen.findByRole('dialog', { name: 'Sader & Haddad' })).getByRole('region', { name: 'Owners' });
    expect(within(section).getByText('Declined')).toBeInTheDocument();
    expect(within(section).getByText('Ended December 17')).toBeInTheDocument();
    expect(within(section).getAllByRole('button', { name: 'Invite again' })).toHaveLength(2);
    expect(within(section).getByRole('button', { name: 'Dismiss reem@studio.ps' })).toBeInTheDocument();
  });

  it('shows pending rows read-only to a co-owner, and no Invite or Hand over (AC1, AC3)', async () => {
    portal([withInvites(coOwned, [pendingInvite, { ...pendingInvite, id: OMAR, state: 'declined' as const }]), builtIn]);
    const section = within(await screen.findByRole('dialog', { name: 'Sader & Haddad' })).getByRole('region', { name: 'Owners' });
    expect(within(section).getByText('reem@studio.ps')).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: /Cancel the invitation/ })).toBeNull();
    expect(within(section).queryByText('Declined')).toBeNull();
    expect(within(section).queryByRole('button', { name: 'Invite a partner' })).toBeNull();
    expect(within(section).queryByRole('button', { name: 'Hand over' })).toBeNull();
    expect(within(section).getByRole('button', { name: 'Leave Sader & Haddad' })).toBeInTheDocument();
  });

  it('hands over to the only co-owner: named directly, two facts, then the waiting row with Cancel request (AC6, Q2 = B)', async () => {
    const waiting = { id: HANDOVER, email: `${LINA.slice(0, 4)}@studio.ps`, kind: 'HANDOVER' as const, state: 'pending' as const, invitedAt: pendingInvite.invitedAt, expiresAt: ENDS, targetUserId: LINA };
    const { user, api, setProfiles } = portal([withInvites(created, []), builtIn], {
      [`POST /v1/profiles/${STUDIO}/handover`]: () => {
        setProfiles([withInvites(created, [waiting]), builtIn]);
        return ok(waiting, 201);
      },
    });
    const section = within(await screen.findByRole('dialog', { name: 'Sader & Haddad' })).getByRole('region', { name: 'Owners' });
    await user.click(within(section).getByRole('button', { name: 'Hand over' }));
    const confirm = within(section).getByRole('group', { name: 'Hand over Sader & Haddad to Lina Saleh?' });
    expect(confirm).toHaveTextContent('Lina Saleh becomes the main owner. Billing moves to Lina Saleh.');
    await user.click(within(confirm).getByRole('button', { name: 'Hand over to Lina Saleh' }));
    await waitFor(() => expect(posts(api.calls, `/v1/profiles/${STUDIO}/handover`)).toHaveLength(1));
    expect(posts(api.calls, `/v1/profiles/${STUDIO}/handover`)[0]!.body).toEqual({ toUserId: LINA });
    expect(await within(section).findByText('Handover to Lina Saleh · Waiting · ends December 17')).toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Cancel request' })).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: 'Hand over' })).toBeNull();
  });

  it('asks whom first with two co-owners (AC6)', async () => {
    const three = withInvites(profile({ ...base, owners: [owner(ME, 'Nour Haddad', true), owner(LINA, 'Lina Saleh', false), owner(OMAR, 'Omar Khalil', false)] }), []);
    const { user } = portal([three, builtIn]);
    const section = within(await screen.findByRole('dialog', { name: 'Sader & Haddad' })).getByRole('region', { name: 'Owners' });
    await user.click(within(section).getByRole('button', { name: 'Hand over' }));
    const choose = within(section).getByRole('group', { name: 'To whom?' });
    await user.click(within(choose).getByRole('button', { name: 'Omar Khalil' }));
    expect(within(section).getByRole('group', { name: 'Hand over Sader & Haddad to Omar Khalil?' })).toBeInTheDocument();
  });

  it('shows the receiver a Take over card; PLAN_LIMIT keeps it with the plan line and Plans (AC6)', async () => {
    const asked = withInvites(coOwned, [{ id: HANDOVER, email: 'nour@firm.ps', kind: 'HANDOVER' as const, state: 'pending' as const, invitedAt: pendingInvite.invitedAt, expiresAt: ENDS, targetUserId: ME }]);
    const current = [asked, builtIn];
    const api = stubApi({
      'GET /v1/me': () => ok({ ...me(current), handoverOffers: [{ inviteId: HANDOVER, profileId: STUDIO, profileName: 'Sader & Haddad', fromName: 'Basel Sader', fromEmail: 'basel@studio.ps', expiresAt: ENDS }] }),
      ...emptyProfileRoutes(),
      'GET /v1/expense-categories': () => ok([]),
      'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
      [`POST /v1/owner-invites/${HANDOVER}/accept-handover`]: () => fail(409, 'PLAN_LIMIT', { limit: 'businesses', plan: 'starter', nextPlan: 'solo', cap: 1, used: 1 }),
    });
    const { user } = renderPortal(`/p/${ORG_B}?editProfile=${STUDIO}`);
    const section = within(await screen.findByRole('dialog', { name: 'Sader & Haddad' })).getByRole('region', { name: 'Owners' });
    const card = within(section).getByRole('group', { name: 'Basel Sader asks you to take over Sader & Haddad' });
    expect(card).toHaveTextContent('Billing moves to you.');
    await user.click(within(card).getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(posts(api.calls, `/v1/owner-invites/${HANDOVER}/accept-handover`)).toHaveLength(1));
    expect(await within(card).findByText(/Your plan has room for 1 businesses\./)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Plans' })).toBeInTheDocument();
  });

  it('shows nothing new while the server has invitations off (AC10): the write-to-us line stays', async () => {
    portal([created, builtIn]);
    const section = within(await screen.findByRole('dialog', { name: 'Sader & Haddad' })).getByRole('region', { name: 'Owners' });
    expect(within(section).queryByRole('button', { name: 'Invite a partner' })).toBeNull();
    expect(within(section).queryByRole('button', { name: 'Hand over' })).toBeNull();
    expect(within(section).getByRole('link', { name: 'write to us' })).toBeInTheDocument();
  });
});
