import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Currency, type Schemas } from '../api/client';
import { profileKey } from '../session/me';

/**
 * MUT-665: a client's live statement links (one per currency at most), the owner's to make, turn off and bring back.
 * Every change writes the list in place so the drawer's section follows at once; the server stays the judge.
 */

export type StatementLink = Schemas['StatementLink'];
export type StatementLanguage = Schemas['StatementLanguage'];

const linksKey = (profileId: string, customerId: string) => profileKey(profileId, 'statement-links', customerId);

export function useStatementLinks(profileId: string, customerId: string, enabled: boolean) {
  return useQuery({
    queryKey: linksKey(profileId, customerId),
    queryFn: ({ signal }) => api.statementLinks(profileId, customerId, signal),
    select: (data) => data.links,
    enabled,
  });
}

export function useStatementLinkActions(profileId: string, customerId: string) {
  const queryClient = useQueryClient();
  const key = linksKey(profileId, customerId);
  const put = (link: StatementLink) =>
    queryClient.setQueryData<{ links: StatementLink[] }>(key, (old) => ({ links: [...(old?.links ?? []).filter((l) => l.currency !== link.currency), link] }));
  const drop = (link: StatementLink) => queryClient.setQueryData<{ links: StatementLink[] }>(key, (old) => ({ links: (old?.links ?? []).filter((l) => l.id !== link.id) }));
  return {
    create: useMutation({ mutationFn: (body: { currency: Currency; language: StatementLanguage; payMethodIds?: string[] }) => api.createStatementLink(profileId, customerId, body), onSuccess: put }),
    turnOff: useMutation({ mutationFn: (linkId: string) => api.turnOffStatementLink(profileId, linkId), onSuccess: drop }),
    restore: useMutation({ mutationFn: (linkId: string) => api.restoreStatementLink(profileId, linkId), onSuccess: put }),
  };
}
