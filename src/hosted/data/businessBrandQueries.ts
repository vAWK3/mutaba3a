import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, apiErrorReason, type BusinessBrand, type BusinessBrandUpdate } from '../api/client';
import { profileKey } from '../session/me';
import { issuerKey, setupKey } from './issuingQueries';

/**
 * MUT-1883 (ADR-542): the business profile as one record (GET /v1/business-brand) and its brand's own fields (PUT). The
 * contacts, letterhead and images keep their issuer routes (issuingQueries); every save there re-reads this record too,
 * so the tabs' missing marks and the one `next` suggestion follow.
 */
export const brandKey = (profileId: string) => profileKey(profileId, 'business-brand');

export function useBusinessBrand(profileId: string, enabled = true) {
  return useQuery({ queryKey: brandKey(profileId), queryFn: ({ signal }) => api.businessBrand(profileId, signal), enabled });
}

/** The record, the setup and the issuer details again: what one branding save can change on the page. */
export function useBrandRefresh(profileId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: brandKey(profileId) });
    void queryClient.invalidateQueries({ queryKey: setupKey(profileId) });
  };
}

/** The brand's own fields. A 409 VERSION_MISMATCH re-reads the record, so the next save carries the current version. */
export function useSaveBusinessBrand(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ version, body }: { version: number; body: BusinessBrandUpdate }) => api.saveBusinessBrand(profileId, version, body),
    onSuccess: (brand: BusinessBrand) => {
      queryClient.setQueryData(brandKey(profileId), brand);
      void queryClient.invalidateQueries({ queryKey: setupKey(profileId) });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: brandKey(profileId) });
        void queryClient.invalidateQueries({ queryKey: issuerKey(profileId) });
      }
    },
  });
}

/** The words for a refused branding save: the import still running, a stale version, Business details still empty (the contacts save through the issuer details, 409), a non-partner, anything else. */
export function brandSaveErrorKey(error: unknown): string | null {
  if (!error) return null;
  const reason = error instanceof ApiError ? apiErrorReason(error) : null;
  if (reason === 'BRAND_IMPORT_PENDING') return 'hosted.branding.importPending';
  if (reason === 'VERSION_MISMATCH') return 'hosted.invoicing.changedElsewhere';
  if (reason === 'ISSUING_SETUP_INCOMPLETE') return 'hosted.invoicing.defaults.needsDetails';
  if (error instanceof ApiError && error.status === 403) return 'hosted.branding.readOnly';
  return 'hosted.invoicing.saveFailed';
}

/** The field a 422 names: the route's `details.field`, or the validator's first issue path (`socialLinks.linkedin`). */
export function refusedField(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 422) return null;
  const details = error.details as unknown;
  if (Array.isArray(details)) {
    const path = (details[0] as { path?: unknown } | undefined)?.path;
    return Array.isArray(path) && path.length > 0 ? path.join('.') : null;
  }
  const field = (details as { field?: unknown } | null)?.field;
  return typeof field === 'string' ? field : null;
}
