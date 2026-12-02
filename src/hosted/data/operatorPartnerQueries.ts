import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, type PartnerReportQuery } from '../api/client';

/** MUT-1020: Operator › Partners' reads. Every key names its range and source, so a chip change reads again. */
const keyOf = (q: PartnerReportQuery) => [q.from, q.to, q.source ?? 'all'] as const;
export const operatorPartnersKey = (q: PartnerReportQuery) => ['operator', 'partners', 'report', ...keyOf(q)] as const;
export const operatorPartnerReferralsKey = (partnerId: string, q: PartnerReportQuery) => ['operator', 'partners', partnerId, 'referrals', ...keyOf(q)] as const;
export const operatorAccountPartnerKey = (userId: string) => ['operator', 'accounts', userId, 'partner'] as const;

export function useOperatorPartners(query: PartnerReportQuery, enabled = true) {
  return useQuery({ queryKey: operatorPartnersKey(query), queryFn: ({ signal }) => api.operatorPartners(query, signal), placeholderData: keepPreviousData, enabled });
}

export function useOperatorPartnerReferrals(partnerId: string, query: PartnerReportQuery) {
  return useQuery({ queryKey: operatorPartnerReferralsKey(partnerId, query), queryFn: ({ signal }) => api.operatorPartnerReferrals(partnerId, query, signal) });
}

export function useOperatorAccountPartner(userId: string) {
  return useQuery({ queryKey: operatorAccountPartnerKey(userId), queryFn: ({ signal }) => api.operatorAccountPartner(userId, signal) });
}

/** MUT-1065: the partner terms' status (DRAFT or FINAL). One key: the console's panel writes the answer of a change into it. */
export const operatorPartnerTermsKey = ['operator', 'partners', 'terms'] as const;

export function useOperatorPartnerTerms() {
  return useQuery({ queryKey: operatorPartnerTermsKey, queryFn: ({ signal }) => api.operatorPartnerTerms(signal) });
}
