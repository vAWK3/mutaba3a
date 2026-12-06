import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { useInvoiceInboxAvailability } from '../data/incomeInvoiceQueries';
import { issuesElsewhere, useIssuingSetup } from '../data/issuingQueries';
import { useIsLocalMode } from '../session/mode';
import { RowGroup, RowNavLink } from './YouRows';

/**
 * MUT-646: the way into the open profile's invoicing setup, in You › Profiles. Shown only where issuing is on for the
 * profile (the setup answers; a 404 means the owner's feature is off), never signed out, where nothing is issued.
 * MUT-1296: also where the invoice inbox serves the profile (the setup page then holds «We issue invoices in another
 * system»); while that is on, the sub-line says so.
 */
export function InvoicingEntryRow({ profile }: { profile: HostedProfile }) {
  const local = useIsLocalMode();
  return local || profile.type === 'PERSONAL' ? null : <Row profile={profile} />;
}

function Row({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const setup = useIssuingSetup(profile.id);
  const inbox = useInvoiceInboxAvailability(profile).availability;
  if (!setup.data && inbox !== 'on') return null;
  // Inbox only (no issuing), switch off: the row names the page and says nothing about issuing.
  const sub = issuesElsewhere(profile) ? 'hosted.invoicing.entryElsewhere' : !setup.data ? null : setup.data.canIssue ? 'hosted.invoicing.entryReady' : 'hosted.invoicing.entrySub';
  return (
    <RowGroup>
      <RowNavLink to={`/p/${profile.id}/you/invoicing`} label={t('hosted.invoicing.entryRow')} sub={sub ? t(sub) : undefined} />
    </RowGroup>
  );
}
