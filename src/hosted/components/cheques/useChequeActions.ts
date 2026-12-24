import { useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate, isolateAmount } from '../../../lib/utils';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ApiError, apiErrorReason, type ChequeRow, type HostedProfile } from '../../api/client';
import { useChequeChange } from '../../data/chequeQueries';
import { closedMonthOf } from '../../data/closeRules';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { useToast } from '../Toast';
import { undoOf, type RowAction } from './toClear';

/**
 * MUT-1415: what a cheque's row action does (To clear lists and, since MUT-2549, the Cheques page's record): it acts at
 * once, a toast says what happened, with Undo and, for a bounce or a return, Open for what it reopened.
 */
export function useChequeActions({ profileId, direction, today, profile, onOpenAfter, onFailed }: {
  profileId: string;
  direction: 'RECEIVED' | 'ISSUED';
  today: string;
  profile?: HostedProfile | undefined;
  onOpenAfter?: (() => void) | undefined;
  onFailed: () => void;
}) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const change = useChequeChange(profileId);
  const [busy, setBusy] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  const side = direction === 'RECEIVED' ? 'received' : 'issued';

  const failure = (error: unknown): string => {
    if (error instanceof ApiError) {
      const reason = apiErrorReason(error);
      if (error.code === 'PERIOD_CLOSED') return 'hosted.cheques.errors.periodClosed';
      if (reason === 'VERSION_MISMATCH' || reason === 'CHEQUE_STATE') return 'hosted.cheques.errors.changed';
      if (reason === 'OWED_ALREADY_PAID') return 'hosted.cheques.errors.owedPaid';
      if (error.code === 'NETWORK') return 'hosted.cheques.errors.network';
    }
    return 'hosted.cheques.errors.failed';
  };

  const run = async (row: ChequeRow, action: RowAction['action']) => {
    if (busy) return;
    setBusy(row.id);
    setClosedMonth(null);
    try {
      const result = await change.mutateAsync({ chequeId: row.id, action, version: row.version });
      void trackPortal('cheque_state_changed', { direction: side, to: result.cheque.state.toLowerCase() });
      const amount = isolateAmount(formatDecimal(row.amount, row.currency, language));
      const undo = undoOf(action);
      const open = (action === 'bounce' || action === 'return') && onOpenAfter ? { secondaryAction: { label: t('hosted.cheques.open'), onAction: onOpenAfter } } : {};
      // A returned cheque of a direct expense makes a bill due today (ADR-481); of a bill payment, reopens the bill.
      const toastKey = action === 'return' && row.opens?.kind === 'EXPENSE' ? 'returnExpense' : action;
      showToast(t(`hosted.cheques.toast.${toastKey}`, { amount, number: isolate(row.number), date: formatDay(today, language) }), {
        tone: 'info',
        ...(undo
          ? {
              motion: 'undo' as const,
              action: {
                label: t('hosted.cheques.undo'),
                onAction: () => {
                  void change
                    .mutateAsync({ chequeId: row.id, action: undo, version: result.cheque.version })
                    .then((back) => void trackPortal('cheque_state_changed', { direction: side, to: back.cheque.state.toLowerCase(), undo: true }))
                    .catch((error: unknown) => showToast(t(failure(error)), { tone: 'error' }));
                },
              },
            }
          : {}),
        ...open,
      });
    } catch (error) {
      const closed = closedMonthOf(error);
      if (closed && profile) setClosedMonth(closed);
      else showToast(t(failure(error)), { tone: 'error' });
      onFailed();
    } finally {
      setBusy(null);
    }
  };

  return { busy, closedMonth, run };
}
