import { useLanguage } from '../../../lib/i18n/core';
import type { SectionTab } from '../../components/SectionTabs';
import { useInvoiceInboxAvailability } from '../../data/incomeInvoiceQueries';
import { issuesElsewhere } from '../../data/issuingQueries';
import { useProfile } from '../../session/me';

/**
 * MUT-509: Income's tabs, Owed · Invoices · N, where the person's Business profile has the invoice inbox (the counts
 * answer). Null elsewhere: Income is then one page with no tabs, as before.
 * MUT-1296: while the profile issues its invoices in another system, Invoices · N comes first.
 */
export function useIncomeTabs(): { label: string; tabs: SectionTab[] } | null {
  const profile = useProfile();
  const { t } = useLanguage();
  const { availability, toReview } = useInvoiceInboxAvailability(profile);
  if (availability !== 'on') return null;
  const owed: SectionTab = { to: `/p/${profile.id}/owed`, label: t('hosted.invoices.tabs.owed'), exact: true };
  const invoices: SectionTab = { to: `/p/${profile.id}/owed/invoices`, label: toReview ? t('hosted.invoices.tabs.invoicesCount', { count: toReview }) : t('hosted.invoices.tabs.invoices') };
  return { label: t('hosted.invoices.tabs.label'), tabs: issuesElsewhere(profile) ? [invoices, owed] : [owed, invoices] };
}
