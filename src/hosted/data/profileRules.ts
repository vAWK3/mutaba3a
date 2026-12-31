import type { HostedProfile, Me, UpdateProfileRequest } from '../api/client';
import type { EditProfileValues } from '../components/profileFormSchema';
import { parseTermDays, termDaysOf } from './billRules';
import { personStandingOf } from './trialPrompt';

/**
 * What the portal may offer for a profile (MUT-183). Pure, so every rule is
 * unit-tested without the UI. Ownership is the writability gate (MUT-182: an
 * owned profile is the user's own, whatever its type); the built-in Personal
 * profile is always PERSONAL (MUT-182 D2, server 409 DEFAULT_PERSONAL_PROFILE).
 */

/** Below the server's cap. The cap comes from `/v1/me`, never a constant here. */
export function canCreateProfile(me: Me): boolean {
  // MUT-361: a person the lapse gate holds everywhere (no writable profile) can't add one either (server: D4).
  // MUT-2630: at the cap, one more business can still be made where it is paid for on its own bill page.
  return (atProfileCap(me) === false || paysPerBusiness(me)) && personStandingOf(me) === 'open';
}

/** MUT-2630: the next business is bought on its own bill page. */
export function paysPerBusiness(me: Pick<Me, 'limits'>): boolean {
  return me.limits.businesses?.payPerBusiness === true;
}

/** MUT-182: the owned-profile cap is reached (the reason New profile shows the count). */
export function atProfileCap(me: Me): boolean {
  return me.limits.ownedProfiles >= me.limits.maxOwnedProfiles;
}

/** BAR-76: the plan's business count as `/v1/me` gives it ("2 of 3 businesses"); null where no plan caps the person. */
export interface BusinessLimit {
  owned: number;
  cap: number;
  plan: string;
  /** At or past the cap: New profile is inert (someone past it keeps theirs and adds none). */
  atCap: boolean;
}

export function businessLimitOf(me: Pick<Me, 'limits'>): BusinessLimit | null {
  const businesses = me.limits.businesses;
  if (!businesses) return null;
  return { ...businesses, atCap: businesses.owned >= businesses.cap };
}

/** OPERATOR: set up for the user by an operator (MUT-300 D5: "firm" now means firm features are on, owned or not). */
export type ProfileEditability = { editable: false; reason: 'MALAFAT' | 'OPERATOR' } | { editable: true; typeLocked: boolean };

/**
 * MUT-596: whether the person's ownership extends to the profile's own records and settings. A partner owns a firm
 * whose members Malafat syncs (MUT-594: accountants, share links, billing), but its name, members, clients and income
 * are Malafat's to change, so the portal offers none of those there, as before MUT-594. A person's own profile they
 * connected to Malafat stays theirs (its MUT-61 captures included).
 */
export function ownsItsRecords(profile: Pick<HostedProfile, 'owned' | 'managedInMalafat'>): boolean {
  return profile.owned && !profile.managedInMalafat;
}

/**
 * MUT-712 (ADR-367): a firm Malafat feeds. Its money is the person's role's to write, not ownership's: the server
 * publishes what the role may do (`income`, `access`), and the portal reads that instead of `owned`, so a Bookkeeper
 * (who owns nothing) and a Partner (who owns the firm but not its records) both act by role.
 */
export function isMalafatMoney(profile: Pick<HostedProfile, 'writerOfRecord'>): boolean {
  return profile.writerOfRecord === 'MALAFAT';
}

/** Whether the portal may offer money writes here at all: a Malafat firm by role (the published rules decide which), anything else by ownership. */
export function writesItsMoney(profile: Pick<HostedProfile, 'owned' | 'managedInMalafat' | 'writerOfRecord' | 'moneyInMtb3a' | 'role'>): boolean {
  return isMalafatMoney(profile) || ownsItsRecords(profile) || worksItsMoneyInMtb3a(profile);
}

/**
 * MUT-1899 (ADR-662): a Malafat-synced profile whose money MTB3A owns: its partners and bookkeepers (ADR-815 d3) write
 * its income, clients and receipts here; its members and matters stay Malafat's.
 */
export function worksItsMoneyInMtb3a(profile: Pick<HostedProfile, 'owned' | 'moneyInMtb3a' | 'role'>): boolean {
  return profile.moneyInMtb3a === true && (profile.owned || profile.role === 'BOOKKEEPER');
}

/** ADR-815: a firm connected to Malafat, whoever owns its money: the role decides corrections, whichever app made the record. */
export function isMalafatFirm(profile: Pick<HostedProfile, 'writerOfRecord' | 'moneyInMtb3a'>): boolean {
  return isMalafatMoney(profile) || profile.moneyInMtb3a === true;
}

/** ADR-815 d2: whether the role may record or correct this side of a Malafat firm's money. Crediting and writing off an Owed is a partner's. */
export function roleCorrects(profile: Pick<HostedProfile, 'writerOfRecord' | 'moneyInMtb3a' | 'owned' | 'income'>, kind: 'owed' | 'received'): boolean {
  if (profile.moneyInMtb3a === true) return kind === 'received' || profile.owned;
  return !isMalafatMoney(profile) || profile.income[kind];
}

/**
 * A firm whose members Malafat syncs, as one of the partners who own it: Manage profiles still opens it, read-only,
 * so its Sharing row (accountants, links) is reachable there too. Its name, type and members stay Malafat's.
 */
export function opensReadOnly(profile: Pick<HostedProfile, 'owned' | 'managedInMalafat'>): boolean {
  return profile.owned && profile.managedInMalafat === true;
}

/** Manage profiles opens a profile's pane: to edit it, or read-only for a Malafat-synced firm the person owns. */
export function opensInManage(profile: HostedProfile): boolean {
  return profileEditability(profile).editable || opensReadOnly(profile);
}

export function profileEditability(profile: HostedProfile): ProfileEditability {
  if (!ownsItsRecords(profile)) return { editable: false, reason: profile.managedInMalafat || profile.writerOfRecord === 'MALAFAT' ? 'MALAFAT' : 'OPERATOR' };
  return { editable: true, typeLocked: profile.isPersonalDefault };
}

/**
 * The line under a profile's name, in the switcher and the Manage list alike
 * (plan §2.2, design review Issue 4). An owned profile takes income since
 * MUT-182, so only an operator firm still reads "Expenses only".
 */
export function profileKindKey(profile: HostedProfile): string {
  if (profile.writerOfRecord === 'MALAFAT') return 'hosted.shell.switcher.sourceMalafat';
  if (!profile.owned) return 'hosted.shell.switcher.sourceExpensesOnly';
  if (profile.isPersonalDefault) return 'hosted.profiles.kind.builtIn';
  return profile.type === 'BUSINESS' ? 'hosted.profiles.kind.business' : 'hosted.profiles.kind.personal';
}

export type ProfileMark = 'yours' | 'coOwned' | 'personal' | 'member';

/**
 * MUT-1389: the one word beside a profile in the chip's sheet. Not owned = a firm where the person holds a role (Member);
 * owned and shared with another owner = Co-owned; the built-in or a Personal profile = Personal; any other owned one = Yours.
 */
export function profileMarkOf(profile: HostedProfile): ProfileMark {
  if (!profile.owned) return 'member';
  if ((profile.owners?.length ?? 0) > 1) return 'coOwned';
  if (profile.isPersonalDefault || profile.type === 'PERSONAL') return 'personal';
  return 'yours';
}

/** MUT-899: the edit form's values; the schema's inferred type is the one definition. */
export type ProfileEditValues = EditProfileValues;

/** The PATCH body: only what changed. Never a type for the built-in Personal profile. */
export function changedFields(profile: HostedProfile, values: ProfileEditValues): UpdateProfileRequest {
  const patch: UpdateProfileRequest = {};
  const name = values.name.trim();
  if (name !== profile.name) patch.name = name;
  if (values.defaultCurrency !== profile.defaultCurrency) patch.defaultCurrency = values.defaultCurrency;
  // MUT-2773: sent only when the toggles moved; an untouched never-asked business stays never asked.
  if (values.alsoUse !== undefined) {
    const before = (profile.currencies ?? []).filter((c) => c !== profile.defaultCurrency);
    const after = values.alsoUse.filter((c) => c !== values.defaultCurrency);
    if (before.length !== after.length || after.some((c) => !before.includes(c))) patch.currencies = [values.defaultCurrency, ...after];
  }
  if (!profile.isPersonalDefault && values.type !== profile.type) patch.type = values.type;
  const days = values.billTermDays === undefined ? null : parseTermDays(values.billTermDays);
  if (days !== null && days !== termDaysOf(profile)) patch.billTermDays = days;
  if (values.owedVatIncluded !== undefined && profile.income.owedVatDefault != null && values.owedVatIncluded !== profile.income.owedVatDefault) patch.owedPricesIncludeVat = values.owedVatIncluded;
  return patch;
}

/**
 * MUT-373 (ADR-163): co-owners. `owners` comes from the server (creator first); every rule below reads it, never
 * the column it came from. A profile you don't own has none, and an older server sends none at all.
 */
type ProfileOwner = NonNullable<HostedProfile['owners']>[number];

/** The other owners' names — never yours — or their email when they have none (DR12); null when nobody shares it. */
export function sharedWith(profile: HostedProfile, viewerId: string): string[] | null {
  const others = (profile.owners ?? []).filter((owner) => owner.userId !== viewerId);
  return others.length > 0 ? others.map(ownerLabel) : null;
}

/** How a person reads in the Owners list and the shared cue: their name, else their email (DR10). */
export function ownerLabel(owner: ProfileOwner): string {
  return owner.name ?? owner.email;
}

/** More than one owner: such a profile stays Business (server 409 CO_OWNED). */
export function isShared(profile: HostedProfile): boolean {
  return (profile.owners?.length ?? 0) > 1;
}

/**
 * Whether the viewer created the profile. An older server sends no `owners`: an owned profile was then always the
 * viewer's own creation, as before MUT-373.
 */
export function createdBy(profile: HostedProfile, viewerId: string): boolean {
  if (!profile.owned) return false;
  return profile.owners ? profile.owners.some((owner) => owner.creator && owner.userId === viewerId) : true;
}

/** The creator removes co-owners; a co-owner leaves; the creator never leaves (eng review D3). */
export function ownerActions(profile: HostedProfile, viewerId: string): { canRemove: boolean; canLeave: boolean } {
  if (!ownsItsRecords(profile)) return { canRemove: false, canLeave: false };
  const creator = createdBy(profile, viewerId);
  return { canRemove: creator, canLeave: !creator };
}

/** The Owners section belongs to owned Business profiles (AD5): never the built-in one, an owned Personal one or a firm. */
export function ownersSectionVisible(profile: Partial<Pick<HostedProfile, 'owned' | 'managedInMalafat' | 'type' | 'isPersonalDefault'>>): boolean {
  return ownsItsRecords({ owned: profile.owned === true, managedInMalafat: profile.managedInMalafat === true }) && profile.type === 'BUSINESS' && !profile.isPersonalDefault;
}

/**
 * MUT-589 (ADR-255, Basel 2026-11-12): whether the portal offers to move this profile's expenses elsewhere. Only an
 * owner (creator or co-owner, `owned`) of a profile Malafat doesn't feed; anyone else sees no Move at all (the server's
 * 403 NOT_OWNER / MALAFAT_PROFILE stay as the backstop). Writability and "somewhere to move to" are
 * the caller's other conditions.
 */
export function mayMoveExpensesFrom(profile: Pick<HostedProfile, 'owned' | 'writerOfRecord' | 'managedInMalafat'>): boolean {
  return ownsItsRecords(profile) && profile.writerOfRecord !== 'MALAFAT';
}
