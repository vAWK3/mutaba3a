import { useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { ExpenseFormFieldsLabels } from '../../../components/expenses/ExpenseFormFields';
import { expenseFormFieldsSchema } from '../../../components/expenses/expenseFormSchema';
import { useLanguage } from '../../../lib/i18n/core';
import { currencyExponent } from '../../../lib/utils';
import type { CreateExpenseRequest, Expense, ExpenseCategory } from '../../api/client';
import type { ChequeDraft, ChequeErrors } from '../cheques/chequeForm';
import { basisPointsToPercent, percentToBasisPoints, VAT_TREATMENTS } from '../../lib/expenseVat';
import { useExpenseCategories } from '../../data/expenseQueries';
import { PAID_ANSWERS } from '../../data/paidHow';
import { accountKindOf } from '../../data/paymentAccountRules';
import { HOSTED_CURRENCIES } from '../../format/currencies';
import { todayInZone, todayLocalISO } from '../../format/dates';
import { useMatterCascade } from '../useMatterCascade';
import { usePendingPicks } from '../usePendingPicks';
import type { ExpenseErrorLabels } from '../expenseApiErrors';
import { useRefusalText } from '../pausedRefusal';

/**
 * The hosted expense form's state, shared by the expense drawer and the receipt review page (MUT-260 D6): schema,
 * defaults, labels, error labels, the client ↔ matter cascade and the pending-picks guard. Extracted from
 * ExpenseDrawer unchanged; `HostedExpenseFields` is the body that renders it.
 */

// The shared schema caps currency at USD/ILS/EUR and its amount field has no
// precision check -- this widens currency to JOD (MUT-140 scoped that out of
// the portal; the server already accepts JOD on every money-typed endpoint,
// see server/src/money.ts) and replaces the fixed 2-decimal DECIMAL_AMOUNT
// regex with a currency-aware check, since JOD needs 3.
export const hostedExpenseSchema = expenseFormFieldsSchema
  .extend({
    currency: z.enum(HOSTED_CURRENCIES),
    amount: z.string().min(1, 'hosted.income.errors.amountRequired'),
    vendor: z.string().optional(),
    clientId: z.string().optional(),
    projectId: z.string().optional(),
    // MUT-302 (ADR-231): '' = no VAT recorded. The rate is a typed percent, required for Standard only.
    vatTreatment: z.union([z.literal(''), z.enum(VAT_TREATMENTS)]),
    vatRate: z.string(),
    // MUT-557 (ADR-246): '' = none. Spaces and dashes are allowed, as invoices print it; nine digits otherwise.
    allocationNumber: z.string(),
    // MUT-1420 (ADR-481): how it was paid; '' = no answer (Later).
    paidWith: z.union([z.literal(''), z.enum(PAID_ANSWERS)]).optional(),
    // MUT-1473: the card or bank account that paid; '' = none named (the server takes the kind's default).
    paymentAccountId: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.allocationNumber.trim() && allocationDigits(data.allocationNumber) === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: ALLOCATION_NUMBER_INVALID, path: ['allocationNumber'] });
    }
    if (data.vatTreatment === 'STANDARD_RATED' && percentToBasisPoints(data.vatRate) === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: data.vatRate.trim() ? VAT_RATE_INVALID : VAT_RATE_REQUIRED, path: ['vatRate'] });
    }
    if (!data.amount) return;
    const exponent = currencyExponent(data.currency);
    const decimalAmount = new RegExp(`^\\d+(\\.\\d{1,${exponent}})?$`);
    if (!decimalAmount.test(data.amount)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'hosted.expenses.errors.amountInvalid', path: ['amount'] });
    }
  });

export type HostedExpenseFormValues = z.infer<typeof hostedExpenseSchema>;

/** The VAT rate's schema messages: codes the VAT row turns into its own words. */
export const VAT_RATE_REQUIRED = 'vatRateRequired';
export const VAT_RATE_INVALID = 'vatRateInvalid';
/** MUT-557: the allocation number's schema message, worded by its row. */
export const ALLOCATION_NUMBER_INVALID = 'allocationNumberInvalid';

/** MUT-557 (D1): spaces, dashes and a pasted PDF's direction marks out (the server's `readAllocationDigits`). */
const ALLOCATION_SEPARATORS = /[\s\-\u2010-\u2015\u2212\uFE63\uFF0D\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** MUT-557 (D1): separators out, then exactly nine digits (the server's `normalizeAllocationNumber`); else null. */
export function allocationDigits(text: string): string | null {
  const digits = text.replace(ALLOCATION_SEPARATORS, '');
  return /^[0-9]{9}$/.test(digits) ? digits : null;
}

type ExpenseVatInput = NonNullable<CreateExpenseRequest['vat']>;

export function emptyExpenseValues(timezone?: string): HostedExpenseFormValues {
  return {
    amount: '',
    currency: 'USD',
    // MUT-133 D5: the profile's calendar day when the list passes its zone (R3).
    occurredAt: timezone ? todayInZone(timezone) : todayLocalISO(),
    title: '',
    vendor: '',
    clientId: '',
    projectId: '',
    categoryId: '',
    notes: '',
    vatTreatment: '',
    vatRate: '',
    allocationNumber: '',
    paidWith: '',
    paymentAccountId: '',
  };
}

/** The form's VAT as the API takes it (MUT-302): null for none; the other treatments send a 0 rate (stored as 0). */
export function vatInputOf(values: Pick<HostedExpenseFormValues, 'vatTreatment' | 'vatRate'>): ExpenseVatInput | null {
  if (!values.vatTreatment) return null;
  return { treatment: values.vatTreatment, rateBasisPoints: values.vatTreatment === 'STANDARD_RATED' ? (percentToBasisPoints(values.vatRate) ?? 0) : 0 };
}

/** An expense's VAT as form values: the treatment, and a Standard rate as its shortest percent. */
export function vatValuesOf(expense: Pick<Expense, 'vat'>): Pick<HostedExpenseFormValues, 'vatTreatment' | 'vatRate'> {
  const vat = expense.vat;
  if (!vat) return { vatTreatment: '', vatRate: '' };
  return { vatTreatment: vat.treatment, vatRate: vat.treatment === 'STANDARD_RATED' ? basisPointsToPercent(vat.rateBasisPoints) : '' };
}

/**
 * An edit's `vat` (MUT-302, D4): left out when unchanged, so the server keeps the treatment and rate (and re-splits a
 * new amount); null when removed; the new choice otherwise. "Changed" compares treatment and basis points, never the
 * typed text ("17.5" = "17.50", OV10). Only a firm profile's form shows VAT, so nothing else ever sends it.
 */
export function updateExpenseVat(existing: Pick<Expense, 'vat'>, values: HostedExpenseFormValues, options: { firm: boolean }): { vat?: ExpenseVatInput | null } {
  if (!options.firm) return {};
  const next = vatInputOf(values);
  const before = existing.vat ? { treatment: existing.vat.treatment, rateBasisPoints: existing.vat.rateBasisPoints } : null;
  const same = next === null ? before === null : before !== null && next.treatment === before.treatment && next.rateBasisPoints === before.rateBasisPoints;
  return same ? {} : { vat: next };
}

/**
 * MUT-557: an edit's `allocationNumber`, as `vat`: left out when unchanged, null when emptied. Firm profiles only (the
 * row shows beside VAT).
 */
export function updateExpenseAllocationNumber(existing: Pick<Expense, 'allocationNumber'>, values: HostedExpenseFormValues, options: { firm: boolean }): { allocationNumber?: string | null } {
  if (!options.firm) return {};
  const next = allocationDigits(values.allocationNumber);
  return next === (existing.allocationNumber ?? null) ? {} : { allocationNumber: next };
}

/**
 * MUT-277: an edit's money. Amount and currency travel together (the API takes a currency only with its amount,
 * 422 AMOUNT_REQUIRED) and only when one of them changed; left out, the server keeps both.
 */
export function updateExpenseMoney(existing: Pick<Expense, 'amount' | 'currency'>, values: Pick<HostedExpenseFormValues, 'amount' | 'currency'>): { amount?: string; currency?: HostedExpenseFormValues['currency'] } {
  if (values.amount === existing.amount && values.currency === existing.currency) return {};
  return { amount: values.amount, currency: values.currency };
}

/**
 * A new expense's body from the form: an empty optional field is left out (the drawer's create, the receipt's approve).
 * MUT-302 (OV1): `vat` only on a firm profile, so a suggestion's rate never saves hidden VAT on a personal one.
 */
export function createExpenseBody(values: HostedExpenseFormValues, options: { firm: boolean }): CreateExpenseRequest {
  const vat = options.firm ? vatInputOf(values) : null;
  const allocationNumber = options.firm ? allocationDigits(values.allocationNumber) : null;
  return {
    occurredOn: values.occurredAt,
    amount: values.amount,
    currency: values.currency,
    title: values.title || undefined,
    vendor: values.vendor || undefined,
    categoryId: values.categoryId || undefined,
    customerId: values.clientId || undefined,
    projectId: values.projectId || undefined,
    notes: values.notes || undefined,
    ...(vat ? { vat } : {}),
    ...(allocationNumber ? { allocationNumber } : {}),
    ...(values.paidWith ? { paidWith: values.paidWith } : {}),
    ...(values.paidWith && accountKindOf(values.paidWith) && values.paymentAccountId ? { paymentAccountId: values.paymentAccountId } : {}),
  };
}

export interface UseHostedExpenseFormOptions {
  profileId: string;
  /** The profile's IANA zone, for the default date (MUT-133 D5); the browser calendar when absent. */
  timezone?: string;
  /** Values over the empty form at mount (MUT-260: a receipt's suggestion). Later changes are the caller's `reset`. */
  initialValues?: Partial<HostedExpenseFormValues>;
  /** MUT-1827: the cheque the own-cheque card handed over (Record as a payment, An expense): the block opens on it. */
  initialCheque?: ChequeDraft[];
}

export interface HostedExpenseForm {
  form: UseFormReturn<HostedExpenseFormValues>;
  categories: ExpenseCategory[] | undefined;
  categoriesLoading: boolean;
  labels: ExpenseFormFieldsLabels;
  errorLabels: ExpenseErrorLabels;
  /** The client field's flash counter (useMatterCascade). */
  clientFlash: number;
  picks: ReturnType<typeof usePendingPicks>;
  /** MUT-1420: Not paid yet is a route, not a stored answer: the save makes a bill due on `dueOn`. */
  unpaid: { on: boolean; set: (on: boolean) => void; dueOn: string; setDueOn: (date: string) => void };
  /** MUT-1424: the one cheque an expense paid by cheque carries (the block under that answer), kept while another answer is shown. */
  cheque: { drafts: ChequeDraft[]; setDrafts: Dispatch<SetStateAction<ChequeDraft[]>>; errors: Record<string, ChequeErrors>; setErrors: (errors: Record<string, ChequeErrors>) => void; blockError: string | null; setBlockError: (key: string | null) => void };
  /** MUT-1031: the vendor a suggestion or the list put in the field, for `expense_recorded.payee_source`. */
  vendorOrigin: MutableRefObject<{ source: 'suggestion' | 'picked'; name: string } | null>;
}

export function useHostedExpenseForm({ profileId, timezone, initialValues, initialCheque }: UseHostedExpenseFormOptions): HostedExpenseForm {
  const { t } = useLanguage();
  const refusalText = useRefusalText();
  const { data: categories, isLoading: categoriesLoading } = useExpenseCategories(profileId);
  const form = useForm<HostedExpenseFormValues>({
    resolver: zodResolver(hostedExpenseSchema),
    defaultValues: { ...emptyExpenseValues(timezone), ...initialValues },
  });
  const clientFlash = useMatterCascade(form, profileId, 'clientId');
  const picks = usePendingPicks();
  const [unpaidOn, setUnpaidOn] = useState(false);
  const [dueOn, setDueOn] = useState('');
  const [chequeDrafts, setChequeDrafts] = useState<ChequeDraft[]>(initialCheque ?? []);
  const [chequeErrors, setChequeErrors] = useState<Record<string, ChequeErrors>>({});
  const [chequeBlockError, setChequeBlockError] = useState<string | null>(null);
  const vendorOrigin = useRef<{ source: 'suggestion' | 'picked'; name: string } | null>(null);

  const errorLabels: ExpenseErrorLabels = {
    categoryArchived: t('hosted.expenses.errors.categoryArchived'),
    customerNotFound: t('hosted.expenses.errors.customerNotFound'),
    projectNotFound: t('hosted.expenses.errors.projectNotFound'),
    projectCustomerMismatch: t('hosted.expenses.errors.projectCustomerMismatch'),
    amountInvalid: t('hosted.expenses.errors.amountInvalid'),
    dateInvalid: t('hosted.expenses.errors.dateInvalid'),
    dateTooOld: t('hosted.expenses.errors.dateTooOld'),
    dateTooFar: t('hosted.expenses.errors.dateTooFar'),
    roleNotPermitted: t('hosted.roleNotPermitted'),
    conflict: t('hosted.expenses.errors.conflict'),
    network: t('hosted.expenses.errors.network'),
    lapsed: refusalText('hosted.billing.gate.refused'),
  };

  const labels: ExpenseFormFieldsLabels = {
    amount: t('hosted.expenses.drawer.amount'),
    amountPlaceholder: t('hosted.expenses.drawer.amountPlaceholder'),
    currency: t('hosted.expenses.drawer.currency'),
    date: t('hosted.expenses.drawer.date'),
    title: t('hosted.expenses.drawer.title'),
    titlePlaceholder: t('hosted.expenses.drawer.titlePlaceholder'),
    category: t('hosted.expenses.drawer.category'),
    categoryPlaceholder: t('hosted.expenses.drawer.categoryPlaceholder'),
    notes: t('hosted.expenses.drawer.notes'),
    notesPlaceholder: t('hosted.expenses.drawer.notesPlaceholder'),
    requiredError: t('hosted.expenses.drawer.requiredError'),
    amountError: t('hosted.expenses.drawer.amountError'),
  };

  // '' = the due date follows the expense's date and the profile's days until the person picks one (`effectiveDueOn`).
  const unpaid = { on: unpaidOn, set: setUnpaidOn, dueOn, setDueOn };
  const cheque = { drafts: chequeDrafts, setDrafts: setChequeDrafts, errors: chequeErrors, setErrors: setChequeErrors, blockError: chequeBlockError, setBlockError: setChequeBlockError };
  return { form, categories, categoriesLoading, labels, errorLabels, clientFlash, picks, unpaid, cheque, vendorOrigin };
}
