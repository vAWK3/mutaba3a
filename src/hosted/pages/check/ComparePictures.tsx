import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../../lib/i18n/core';
import { useDrawerFocus } from '../../../components/ui/drawer/useDrawerFocus';
import { CheckIcon, CloseIcon, SearchIcon } from '../../../components/icons/generated';
import type { BooksCheckComparison } from '../../api/client';
import type { CompareSide, Comparison } from '../../data/comparisonRules';
import { useReceipt, useReceiptDownload } from '../../data/receiptQueries';
import { ReceiptPreview } from '../../components/ReceiptPreview';

/**
 * MUT-2819: the pictures of a comparison. An expense and its receipt share theirs across both columns; two expenses or
 * two documents have one column each, «No photo» on the side without any. A press opens them large and closing returns
 * to the comparison with the choices kept. An unticked one says it will be deleted.
 */

type Picture = BooksCheckComparison['pictures'][number];

export function PictureThumb({ profileId, picture }: { profileId: string; picture: Picture }) {
  const { t } = useLanguage();
  const isPdf = picture.mimeType === 'application/pdf';
  const download = useReceiptDownload(profileId, picture.id, 'attachment', picture.hasPreview && !isPdf);
  const retried = useRef(false);
  if (isPdf) return <span className="hp-cmp-pdf">{t('hosted.receipts.pdf')}</span>;
  if (!download.data) return <span className="hp-cmp-pdf" />;
  return (
    <img
      src={download.data.url}
      alt=""
      onLoad={() => {
        retried.current = false;
      }}
      onError={() => {
        // An expired URL: one more, then the tile stays blank.
        if (retried.current) return;
        retried.current = true;
        void download.refetch();
      }}
    />
  );
}

export function ComparePictures({ profileId, comparison, removed, canTick, disabled, labelOf, onToggle }: { profileId: string; comparison: Comparison; removed: readonly string[]; canTick: boolean; disabled: boolean; labelOf: (side: CompareSide) => string; onToggle: (id: string) => void }) {
  const { t } = useLanguage();
  const [viewing, setViewing] = useState<string | null>(null);
  const { compare, sides, kind } = comparison;
  const card = (picture: Picture, label: string) => {
    const gone = removed.includes(picture.id);
    return (
      <div key={picture.id} className="hp-cmp-picture" data-off={gone ? 'true' : undefined} data-on={canTick && !gone ? 'true' : undefined}>
        <button type="button" className="hp-cmp-picture-open" aria-label={label} disabled={!picture.hasPreview} onClick={() => setViewing(label)}>
          <PictureThumb profileId={profileId} picture={picture} />
          <span className="hp-cmp-zoom" aria-hidden="true">
            <SearchIcon size={16} />
          </span>
        </button>
        {canTick && (
          <button type="button" role="checkbox" className="hp-cmp-tick" aria-checked={!gone} aria-label={t('hosted.booksCheck.compare.keepPicture')} disabled={disabled} onClick={() => onToggle(picture.id)}>
            <span aria-hidden="true">{!gone && <CheckIcon size={18} />}</span>
          </button>
        )}
        {gone && <span className="hp-cmp-gone">{t('hosted.booksCheck.compare.deleted')}</span>}
      </div>
    );
  };
  const none = (key: string) => (
    <div key={key} className="hp-cmp-none">
      {t('hosted.booksCheck.cause.R13')}
    </div>
  );
  return (
    <>
      {kind === 'expense-receipt' ? (
        <div className="hp-cmp-shared">{compare.pictures.length > 0 ? compare.pictures.map((p) => card(p, labelOf(sides[1]))) : none('none')}</div>
      ) : (
        sides.map((side) => {
          const mine = compare.pictures.filter((p) => side.pictureIds.includes(p.id));
          return (
            <div key={side.id} className="hp-cmp-column">
              {mine.length > 0 ? mine.map((p) => card(p, labelOf(side))) : none(side.id)}
            </div>
          );
        })
      )}
      {viewing !== null && <PictureViewer profileId={profileId} pictures={compare.pictures.filter((p) => p.hasPreview)} label={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function PictureViewer({ profileId, pictures, label, onClose }: { profileId: string; pictures: readonly Picture[]; label: string; onClose: () => void }) {
  const { t } = useLanguage();
  const panel = useRef<HTMLDivElement>(null);
  const { onKeyDown } = useDrawerFocus(panel);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return createPortal(
    <div ref={panel} className="hp-cmp-viewer" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown}>
      <button type="button" className="hp-cmp-viewer-close" aria-label={t('hosted.booksCheck.compare.closeReceipt')} onClick={onClose}>
        <CloseIcon size={22} />
      </button>
      <div className="hp-cmp-viewer-body">
        {pictures.map((picture) => (
          <LargePicture key={picture.id} profileId={profileId} id={picture.id} />
        ))}
      </div>
    </div>,
    document.body,
  );
}

function LargePicture({ profileId, id }: { profileId: string; id: string }) {
  const receipt = useReceipt(profileId, id);
  return receipt.data ? <ReceiptPreview profileId={profileId} receipt={receipt.data} /> : null;
}
