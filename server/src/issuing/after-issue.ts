import type { IsoDate } from '../dates.js';
import { hasPack, packFor } from '../jurisdictions/index.js';
import type { AfterIssueRules } from '../jurisdictions/il/after-issue.js';
import type { CustomerRecord, IssuedDocumentRecord, LedgerStore } from '../repositories/ports.js';
import { deriveStates } from './derive-states.js';
import { legalAmountsOf } from './legal-amounts.js';

/**
 * MUT-2799: the issued documents that still have no allocation number, by the country's rules (its layer's `afterIssue`;
 * none, and there is no such list). Never stored: the number is on the document or on a clearance added after it, and
 * "needs one" follows from the type, date, amounts and client.
 */
export interface MissingAllocation {
  document: IssuedDocumentRecord;
  /** The client's number as printed, else as kept on the client now. */
  customerTaxId: string | null;
}

export async function missingAllocations(
  store: Pick<LedgerStore, 'issuing' | 'receivables' | 'customers'>,
  rules: AfterIssueRules,
  organizationId: string,
  today: IsoDate,
  ids?: readonly string[],
): Promise<MissingAllocation[]> {
  const { documentTypes, minNetMinor, needs } = rules.allocation;
  const candidates = await store.issuing.allocationCandidates(organizationId, { docTypes: documentTypes, minNetMinor, ids });
  const customers = new Map<string, CustomerRecord | null>();
  const found: MissingAllocation[] = [];
  for (const document of candidates) {
    const printed = document.customer as { name?: unknown; taxId?: unknown; country?: unknown };
    if (typeof printed.name !== 'string') continue;
    let current: CustomerRecord | null = null;
    if (document.customerId) {
      if (!customers.has(document.customerId)) customers.set(document.customerId, await store.customers.getById(organizationId, document.customerId));
      current = customers.get(document.customerId) ?? null;
    }
    const taxId = (typeof printed.taxId === 'string' && printed.taxId) || current?.taxId || null;
    const country = (typeof printed.country === 'string' && printed.country) || current?.country || null;
    const legal = legalAmountsOf(document);
    if (needs({ docType: document.docType, documentDate: document.documentDate, currency: legal.currency, netMinor: legal.netMinor, vatMinor: legal.vatMinor, customer: { taxId, country, kind: current?.kind ?? 'PERSON' } })) found.push({ document, customerTaxId: taxId });
  }
  // A document fully credited since has nothing left to number.
  const cancelled = new Set((await deriveStates(store, organizationId, found.map((f) => f.document), today)).filter((s) => s.state.settlement === 'CANCELLED').map((s) => s.document.id));
  return found.filter((f) => !cancelled.has(f.document.id));
}

/** The country's after-issue rules, or null where it has none. */
export function afterIssueOf(country: string): AfterIssueRules | null {
  return hasPack(country) ? (packFor(country).afterIssue ?? null) : null;
}
