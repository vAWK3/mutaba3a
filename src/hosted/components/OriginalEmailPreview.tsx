import { useRef } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { BrandLoader } from '../../components/brand/BrandLoader';
import { useReceiptOriginalEmail } from '../data/receiptQueries';

/**
 * MUT-1143: the original email behind a receipt that came by email, in the review's preview pane, with Back to the
 * receipt. The server draws it as a text-only PDF (nothing in it loads or runs), so it is shown like a PDF receipt.
 * A URL that has expired by the time it loads is fetched again once.
 */
export interface OriginalEmailPreviewProps {
  profileId: string;
  receiptId: string;
  onBack: () => void;
}

export function OriginalEmailPreview({ profileId, receiptId, onBack }: OriginalEmailPreviewProps) {
  const { t } = useLanguage();
  const file = useReceiptOriginalEmail(profileId, receiptId);
  const retried = useRef(false);
  const url = file.data?.url;
  const title = t('hosted.emailIn.originalEmail');
  return (
    <figure className="hp-receipt-preview" aria-label={title} data-testid="receipt-original-email">
      <div className="hp-receipt-preview-toolbar">
        <button type="button" className="hp-link-button" onClick={onBack} data-testid="receipt-original-back">
          {t('hosted.emailIn.originalBack')}
        </button>
        <bdi className="hp-receipt-preview-name">{title}</bdi>
      </div>
      <div className="hp-receipt-preview-frame">
        {file.isError ? (
          <p className="hp-muted" role="alert">
            {t('hosted.receipts.errors.previewFailed')}
          </p>
        ) : !url ? (
          <div className="loading loading--section">
            <BrandLoader size={40} />
          </div>
        ) : (
          <iframe
            src={url}
            title={title}
            className="hp-receipt-pdf"
            onError={() => {
              if (retried.current) return;
              retried.current = true;
              void file.refetch();
            }}
          />
        )}
      </div>
    </figure>
  );
}
