import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, type DocumentTypeSetting, type IssuedDocType, type IssuingRules, type IssuingSettings } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { rulesKey } from './issuingRules';

/**
 * MUT-2171 (epic MUT-2133, ADR-639, Basel's pick C): the Document types switches and where the issue form offers each type.
 * The server reads the records and the person's switch; this file only reads its answer (`documentTypeSettings` in the
 * rules and the settings). No guessing lives here: a type is a chip, behind More types, or gone, as `offer` says.
 */
export type DocumentTypeOffer = DocumentTypeSetting['offer'];

type WithSettings = { documentTypeSettings?: DocumentTypeSetting[] } | undefined | null;

/** The switchable types and their state, in the server's order (empty while `delivery_notes` is off). */
export const documentTypeSettingsOf = (source: WithSettings): readonly DocumentTypeSetting[] => source?.documentTypeSettings ?? [];

/** Where the issue form offers this type; types the server does not list as switchable are offered as chips (as before). */
export function offerOf(rules: IssuingRules | undefined | null, type: IssuedDocType): DocumentTypeOffer {
  const row = documentTypeSettingsOf(rules?.rules).find((s) => s.type === type);
  return row ? row.offer : 'CHIP';
}

/** The types a form shows as chips: the allowed ones whose offer is CHIP, and the ones behind More types. */
export function splitByOffer(allowed: readonly IssuedDocType[], rules: IssuingRules | undefined | null): { chips: IssuedDocType[]; more: IssuedDocType[] } {
  const chips: IssuedDocType[] = [];
  const more: IssuedDocType[] = [];
  for (const type of allowed) {
    const offer = offerOf(rules, type);
    if (offer === 'CHIP') chips.push(type);
    else if (offer === 'MORE') more.push(type);
  }
  return { chips, more };
}

/** Whether the person may start a new document of this type (a hidden type is not offered anywhere, "Issue a similar document" included). */
export const typeOffered = (rules: IssuingRules | undefined | null, type: IssuedDocType): boolean => offerOf(rules, type) !== 'HIDDEN';

/** The event's `doc_type` words. */
const switchable = (type: IssuedDocType) => type.toLowerCase() as 'delivery_note';

/**
 * The owner's switch. The asked value shows while saving (the caller reads `variables`); on success the rules are read
 * again, so an open or next issue drawer follows at once.
 */
export function useSetDocumentType(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ type, on }: { type: 'DELIVERY_NOTE'; on: boolean; was: DocumentTypeSetting['source'] }) => api.patchIssuingSettings(profileId, { documentTypes: { [type]: on } }),
    onSuccess: (_settings: IssuingSettings, { type, on, was }) => {
      void trackPortal('document_types_setting_changed', { doc_type: switchable(type), on, was_source: was.toLowerCase() });
      void queryClient.invalidateQueries({ queryKey: rulesKey(profileId) });
    },
  });
}
