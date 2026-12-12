import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, type HostedProfile } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { mayManageAccounts } from '../../data/paymentAccountRules';
import { paymentAccountsKey, useCreatePaymentAccount } from '../../data/paymentAccountQueries';
import { matchOwnAccount, newAccountBody, type ChequeDraft } from './chequeForm';

/**
 * MUT-1827 (ADR-482, ux.md F1.4): the bank account a cheque the business pays with is drawn on, as the payment that
 * carries the cheque names it. The profile's own account that the cheque's bank and last four digits match; else, for a
 * person who may add accounts, a new BANK account (its last four digits and bank, never the number) added as the payment
 * is saved. A submitter cannot add one, and a failed add never stops the payment: either way none is named.
 */
export function useChequeAccount(profile: Pick<HostedProfile, 'id' | 'role' | 'owned'>): (draft: ChequeDraft | undefined) => Promise<string | null> {
  const queryClient = useQueryClient();
  const create = useCreatePaymentAccount(profile.id);
  const { mutateAsync } = create;
  const manage = mayManageAccounts(profile);
  return useCallback(
    async (draft) => {
      if (!draft) return null;
      try {
        const accounts = (await queryClient.fetchQuery({ queryKey: paymentAccountsKey(profile.id), queryFn: () => api.paymentAccounts(profile.id), staleTime: 30_000 })).items;
        const known = matchOwnAccount(accounts, draft);
        if (known) return known.id;
        const body = newAccountBody(draft);
        if (!manage || !body) return null;
        const created = await mutateAsync({ body, idempotencyKey: crypto.randomUUID() });
        void trackPortal('payment_account_added', { kind: 'bank', source: 'cheque' });
        return created.id;
      } catch {
        return null;
      }
    },
    [queryClient, profile.id, manage, mutateAsync],
  );
}
