import { useEffect, useRef, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { ReceiptIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { useReceiptThumbnail } from '../../data/receiptQueries';
import type { ExpenseFirstReceipt } from '../../api/client';
import './documentFirst.css';

/** True once the element has been in view; at once where there is no IntersectionObserver. */
function useSeen<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  return [ref, seen];
}

/**
 * MUT-1664 (MUT-1650 D16): the receipt a list row shows, as its real thumbnail (the server-made WebP, loaded once the row
 * is in view). A receipt without a thumbnail (a 404 from the server) keeps the plain receipt mark.
 */
export function ExpenseThumb({ profileId, receipt }: { profileId: string; receipt: ExpenseFirstReceipt }) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  const thumbnail = useReceiptThumbnail(profileId, receipt.id, seen);
  const url = thumbnail.data?.url;
  return (
    <span ref={ref} className="hp-expense-thumb" aria-hidden="true" data-testid="expense-thumb">
      {url ? <img src={url} alt="" loading="lazy" /> : <ReceiptIcon size={16} />}
    </span>
  );
}

/** MUT-1664 (D17): a neutral Bill chip on an expense whose only document is a bill (a חשבונית עסקה, not proof of payment). */
export function BillChip({ receipt }: { receipt: ExpenseFirstReceipt | null | undefined }) {
  const { t } = useLanguage();
  if (receipt?.kind !== 'BILL') return null;
  return (
    <Badge variant="neutral" size="sm" data-testid="expense-bill-chip">
      {t('hosted.receipts.kind.BILL')}
    </Badge>
  );
}
