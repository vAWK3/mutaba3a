import { useT } from '../../../lib/i18n/core';
import type { OwnDocument } from '../../data/askedRules';

export function useDocTitle() {
  const t = useT();
  return (doc: OwnDocument) => doc.name ?? t(`hosted.docRequests.type.${doc.documentType}`);
}
