import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { Bill, CreateBillRequest, Currency, UpdateBillRequest } from '../../api/client';
import { canonicalAmount, defaultDueDate } from '../../data/billRules';
import { ALL_CURRENCIES, HOSTED_CURRENCIES } from '../../format/currencies';
import { basisPointsToPercent, percentToBasisPoints, VAT_TREATMENTS } from '../../lib/expenseVat';
import { VAT_RATE_INVALID, VAT_RATE_REQUIRED, vatInputOf } from '../expenseForm/useHostedExpenseForm';

/**
 * MUT-309: the bill form's state, shared by the bill drawer (new, edit) and the receipt review page's Bill choice (D1).
 * Its money and VAT fields carry the expense form's names and types (`amount`, `currency`, `vatTreatment`, `vatRate`),
 * so the expense form's VAT row (DR14) renders here unchanged. Messages are i18n keys the fields word.
 */

export const billFormSchema = z
  .object({
    vendor: z.string().trim().min(1, 'hosted.bills.errors.vendorRequired'),
    currency: z.enum(ALL_CURRENCIES),
    amount: z.string().trim().min(1, 'hosted.bills.errors.amountRequired'),
    vatTreatment: z.union([z.literal(''), z.enum(VAT_TREATMENTS)]),
    vatRate: z.string(),
    issueDate: z.string().min(1, 'hosted.bills.errors.dateRequired'),
    dueDate: z.string().min(1, 'hosted.bills.errors.dateRequired'),
    title: z.string(),
    reference: z.string(),
    categoryId: z.string(),
    notes: z.string(),
  })
  .superRefine((data, ctx) => {
    if (data.amount.trim()) {
      const minor = canonicalAmount(data.amount, data.currency);
      if (minor === null || !/[1-9]/.test(minor)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'hosted.bills.errors.amountInvalid', path: ['amount'] });
    }
    if (data.vatTreatment === 'STANDARD_RATED' && percentToBasisPoints(data.vatRate) === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: data.vatRate.trim() ? VAT_RATE_INVALID : VAT_RATE_REQUIRED, path: ['vatRate'] });
    }
    // The server's DUE_BEFORE_ISSUE, said at the field before asking (ISO dates compare as strings).
    if (data.issueDate && data.dueDate && data.dueDate < data.issueDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'hosted.bills.errors.dueBeforeIssue', path: ['dueDate'] });
    }
  });

export type BillFormValues = z.infer<typeof billFormSchema>;

export function emptyBillValues(today: string, currency: Currency, termDays?: number): BillFormValues {
  return {
    vendor: '',
    currency: (HOSTED_CURRENCIES as readonly string[]).includes(currency) ? (currency as BillFormValues['currency']) : 'ILS',
    amount: '',
    vatTreatment: '',
    vatRate: '',
    issueDate: today,
    dueDate: defaultDueDate(today, termDays),
    title: '',
    reference: '',
    categoryId: '',
    notes: '',
  };
}

export function billValuesOf(bill: Bill): BillFormValues {
  const vat = bill.vat;
  return {
    vendor: bill.vendor,
    currency: bill.currency as BillFormValues['currency'],
    amount: bill.amount,
    vatTreatment: vat ? vat.treatment : '',
    vatRate: vat && vat.treatment === 'STANDARD_RATED' ? basisPointsToPercent(vat.rateBasisPoints) : '',
    issueDate: bill.issueDate,
    dueDate: bill.dueDate,
    title: bill.title ?? '',
    reference: bill.reference ?? '',
    categoryId: bill.categoryId ?? '',
    notes: bill.notes ?? '',
  };
}

const OPTIONAL_TEXT = ['title', 'reference', 'categoryId', 'notes'] as const;

/** A new bill's body: an empty optional field is left out; `vat` only when one is recorded; the amount canonical. */
export function createBillBody(values: BillFormValues, receiptId?: string): CreateBillRequest {
  const vat = vatInputOf(values);
  const optional = Object.fromEntries(OPTIONAL_TEXT.flatMap((name) => (values[name].trim() ? [[name, values[name].trim()]] : [])));
  return {
    vendor: values.vendor.trim(),
    currency: values.currency,
    amount: canonicalAmount(values.amount, values.currency) ?? values.amount.trim(),
    ...(vat ? { vat } : {}),
    issueDate: values.issueDate,
    dueDate: values.dueDate,
    ...optional,
    ...(receiptId ? { receiptId } : {}),
  };
}

/**
 * An edit's body: only what changed (B308-11: re-sending a paid bill's money is fine only unchanged, so nothing
 * unchanged is sent). Amount and currency travel together; an emptied optional field is sent as null.
 */
export function updateBillBody(existing: Bill, values: BillFormValues): UpdateBillRequest {
  const body: UpdateBillRequest = {};
  if (values.vendor.trim() !== existing.vendor) body.vendor = values.vendor.trim();
  const amount = canonicalAmount(values.amount, values.currency) ?? values.amount.trim();
  if (amount !== existing.amount || values.currency !== existing.currency) {
    body.amount = amount;
    body.currency = values.currency;
  }
  const next = vatInputOf(values);
  const before = existing.vat ? { treatment: existing.vat.treatment, rateBasisPoints: existing.vat.rateBasisPoints } : null;
  const sameVat = next === null ? before === null : before !== null && next.treatment === before.treatment && next.rateBasisPoints === before.rateBasisPoints;
  if (!sameVat) body.vat = next;
  if (values.issueDate !== existing.issueDate) body.issueDate = values.issueDate;
  if (values.dueDate !== existing.dueDate) body.dueDate = values.dueDate;
  for (const name of OPTIONAL_TEXT) {
    const typed = values[name].trim();
    if (typed !== (existing[name] ?? '')) body[name] = typed || null;
  }
  return body;
}

export function useBillForm(initialValues: BillFormValues) {
  return useForm<BillFormValues>({ resolver: zodResolver(billFormSchema), defaultValues: initialValues, mode: 'onSubmit' });
}

export type BillForm = ReturnType<typeof useBillForm>;

