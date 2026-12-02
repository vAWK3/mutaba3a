import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { api } from '../api/client';
import { TERMS_CLIENT_RELEASE } from '../terms';

/**
 * MUT-583 (epic MUT-579): the Partner tab's reads. One key, the partner's own (no profile): the terms state, and once
 * accepted his link, the counts, the named clients and how many others. Accepting the terms reads it again, so the
 * link card appears from the server's answer, never from a guess.
 */
export const PARTNER_KEY = ['partner'] as const;
const STALE_MS = 30_000;

export function usePartner(enabled = true) {
  return useQuery({ queryKey: PARTNER_KEY, queryFn: ({ signal }) => api.partner(signal), staleTime: STALE_MS, enabled });
}

/** Accept the version the card showed; the locale is the portal language the terms were read in. */
export function useAcceptPartnerTerms() {
  const queryClient = useQueryClient();
  const { language } = useLanguage();
  return useMutation({
    mutationFn: (termsVersion: string) => api.acceptPartnerTerms({ termsVersion, locale: language, clientRelease: TERMS_CLIENT_RELEASE }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PARTNER_KEY }),
  });
}
