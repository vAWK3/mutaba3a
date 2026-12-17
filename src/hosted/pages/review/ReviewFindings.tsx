import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { BooksCheckIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import type { Expense, ReviewItem } from '../../api/client';
import { trackBooksCheck, trackPortal } from '../../analytics/portalAnalytics';
import { useToast } from '../../components/Toast';
import { useApplyFinding, useDismissFinding, useRestoreFinding, useUndoFinding } from '../../data/booksCheckQueries';
import { useExpense } from '../../data/expenseQueries';
import { useAccountWord } from '../../data/useAccountWord';
import { shownNeedsAccounts, fixOf, inSlot, linesOf, monthName, r20Target, ruleEvent, type FindingSlot, type ReviewFinding } from '../../data/reconcileFindings';
import { reviewKey } from '../../data/reviewQueries';

/**
 * MUT-2117 (epic MUT-1402, Basel's pick A, refined; ux.md §3): what the Books check found about a To review item, one
 * butter line under the field it concerns, each with its fix and Ignore. A fix applies at once through the Books check's
 * own call, the field flashes mint and the line collapses (toast «Updated» with Undo); nothing here when the server sent
 * no findings (flag off, none found), no panel and no «all clear». The drawer has no editable fields, so a slot that
 * has no field of its own (Paid with, Cheque) draws a small label above its lines.
 */

type FindingsItem = Pick<ReviewItem, 'id' | 'findings'>;

/** R19 reads the expense: its day names the month, its account the words. */
function ExpenseFact({ profileId, expenseId, children }: { profileId: string; expenseId: string; children: (expense: Expense) => ReactNode }) {
  const expense = useExpense(profileId, expenseId).data;
  return expense ? <>{children(expense)}</> : null;
}

export interface ReviewFindingsApi {
  /** The slots that have something to draw, in the order they draw. */
  visible: FindingSlot[];
  render: (slot: FindingSlot, field?: ReactNode) => ReactNode;
  /** How many lines the item has (the tile's «{n} to check»). */
  count: number;
}

export function useReviewFindings({ profileId, item, writable }: { profileId: string; item: FindingsItem; writable: boolean }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const apply = useApplyFinding(profileId);
  const dismiss = useDismissFinding(profileId);
  const restore = useRestoreFinding(profileId);
  const undo = useUndoFinding(profileId);
  const needsAccounts = shownNeedsAccounts(item.findings);
  const accountWord = useAccountWord(profileId, needsAccounts);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [fixed, setFixed] = useState<{ slot: FindingSlot; value: string } | null>(null);
  const { shown, more } = linesOf(item.findings, hidden);

  // review_suggestion_shown: once per item open and rule.
  const told = useRef(new Set<string>());
  useEffect(() => {
    for (const f of shown) {
      if (told.current.has(f.rule)) continue;
      told.current.add(f.rule);
      void trackPortal('review_suggestion_shown', { rule: ruleEvent(f.rule) });
    }
  }, [shown]);

  const hide = (id: string, on: boolean) =>
    setHidden((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: reviewKey(profileId) });
  const failed = () => showToast(t('hosted.booksCheck.failed'));
  const undoToast = (message: string, onAction: () => void) => showToast(message, { tone: 'info', motion: 'undo', action: { label: t('hosted.booksCheck.undo'), onAction } });

  const onFix = (finding: ReviewFinding, value: string) => {
    const fix = fixOf(finding);
    if (fix.type === 'apply') {
      apply.mutate(
        { finding },
        {
          onSuccess: () => {
            trackBooksCheck('books_check_finding_applied', { rule: ruleEvent(finding.rule), confidence: 'suggested', place: 'review' });
            hide(finding.id, true);
            setFixed({ slot: 'paidWith', value });
            refresh();
            undoToast(t('hosted.booksCheck.onItem.toast.updated'), () =>
              undo.mutate(finding.id, {
                onSuccess: () => {
                  hide(finding.id, false);
                  setFixed(null);
                  refresh();
                },
                onError: failed,
              }),
            );
          },
          onError: failed,
        },
      );
    } else if (fix.type === 'statement') {
      void navigate({ to: `/p/${profileId}/expenses/statements${fix.readId ? `/${fix.readId}` : ''}` } as never);
    } else void navigate({ to: `/p/${profileId}/expenses`, search: { view: 'clear' } } as never);
  };

  const onIgnore = (finding: ReviewFinding) =>
    dismiss.mutate(finding, {
      onSuccess: () => {
        trackBooksCheck('books_check_finding_dismissed', { rule: ruleEvent(finding.rule), place: 'review' });
        hide(finding.id, true);
        refresh();
        undoToast(t('hosted.booksCheck.onItem.toast.ignored'), () =>
          restore.mutate(finding, {
            onSuccess: () => {
              hide(finding.id, false);
              refresh();
            },
            onError: failed,
          }),
        );
      },
      onError: failed,
    });

  const busy = apply.isPending || dismiss.isPending || undo.isPending || restore.isPending;
  const base = 'hosted.booksCheck.onItem';

  const lineOf = (finding: ReviewFinding) => {
    const args = finding.actionArgs;
    const account = (id: string | null) => accountWord(id) ?? '';
    let text: ReactNode = null;
    let label = t(`${base}.openStatement`);
    let value = '';
    if (finding.rule === 'R20') {
      const target = r20Target(args);
      value = account(target.accountId);
      if (!value) return null;
      text = t(`${base}.r20`, { account: value });
      label = t(`${base}.r20Fix`, { account: value });
    } else if (finding.rule === 'R13') {
      text = t(`${base}.r13`);
      label = t(`${base}.r13Fix`);
    } else if (finding.rule === 'R21') {
      text = t(`${base}.r21`);
    } else if (finding.rule === 'R18') {
      text = t(`${base}.r18`);
    } else if (finding.rule === 'R19') {
      const expenseId = typeof args.expenseId === 'string' ? args.expenseId : '';
      return (
        <ExpenseFact key={finding.id} profileId={profileId} expenseId={expenseId}>
          {(expense) => <FindingLine finding={finding} text={t(`${base}.r19`, { month: monthName(expense.occurredOn, language), account: account(expense.paymentAccountId) })} fixLabel={label} writable={writable} busy={busy} onFix={() => onFix(finding, '')} onIgnore={() => onIgnore(finding)} ignoreLabel={t(`${base}.ignore`)} />}
        </ExpenseFact>
      );
    }
    return <FindingLine key={finding.id} finding={finding} text={text} fixLabel={label} writable={writable} busy={busy} onFix={() => onFix(finding, value)} onIgnore={() => onIgnore(finding)} ignoreLabel={t(`${base}.ignore`)} />;
  };

  const slotsWithLines = (['amount', 'paidWith', 'cheque'] as const).filter((slot) => inSlot(shown, slot).length > 0 || fixed?.slot === slot);

  const render = (slot: FindingSlot, field?: ReactNode): ReactNode => {
    const lines = inSlot(shown, slot);
    const justFixed = fixed?.slot === slot ? fixed.value : null;
    if (lines.length === 0 && !justFixed) return field ?? null;
    const last = slotsWithLines[slotsWithLines.length - 1] === slot;
    return (
      <div className="hp-finding-slot" data-slot={slot} key={slot}>
        {field ?? (
          <p className="hp-finding-field" data-fixed={justFixed ? 'true' : undefined}>
            {t(`${base}.field.${slot}`)}
            {justFixed && (
              <>
                {' · '}
                <bdi>{justFixed}</bdi>
              </>
            )}
          </p>
        )}
        {lines.map(lineOf)}
        {last && more > 0 && (
          <button type="button" className="hp-finding-more" onClick={() => void navigate({ to: `/p/${profileId}/check` } as never)}>
            {t(`${base}.more`, { count: more })}
          </button>
        )}
      </div>
    );
  };

  return { render, count: shown.length + more, visible: slotsWithLines } satisfies ReviewFindingsApi;
}

function FindingLine({ finding, text, fixLabel, writable, busy, onFix, onIgnore, ignoreLabel }: { finding: ReviewFinding; text: ReactNode; fixLabel: string; writable: boolean; busy: boolean; onFix: () => void; onIgnore: () => void; ignoreLabel: string }) {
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
