import { useNavigate } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { BooksCheckIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { SectionTabs } from '../../components/SectionTabs';
import { billsVisible } from '../../data/billRules';
import { useBooksCheckCount, useBooksCheckEnabled } from '../../data/booksCheckQueries';
import { needsCountOf, useNeedsReceipt, useStatementsAvailability } from '../../data/bankStatementQueries';
import { usePendingExpenses } from '../../data/approvalQueries';
import { pickShellOverlay, type ExpenseView } from '../../data/filters';
import { useReceiptsAvailability } from '../../data/receiptQueries';
import { approvalTabVisible, mayApproveExpenses } from '../../data/roleAccess';
import { useProfile } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { expenseViewChips, type ExpenseViewFacts } from './expensesViews';

/** MUT-1418: what decides which Expenses views a profile has, read once for the page and for the pages beside it. */
export function useExpenseViewFacts(): ExpenseViewFacts & { ready: boolean } {
  const profile = useProfile();
  const local = useIsLocalMode();
  const receipts = useReceiptsAvailability(profile.id);
  const statements = useStatementsAvailability(profile.id);
  const needs = useNeedsReceipt(profile.id, statements.availability === 'on');
  return {
    library: receipts.availability === 'on',
    toReview: receipts.toReview ?? 0,
    bills: billsVisible(profile, local),
    needs: statements.availability === 'on' ? needsCountOf(needs.data) : null,
    ready: receipts.availability !== 'checking',
  };
}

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
  const tabs = [
    ...(booksCheck ? [{ to: `/p/${profile.id}/check`, label: booksCheckCount > 0 ? t('hosted.booksCheck.tabCount', { n: booksCheckCount }) : t('hosted.booksCheck.tab'), icon: <BooksCheckIcon size={16} /> }] : []),
    ...(statements.availability === 'on' ? [{ to: `/p/${profile.id}/expenses/statements`, label: t('hosted.statements.tab') }] : []),
    ...(showApproval ? [{ to: `/p/${profile.id}/expenses/approve`, label: pending ? t('hosted.approval.tabCount', { count: pending }) : t('hosted.approval.tab') }] : []),
  ];
  const chips = expenseViewChips(facts).map((chip) => ({ value: chip.value, label: t(`hosted.expenses.views.${chip.value}`), count: chip.count }));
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
