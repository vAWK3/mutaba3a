import type { ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { BooksCheckIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import type { Expense } from '../../api/client';
import { useExpense } from '../../data/expenseQueries';
import type { ReviewFinding } from '../../data/reconcileFindings';

/** MUT-2117: the drawer's finding lines and the tile's mark (the hook is `useReviewFindings`). */

/** R19 reads the expense: its day names the month, its account the words. */
export function ExpenseFact({ profileId, expenseId, children }: { profileId: string; expenseId: string; children: (expense: Expense) => ReactNode }) {
  const expense = useExpense(profileId, expenseId).data;
  return expense ? <>{children(expense)}</> : null;
}

export function FindingLine({ finding, text, fixLabel, writable, busy, onFix, onIgnore, ignoreLabel }: { finding: ReviewFinding; text: ReactNode; fixLabel: string; writable: boolean; busy: boolean; onFix: () => void; onIgnore: () => void; ignoreLabel: string }) {
  return (
    <div className="hp-finding-line" role="note" data-finding-rule={finding.rule.toLowerCase()} data-testid={`review-finding-${finding.rule.toLowerCase()}`}>
      <span className="hp-finding-text">{text}</span>
      {writable && (
        <span className="hp-finding-acts">
          <Button size="sm" variant="secondary" onClick={onFix} disabled={busy}>
            {fixLabel}
          </Button>
          <button type="button" className="hp-finding-ignore" onClick={onIgnore} disabled={busy}>
            {ignoreLabel}
          </button>
        </span>
      )}
    </div>
  );
}

/** The tile's mark: static, the words on hover (pattern of `EmailSourceMark`). */
export function FindingsMark({ count }: { count: number }) {
  const { t } = useLanguage();
  if (count <= 0) return null;
  const label = t('hosted.booksCheck.onItem.iconLabel', { count });
  return (
    <span className="hp-finding-mark" role="img" aria-label={label} title={label} data-testid="review-findings-mark">
      <BooksCheckIcon size={16} />
    </span>
  );
}
