import type { AccountantGrantList, HostedProfile } from '../../api/client';

/**
 * MUT-2002 (MUT-1425 R2): the accept drawer's rules, pure. Which profiles the person may share (their own, businesses
 * first, Personal last), which of them cannot be ticked (already shared with this accountant, or holding the most
 * accountants), and what starts ticked.
 */
export type PickState = 'open' | 'shared' | 'full';

const isPersonal = (profile: HostedProfile): boolean => profile.type === 'PERSONAL' || profile.isPersonalDefault === true;

/** The profiles the person owns, businesses in the order they came, Personal last. */
export function pickableProfiles(profiles: readonly HostedProfile[]): HostedProfile[] {
  const owned = profiles.filter((profile) => profile.owned === true);
  return [...owned.filter((profile) => !isPersonal(profile)), ...owned.filter(isPersonal)];
}

/**
 * Shared: an active grant to this address. Full: the profile already holds its most pending and active accountants and
 * none of them is this one (an invite already sent to this address is used instead of a new grant, so it still opens).
 * A list not read yet is open: the server answers `skipped` for what it refuses.
 */
export function pickState(list: AccountantGrantList | undefined, accountantEmail: string): PickState {
  if (!list) return 'open';
  const email = accountantEmail.trim().toLowerCase();
  const same = list.items.filter((item) => item.email.toLowerCase() === email);
  if (same.some((item) => item.status === 'active')) return 'shared';
  if (same.some((item) => item.status === 'pending')) return 'open';
  const holding = list.items.filter((item) => item.status === 'active' || item.status === 'pending').length;
  return holding >= list.limit ? 'full' : 'open';
}

/** One profile to choose from starts ticked; two or more start empty (the person decides what an accountant sees). */
export function preticked(owned: readonly HostedProfile[], states: ReadonlyMap<string, PickState>): ReadonlySet<string> {
  const open = owned.filter((profile) => (states.get(profile.id) ?? 'open') === 'open');
  return new Set(open.length === 1 ? [open[0]!.id] : []);
}
