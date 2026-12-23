import { useEffect, useRef, useState } from 'react';
import { SuccessIcon } from '../../../components/icons/generated';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { trackBudget } from '../../analytics/budgetAnalytics';
import { useToast } from '../../components/Toast';
import { useBudgetMutations } from '../../data/budgetQueries';
import { budgetFailure } from './budgetErrors';
import type { Budget } from './budgetRules';

/** The approval's length and the Undo's (`.claude/designs/mut-1513/assets/D4-budget-approve/motion-budget-approve-spec.md`). */
const APPROVE_MS = 600;
const UNDO_MS = 300;

type Phase = 'draft' | 'approving' | 'approved' | 'undoing';

/**
 * MUT-1519 (Claude Design D4): the draft chip and Approve. On success the chip becomes a check, holds and fades, and the
 * button's place closes; an Undo toast puts the draft back. Nothing moves before the server says yes. Reduced motion: CSS
 * shows one 150 ms fade to the final state.
 */
export function BudgetApprove({ profileId, budget, canApprove, name }: { profileId: string; budget: Budget; canApprove: boolean; name: string }) {
  const t = useT();
  const toast = useToast();
  const { approve, unapprove, refresh } = useBudgetMutations(profileId);
  const settled: Phase = budget.status === 'APPROVED' ? 'approved' : 'draft';
  const [moving, setMoving] = useState<Phase | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const phase = moving ?? settled;

  // The page is read again once the motion is over, so the header isn't redrawn under it.
  const play = (next: 'approving' | 'undoing', ms: number) => {
    setMoving(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void refresh().then(() => setMoving(null)), ms);
  };
  const failed = (error: unknown) => {
    const failure = budgetFailure(error);
    toast(t(failure.kind === 'message' ? failure.key : 'hosted.budget.errors.failed'));
    void refresh();
  };
  const undo = (version: number) =>
    unapprove.mutate({ budgetId: budget.id, version }, { onSuccess: () => { trackBudget('budget_approval_undone'); play('undoing', UNDO_MS); }, onError: failed });
  const onApprove = () =>
    approve.mutate(
      { budgetId: budget.id, version: budget.version },
      {
        onSuccess: (approved) => {
          trackBudget('budget_approved', { prepared_by: budget.prepared ? (budget.prepared.accountant ? 'accountant' : 'bookkeeper') : 'owner' });
          play('approving', APPROVE_MS);
          toast(t('hosted.budget.approvedToast', { year: name }), { tone: 'info', action: { label: t('hosted.budget.undo'), onAction: () => undo(approved.version) }, motion: 'undo', drain: true });
        },
        onError: failed,
      },
    );

  if (phase === 'approved') return null;
  return (
    <span className="hp-budget-status" data-state={phase} data-testid="budget-status">
      <span className="hp-budget-draft">
        <span className="hp-budget-draft-chip">{t('hosted.budget.draft')}</span>
        {phase === 'approving' && (
          <span className="hp-budget-ok" aria-hidden="true">
            <SuccessIcon size={28} />
          </span>
        )}
      </span>
      {canApprove && (
        <span className="hp-budget-approve-slot">
          <Button size="sm" onClick={onApprove} isLoading={approve.isPending} keepLabelWhileLoading disabled={phase === 'approving'} data-testid="budget-approve">
            {t('hosted.budget.approve')}
          </Button>
        </span>
      )}
    </span>
  );
}
