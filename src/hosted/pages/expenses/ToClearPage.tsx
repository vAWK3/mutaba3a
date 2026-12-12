import { useNavigate } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { ToClearList } from '../../components/cheques/ToClearList';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import type { ChequeRow } from '../../api/client';
import { todayInZone } from '../../format/dates';
import { useProfile, useWriteGate } from '../../session/me';
import { PageHeader } from '../views/shared';
import { ExpensesNav } from './ExpensesNav';

/**
 * MUT-1424 (ux.md §14, F4): Expenses › To clear, the cheques the business paid with that have not cleared. The same list as
 * Income's Received › To clear with the direction flipped: by due date, Due · past due then Later, Cleared (Cleared? once past
 * due) and Returned with Undo, no confirm. A row opens the bill, or the expense, it paid. An accountant reads it, no actions.
 */
export function ToClearPage() {
  const { t } = useLanguage();
  const profile = useProfile();
  const navigate = useNavigate();
  const { writable } = useWriteGate();
  const open = (row: ChequeRow) => {
    if (row.opens?.kind === 'BILL') void navigate({ to: `/p/${profile.id}/expenses`, search: { view: 'bills', bill: row.opens.id } } as never);
    else if (row.opens?.kind === 'EXPENSE') void navigate({ to: `/p/${profile.id}/expenses`, search: { view: 'receipts', expense: row.opens.id } } as never);
  };
  return (
    <>
      <PageHeader help="needs-receipt" title={t('hosted.destinations.expenses')} />
      <ExpensesNav active="clear" />
      <ReadOnlyNotice profile={profile} />
      <ToClearList
        profileId={profile.id}
        profile={profile}
        direction="ISSUED"
        today={todayInZone(profile.timezone)}
        writable={writable}
        from="out"
        onOpen={open}
        onOpenAfter={() => void navigate({ to: `/p/${profile.id}/expenses`, search: { view: 'bills' } } as never)}
      />
    </>
  );
}
