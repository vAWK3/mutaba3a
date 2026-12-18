import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ApiError, api, type HostedProfile, type StatementScheduleItem } from '../api/client';
import { profileKey } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { homeReadKey, useBusinessHome, useProfileHome } from './profileHomeQueries';
import { isSubmitter } from './roleAccess';

/**
 * MUT-2090 (epic MUT-2085, ADR-640): each live card or bank account with its expected statement day and state. A business
 * profile reads it from the Home read (`statements`, its own status), a personal one from `GET /v1/bank-statements/schedule`
 * (404 or 403: statements off for this person, so no block). Dates only, never an amount. Every write that can change an
 * answer calls {@link invalidateStatementSchedule}.
 */

const STALE_MS = 15_000;
export const statementScheduleKey = (profileId: string) => profileKey(profileId, 'bank-statements', 'schedule');

export function invalidateStatementSchedule(queryClient: QueryClient, profileId: string): void {
  void queryClient.invalidateQueries({ queryKey: statementScheduleKey(profileId) });
  void queryClient.invalidateQueries({ queryKey: homeReadKey(profileId) });
}

export type StatementSchedule = { status: 'off' | 'loading' | 'ok' | 'error'; accounts: StatementScheduleItem[] };

const isOff = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 403);

/** `enabled`: statements are on for this profile and the person may add one; anything else is `off` and asks the server nothing. */
export function useStatementSchedule(profile: HostedProfile, enabled: boolean): StatementSchedule {
  const local = useIsLocalMode();
  const business = useBusinessHome(profile);
  const live = enabled && !local && !isSubmitter(profile);
  const home = useProfileHome(profile.id, business && live);
  const own = useQuery({
    queryKey: statementScheduleKey(profile.id),
    queryFn: ({ signal }) => api.statementSchedule(profile.id, signal),
    enabled: live && !business,
    staleTime: STALE_MS,
    retry: (failures, error) => !isOff(error) && failures < 2,
  });
  if (!live) return { status: 'off', accounts: [] };
  if (business) {
    if (home.isError) return { status: 'error', accounts: [] };
    if (!home.data) return { status: 'loading', accounts: [] };
    const section = home.data.statements;
    if (!section) return { status: 'off', accounts: [] };
    return section.status === 'ok' ? { status: 'ok', accounts: section.accounts } : { status: 'error', accounts: [] };
  }
  if (own.isError) return isOff(own.error) ? { status: 'off', accounts: [] } : { status: 'error', accounts: [] };
  if (!own.data) return { status: 'loading', accounts: [] };
  return { status: 'ok', accounts: own.data.accounts ?? [] };
}

/**
 * Sets (or clears, `null` = Automatic) an account's statement day. The account's version is read fresh first, so the row and
 * the account's drawer never send a stale If-Match; one more try follows a 409.
 */
export function useSetStatementDay(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ accountId, day }: { accountId: string; day: number | null }) => {
      const send = async () => {
        const list = await api.paymentAccounts(profileId);
        const account = list.items.find((a) => a.id === accountId);
        if (!account) throw new Error('ACCOUNT_GONE');
        return api.updatePaymentAccount(profileId, accountId, { statementDay: day }, account.version);
      };
      try {
        return await send();
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) return send();
        throw error;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'payment-accounts') });
      invalidateStatementSchedule(queryClient, profileId);
    },
  });
}
