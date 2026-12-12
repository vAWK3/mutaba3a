import type { Currency, VendorSuggestion } from '../api/client';
import type { HostedExpenseFormValues } from '../components/expenseForm/useHostedExpenseForm';
import { HOSTED_CURRENCIES } from '../format/currencies';
import { vendorDefaultFills } from './vendorDefaults';

/** MUT-1031 (ADR-525): what a vendor pick puts in the expense form, and how one click takes it back. Pure. */
export type VendorPickValues = Pick<HostedExpenseFormValues, 'amount' | 'currency' | 'categoryId' | 'vatTreatment' | 'vatRate'>;
export type VendorPickFills = Partial<VendorPickValues>;

export interface VendorPickInput {
  vendor: VendorSuggestion;
  /** The profile's categories; a fill never names an archived or unknown one. */
  categories: ReadonlyArray<{ id: string; archived?: boolean }>;
  values: VendorPickValues;
  /** Fields the person (or a receipt) set: never replaced. */
  locked: { currency: boolean; vat: boolean; amount: boolean };
  firm: boolean;
  /** A new expense (not an edit, ADR-239 R4): currency, VAT and amount may fill. The category fills everywhere, as before. */
  prefillDefaults: boolean;
  /** The usual amount fills too: a chip, or a list row picked with nothing typed. */
  withAmount: boolean;
}

/** The category a vendor offers: the ranked suggestion, else its last one; never an archived one. */
export function offeredCategoryId(vendor: Pick<VendorSuggestion, 'suggestedCategoryId' | 'lastCategoryId'>, categories: VendorPickInput['categories']): string | null {
  for (const id of [vendor.suggestedCategoryId, vendor.lastCategoryId]) {
    const category = id ? categories.find((c) => c.id === id) : undefined;
    if (category && !category.archived) return category.id;
  }
  return null;
}

/** The form values a pick fills, only into empty, untouched fields. The usual amount brings its own currency. */
export function vendorPickFills({ vendor, categories, values, locked, firm, prefillDefaults, withAmount }: VendorPickInput): VendorPickFills {
  const fills: VendorPickFills = {};
  const categoryId = offeredCategoryId(vendor, categories);
  if (categoryId && !values.categoryId) fills.categoryId = categoryId;
  if (!prefillDefaults) return fills;
  Object.assign(fills, vendorDefaultFills({ currency: vendor.lastCurrency, vat: vendor.lastVat }, values, { currency: locked.currency, vat: locked.vat, category: true }, firm));
  const usual = vendor.usualAmount;
  const usualCurrency = usual ? HOSTED_CURRENCIES.find((c) => c === usual.currency) : undefined;
  if (withAmount && usual && usualCurrency && values.amount === '' && !locked.amount && (usualCurrency === values.currency || !locked.currency)) {
    fills.amount = usual.amount;
    if (usualCurrency !== values.currency) fills.currency = usualCurrency;
    else delete fills.currency;
  }
  return fills;
}

/** What one accepted vendor changed, to be undone together. */
export interface VendorAccept {
  vendorId: string;
  name: string;
  filled: VendorPickFills;
  /** The currency before the fill, which an undo restores. */
  previousCurrency: Currency;
}

/** The values an undo restores: only fields still holding what the accept put there; the person's later edits stay. */
export function undoVendorAccept(accept: VendorAccept, current: VendorPickValues): VendorPickFills {
  const back: VendorPickFills = {};
  const { filled } = accept;
  if (filled.categoryId !== undefined && current.categoryId === filled.categoryId) back.categoryId = '';
  if (filled.amount !== undefined && current.amount === filled.amount) back.amount = '';
  if (filled.currency !== undefined && current.currency === filled.currency) back.currency = accept.previousCurrency;
  if (filled.vatTreatment !== undefined && current.vatTreatment === filled.vatTreatment) {
    back.vatTreatment = '';
    back.vatRate = '';
  }
  return back;
}

/** The `data-autofill` list for what a click filled (hosted.css matches each word). */
export function autofillWords(filled: VendorPickFills): string {
  const words: string[] = [];
  if (filled.categoryId !== undefined) words.push('category');
  if (filled.amount !== undefined) words.push('amount');
  if (filled.currency !== undefined) words.push('currency');
  if (filled.vatTreatment !== undefined) words.push('vat');
  return words.join(' ');
}
