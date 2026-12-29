import type { HostedProfile } from '../api/client';
import { useStatementsAvailability } from '../data/bankStatementQueries';
import { useChequesOn } from '../data/chequeQueries';
import { incomeAffordancesFor } from '../data/incomeAffordances';
import { inboxMayShow } from '../data/incomeInvoiceQueries';
import { useCanIssue } from '../data/issuingAccess';
import { offers } from '../data/jurisdiction';
import { issuesElsewhere, useInvoicingWorthAsking, useIssuingSetup } from '../data/issuingQueries';
import { isSubmitter } from '../data/roleAccess';
import { canWriteStatements } from '../pages/statements/rules';
import { useMeOrNull, useWritableFor } from '../session/me';
import type { QuickEntryFacts } from './quickEntries';

/**
 * MUT-1935: what the open profile allows, for the ✦ corner's Add tiles (`quickEntriesFor`). The same gates the pages
 * use for their own Add buttons, so a tile never opens a drawer the page would refuse. Read only while the menu is open.
 */
export function useQuickEntryFacts(profile: HostedProfile): QuickEntryFacts {
  const me = useMeOrNull();
  const writable = useWritableFor(profile);
  const canIssue = useCanIssue(profile);
  const setup = useIssuingSetup(profile.id, useInvoicingWorthAsking(profile));
  const cheques = useChequesOn();
  const writesExpenses = writable && profile.access.expenses === 'read-write';
  const statements = useStatementsAvailability(profile.id).availability === 'on';
  return {
    submitter: isSubmitter(profile),
    business: profile.business,
    clearance: offers(profile, 'CLEARANCE'),
    recordsReceived: incomeAffordancesFor(profile, writable).kinds.includes('received'),
    writesExpenses,
    issues: canIssue && !!setup.data && !issuesElsewhere(profile),
    invoiceInbox: inboxMayShow(me, profile),
    cheques: cheques && offers(profile, 'BANK_LIST'),
    statements: statements && canWriteStatements(profile, writable),
  };
}
