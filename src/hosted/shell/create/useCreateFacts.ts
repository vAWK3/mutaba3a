import type { HostedProfile } from '../../api/client';
import { billsWritable } from '../../data/billRules';
import { canAddClient, incomeAffordancesFor } from '../../data/incomeAffordances';
import { issuableTypesOf } from '../../data/issueFirst';
import { useIssuer } from '../../data/issuingQueries';
import { useIssuingRules } from '../../data/issuingRules';
import { quoteIssuable, quotesOn } from '../../data/quotes';
import { useReceiptsAvailability } from '../../data/receiptQueries';
import { maySeeProjects } from '../../data/roleAccess';
import { useYouRecords } from '../../data/youRecords';
import { employeesOpen } from '../../pages/employees/employeeRules';
import { PROJECTS_FEATURE, SAVINGS_GOALS_FEATURE } from '../../session/features';
import { MONEY_IN_FEATURE } from '../../data/moneyIn';
import { useMe, useWritableFor } from '../../session/me';
import { navKindOf } from '../places';
import { useQuickEntryFacts } from '../useQuickEntryFacts';
import type { CreateFacts } from './createEntries';

/** What the open profile lets this person make: the pages' own gates, so no entry opens a form its page would refuse. Read while the menu is open. */
export function useCreateFacts(profile: HostedProfile): CreateFacts {
  const me = useMe();
  const writable = useWritableFor(profile);
  const quick = useQuickEntryFacts(profile);
  const rules = useIssuingRules(profile.id, quick.issues).data;
  const dealer = useIssuer(profile.id, quick.issues).data?.dealerType;
  const receipts = useReceiptsAvailability(profile.id).availability === 'on';
  const income = incomeAffordancesFor(profile, writable).kinds;
  const kind = navKindOf(profile);
  const records = useYouRecords(profile.id, kind === 'you');
  return {
    kind,
    records,
    writable,
    clearance: quick.clearance,
    issues: quick.issues,
    quotes: quotesOn(me.user.features) && quoteIssuable(rules, dealer),
    deliveryNotes: issuableTypesOf(rules, dealer).includes('DELIVERY_NOTE'),
    invoiceInbox: quick.invoiceInbox,
    recordsIncome: income.length > 0,
    moneyIn: me.user.features.includes(MONEY_IN_FEATURE),
    recordsReceived: quick.recordsReceived,
    writesExpenses: quick.writesExpenses,
    writesBills: billsWritable(profile, writable),
    cheques: quick.cheques,
    statements: quick.statements,
    receipts: receipts && quick.writesExpenses,
    addsCustomers: canAddClient(profile, writable),
    addsEmployees: writable && employeesOpen(me, profile),
    projects: me.user.features.includes(PROJECTS_FEATURE) && maySeeProjects(profile),
    goals: me.user.features.includes(SAVINGS_GOALS_FEATURE),
  };
}
