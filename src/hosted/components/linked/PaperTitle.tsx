import { useLanguage } from '../../../lib/i18n/core';
import type { LinkedRowModel } from '../../data/linkedPapers';

/** A paper's title: its kind and number (the number in mono, isolated). A number-less Other reads "Document". */
export function PaperTitle({ kind, number }: { kind: LinkedRowModel['kind']; number: string | null }) {
  const { t } = useLanguage();
  if (!kind || kind === 'UNREAD' || (kind === 'OTHER' && !number)) return <>{number ? <bdi dir="ltr" className="mono">{number}</bdi> : t('hosted.linkedDocs.untitled')}</>;
  return (
    <>
      {t(`hosted.receipts.kind.${kind}`)}
      {number && (
        <>
          {' '}
          <bdi dir="ltr" className="mono">
            {number}
          </bdi>
        </>
      )}
    </>
  );
}
