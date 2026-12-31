import { chosenCurrencies } from './money.js';
import { randomUUID } from 'node:crypto';
import { ApiError } from './errors.js';
import type { VerdictProfileKind } from './summaries/verdict.js';
import type { AuditEventInput, CreateUserInput, LedgerStore, MembershipRole, Organization, OwnedProfileAudit, ProfileType, ProfileTypeChange, UpdateOwnedProfileAudit, UserLocale } from './repositories/ports.js';

/** MUT-120: the personal profile is named in the user's language; a server-generated name, so no i18n layer (precedent: expenses/presets.ts). */
export const PERSONAL_PROFILE_NAME: Record<UserLocale, string> = { en: 'Personal', ar: 'شخصي', he: 'אישי' };

/**
 * The organization fields of a user's personal profile. Shared by account
 * creation (`POST /admin/v1/users`) and the post-roll backfill, so a
 * backfilled profile is indistinguishable from one created with the account.
 */
export function personalProfileFor(locale: UserLocale, settings: { defaultCurrency: string; timezone: string }): CreateUserInput['personal'] {
  // slugify() strips Arabic, and the user id does not exist until the store creates it: a random, ASCII, never-shown slug.
  return { name: PERSONAL_PROFILE_NAME[locale], slug: `personal-${randomUUID()}`, ...settings };
}

/**
 * MUT-182: who owns a profile — `ownerUserId`, or, for a MUT-120 profile an
 * older revision wrote during a deploy's roll window or after a rollback,
 * before post-roll stamped it (qa-reconcile D1), its `personalOwnerUserId`.
 * Every "is this a person's own profile" door reads this, never one column.
 */
export function profileOwnerOf(organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId'>): string | null {
  return organization.ownerUserId ?? organization.personalOwnerUserId;
}

/**
 * MUT-2449 (ADR-750): whether the profile is You, the person themselves: the built-in Personal profile. With `userId`,
 * that person's own. A profile someone merely typed PERSONAL is not You.
 */
export function isYou(organization: Pick<Organization, 'personalOwnerUserId'>, userId?: string): boolean {
  return userId === undefined ? organization.personalOwnerUserId !== null : organization.personalOwnerUserId === userId;
}

/**
 * MUT-373 (ADR-163): a profile more than one person may own — an owned BUSINESS profile, never the built-in personal
 * profile, an owned PERSONAL one or an operator firm. Its creator stays `ownerUserId`; co-owners are OWNER members.
 */
export function canCoOwn(organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType'>): boolean {
  return organization.ownerUserId !== null && organization.personalOwnerUserId === null && organization.profileType === 'BUSINESS';
}

/**
 * MUT-373 (ADR-163, outside voice OV1): whether `userId` owns the profile — its creator (`profileOwnerOf`), or an
 * OWNER member of a profile that can be co-owned. Every membership defaults to OWNER (MUT-300), so the role counts
 * only where `canCoOwn` holds: a member of a firm or someone's personal profile never owns it.
 * MUT-594 (ADR-254 decision 7, overrides part of ADR-245): on a firm whose members come from Malafat (`memberSyncAt`)
 * an OWNER member owns it, because that role is set only by Malafat's sync, for a partner (D3).
 * Every owner gate reads this; none compares columns or roles itself.
 */
export function ownsProfile(organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'memberSyncAt'>, userId: string, role: MembershipRole | null): boolean {
  return profileOwnerOf(organization) === userId || (role === 'OWNER' && (canCoOwn(organization) || isMalafatFirm(organization)));
}

/**
 * MUT-1260: whether `userId` may issue documents (and cancel a payment request) on the profile: its owners and a
 * BOOKKEEPER member. FIRM_ROLE_MATRIX's `issuing` row says owners and bookkeepers issue
 * (Basel, 2026-11-29) and a submitter never does. Profile settings stay behind `ownsProfile`.
 */
export function canIssueOn(organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'memberSyncAt'>, userId: string, role: MembershipRole | null): boolean {
  return ownsProfile(organization, userId, role) || role === 'BOOKKEEPER';
}

/**
 * MUT-721 (ADR-367 d6), MUT-963 (ADR-512): whether an organization may be connected to Malafat: any Business profile
 * (a firm, an owned Business profile, an operator's firm), never a person's Personal profile. The one place that reads it.
 */
export function canConnectToMalafat(organization: Pick<Organization, 'profileType' | 'personalOwnerUserId'>): boolean {
  return organization.personalOwnerUserId === null && profileTypeOf(organization) !== 'PERSONAL';
}

/**
 * A business profile: not a person's Personal profile (a firm, an owned Business profile, an operator's firm). Bills
 * (MUT-1448) and the Books check's VAT rules (R4, R7) read it.
 */
export function isBusinessProfile(organization: Pick<Organization, 'personalOwnerUserId' | 'profileType'>): boolean {
  return organization.personalOwnerUserId === null && organization.profileType !== 'PERSONAL';
}

/**
 * MUT-1899 (ADR-662 d7): whether Malafat's ledger rules still bar the money on this profile: it is Malafat-synced and
 * the operator has not switched "MTB3A owns the money" on. The money guards (invoice inbox, expenses, statements, the
 * person's agent) read this; the people guards (members, owners, co-owners) stay on `isMalafatFirm`.
 */
export function malafatBlocksMoney(organization: Pick<Organization, 'memberSyncAt' | 'moneyOwnerMtb3aAt'>): boolean {
  return organization.memberSyncAt !== null && organization.moneyOwnerMtb3aAt === null;
}

/** MUT-594: a firm whose members Malafat syncs: they are read-only in MTB3A, and partners own it. */
export function isMalafatFirm(organization: Pick<Organization, 'memberSyncAt'>): boolean {
  return organization.memberSyncAt !== null;
}

/** What a person is told when `ownsProfile` says no: profile edits (MUT-182/183), and correcting money (MUT-453 D1). */
export function notOwner(): ApiError {
  return new ApiError('READ_ONLY_PROFILE', 'Only the person who owns a profile can change it; this one was set up for you by your account administrator', { reason: 'NOT_OWNER' });
}

/**
 * The profile at `profileId` if `userId` owns it (creator or co-owner, ownsProfile): 404 when they can't see it, else
 * 403 NOT_OWNER. The owner gate of the routes that name a profile in their path (MUT-559 accountants, MUT-560 links).
 */
export async function ownedProfileOf(store: Pick<LedgerStore, 'memberships' | 'organizations'>, userId: string, profileId: string): Promise<Organization> {
  const organization = await store.organizations.getById(profileId);
  const membership = organization ? await store.memberships.find(userId, profileId) : null;
  if (!organization || !membership) throw new ApiError('NOT_FOUND', 'Profile not found');
  if (!ownsProfile(organization, userId, membership.role)) throw notOwner();
  return organization;
}

/**
 * The profiles a person created (profileOwnerOf), out of the ones they are a member of: billing coverage (MUT-358)
 * follows the creator only, so a profile they co-own is left out (TD-193), as is a firm they only belong to. The
 * profiles are read in one tick: Prisma batches same-tick `findUnique` calls into a single query, so this is one
 * round trip, not a fan-out on the pool.
 */
export async function ownedProfilesOf(store: Pick<LedgerStore, 'memberships' | 'organizations'>, userId: string): Promise<Organization[]> {
  return (await memberProfilesOf(store, userId)).filter(({ organization }) => profileOwnerOf(organization) === userId).map(({ organization }) => organization);
}

/** MUT-373: every profile a person owns, the ones they co-own included (ownsProfile) — where their own act is audited (MUT-324 terms). */
export async function ownedOrCoOwnedProfilesOf(store: Pick<LedgerStore, 'memberships' | 'organizations'>, userId: string): Promise<Organization[]> {
  return (await memberProfilesOf(store, userId)).filter(({ organization, role }) => ownsProfile(organization, userId, role)).map(({ organization }) => organization);
}

/**
 * MUT-447 (eng review D2): the profiles a person's Reports verdict counts — the ones they own or co-own
 * (`ownsProfile`), plus operator firms where their membership is OWNER (a lawyer's own practice), never a firm they
 * staff (BOOKKEEPER/SUBMITTER). Wider than MUT-435 P1 on purpose: that rule is what an agent may see. `shared` = more
 * than one OWNER member (R6).
 */
export async function verdictProfilesOf(
  store: Pick<LedgerStore, 'memberships' | 'organizations'>,
  userId: string,
): Promise<{ organization: Organization; kind: VerdictProfileKind; shared: boolean }[]> {
  const held = (await memberProfilesOf(store, userId)).filter(({ organization, role }) => ownsProfile(organization, userId, role) || (profileOwnerOf(organization) === null && role === 'OWNER'));
  // One read for every held profile's OWNER members (review: not one per profile).
  const owners = new Map<string, number>();
  for (const entry of await store.memberships.listOwnersOf(held.map(({ organization }) => organization.id))) owners.set(entry.organizationId, (owners.get(entry.organizationId) ?? 0) + 1);
  return held.map(({ organization }) => {
    if (profileTypeOf(organization) === 'PERSONAL') return { organization, kind: 'PERSONAL', shared: false };
    // MUT-960 (ADR-512): one profile kind; an operator firm is a business too (FIRM is no longer sent).
    return { organization, kind: 'BUSINESS', shared: (owners.get(organization.id) ?? 0) > 1 };
  });
}

export async function memberProfilesOf(store: Pick<LedgerStore, 'memberships' | 'organizations'>, userId: string): Promise<{ organization: Organization; role: MembershipRole }[]> {
  const memberships = await store.memberships.listByUser(userId);
  const organizations = await Promise.all(memberships.map((membership) => store.organizations.getById(membership.organizationId)));
  return organizations.flatMap((organization, i) => (organization ? [{ organization, role: memberships[i]!.role }] : []));
}

/**
 * A profile's type. One with none stored is the PERSONAL an unstamped MUT-120 profile always is, or else a business
 * (MUT-2592: business and firm are one, so an operator or Malafat profile is a business too).
 */
export function profileTypeOf(organization: Pick<Organization, 'profileType' | 'personalOwnerUserId'>): ProfileType {
  return organization.profileType ?? (organization.personalOwnerUserId ? 'PERSONAL' : 'BUSINESS');
}

/** What a type change removed, read inside its transaction before the delete (qa-reconcile D4): enough for support to put it back by hand. */
export interface TypeChangeDetail {
  removedCategories: { id: string; name: string; color: string | null; archived: boolean }[];
  uncategorized: { expenseId: string; categoryId: string }[];
}

/** The rows `organizations.createOwned` writes in its own transaction (qa-reconcile D3). */
export function ownedProfileCreatedAudit(organization: Organization, audit: OwnedProfileAudit): AuditEventInput[] {
  const base = { organizationId: organization.id, actorType: 'USER' as const, actorId: audit.actorId, requestId: audit.requestId };
  return [
    {
      ...base,
      action: 'organization.created',
      entityType: 'organization',
      entityId: organization.id,
      // MUT-1296: a profile created issuing elsewhere says so on its creation row.
      metadata: { owned: true, profileType: organization.profileType, ...(organization.issuesInvoicesElsewhere === true ? { issuesInvoicesElsewhere: true } : {}) },
    },
    { ...base, action: 'membership.granted', entityType: 'user', entityId: audit.actorId },
  ];
}

/** MUT-1280, MUT-1282 (ADR-564): the field of an owned-profile write that open books refuse, or null. The caller checks the profile keeps books. */
export function ledgerLock(currentCurrency: string, patch: { defaultCurrency?: string | undefined; profileType?: string | undefined }, retype: boolean): 'defaultCurrency' | 'profileType' | null {
  if (patch.defaultCurrency !== undefined && patch.defaultCurrency !== currentCurrency) return 'defaultCurrency';
  return retype && patch.profileType === 'PERSONAL' ? 'profileType' : null;
}

/**
 * MUT-2773: what an owned-profile write does to the chosen currencies (undefined = leave them). A new default joins an
 * existing choice; a change to PERSONAL forgets it.
 */
export function currenciesWrite(
  current: { defaultCurrency: string; currencies?: string[] },
  patch: { defaultCurrency?: string | undefined; currencies?: string[] | undefined; profileType?: string | undefined },
): string[] | undefined {
  if (patch.profileType === 'PERSONAL') return [];
  if (patch.currencies === undefined && patch.defaultCurrency === undefined) return undefined;
  return chosenCurrencies(patch.currencies ?? current.currencies ?? [], patch.defaultCurrency ?? current.defaultCurrency);
}

/**
 * MUT-1296 (ADR-457): what an owned-profile write does to "We issue invoices in another system". `refuse` when it asks
 * for true on a profile that is not, or would not stay, BUSINESS (the CHECK would refuse it); otherwise the value to
 * write (undefined = leave it) and the audit change (null = unchanged). A change to PERSONAL writes false.
 */
export function issuesElsewhereWrite(
  current: Pick<Organization, 'issuesInvoicesElsewhere'>,
  nextType: ProfileType | null,
  asked: boolean | undefined,
): 'refuse' | { value: boolean | undefined; change: { from: boolean; to: boolean; reason: 'owner' | 'type_changed' } | null } {
  const from = current.issuesInvoicesElsewhere === true;
  if (asked === true && nextType !== 'BUSINESS') return 'refuse';
  const cleared = nextType !== 'BUSINESS' && from;
  const value = cleared ? false : asked;
  if (value === undefined) return { value, change: null };
  return { value, change: value === from ? null : { from, to: value, reason: cleared && asked === undefined ? 'type_changed' : 'owner' } };
}

/**
 * MUT-1606 (ADR-488 d6): what an owned-profile write does to "customers pay by transfer". `refuse` when it asks for an
 * answer on a profile that is not, or would not stay, BUSINESS (the CHECK would refuse it); otherwise the value to write
 * (undefined = leave it, null = not asked). A change to PERSONAL clears it.
 */
export function payByTransferWrite(current: Pick<Organization, 'customersPayByTransfer'>, nextType: ProfileType | null, asked: boolean | null | undefined): 'refuse' | boolean | null | undefined {
  if (typeof asked === 'boolean' && nextType !== 'BUSINESS') return 'refuse';
  if (nextType !== 'BUSINESS') return (current.customersPayByTransfer ?? null) !== null || asked === null ? null : undefined;
  return asked;
}

/** The rows `organizations.updateOwned` writes in its own transaction (qa-reconcile D3/D4). */
export function ownedProfileUpdatedAudit(
  organizationId: string,
  types: { from: ProfileType | null; to: ProfileType | null },
  audit: UpdateOwnedProfileAudit,
  typeChange: { impact: ProfileTypeChange; detail: TypeChangeDetail; seeded: number } | null,
  /** MUT-1296: the switch's old and new value, when the write changed it; `type_changed` when a change to PERSONAL cleared it. */
  elsewhere: { from: boolean; to: boolean; reason: 'owner' | 'type_changed' } | null = null,
): AuditEventInput[] {
  const user = { organizationId, actorType: 'USER' as const, actorId: audit.actorId, requestId: audit.requestId };
  const rows: AuditEventInput[] = [{ ...user, action: 'organization.updated', entityType: 'organization', entityId: organizationId, metadata: { fields: audit.fields } }];
  if (elsewhere) rows.push({ ...user, action: 'organization.issues_elsewhere_changed', entityType: 'organization', entityId: organizationId, metadata: elsewhere });
  if (!typeChange || !audit.preset) return rows;
  rows.push(
    {
      ...user,
      action: 'organization.type_changed',
      entityType: 'organization',
      entityId: organizationId,
      metadata: { from: types.from, to: types.to, ...typeChange.impact, preset: audit.preset.name, removedCategories: typeChange.detail.removedCategories, uncategorized: typeChange.detail.uncategorized },
    },
    {
      organizationId,
      actorType: 'SYSTEM',
      actorId: null,
      action: 'expense_category.seeded',
      entityType: 'expense_category',
      entityId: null,
      metadata: { preset: audit.preset.name, count: typeChange.seeded, locale: audit.preset.locale },
      requestId: audit.requestId,
    },
  );
  return rows;
}

