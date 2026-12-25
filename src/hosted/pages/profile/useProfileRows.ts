import { useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { HostedProfile } from '../../api/client';
import { useInvoiceInboxAvailability } from '../../data/incomeInvoiceQueries';
import { issuesElsewhere, useIssuingSetup } from '../../data/issuingQueries';
import { mayAskOnMalafatFirm, onMalafatFirm } from '../../data/malafatFirm';
import { isBusinessProfile } from '../../data/profileKind';
import { taxIdentityMissing } from '../../data/taxDetailsGap';
import { useMe, useWritableFor } from '../../session/me';
import type { ProfileSection } from '../../shell/youRoutes';
import { profilePageRows, type ProfilePageRow } from './profileSections';

/**
 * What one profile's settings hold for this person (`profilePageRows`), with each row's status line: read once for the
 * settings page (MUT-1657) and for Business (MUT-2540), so the two can never list different things.
 */
export function useProfileRows(profile: HostedProfile): { rows: ProfilePageRow[]; invoicing: ReturnType<typeof useInvoicingShown>; taxMissing: boolean; valueOf: (id: ProfileSection) => string | undefined } {
  const t = useT();
  const tp = useTp();
  const me = useMe();
  const writable = useWritableFor(profile);
  const invoicing = useInvoicingShown(profile);
  const taxMissing = useTaxDetailsMissing(profile);
  const valueOf = (id: ProfileSection): string | undefined => {
    if (id === 'details') return `${t(isBusinessProfile(profile) ? 'hosted.profiles.kind.business' : 'hosted.profiles.kind.personal')} · ${profile.defaultCurrency}`;
    // MUT-2618: who each is for, beside Team, which is who signs in
    if (id === 'employees') return t('hosted.profilePage.employeesSub');
    if (id === 'accountant') return t('hosted.profilePage.accountantSub');
    if (id === 'owners') return tp('hosted.profilePage.ownersCount', Math.max(profile.owners?.length ?? 1, 1));
    if (id === 'invoicing') return invoicing.value ? t(invoicing.value) : undefined;
    return undefined;
  };
  return { rows: profilePageRows(me, profile, { writable, invoicing: invoicing.shown, issuing: invoicing.issuing }), invoicing, taxMissing, valueOf };
}

/** MUT-1853: Business details carries the missing mark while the owner's issuing setup still lists the tax details. */
function useTaxDetailsMissing(profile: HostedProfile): boolean {
  const asks = profile.type === 'BUSINESS' && profile.owned === true;
  return taxIdentityMissing(useIssuingSetup(profile.id, asks).data);
}

/** Invoicing shows where issuing answers for the profile or the invoice inbox serves it (InvoicingEntryRow's rule). */
function useInvoicingShown(profile: HostedProfile): { shown: boolean; value: string | null; pending: boolean; issuing: boolean; issuingPending: boolean } {
  // MUT-727: a Malafat firm's Partners and Bookkeepers ask too (the server's 404 hides it while the switch is off).
  const asks = onMalafatFirm(profile) ? mayAskOnMalafatFirm(profile) : profile.type === 'BUSINESS' && profile.owned === true;
  const setup = useIssuingSetup(profile.id, asks);
  const inbox = useInvoiceInboxAvailability(profile).availability;
  if (!asks) return { shown: false, value: null, pending: false, issuing: false, issuingPending: false };
  const shown = Boolean(setup.data) || inbox === 'on';
  // Until both answers are in, a deep link to Invoicing waits instead of bouncing to Details.
  const pending = !shown && (setup.isPending || inbox === 'checking');
  // Inbox only, switch off: no sub-line about issuing. While «We issue invoices in another system» is on, the row says so.
  const value = issuesElsewhere(profile) ? 'hosted.invoicing.entryElsewhere' : !setup.data ? null : setup.data.managedBy ? 'hosted.malafat.managed' : setup.data.canIssue ? 'hosted.invoicing.entryReady' : 'hosted.invoicing.entrySub';
  // MUT-1883: Branding waits for the setup itself (it saves through the issuer routes).
  return { shown, value, pending, issuing: Boolean(setup.data), issuingPending: setup.isPending };
}
