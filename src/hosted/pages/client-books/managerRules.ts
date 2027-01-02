import type { ProfileMember } from '../../api/client';
import { isAccountantRole } from './clientBooksRules';
import { type NamedBusiness } from '../../data/businessName';

/**
 * MUT-1552 (epic MUT-1368, ADR-512 d4): the desk's account-manager rules. Present only while the server sends
 * `managerUserId` on the desk rows (ACCOUNTANT_OFFICE on and the person works in an office).
 */
export type ManagerScope = 'mine' | 'all';
export type OfficeRole = 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER';

export interface DeskOffice {
  profileId: string;
  role: OfficeRole;
}

/** The person's office from GET /v1/me, or null. */
export function officeOf(me: unknown): DeskOffice | null {
  const office = (me as { office?: DeskOffice | null } | undefined)?.office;
  return office ?? null;
}

/** MUT-2892: `user.features` name for somebody who accepted a business's accountant invitation that is still active. */
const CLIENT_BOOKS_FEATURE = 'client_books';

/**
 * Who sees Client books: the accountant role, a member of an accounting office, or an accountant a business invited
 * (ADR-363, Basel 2027-01-02). The plan offer and Add client stay with the role. The server decides all three.
 */
export function seesClientBooks(me: unknown): boolean {
  return isAccountantRole(me) || officeOf(me) !== null || ((me as { user?: { features?: string[] } } | undefined)?.user?.features?.includes(CLIENT_BOOKS_FEATURE) ?? false);
}

/**
 * MUT-2553: office staff who only submit expenses have nothing on the desk (the server scopes a SUBMITTER to no client).
 * The accountant role, or a client book of their own, still opens it. Acted on with the sidebar on only.
 */
export function onlySubmitsToOffice(me: unknown): boolean {
  const clients = (me as { clients?: unknown[] } | undefined)?.clients;
  return officeOf(me)?.role === 'SUBMITTER' && !isAccountantRole(me) && !clients?.length;
}

/**
 * MUT-2569: the office whose Expenses "/" opens: submitting there is the person's only work (no business of their own, no
 * place in anyone else's). Null when the office is no longer one of their profiles. Acted on with the sidebar on only.
 */
export function submitterOfficeOf<P extends { id: string; type?: string | null; isPersonalDefault?: boolean | null }>(me: { profiles: readonly P[] }): P | null {
  if (!onlySubmitsToOffice(me)) return null;
  const officeId = officeOf(me)!.profileId;
  const otherWork = me.profiles.some((p) => p.id !== officeId && !p.isPersonalDefault && p.type !== 'PERSONAL');
  return otherWork ? null : (me.profiles.find((p) => p.id === officeId) ?? null);
}

/** Whether the desk shows manager controls: a client row carries `managerUserId`. */
export function hasManagers(items: ReadonlyArray<{ client: { managerUserId?: string | null } | null }>): boolean {
  return items.some((row) => row.client !== null && row.client.managerUserId !== undefined);
}

/** Staff open on their own clients; partners open on all. */
export function defaultScope(role: OfficeRole | undefined): ManagerScope {
  return role === 'BOOKKEEPER' ? 'mine' : 'all';
}

export function matchesScope(row: { client: { managerUserId?: string | null } | null }, scope: ManagerScope, userId: string): boolean {
  return scope === 'all' || row.client?.managerUserId === userId;
}

/** Office members who can manage a client: owners and bookkeepers who have joined, by name. */
export function managerChoices(members: readonly ProfileMember[]): Array<{ userId: string; name: string }> {
  return members
    .filter((m) => m.kind !== 'invitation' && !m.pending && m.userId && (m.role === 'OWNER' || m.role === 'BOOKKEEPER'))
    .map((m) => ({ userId: m.userId!, name: m.name }));
}

export function managerName(choices: ReadonlyArray<{ userId: string; name: string }>, userId: string | null | undefined): string | null {
  return userId ? (choices.find((c) => c.userId === userId)?.name ?? null) : null;
}

/** MUT-1551: ACCOUNTANT_OFFICE is on for this server when GET /v1/me carries `office` (null: on, none yet). */
export function officeOn(me: unknown): boolean {
  return (me as { office?: unknown } | undefined)?.office !== undefined;
}

/** The office set-up shows for an approved accountant while the switch is on and they have no office. */
export function needsOfficeSetup(me: unknown, approved: boolean): boolean {
  return approved && officeOn(me) && officeOf(me) === null;
}

/** The Business profiles the person owns that are not an office yet: the ones they can name as their office. */
export function ownedBusinesses(profiles: ReadonlyArray<{ id: string; name: string; type: string | null; owned?: boolean | null; accountantOffice?: boolean | null; names?: NamedBusiness['names'] }>): Array<{ id: string } & NamedBusiness> {
  return profiles.filter((p) => p.type === 'BUSINESS' && p.owned === true && !p.accountantOffice).map((p) => ({ id: p.id, name: p.name, names: p.names }));
}

/** A new office's defaults (the app's home market); the profile's own settings change them. */
export const OFFICE_DEFAULTS = { defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } as const;

/** How many clients each member manages, from the desk's rows. */
export function managedCounts(items: ReadonlyArray<{ client: { managerUserId?: string | null } | null }>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of items) {
    const id = row.client?.managerUserId;
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
