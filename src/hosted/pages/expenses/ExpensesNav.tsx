import { useNavigate } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { BooksCheckIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { SectionTabs } from '../../components/SectionTabs';
import { useBooksCheckCount, useBooksCheckEnabled } from '../../data/booksCheckQueries';
import { useStatementsAvailability } from '../../data/bankStatementQueries';
import { usePendingExpenses } from '../../data/approvalQueries';
import { pickShellOverlay, type ExpenseView } from '../../data/filters';
import { approvalTabVisible, mayApproveExpenses } from '../../data/roleAccess';
import { useReviewCounts, useReviewInbox } from '../../data/reviewQueries';
import { useProfile } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { expenseViewChips } from './expensesViews';
import { useExpenseViewFacts } from './useExpenseViewFacts';

/**
 * MUT-1418: the row every Expenses page draws under its heading: the views as chips (`active` lights one, null on the
 * pages beside them), then the pages that stay tabs: Books check, Statements, To approve (MUT-1062, MUT-793, MUT-307).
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
  const reviewOn = useReviewInbox();
  const reviewCount = useReviewCounts(profile.id, reviewOn).data?.total ?? 0;
  const tabs = [
    ...(reviewOn ? [{ to: `/p/${profile.id}/review`, label: reviewCount > 0 ? t('hosted.review.tabCount', { count: reviewCount }) : t('hosted.review.tab') }] : []),
    ...(booksCheck ? [{ to: `/p/${profile.id}/check`, label: booksCheckCount > 0 ? t('hosted.booksCheck.tabCount', { n: booksCheckCount }) : t('hosted.booksCheck.tab'), icon: <BooksCheckIcon size={16} /> }] : []),
    ...(statements.availability === 'on' ? [{ to: `/p/${profile.id}/expenses/statements`, label: t('hosted.statements.tab') }] : []),
    ...(showApproval ? [{ to: `/p/${profile.id}/expenses/approve`, label: pending ? t('hosted.approval.tabCount', { count: pending }) : t('hosted.approval.tab') }] : []),
  ];
  const chips = expenseViewChips(facts, active).map((chip) => ({ value: chip.value, label: t(`hosted.expenses.views.${chip.value}`), count: chip.count }));
  return (
    <>
      <SegmentedTabs<ExpenseView | ''>
        label={t('hosted.expenses.views.label')}
        className="hp-income-views"
        options={chips}
        value={active ?? ''}
        onChange={(next) =>
          void navigate({ to: `/p/${profile.id}/expenses`, search: (prev: Record<string, unknown>) => ({ ...pickShellOverlay(prev), view: next || undefined }) } as never)
        }
      />
      {active === 'receipts' && layout && (
        <SegmentedTabs<'list' | 'grid'>
          label={t('hosted.expenses.layout.label')}
          options={[
            { value: 'list', label: t('hosted.expenses.layout.list') },
            { value: 'grid', label: t('hosted.expenses.layout.grid') },
          ]}
          value={layout}
          onChange={(next) =>
            void navigate({ to: `/p/${profile.id}/expenses`, search: (prev: Record<string, unknown>) => ({ ...pickShellOverlay(prev), view: 'receipts', layout: next === 'grid' ? 'grid' : undefined }) } as never)
          }
        />
      )}
      {tabs.length > 0 && <SectionTabs label={t('hosted.groups.sectionsLabel')} tabs={tabs} />}
    </>
  );
}
