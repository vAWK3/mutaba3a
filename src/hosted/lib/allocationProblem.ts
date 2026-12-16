import type { AllocationMismatchField, ExpenseAllocationCheck } from '../api/client';
import type { Language } from '../../lib/i18n/types';

/**
 * MUT-574: the one line a kept check shows, only for a problem: "Doesn't match: Amount" or "Couldn't check". A checked
 * answer shows nothing (no "checked" chip anywhere). `t` is the portal's translator.
 */
type Translate = (key: string, values?: Record<string, string | number>) => string;

const FIELD_KEY: Record<AllocationMismatchField, string> = { issuer: 'supplier', amount: 'amount', vat: 'vat', date: 'date' };

export const fieldLabel = (t: Translate, field: AllocationMismatchField): string => t(`hosted.allocationCheck.${FIELD_KEY[field]}`);

/** The fields as a list: «Amount, VAT» (the Arabic comma in Arabic). */
export function fieldsText(t: Translate, fields: readonly AllocationMismatchField[], language: Language): string {
  return fields.map((field) => fieldLabel(t, field)).join(language === 'ar' ? '، ' : ', ');
}

export function problemLine(t: Translate, check: Pick<ExpenseAllocationCheck, 'status' | 'fields'> | null | undefined, language: Language): string | null {
  if (!check || check.status === 'checked') return null;
  if (check.status === 'couldnt_check') return t('hosted.allocationCheck.couldnt');
  return t('hosted.allocationCheck.mismatch', { field: fieldsText(t, check.fields, language) });
}
