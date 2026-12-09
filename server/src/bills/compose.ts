import { assertIsoDate, assertNotAbsurdDate, assertNotTooOld, validationError } from '../agreements/compose.js';
import { compareIsoDates, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { isBusinessProfile } from '../personal-profile.js';
import { assertCategoryChoosable, parseExpenseAmount } from '../expenses/compose.js';
import { expenseVat, storedExpenseVat, type ExpenseVatInput } from '../expenses/vat.js';
import { formatMoney, type Currency } from '../money.js';
import type { BillAllocationRefusal, BillRecord, CreateBillInput, LedgerStore, Organization, UpdateBillPatch } from '../repositories/ports.js';
import type { VendorDetails } from '../schemas.js';

/**
 * MUT-308 (ADR-360): a request's body turned into a bill write, and the refusals the routes answer with. Every check
 * that needs no lock runs here, before the store's transaction; the store re-checks what a concurrent write could change.
 */

/**
 * MUT-1448 (ADR-480, amends ADR-360 d1): bills are on every business profile (a firm, an owned Business profile, an
 * operator's firm); a person's Personal profile keeps expenses only and answers 409 CONFLICT, reason NOT_A_BUSINESS.
 * Who may write them is still the matrix's and, on a firm, MUT-305's role table.
 */
export function assertBusinessProfile(organization: Pick<Organization, 'personalOwnerUserId' | 'profileType'>): void {
  if (!isBusinessProfile(organization)) throw new ApiError('CONFLICT', 'Bills are for business profiles', { reason: 'NOT_A_BUSINESS' });
}

export interface BillWriteBody {
  vendor?: string | undefined;
  vendorDetails?: VendorDetails | undefined;
  currency?: Currency | undefined;
  amount?: string | undefined;
  vat?: ExpenseVatInput | null | undefined;
  issueDate?: string | undefined;
  dueDate?: string | undefined;
  title?: string | null | undefined;
  reference?: string | null | undefined;
  categoryId?: string | null | undefined;
  notes?: string | null | undefined;
}

/** A bill date: valid, within ten years either way of the profile's today (as an expense's, MUT-227/392). */
export function billDate(value: string, today: IsoDate, field: 'issueDate' | 'dueDate'): IsoDate {
  const date = assertIsoDate(value, field);
  assertNotAbsurdDate(date, today, field);
  assertNotTooOld(date, today, field);
  return date;
}

/** Trimmed, null when blank or absent-as-null; undefined stays undefined (a PATCH leaving it alone). */
function text(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function assertDueAfterIssue(issueDate: IsoDate, dueDate: IsoDate): void {
  if (compareIsoDates(dueDate, issueDate) < 0) throw validationError('DUE_BEFORE_ISSUE', 'The due date is before the issue date', { field: 'dueDate' });
}

/** The vendor a bill names: resolved (or created) as a vendor of the profile, exactly as an expense's (MUT-254). */
export async function resolveBillVendor(store: LedgerStore, organizationId: string, typed: string | undefined, details: VendorDetails | undefined, at: Date): Promise<{ vendor: string; vendorId: string }> {
  const name = (typed ?? '').trim();
  if (name === '') throw validationError('VENDOR_REQUIRED', 'A bill names its vendor', { field: 'vendor' });
  const resolved = await store.vendors.resolve({ organizationId, name, registrationNo: details?.registrationNo ?? null, phone: details?.phone ?? null, email: details?.email ?? null }, at);
  if (!resolved) throw validationError('VENDOR_REQUIRED', 'A bill names its vendor', { field: 'vendor' });
  return { vendor: name, vendorId: resolved.id };
}

export async function prepareBillCreate(store: LedgerStore, organization: Organization, userId: string, today: IsoDate, body: BillWriteBody & { currency: Currency; amount: string; issueDate: string; dueDate: string; receiptId?: string | undefined }, at: Date): Promise<CreateBillInput> {
  const grossMinor = parseExpenseAmount(body.amount, body.currency);
  const issueDate = billDate(body.issueDate, today, 'issueDate');
  const dueDate = billDate(body.dueDate, today, 'dueDate');
  assertDueAfterIssue(issueDate, dueDate);
  const vat = expenseVat(grossMinor, body.vat);
  if (body.categoryId) await assertCategoryChoosable(store, organization.id, body.categoryId);
  const vendor = await resolveBillVendor(store, organization.id, body.vendor, body.vendorDetails, at);
  return {
    organizationId: organization.id,
    ...vendor,
    currency: body.currency,
    grossMinor,
    ...vat,
    issueDate,
    dueDate,
    title: text(body.title) ?? null,
    reference: text(body.reference) ?? null,
    notes: text(body.notes) ?? null,
    categoryId: body.categoryId ?? null,
    createdByUserId: userId,
    receiptId: body.receiptId ?? null,
  };
}

/**
 * A PATCH: only what was sent. A currency moves only with its amount (as an expense's, ADR-096); a new amount or VAT
 * re-splits the VAT, keeping the bill's own treatment and rate when `vat` is absent. Dates are checked only when they
 * change. Whether a money field may change at all (B308-11) is the store's call, under the lock.
 */
export async function prepareBillPatch(store: LedgerStore, organizationId: string, existing: BillRecord, today: IsoDate, body: BillWriteBody, at: Date): Promise<UpdateBillPatch> {
  const patch: UpdateBillPatch = {};
  if (body.currency !== undefined && body.amount === undefined && body.currency !== existing.currency) throw validationError('AMOUNT_REQUIRED', 'A currency changes only together with its amount', { field: 'amount' });
  const currency = (body.currency ?? existing.currency) as Currency;
  if (body.amount !== undefined) {
    patch.grossMinor = parseExpenseAmount(body.amount, currency);
    if (body.currency !== undefined) patch.currency = body.currency;
  }
  if (body.amount !== undefined || body.vat !== undefined) {
    const gross = patch.grossMinor ?? existing.grossMinor;
    Object.assign(patch, expenseVat(gross, body.vat === undefined ? storedExpenseVat(existing) : body.vat));
  }
  const issueDate = body.issueDate !== undefined && body.issueDate !== existing.issueDate ? billDate(body.issueDate, today, 'issueDate') : undefined;
  const dueDate = body.dueDate !== undefined && body.dueDate !== existing.dueDate ? billDate(body.dueDate, today, 'dueDate') : undefined;
  if (issueDate !== undefined) patch.issueDate = issueDate;
  if (dueDate !== undefined) patch.dueDate = dueDate;
  assertDueAfterIssue(issueDate ?? existing.issueDate, dueDate ?? existing.dueDate);
  for (const field of ['title', 'reference', 'notes'] as const) {
    const value = text(body[field]);
    if (value !== undefined) patch[field] = value;
  }
  if (body.categoryId !== undefined) {
    if (body.categoryId && body.categoryId !== existing.categoryId) await assertCategoryChoosable(store, organizationId, body.categoryId);
    patch.categoryId = body.categoryId;
  }
  if (body.vendor !== undefined) Object.assign(patch, await resolveBillVendor(store, organizationId, body.vendor, body.vendorDetails, at));
  return patch;
}

/** A store's allocation refusal as the 422 the route answers, amounts in the payment's currency. */
export function allocationRefusal(error: BillAllocationRefusal, currency: Currency): ApiError {
  const details: Record<string, unknown> = { reason: error.reason };
  if (error.billId !== undefined) details.billId = error.billId;
  if (error.outstandingMinor !== undefined) details.outstanding = formatMoney({ minor: error.outstandingMinor, currency });
  if (error.excessMinor !== undefined) details.excess = formatMoney({ minor: error.excessMinor, currency });
  return new ApiError('VALIDATION_FAILED', ALLOCATION_MESSAGES[error.reason], details);
}

const ALLOCATION_MESSAGES: Record<BillAllocationRefusal['reason'], string> = {
  AMOUNT_INVALID: 'A payment amount must be greater than zero',
  ALLOCATION_DUPLICATE: 'A bill is named twice',
  BILL_NOT_FOUND: 'No such bill on this profile',
  BILL_NOT_OPEN: 'This bill is already paid',
  BILL_VENDOR_MISMATCH: 'One payment pays one vendor’s bills',
  CURRENCY_MISMATCH: 'The bill is in another currency',
  ALLOCATION_EXCEEDS_OUTSTANDING: 'More than the bill still owes',
  ALLOCATION_EXCEEDS_PAYMENT: 'The allocations add up to more than the payment',
  PAYMENT_NOT_FULLY_ALLOCATED: 'The allocations must add up to the payment amount',
};
