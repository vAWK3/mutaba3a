import type { LinkedRowModel } from '../../data/linkedPapers';

/** A paper's title as plain text (the polite live region). */
export function paperTitleText(t: (key: string) => string, kind: LinkedRowModel['kind'], number: string | null): string {
  if (!kind || kind === 'UNREAD' || (kind === 'OTHER' && !number)) return number ?? t('hosted.linkedDocs.untitled');
  return `${t(`hosted.receipts.kind.${kind}`)}${number ? ` ${number}` : ''}`;
}
