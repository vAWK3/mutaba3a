import { useLanguage } from '../../../lib/i18n/core';
import type { ReceiptDocumentKind } from '../../api/client';

/** MUT-1421: the kinds a person can pick, and «none of these». Order is the menu's. */
const DOCUMENT_KINDS: readonly ReceiptDocumentKind[] = ['RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'CREDIT_NOTE', 'OTHER'];

/**
 * MUT-1421: what the reader (or the person) says a scan is, as a chip that is one tap from a correction: a bill (חשבונית עסקה)
 * is a request to pay, a receipt is proof of payment. A native menu, so it is keyboard and screen-reader complete and RTL by
 * the platform; 44 px tall. Shown only where a kind was read.
 */
export function DocumentKindChip({ kind, disabled, onChange }: { kind: ReceiptDocumentKind; disabled?: boolean; onChange: (next: ReceiptDocumentKind) => void }) {
  const { t } = useLanguage();
  return (
    <select className="hp-review-kind" value={kind} disabled={disabled} aria-label={t('hosted.receipts.kind.label')} onChange={(e) => onChange(e.target.value as ReceiptDocumentKind)}>
      {DOCUMENT_KINDS.map((value) => (
        <option key={value} value={value}>
          {t(`hosted.receipts.kind.${value}`)}
        </option>
      ))}
    </select>
  );
}
