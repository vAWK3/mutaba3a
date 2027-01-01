import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { HostedProfile, ProfileMember } from '../../../api/client';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const track = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()), trackPortal: track }));

/** MUT-1130 (MUT-298 DR1, DR7): Firm › Members, the owner's rows and actions, the bookkeeper's read-only list, the seat limit. */

const firm = (role: HostedProfile['role']) => profile({ id: ORG_A, name: 'Haddad & Partners', owned: true, writerOfRecord: null, firm: true, role });
const person = (over: Partial<ProfileMember>): ProfileMember => ({ name: 'Rana Haddad', role: 'OWNER', malafatRole: null, pending: false, you: true, kind: 'member', userId: 'u-rana', invitationId: null, expiresAt: null, ...over });
const SAMI = person({ name: 'Sami Khoury', role: 'SUBMITTER', you: false, userId: 'u-sami' });
const LINA = person({ name: 'Lina Nasser', role: 'BOOKKEEPER', you: false, userId: 'u-lina' });
const PENDING = person({ name: 'maya@ledger.co', role: 'SUBMITTER', you: false, pending: true, kind: 'invitation', userId: null, invitationId: 'i-maya', expiresAt: '2026-12-10T10:00:00.000Z' });
const OTHER_OWNER = person({ name: 'Omar Haddad', role: 'OWNER', you: false, userId: 'u-omar' });

/** MUT-1430, MUT-1657: Firm is a row of the open profile's settings page, reached through the chip's door. */
async function firmRow(user: ReturnType<typeof renderPortal>['user'], chip: RegExp, sheet: string, name: string | RegExp) {
  await user.click(await screen.findByRole('button', { name: chip }));
  await user.click((await within(await screen.findByRole('dialog', { name: sheet })).findAllByRole('button')).find((button) => button.classList.contains('hp-you-row--action'))!);
  return within(await screen.findByTestId('profile-page')).queryByRole('link', { name });
}

function portal(role: HostedProfile['role'], items: ProfileMember[], routes: Record<string, Handler> = {}) {
  let list = items;
  const stub = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(me([firm(role)])),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/members': () => ok({ managedInMalafat: false, items: list }),
    ...routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/firm`), stub, set: (next: ProfileMember[]) => (list = next) };
}

const row = (name: string) => screen.getAllByRole('listitem').find((item) => item.textContent?.includes(name)) as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('who gets the page', () => {
  it('an owner has Firm in the profile chip and the list', async () => {
    const { user } = portal('OWNER', [person({}), SAMI]);
    expect(await screen.findByRole('heading', { level: 1, name: 'Team' })).toBeInTheDocument();
    await screen.findByText('Sami Khoury');
    expect(row('Sami Khoury')).toBeInTheDocument();
    expect(await firmRow(user, /^Profile:/, 'Profiles', /^Team/)).toHaveAttribute('href', `/p/${ORG_A}/firm`);
  });

  it('a bookkeeper reads the same list with nothing to press', async () => {
    const { user } = portal('BOOKKEEPER', [person({ you: false }), LINA]);
    await screen.findByText('Lina Nasser');
    expect(screen.queryByRole('button', { name: 'Invite' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    expect(screen.queryByText(/managed in Malafat/)).not.toBeInTheDocument();
    expect(within(row('Lina Nasser')).getByText('Bookkeeper')).toBeInTheDocument();
    expect(await firmRow(user, /^Profile:/, 'Profiles', /^Team/)).toBeInTheDocument();
  });

  it('a submitter has no Firm and goes back to Expenses', async () => {
    const { router, user } = portal('SUBMITTER', []);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses`));
    expect(await firmRow(user, /^Profile:/, 'Profiles', /^Team/)).toBeNull();
  });

  it('a profile where roles do not apply has no Firm', async () => {
    const { router, user } = portal(null, []);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}`));
    expect(await firmRow(user, /^Profile:/, 'Profiles', /^Team/)).toBeNull();
  });
});

describe('a team Malafat manages (MUT-2618)', () => {
  const PARTNER = person({ name: 'Rana Haddad', role: 'OWNER', malafatRole: 'PARTNER' });
  const INTERN = person({ name: 'omar@haddad.law', role: null, malafatRole: 'INTERN', pending: true, you: false, userId: null });
  const managed = (role: HostedProfile['role'], path = `/p/${ORG_A}/firm`) => {
    const synced = profile({ id: ORG_A, name: 'Haddad & Partners', owned: false, writerOfRecord: null, firm: true, role, team: true, managedInMalafat: true });
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(me([synced])), 'GET /v1/billing': () => ok({ configured: false }), 'GET /v1/members': () => ok({ managedInMalafat: true, items: [PARTNER, INTERN] }) });
    return renderPortal(path);
  };

  it('says where it is managed, with each seat’s role there, and nothing to press', async () => {
    managed('OWNER');
    await screen.findByText('omar@haddad.law');
    expect(screen.getByText('This office\'s name and members are managed in Malafat.')).toBeInTheDocument();
    expect(within(row('Rana Haddad')).getByText('Partner')).toBeInTheDocument();
    expect(within(row('Rana Haddad')).getByText('Owner')).toBeInTheDocument();
    expect(within(row('omar@haddad.law')).getByText('Intern · hasn\'t signed in yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Invite' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    // No address for Malafat's team page exists yet, so no link is offered
    expect(screen.queryByRole('link', { name: /Malafat/ })).not.toBeInTheDocument();
  });

  it('is open to someone with no MTB3A role there, who could read the Members list', async () => {
    const { router } = managed(null);
    await screen.findByText('omar@haddad.law');
    expect(locationOf(router)).toBe(`/p/${ORG_A}/firm`);
  });

  it('the old Members address opens Team', async () => {
    const { router } = managed('BOOKKEEPER', `/p/${ORG_A}/profiles/${ORG_A}/members`);
    await screen.findByText('omar@haddad.law');
    expect(locationOf(router)).toBe(`/p/${ORG_A}/firm`);
  });
});

describe('invite (AC1, AC2)', () => {
  it('sends the role and answers "Invitation sent" with the pending row after', async () => {
    const { user, stub, set } = portal('OWNER', [person({}), SAMI], {
      'POST /v1/members/invitations': () => ok({ status: 'sent', expiresAt: '2026-12-10T10:00:00.000Z' }, 202),
    });
    await user.click(await screen.findByRole('button', { name: 'Invite' }));
    const drawer = await screen.findByRole('dialog', { name: 'Invite' });
    await user.type(within(drawer).getByLabelText('Email'), 'maya@ledger.co');
    expect(within(drawer).getByRole('radio', { name: 'Submitter' })).toBeChecked();
    set([person({}), SAMI, PENDING]);
    await user.click(within(drawer).getByRole('button', { name: 'Send invitation' }));
    expect(await within(drawer).findByText(/Invitation sent to .*maya@ledger\.co.* · Expires .*10/)).toBeInTheDocument();
    expect(stub.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/members/invitations')?.body).toEqual({ email: 'maya@ledger.co', role: 'SUBMITTER', locale: 'en', earlierAccess: 'ASK' });
    expect(track).toHaveBeenCalledWith('member_invited', { role: 'submitter' });
    await user.click(within(drawer).getByRole('button', { name: 'Done' }));
    const pending = await waitFor(() => row('maya@ledger.co'));
    expect(within(pending).getByText(/^Invited · expires .*10/)).toBeInTheDocument();
    expect(within(pending).getByRole('button', { name: 'Resend' })).toBeInTheDocument();
    expect(within(pending).getByRole('button', { name: 'Revoke' })).toBeInTheDocument();
  });

  it('refuses a malformed address before sending', async () => {
    const { user, stub } = portal('OWNER', [person({})]);
    await user.click(await screen.findByRole('button', { name: 'Invite' }));
    const drawer = await screen.findByRole('dialog', { name: 'Invite' });
    await user.type(within(drawer).getByLabelText('Email'), 'nope');
    await user.click(within(drawer).getByRole('button', { name: 'Send invitation' }));
    expect(await within(drawer).findByText(/Enter an email address/)).toBeInTheDocument();
    expect(stub.count('POST /v1/members/invitations')).toBe(0);
  });

  it('an address with a pending invitation turns Send into Resend', async () => {
    const { user, stub } = portal('OWNER', [person({}), PENDING], {
      'POST /v1/members/invitations/i-maya/resend': () => ok({ status: 'sent', expiresAt: '2026-12-11T10:00:00.000Z' }, 202),
    });
    await screen.findByText('maya@ledger.co');
    await user.click(screen.getByRole('button', { name: 'Invite' }));
    const drawer = await screen.findByRole('dialog', { name: 'Invite' });
    await user.type(within(drawer).getByLabelText('Email'), 'MAYA@ledger.co');
    await user.click(within(drawer).getByRole('button', { name: 'Resend' }));
    expect(await within(drawer).findByText(/Invitation sent to/)).toBeInTheDocument();
    expect(stub.count('POST /v1/members/invitations/i-maya/resend')).toBe(1);
    expect(stub.count('POST /v1/members/invitations')).toBe(0);
  });

  it('at 5 staff the server refuses with the plan-limit notice (409 PLAN_LIMIT members)', async () => {
    const { user } = portal('OWNER', [person({}), SAMI, LINA], {
      'POST /v1/members/invitations': () => fail(409, 'PLAN_LIMIT', { limit: 'members', used: 5, cap: 5 }),
    });
    await user.click(await screen.findByRole('button', { name: 'Invite' }));
    const drawer = await screen.findByRole('dialog', { name: 'Invite' });
    await user.type(within(drawer).getByLabelText('Email'), 'more@x.ps');
    await user.click(within(drawer).getByRole('button', { name: 'Send invitation' }));
    const notice = await within(drawer).findByTestId('plan-limit-notice');
    expect(notice).toHaveTextContent('This plan includes 5 members');
    expect(notice).toHaveTextContent('Limit reached: 5 of 5');
    expect(within(drawer).queryByLabelText('Email')).not.toBeInTheDocument();
    expect(notice).not.toHaveTextContent(/Upgrade/);
  });

  it('shows no number of people beside Invite (MUT-2634)', async () => {
    portal('OWNER', [person({}), SAMI, PENDING]);
    await screen.findByRole('button', { name: 'Invite' });
    expect(screen.queryByText(/\d+ of \d+/)).not.toBeInTheDocument();
  });

  it('too many invitations says when to try again', async () => {
    const { user } = portal('OWNER', [person({})], { 'POST /v1/members/invitations': () => fail(429, 'RATE_LIMITED', null, { 'Retry-After': '1500' }) });
    await user.click(await screen.findByRole('button', { name: 'Invite' }));
    const drawer = await screen.findByRole('dialog', { name: 'Invite' });
    await user.type(within(drawer).getByLabelText('Email'), 'a@b.ps');
    await user.click(within(drawer).getByRole('button', { name: 'Send invitation' }));
    expect(await within(drawer).findByText('Too many invitations. Try again in 25 minutes.')).toBeInTheDocument();
  });
});

describe('role change (AC3)', () => {
  it('saves at once, offers Undo, and Undo writes the old role back', async () => {
    let current = [person({}), SAMI];
    const { user, stub } = portal('OWNER', [], {
      'GET /v1/members': () => ok({ managedInMalafat: false, items: current }),
      'PATCH /v1/members/u-sami': (request) => {
        const role = (request.body as { role: ProfileMember['role'] }).role;
        current = current.map((item) => (item.userId === 'u-sami' ? { ...item, role } : item));
        return ok({ userId: 'u-sami', role });
      },
    });
    await screen.findByText('Sami Khoury');
    const select = within(row('Sami Khoury')).getByRole('combobox', { name: 'Role' });
    expect(select).toHaveValue('SUBMITTER');
    await user.selectOptions(select, 'BOOKKEEPER');
    expect(select).toHaveValue('BOOKKEEPER');
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(stub.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ role: 'BOOKKEEPER' });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(stub.calls.filter((c) => c.method === 'PATCH').map((c) => (c.body as { role: string }).role)).toEqual(['BOOKKEEPER', 'SUBMITTER']));
  });

  it('the last owner reads "Last owner" with the role and Remove off', async () => {
    portal('OWNER', [person({}), SAMI]);
    await screen.findByText('Sami Khoury');
    const own = row('Rana Haddad');
    expect(within(own).getByText('Last owner')).toBeInTheDocument();
    expect(within(own).getByRole('combobox', { name: 'Role' })).toBeDisabled();
    expect(within(own).queryByRole('button')).not.toBeInTheDocument();
  });

  it('with a second owner neither is the last', async () => {
    portal('OWNER', [person({}), OTHER_OWNER]);
    await screen.findByText('Omar Haddad');
    expect(screen.queryByText('Last owner')).not.toBeInTheDocument();
    expect(within(row('Omar Haddad')).getByRole('combobox', { name: 'Role' })).toBeEnabled();
  });

  it('a refusal puts the role back as the server has it', async () => {
    const { user } = portal('OWNER', [person({}), OTHER_OWNER], { 'PATCH /v1/members/u-omar': () => fail(409, 'CONFLICT', { reason: 'LAST_OWNER' }) });
    await screen.findByText('Omar Haddad');
    await user.selectOptions(within(row('Omar Haddad')).getByRole('combobox', { name: 'Role' }), 'SUBMITTER');
    expect(await within(row('Omar Haddad')).findByRole('alert')).toHaveTextContent('Last owner');
    await waitFor(() => expect(within(row('Omar Haddad')).getByRole('combobox', { name: 'Role' })).toHaveValue('OWNER'));
  });
});

describe('remove and revoke (AC4)', () => {
  it('asks in place, then the row is gone', async () => {
    const { user, stub, set } = portal('OWNER', [person({}), SAMI], { 'DELETE /v1/members/u-sami': () => new Response(null, { status: 204 }) });
    await screen.findByText('Sami Khoury');
    await user.click(within(row('Sami Khoury')).getByRole('button', { name: 'Remove' }));
    expect(screen.getByText('Remove Sami Khoury?')).toBeInTheDocument();
    expect(stub.count('DELETE /v1/members/u-sami')).toBe(0);
    set([person({})]);
    await user.click(within(row('Sami Khoury')).getAllByRole('button', { name: 'Remove' }).at(-1)!);
    await waitFor(() => expect(screen.queryByText('Sami Khoury')).not.toBeInTheDocument());
    expect(stub.count('DELETE /v1/members/u-sami')).toBe(1);
  });

  it('Cancel keeps the row', async () => {
    const { user } = portal('OWNER', [person({}), SAMI]);
    await screen.findByText('Sami Khoury');
    await user.click(within(row('Sami Khoury')).getByRole('button', { name: 'Remove' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Sami Khoury')).toBeInTheDocument();
    expect(screen.queryByText('Remove Sami Khoury?')).not.toBeInTheDocument();
  });

  it('Revoke on a pending invitation confirms in place and withdraws it', async () => {
    const { user, stub, set } = portal('OWNER', [person({}), PENDING], { 'POST /v1/members/invitations/i-maya/revoke': () => new Response(null, { status: 204 }) });
    await screen.findByText('maya@ledger.co');
    await user.click(within(row('maya@ledger.co')).getByRole('button', { name: 'Revoke' }));
    set([person({})]);
    await user.click(within(row('maya@ledger.co')).getAllByRole('button', { name: 'Revoke' }).at(-1)!);
    await waitFor(() => expect(screen.queryByText('maya@ledger.co')).not.toBeInTheDocument());
    expect(stub.count('POST /v1/members/invitations/i-maya/revoke')).toBe(1);
  });

  it('an expired invitation says so and still offers Resend and Revoke', async () => {
    portal('OWNER', [person({}), { ...PENDING, expired: true }]);
    const pending = await waitFor(() => row('maya@ledger.co'));
    expect(within(pending).getByText('Invited · expired')).toBeInTheDocument();
    expect(within(pending).getByRole('button', { name: 'Resend' })).toBeInTheDocument();
  });
});

describe('Arabic, first', () => {
  it('opens in Arabic with the recommended bookkeeper label (decision pending, MUT-298 Q2)', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    const { user } = portal('OWNER', [person({}), LINA]);
    await screen.findByText('Lina Nasser');
    expect(within(row('Lina Nasser')).getByRole('combobox')).toHaveDisplayValue('مسؤول الحسابات');
    expect(screen.getByRole('button', { name: 'دعوة' })).toBeInTheDocument();
    expect(await firmRow(user, /^الملف:/, 'الملفات', /^الفريق/)).toBeInTheDocument();
  });
});

describe("clients' payroll on an accountant's office (MUT-2574)", () => {
  const office = (role: HostedProfile['role'] = 'OWNER', over: Partial<HostedProfile> = {}) => ({ 'GET /v1/me': () => ok(me([{ ...firm(role), accountantOffice: true, ...over }])), 'GET /v1/clients': () => ok({ items: [] }) });
  const STAFF = { ...LINA, clientPayroll: false };
  const PATH = '/v1/accountant-office/members/u-lina/scope';
  const toggle = () => screen.findByRole('switch', { name: "Clients' payroll" });

  it('the owner turns it on for a staff member: only staff rows have it, off to begin with', async () => {
    const items = [person({}), STAFF, SAMI, PENDING];
    const { user, stub, set } = portal('OWNER', items, { ...office(), [`PUT ${PATH}`]: () => { set([person({}), { ...STAFF, clientPayroll: true }, SAMI, PENDING]); return ok({ userId: 'u-lina', allClients: false, payroll: true }); } });
    const control = await toggle();
    expect(row('Lina Nasser')).toContainElement(control);
    expect(control).toHaveAttribute('aria-checked', 'false');
    control.focus();
    await user.keyboard(' ');
    await waitFor(() => expect(track).toHaveBeenCalledWith('office_payroll_access_changed', { on: true }));
    expect(stub.calls.find((c) => c.method === 'PUT' && c.url.pathname === PATH)?.body).toEqual({ payroll: true });
    expect(await toggle()).toHaveAttribute('aria-checked', 'true');
  });

  it('a failed change goes back and says so', async () => {
    const { user } = portal('OWNER', [person({}), STAFF], { ...office(), [`PUT ${PATH}`]: () => fail(500, 'INTERNAL') });
    await user.click(await toggle());
    expect(await within(row('Lina Nasser')).findByRole('alert')).toBeInTheDocument();
    await waitFor(async () => expect(await toggle()).toHaveAttribute('aria-checked', 'false'));
    expect(track).not.toHaveBeenCalledWith('office_payroll_access_changed', expect.anything());
  });

  it('is there on a team Malafat manages, where nothing else can be changed', async () => {
    portal('OWNER', [], { ...office(), 'GET /v1/members': () => ok({ managedInMalafat: true, items: [person({}), STAFF] }) });
    expect(await toggle()).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });

  it('is not there for staff, who are not told', async () => {
    portal('BOOKKEEPER', [person({ you: false }), LINA], office('BOOKKEEPER'));
    await screen.findByText('Lina Nasser');
    expect(screen.queryByRole('switch', { name: "Clients' payroll" })).not.toBeInTheDocument();
  });
});

describe("an accountant office's owners (MUT-2617, MUT-1551)", () => {
  const OWNERS = [{ userId: 'u-rana', name: 'Rana Haddad', email: 'rana@office.ps', creator: true }];
  const office = {
    'GET /v1/me': () => ok(me([{ ...firm('OWNER'), accountantOffice: true, type: 'BUSINESS', isPersonalDefault: false, managedInMalafat: false, owners: OWNERS } as never])),
    'GET /v1/clients': () => ok({ items: [{ profileId: 'c1', name: 'Safa Garage', status: 'active', managerUserId: 'u-rana' }] }),
  };

  it('each owner says how many clients they manage, under a heading in order', async () => {
    portal('OWNER', [person({}), LINA], office);
    const list = await screen.findByRole('list', { name: 'Owners' });
    expect(await within(list).findByTestId('member-client-count')).toHaveTextContent('1 client');
    expect(screen.getByRole('heading', { level: 2, name: 'Owners' })).toBeInTheDocument();
  });
});

describe('somebody on the Barmajiyat team with no role here (MUT-1893)', () => {
  const NOUR = person({ name: 'Nour Aziz', role: null, you: false, userId: 'u-nour', onTeam: true });
  const WAITING = person({ name: 'Tala Said', role: null, you: false, pending: true, userId: null, onTeam: true });

  it('takes a role in their row, saved at once, and Undo takes it back', async () => {
    let list: ProfileMember[] = [person({}), NOUR];
    const sent: unknown[] = [];
    const { user } = portal('OWNER', [], {
      'GET /v1/members': () => ok({ managedInMalafat: false, items: list }),
      'POST /v1/members': ({ body }) => {
        sent.push(body);
        list = [person({}), { ...NOUR, role: 'BOOKKEEPER', onTeam: undefined }];
        return ok({ userId: 'u-nour', role: 'BOOKKEEPER' });
      },
      'DELETE /v1/members/u-nour': () => {
        sent.push('removed');
        list = [person({}), NOUR];
        return ok(null);
      },
    });
    await screen.findByText('Nour Aziz');
    const select = () => within(row('Nour Aziz')).getByRole('combobox', { name: 'Role' });
    expect(select()).toHaveDisplayValue('No access in MTB3A');
    expect(within(row('Nour Aziz')).queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    await user.selectOptions(select(), 'BOOKKEEPER');
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(select()).toHaveDisplayValue('No access in MTB3A'));
    expect(sent).toEqual([{ userId: 'u-nour', role: 'BOOKKEEPER' }, 'removed']);
  });

  it('who has not signed in yet can take none, and the plan message shows in the row', async () => {
    const { user } = portal('OWNER', [person({}), NOUR, WAITING], {
      'POST /v1/members': () => fail(409, 'PLAN_LIMIT', { limit: 'members', used: 0, cap: 0, nextPlan: null, canUpgrade: false }),
    });
    await screen.findByText('Tala Said');
    expect(within(row('Tala Said')).getByText("hasn't signed in yet")).toBeInTheDocument();
    expect(within(row('Tala Said')).queryByRole('combobox')).not.toBeInTheDocument();
    await user.selectOptions(within(row('Nour Aziz')).getByRole('combobox', { name: 'Role' }), 'SUBMITTER');
    expect(await within(row('Nour Aziz')).findByText(/members/)).toBeInTheDocument();
  });
});
