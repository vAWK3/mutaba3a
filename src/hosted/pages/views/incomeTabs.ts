import { useLanguage } from '../../../lib/i18n/core';
import type { SectionTab } from '../../components/SectionTabs';
import { useInvoiceInboxAvailability } from '../../data/incomeInvoiceQueries';
import { issuesElsewhere, useInvoicingWorthAsking, useIssuingSetup } from '../../data/issuingQueries';
import { useProfile } from '../../session/me';

/**
 * MUT-1430 (ADR-474): Income's tabs, Owed · Invoices · N (where the profile has the invoice inbox, MUT-509) · Received ·
 * To issue · Documents (where issuing is on; To issue goes while the profile issues its invoices elsewhere, MUT-1296).
 * Invoices comes first while the profile issues elsewhere (MUT-1296). Documents opens the issued list where issuing is on,
 * and the profile's files otherwise. Pure, so the order is a unit test.
 */
export interface IncomeTabFacts {
  profileId: string;
  /** The invoice inbox's tab: its count of invoices to review (0: none waiting). Null: no inbox here. */
  invoices: { toReview: number | null } | null;
  issuing: boolean;
  issuesElsewhere: boolean;
}

type Words = (key: string, params?: Record<string, string | number>) => string;

export function incomeTabsFor(facts: IncomeTabFacts, t: Words): SectionTab[] {
  const base = `/p/${facts.profileId}`;
  const owed: SectionTab = { to: `${base}/owed`, label: t('hosted.invoices.tabs.owed'), exact: true };
  const invoices: SectionTab | null = facts.invoices
    ? { to: `${base}/owed/invoices`, label: facts.invoices.toReview ? t('hosted.invoices.tabs.invoicesCount', { count: facts.invoices.toReview }) : t('hosted.invoices.tabs.invoices') }
    : null;
  const lead = invoices ? (facts.issuesElsewhere ? [invoices, owed] : [owed, invoices]) : [owed];
  return [
    ...lead,
    { to: `${base}/payments`, label: t('hosted.invoices.tabs.received') },
    ...(facts.issuing && !facts.issuesElsewhere ? [{ to: `${base}/documents/to-issue`, label: t('hosted.invoices.tabs.toIssue') }] : []),
    { to: facts.issuing ? `${base}/documents/issued` : `${base}/documents`, label: t('hosted.invoices.tabs.documents') },
  ];
}

export function useIncomeTabs(): { label: string; tabs: SectionTab[] } {
  const profile = useProfile();
  const { t } = useLanguage();
  const { availability, toReview } = useInvoiceInboxAvailability(profile);
  const setup = useIssuingSetup(profile.id, useInvoicingWorthAsking(profile));
  const tabs = incomeTabsFor(
    { profileId: profile.id, invoices: availability === 'on' ? { toReview } : null, issuing: !!setup.data, issuesElsewhere: issuesElsewhere(profile) },
    t,
  );
  return { label: t('hosted.invoices.tabs.label'), tabs };
}
