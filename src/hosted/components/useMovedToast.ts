import { useNavigate } from '@tanstack/react-router';
import { useLanguage } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { useToast } from './Toast';
import { useShownName } from '../data/businessName';

/** MUT-503 (DR4): "Moved to <name>" with Open, which shows the receipt on its new profile (AC: the confirmation names it). */
export function useMovedToast(): (target: HostedProfile, receiptId: string) => void {
  const bizName = useShownName();
  const { t } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  return (target, receiptId) =>
    showToast(t('hosted.receipts.move.moved', { name: bizName(target) }), {
      tone: 'info',
      action: { label: t('hosted.receipts.move.open'), onAction: () => void navigate({ to: `/p/${target.id}/expenses/receipts/${receiptId}` }) },
    });
}

/** MUT-503 (DR2): whether there is anywhere to move to — another profile, writable or not; none at all hides Move. */
export function hasOtherProfiles(me: { profiles: readonly { id: string }[] }, profileId: string): boolean {
  return me.profiles.some((p) => p.id !== profileId);
}

/** MUT-589: "Moved to <name>" with Open, which opens the expense on its new profile. */
export function useExpenseMovedToast(): (target: HostedProfile, expenseId: string) => void {
  const bizName = useShownName();
  const { t } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  return (target, expenseId) =>
    showToast(t('hosted.expenses.move.moved', { name: bizName(target) }), {
      tone: 'info',
      action: { label: t('hosted.receipts.move.open'), onAction: () => void navigate({ to: `/p/${target.id}/expenses`, search: { expense: expenseId } } as never) },
    });
}
