import type { ExpenseReceiptRecord, LedgerStore, Organization, ReceiptSuggestion, VendorRecord } from '../repositories/ports.js';
import { paymentAccountSummaryOf, vendorDefaults } from '../serializers.js';
import { isBusinessProfile } from '../personal-profile.js';

/**
 * MUT-303 (D6): the defaults of the saved vendor a To-review receipt points to: its read registration no. first, else
 * a name that is exactly one of a vendor's names. Worked out when the receipt is read and never written into
 * `suggested`: a currency stored there would re-read a total the reader stored without one (R1). Null for a filed
 * receipt, when nothing was read, or when nothing matches; `vat` is null off firm profiles (R10).
 * MUT-775: `categoryId` is the vendor's last category, only for a match by registration no. (D2) and only while that
 * category is live on this profile (D3); else null.
 */
export async function receiptVendorDefaults(store: LedgerStore, organization: Organization, receipt: ExpenseReceiptRecord) {
  if (receipt.expenseId) return null;
  const match = await matchedVendor(store, organization.id, receipt);
  if (!match) return null;
  const { vendor, byRegistration } = match;
  const { lastCurrency, lastVat } = vendorDefaults(vendor, isBusinessProfile(organization));
  const categoryId = byRegistration ? await liveCategoryId(store, organization.id, vendor.lastCategoryId) : null;
  return { vendorId: vendor.id, currency: lastCurrency, vat: lastVat, categoryId };
}

interface VendorMatch {
  vendor: VendorRecord;
  byRegistration: boolean;
}

async function matchedVendor(store: LedgerStore, organizationId: string, receipt: ExpenseReceiptRecord): Promise<VendorMatch | null> {
  const registration = receipt.suggested?.registrationNo?.value;
  const byRegistration = registration ? await store.vendors.findByRegistration(organizationId, registration) : null;
  if (byRegistration) return { vendor: byRegistration, byRegistration: true };
  const name = receipt.suggested?.vendorName?.value;
  const byName = name ? await store.vendors.findByName(organizationId, name) : null;
  return byName ? { vendor: byName, byRegistration: false } : null;
}

/**
 * MUT-1010: the stored suggestion as a client sees it: an AI-picked `categoryId` that is not a live category of this
 * profile now (archived since, or the receipt moved to another profile) is left out, so a client never prefills a dead one.
 */
export async function withLiveSuggestedCategory(store: LedgerStore, organizationId: string, suggested: ReceiptSuggestion | null): Promise<ReceiptSuggestion | null> {
  const picked = suggested?.categoryId;
  if (!suggested || !picked || (await liveCategoryId(store, organizationId, picked.value))) return suggested;
  const { categoryId: _dropped, ...rest } = suggested;
  void _dropped;
  return rest;
}

/** MUT-775 (D3): the category, when it is on this profile and not archived. */
async function liveCategoryId(store: LedgerStore, organizationId: string, categoryId: string | null): Promise<string | null> {
  if (!categoryId) return null;
  const category = await store.expenseCategories.getById(organizationId, categoryId);
  return category && category.archivedAt === null ? category.id : null;
}

/**
 * MUT-1792 (AC2): the profile's saved card whose last four digits the receipt's payments table printed, for a To-review
 * receipt that was not read as paid another way. Worked out when read, never written into `suggested` (the card may be
 * archived or added later). Null when no tail was read, none or more than one live card has it, or the receipt is filed.
 */
export async function suggestedPaymentAccount(store: LedgerStore, organizationId: string, receipt: ExpenseReceiptRecord) {
  const tail = receipt.suggested?.cardTail?.value;
  const method = receipt.suggested?.paidWith?.value;
  if (receipt.expenseId || !tail || (method !== undefined && method !== 'CARD')) return null;
  const card = await store.paymentAccounts.findByTail(organizationId, 'CARD', tail);
  return card ? paymentAccountSummaryOf(card) : null;
}
