import { CreditNoteIcon, FileIcon, ReceiptIcon, TaxInvoiceIcon } from '../../../components/icons/generated';
import type { LinkedRowModel } from '../../data/linkedPapers';
import { DeliveryNoteGlyph, OrderGlyph } from '../DirectionalIcons';

/**
 * MUT-2200 (ux-refined §1.2 rule 5, where-it-sits.md): a Linked documents row's leading icon, from the custom set only.
 * Delivery note and Order have their own; Tax invoice, Receipt and Credit note use the set's; Other, unread, uploading and
 * the bill's own file use `file` (the plan's call: the generic file is the set's "a paper, kind not named").
 */
export function PaperKindGlyph({ kind }: { kind: LinkedRowModel['kind'] | undefined }) {
  switch (kind) {
    case 'DELIVERY_NOTE':
      return <DeliveryNoteGlyph size={20} className="hp-doc-icon" />;
    case 'ORDER':
      return <OrderGlyph size={20} className="hp-doc-icon" />;
    case 'TAX_INVOICE':
      return <TaxInvoiceIcon size={20} className="hp-doc-icon" />;
    case 'RECEIPT':
      return <ReceiptIcon size={20} className="hp-doc-icon" />;
    case 'CREDIT_NOTE':
      return <CreditNoteIcon size={20} className="hp-doc-icon hp-doc-icon--mirror" />;
    default:
      return <FileIcon size={20} className="hp-doc-icon" />;
  }
}
