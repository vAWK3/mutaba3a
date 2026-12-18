import { type HostedProfile, type ListExportRequest } from '../../api/client';
import { isSubmitter } from '../../data/roleAccess';
import { useIsLocalMode } from '../../session/mode';
import { useMeOrNull } from '../../session/me';

export type ExportFilters = Record<string, string | number | boolean | readonly string[] | undefined>;

/** The export is where the Export section is: signed in, a business profile, not a submitter, LIST_EXPORT on for this person. */
export function useListExportAvailable(profile: HostedProfile): boolean {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  const personal = profile.isPersonalDefault || profile.type === 'PERSONAL';
  return !local && !personal && !isSubmitter(profile) && me?.user.features?.includes('list_export') === true;
}

/** What the list's route takes: the filters as the screen sends them, without the empty ones and without paging. */
export function exportFilters(filters: ExportFilters): ListExportRequest['filters'] {
  const out: ListExportRequest['filters'] = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === '' || key === 'limit' || key === 'cursor' || key === 'count') continue;
    out[key] = Array.isArray(value) ? [...(value as readonly string[])] : (value as string | number | boolean);
  }
  return out;
}

