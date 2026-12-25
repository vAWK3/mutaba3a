import { useCallback } from 'react';
import { useLanguage } from '../../../../lib/i18n/core';

/** A requested document's name: the office's own words, or the built-in document's. */
export function useDocumentName() {
  const { t } = useLanguage();
  return useCallback((doc: { documentType: string; name: string | null }) => doc.name ?? t(`hosted.docRequests.type.${doc.documentType}`), [t]);
}
