import type { ProfileMember } from '../../api/client';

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
