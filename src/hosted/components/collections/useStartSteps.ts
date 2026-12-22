import { useCallback } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, HostedProfile } from '../../api/client';
import { ApiError } from '../../api/client';
import { trackStartTapped } from '../../analytics/collectionsAnalytics';
import { useCollectionActions } from '../../data/collectionQueries';
import { useToast } from '../Toast';

/**
 * MUT-2324: Remind in steps, the same from a late row, a To collect row and the card. The customer's level is the server's (the
 * default until someone picks one). A step already due opens its message; otherwise a toast says the steps started, with Undo.
 */
export function useStartSteps(profile: HostedProfile) {
  const { t } = useLanguage();
  const showToast = useToast();
  const { start, stop } = useCollectionActions(profile.id);
  const run = useCallback(
    async (args: { customerId: string; customerName: string; currency: Currency; from: 'late_row' | 'to_collect' | 'card'; openStep: () => void }) => {
      const { customerId, currency } = args;
      try {
        const sequence = await start.mutateAsync({ customerId, currency });
        const due = sequence.nextStep?.due === true;
        trackStartTapped(args.from, due);
        if (due) args.openStep();
        else showToast(t('hosted.collections.toastStarted', { name: args.customerName }), { tone: 'info', motion: 'undo', action: { label: t('hosted.remind.undo'), onAction: () => stop.mutate({ customerId, currency }) } });
      } catch (error) {
        showToast(error instanceof ApiError ? error.message : t('hosted.remind.linkErr'));
      }
    },
    [start, stop, showToast, t],
  );
  return { start: run, busy: start.isPending };
}
