import { composeDocument } from '../../issuing/compose.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import type { IssueDocumentInput, LedgerStore, QuoteConversionInput } from '../ports.js';

/** A profile with one customer, issuing quotes and what is made from them, for the quote store contracts (MUT-1975, MUT-2545). */
export const unique = () => Math.random().toString(36).slice(2, 10);
export const at = (ms: number) => new Date(Date.UTC(2026, 11, 14, 10, 0, 0, ms));

export async function quoteWorld(store: LedgerStore) {
  const org = await store.organizations.create({ name: 'Quotes', slug: `quotes-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const { user } = await store.users.create({ email: `q-${unique()}@firm.ps`, displayName: 'Basel', passwordHash: 'x', locale: 'en', organizationId: org.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
  const customer = await store.customers.create({ organizationId: org.id, name: 'Acme', email: null, phone: null, notes: null }, at(0));
  let clock = 1;
  const input = (over: Partial<IssueDocumentInput> & { amount?: number } = {}): IssueDocumentInput => {
    const { amount = 10_000, ...rest } = over;
    const docType = over.docType ?? 'QUOTE';
    return {
      organizationId: org.id,
      docType,
      documentDate: '2026-12-14',
      currency: 'ILS',
      composed: composeDocument({ pack: IL_PACK, docType, currency: 'ILS', documentDate: '2026-12-14', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: true, lines: [{ description: 'Job', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: BigInt(amount * 100), discountMinor: 0n }] }),
      issuer: { legalName: 'Barmajiyat Ltd.', vatId: '123456789', dealerType: 'COMPANY' },
      customerId: customer.id,
      customer: { name: 'Acme' },
      language: 'he',
      style: 'PROFESSIONAL',
      ink: 'BLACK',
      notes: null,
      dueDate: null,
      validUntil: docType === 'QUOTE' ? '2027-01-13' : null,
      originalId: null,
      payment: null,
      appliesToDocumentId: null,
      fromEntry: null,
      allocationNumber: null,
      titlePrefix: 'מסמך',
      coreVersion: '1.0.0',
      jurisdiction: 'IL',
      jurisdictionPackVersion: '1.3.0',
      createdByUserId: user.id,
      requestKey: `key-${unique()}`,
      requestId: null,
      ...rest,
    };
  };
  const issue = async (over: Partial<IssueDocumentInput> & { amount?: number } = {}) => store.issuing.issue(input(over), at((clock += 1)));
  const issued = async (over: Partial<IssueDocumentInput> & { amount?: number } = {}) => {
    const r = await issue(over);
    if (r.kind !== 'issued') throw new Error(`expected issued, got ${r.kind}`);
    return r.document;
  };
  const share = (quoteId: string, over: Partial<QuoteConversionInput> = {}): QuoteConversionInput => ({ quoteId, mode: 'PERCENT', percentBasisPoints: 6000, amountMinor: null, expectedConvertedMinor: 0n, amended: false, outcome: 'AS_QUOTED', note: null, ...over });
  return { org, userId: user.id, customerId: customer.id, issue, issued, share };
}
