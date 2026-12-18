import type { HostedProfile, Me } from '../../api/client';
import { ownersSectionVisible } from '../../data/profileRules';
import { isSubmitter, maySeeTeamPage, maySeeMembers } from '../../data/roleAccess';
import { papersOn } from '../../data/paperRules';
import { businessDetailsOpen } from '../../data/taxIdentityRules';
import { isBusinessProfile } from '../../data/profileKind';
import { parseSetupStepSearch } from '../../components/setupHint';
import { parseBrandTabSearch } from '../brand/brandRules';
import { backOf, type ProfileSection } from '../../shell/youRoutes';
import { employeesOpen, parseEmployeesSearch } from '../employees/employeeRules';
import { parseSharingSearch, sharingOpen } from '../sharing/sharingRules';
import { mayAskOnMalafatFirm } from '../../data/malafatFirm';

/**
 * MUT-1657 (You area, ux §1.2 + R1): the rows of one profile's settings page, in order. Who and what it is, who can see
 * it, then what it does: Details · Business details · Business papers · Owners · Accountant · Invoicing · Employees · Categories · Firm ·
 * Members. Firm is a work page, so its row leaves the settings page (`kind: 'team'`). Pure: every role is a unit test.
 * MUT-1883: Branding follows Business details, on a business profile whose issuing answers, for its owners and a Malafat
 * firm's Partners and Bookkeepers (a Bookkeeper reads it).
 *
 * `invoicing` is the caller's answer (it needs the issuing setup and the invoice inbox, both queries); `issuing` says the
 * setup itself answered (Branding saves through the issuer routes); `writable` is the billing gate for this profile.
 */
export type ProfilePageRow = { kind: 'section'; id: ProfileSection } | { kind: 'team' };

export interface ProfileSectionGates {
  local: boolean;
  writable: boolean;
  invoicing: boolean;
  issuing?: boolean;
}

const featureOn = (me: Me, feature: string): boolean => me.user.features?.includes(feature) === true;

/** Personal (the built-in one or an owned Personal profile): Details and Categories only (AC 2). */
const isPersonal = (profile: HostedProfile) => profile.isPersonalDefault || profile.type === 'PERSONAL';

export function profilePageRows(me: Me, profile: HostedProfile, gates: ProfileSectionGates): ProfilePageRow[] {
  const rows: ProfilePageRow[] = [{ kind: 'section', id: 'details' }];
  const section = (id: ProfileSection, shown: boolean) => shown && rows.push({ kind: 'section', id });
  const personal = isPersonal(profile);
  const owner = profile.owned === true;
  // Basel 2026-12-10: bookkeepers and accountants keep Business details as they had it (the owner-only rule was only the entry row's)
  section('business', !gates.local && !personal && !isSubmitter(profile) && businessDetailsOpen(me, profile));
  // MUT-2224: the business papers beside Business details, for any role that reads it, on a server with BUSINESS_PAPERS on
  section('papers', !gates.local && !personal && !isSubmitter(profile) && isBusinessProfile(profile) && papersOn(me.user.features));
  section('brand', !gates.local && !personal && profile.business === true && (owner || mayAskOnMalafatFirm(profile)) && gates.issuing === true);
  section('owners', !gates.local && !personal && ownersSectionVisible(profile));
  section('accountant', !personal && sharingOpen(me, profile, gates.local));
  // MUT-727: on a Malafat firm the Invoicing section is read-only for a Bookkeeper too (the server's gate answers).
  section('invoicing', !gates.local && !personal && (owner || mayAskOnMalafatFirm(profile)) && gates.invoicing);
  section('employees', employeesOpen(me, profile, gates.local));
  section('categories', owner && gates.writable && !isSubmitter(profile));
  // MUT-2252 (pick A): a business profile's cards and bank accounts, each with its own page; its owners, like Categories.
  section('accounts', !gates.local && !personal && owner && !isSubmitter(profile));
  // MUT-2222: Import from file and Export, two sections (final-w3 = B), each only where its server flag is on.
  section('import', !gates.local && !personal && owner && gates.writable && !isSubmitter(profile) && featureOn(me, 'contact_import'));
  section('export', !gates.local && !personal && !isSubmitter(profile) && featureOn(me, 'list_export'));
  if (maySeeTeamPage(profile)) rows.push({ kind: 'team' });
  section('members', !gates.local && profile.managedInMalafat === true && maySeeMembers(profile));
  return rows;
}

export function sectionIdsOf(rows: readonly ProfilePageRow[]): ProfileSection[] {
  return rows.flatMap((row) => (row.kind === 'section' ? [row.id] : []));
}

/** The mark beside the profile's name, hidden when it only repeats the name (Personal named «شخصي», ux R10 #12). */
export function markRepeatsName(name: string, markLabel: string): boolean {
  return name.trim().toLocaleLowerCase() === markLabel.trim().toLocaleLowerCase();
}

/** The page's own search (TanStack carries every raw key, so the page parses again): `back`, the sections' drawer keys, `entry`. */
export function parseProfilePageSearch(raw: Record<string, unknown>): ProfilePageSearchShape {
  const back = backOf(raw.back);
  const entry = raw.entry === 'chip' || raw.entry === 'gear' ? raw.entry : undefined;
  // MUT-2252: the open account's page in the Payment accounts section.
  const account = typeof raw.account === 'string' && /^[0-9a-f-]{36}$/i.test(raw.account) ? raw.account.toLowerCase() : undefined;
  return { ...parseSharingSearch(raw), ...parseEmployeesSearch(raw), ...parseSetupStepSearch(raw), ...parseBrandTabSearch(raw), ...(back ? { back } : {}), ...(entry ? { entry } : {}), ...(account ? { account } : {}) };
}
export type ProfilePageSearchShape = ReturnType<typeof parseSharingSearch> & ReturnType<typeof parseEmployeesSearch> & ReturnType<typeof parseSetupStepSearch> & ReturnType<typeof parseBrandTabSearch> & { back?: string; entry?: 'chip' | 'gear'; account?: string };
