import { useNavigate } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { SectionTabs, type SectionTab } from '../../components/SectionTabs';
import { useBooksCheckCount, useBooksCheckEnabled } from '../../data/booksCheckQueries';
import { useStatementsAvailability } from '../../data/bankStatementQueries';
import { usePendingExpenses } from '../../data/approvalQueries';
import { pickShellOverlay, type ExpenseView } from '../../data/filters';
import { approvalTabVisible, mayApproveExpenses } from '../../data/roleAccess';
import { useProfile } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { ReviewLine } from '../review/ReviewLine';
import { expenseViewChips } from './expensesViews';
import { useExpenseViewFacts } from './useExpenseViewFacts';
import './expensesNav.css';

/**
 * MUT-2150: the one row every Expenses page draws under its heading, each place once: the views (Documents · Needs receipt ·
 * To clear, or Bills · Receipts where Documents is off), then the pages that are routes: Statements, Books check, To approve
 * (MUT-1062, MUT-793, MUT-307). Documents carries List · Grid at the row's end. Under it, «To review · n ›» (`ReviewLine`)
 * where the server has the review inbox; elsewhere the receipts library's To review chip stays first in the row.
 */
export function ExpensesNav({ active, layout }: { active: ExpenseView | null; layout?: 'list' | 'grid' }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const local = useIsLocalMode();
  const facts = useExpenseViewFacts();
  const statements = useStatementsAvailability(profile.id);
  const pending = usePendingExpenses(profile.id, mayApproveExpenses(profile) && !local).data?.length ?? 0;
  const showApproval = !local && approvalTabVisible(profile, pending);
  const booksCheck = useBooksCheckEnabled(profile);
  const booksCheckCount = useBooksCheckCount(profile.id, booksCheck) ?? 0;
  const base = `/p/${profile.id}/expenses`;
  const views: SectionTab[] = expenseViewChips(facts, active).map((chip) => ({
    to: base,
    search: { view: chip.value },
    label: t(`hosted.expenses.views.${chip.value}`),
    count: chip.count,
    current: chip.value === active,
  }));
  const pages: SectionTab[] = [
    ...(statements.availability === 'on' ? [{ to: `${base}/statements`, label: t('hosted.statements.tab') }] : []),
    ...(booksCheck ? [{ to: `/p/${profile.id}/check`, label: t('hosted.booksCheck.tab'), count: booksCheckCount > 0 ? booksCheckCount : undefined }] : []),
    ...(showApproval ? [{ to: `${base}/approve`, label: t('hosted.approval.tab'), count: pending > 0 ? pending : undefined }] : []),
  ];
  const showLayout = layout !== undefined && (active === 'documents' || active === 'receipts');
  return (
    <>
      <div className="hp-expenses-nav">
        <SectionTabs label={t('hosted.groups.sectionsLabel')} tabs={[...views, ...pages]} />
        {showLayout && (
          <SegmentedTabs<'list' | 'grid'>
            label={t('hosted.expenses.layout.label')}
            className="hp-expenses-layout"
            options={[
              { value: 'list', label: t('hosted.expenses.layout.list') },
              { value: 'grid', label: t('hosted.expenses.layout.grid') },
            ]}
            value={layout}
            onChange={(next) =>
              void navigate({ to: base, search: (prev: Record<string, unknown>) => ({ ...pickShellOverlay(prev), view: active, layout: next === 'grid' ? 'grid' : undefined }) } as never)
            }
          />
        )}
      </div>
      <ReviewLine profileId={profile.id} direction="OUT" />
    </>
  );
}
