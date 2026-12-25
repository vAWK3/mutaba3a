import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import { api } from '../api/client';
import { EmailIcon } from '../../components/icons/generated';
import { RowIcon } from './RowIcon';
import { RowGroup, RowSwitch } from './YouRows';

export const MONTHLY_SUMMARY_KEY = ['monthly-summary-mail'] as const;

function useMonthlySummary() {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: MONTHLY_SUMMARY_KEY, queryFn: ({ signal }) => api.monthlySummaryMail(signal), retry: false });
  const change = useMutation({
    mutationFn: (on: boolean) => api.setMonthlySummaryMail(on),
    onMutate: () => queryClient.cancelQueries({ queryKey: MONTHLY_SUMMARY_KEY }),
    onSuccess: (answer) => queryClient.setQueryData(MONTHLY_SUMMARY_KEY, answer),
  });
  return { state, change };
}

/**
 * MUT-535 (D7): the monthly summary switch. It shows the server's answer (on exactly when next month's run would mail this
 * person), so a Malafat-only person sees it off until they turn it on. Hidden until that answer comes, and on a server
 * without the route (no empty group either); a failed save says so in place and the switch keeps what the server has.
 * MUT-615: it lives in You › Notifications' Email group (`MonthlySummaryRows`, without its own group).
 */
export function MonthlySummarySwitchRow() {
  const { state } = useMonthlySummary();
  if (!state.data) return null;
  return (
    <RowGroup>
      <MonthlySummaryRows />
    </RowGroup>
  );
}

/** The switch and its failure note, without a group around them. */
export function MonthlySummaryRows() {
  const t = useT();
  const { state, change } = useMonthlySummary();
  if (!state.data) return null;
  const on = change.isPending && change.variables !== undefined ? change.variables : state.data.on;
  return (
    <>
      <RowSwitch lead={<RowIcon icon={EmailIcon} />} label={t('hosted.monthlySummary.row')} sub={t('hosted.monthlySummary.rowSub')} on={on} busy={change.isPending} onToggle={() => change.mutate(!state.data.on)} />
      {change.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.monthlySummary.saveFailed')}
        </p>
      )}
    </>
  );
}
