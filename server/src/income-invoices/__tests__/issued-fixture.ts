import { composeDocument } from '../../issuing/compose.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import type { IssuedDocumentRecord, LedgerStore } from '../../repositories/ports.js';

/**
 * MUT-507 slice 4 (tests only): MTB3A issues a document for an entry already recorded (`fromEntry`), so the matcher
 * sees it as documented: a tax invoice for an Owed, a receipt for a payment.
 */
export async function documentEntry(
  store: LedgerStore,
  input: { organizationId: string; customerId: string; userId: string; entry: { kind: 'receivable' | 'payment'; id: string }; amountMinor: bigint; at: Date },
): Promise<IssuedDocumentRecord> {
  const docType = input.entry.kind === 'receivable' ? 'TAX_INVOICE' : 'RECEIPT';
  const documentDate = '2026-12-01';
  const result = await store.issuing.issue(
    {
      organizationId: input.organizationId,
      docType,
      documentDate,
      currency: 'ILS',
      composed: composeDocument({
        pack: IL_PACK,
        docType,
        currency: 'ILS',
        documentDate,
        dealerType: 'COMPANY',
        documentDiscountMinor: 0n,
        pricesIncludeVat: true,
        lines: [{ description: 'Work', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: input.amountMinor, discountMinor: 0n }],
      }),
      issuer: { legalName: 'Shop Ltd.', vatId: '123456789', dealerType: 'COMPANY' },
      customerId: input.customerId,
      customer: { name: 'Client' },
      language: 'he',
      style: 'PROFESSIONAL',
      ink: 'BLACK',
      notes: null,
      dueDate: '2026-12-31',
      originalId: null,
      payment: docType === 'RECEIPT' ? { method: 'BANK', reference: null, receivedOn: documentDate } : null,
      appliesToDocumentId: null,
      fromEntry: input.entry,
      allocationNumber: null,
      titlePrefix: docType === 'RECEIPT' ? 'קבלה' : 'חשבונית מס',
      coreVersion: '1.0.0',
      jurisdiction: 'IL',
      jurisdictionPackVersion: '1.0.0',
      createdByUserId: input.userId,
      requestKey: `doc-${input.entry.id}`,
      requestId: null,
    },
    input.at,
  );
  if (result.kind !== 'issued') throw new Error(`expected issued, got ${result.kind}`);
  return result.document;
}
