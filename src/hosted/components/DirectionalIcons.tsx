import { BudgetIcon, BudgetRtlIcon, GeneralLedgerIcon, GeneralLedgerRtlIcon, PriceListIcon, PriceListRtlIcon, DeliveryNoteIcon, DeliveryNoteRtlIcon, OrderIcon, OrderRtlIcon, IssueDocumentIcon, IssueDocumentRtlIcon, QuoteIcon, QuoteRtlIcon, SuggestedIcon, SuggestedRtlIcon, TransactionInvoiceIcon, TransactionInvoiceRtlIcon, RepeatIcon, RepeatRtlIcon, MissingIcon, MissingRtlIcon, TruckIcon, TruckRtlIcon, FeesIcon, FeesRtlIcon } from '../../components/icons/generated';
import type { IconProps } from '../../components/icons/generated/types';
import { useDirection } from '../../lib/i18n/core';

/** MUT-2141 (Claude Design, MUT-2132): the icons that have their own right-to-left drawing, picked by the reading direction. */
export function IssueDocumentGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <IssueDocumentRtlIcon {...props} /> : <IssueDocumentIcon {...props} />;
}

export function QuoteGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <QuoteRtlIcon {...props} /> : <QuoteIcon {...props} />;
}

export function TransactionInvoiceGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <TransactionInvoiceRtlIcon {...props} /> : <TransactionInvoiceIcon {...props} />;
}

export function SuggestedGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <SuggestedRtlIcon {...props} /> : <SuggestedIcon {...props} />;
}

/** MUT-2171 (Claude Design, MUT-2133): the delivery note's icon, with its own right-to-left drawing. */
export function DeliveryNoteGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <DeliveryNoteRtlIcon {...props} /> : <DeliveryNoteIcon {...props} />;
}
/** MUT-2178 (epic MUT-2175): an order's icon, with its own right-to-left drawing. */
export function OrderGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <OrderRtlIcon {...props} /> : <OrderIcon {...props} />;
}
/** MUT-2217 (Claude Design, MUT-2005, pick A): the price list's icon, with its own right-to-left drawing. */
export function PriceListGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <PriceListRtlIcon {...props} /> : <PriceListIcon {...props} />;
}

/** MUT-2219 (Claude Design, MUT-2005, pick A): the repeat icon, with its own right-to-left drawing. */
export function RepeatGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <RepeatRtlIcon {...props} /> : <RepeatIcon {...props} />;
}

/** MUT-1288 (Claude Design, MUT-1277, pick A): the general ledger's icon, with its own right-to-left drawing. */
export function GeneralLedgerGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <GeneralLedgerRtlIcon {...props} /> : <GeneralLedgerIcon {...props} />;
}

/** MUT-1519 (Claude Design D1, MUT-1513, pick B): the budget's icon, with its own right-to-left drawing. */
export function BudgetGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <BudgetRtlIcon {...props} /> : <BudgetIcon {...props} />;
}

/** MUT-2540: the sidebar's Unassigned, Suppliers and Fees, mirrored in Arabic and Hebrew. */
export function MissingGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <MissingRtlIcon {...props} /> : <MissingIcon {...props} />;
}

export function TruckGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <TruckRtlIcon {...props} /> : <TruckIcon {...props} />;
}

export function FeesGlyph(props: IconProps) {
  return useDirection() === 'rtl' ? <FeesRtlIcon {...props} /> : <FeesIcon {...props} />;
}
