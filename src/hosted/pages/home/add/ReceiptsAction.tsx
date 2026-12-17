import { useId } from 'react';
import { ReceiptIcon } from '../../../../components/icons/generated';
import { useLanguage } from '../../../../lib/i18n/core';
import { ReceiptDropZone } from '../ReceiptDropZone';

/**
 * MUT-2090 (`ux.md` 3.1 2b): the Add receipt card: icon, title, what it is for, then the drop zone with Choose file (and
 * Take a photo where the pointer is coarse). The zone, the upload rules and the scan-limit notice are `ReceiptDropZone`'s.
 */
export function ReceiptsAction({ profileId }: { profileId: string }) {
  const { t } = useLanguage();
  const titleId = useId();
  return (
    <div className="hp-home-action" role="group" aria-labelledby={titleId} data-testid="home-add-receipt">
      <header className="hp-home-action-head">
        <ReceiptIcon size={20} className="hp-home-action-icon" />
        <h3 id={titleId} className="hp-home-action-title">
          {t('hosted.home.add.receipt')}
        </h3>
      </header>
      <p className="hp-home-action-why">{t('hosted.home.add.receiptWhy')}</p>
      <ReceiptDropZone profileId={profileId} />
    </div>
  );
}
