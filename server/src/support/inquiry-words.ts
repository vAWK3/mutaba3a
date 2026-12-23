import { ARABIC_LOCALE, HEBREW_LOCALE } from '../dates.js';
import { DOC_TYPE_TITLES } from '../issuing/labels.js';
import type { UserLocale } from '../repositories/ports.js';
import type { InquiryLabel, InquiryReason } from './records.js';

/** MUT-1563 (copy deck, ux.md §5; Hebrew draft until MUT-689): the words a question's push and mail share. Never an amount. */
const INTL: Record<UserLocale, string> = { ar: ARABIC_LOCALE, en: 'en-GB', he: HEBREW_LOCALE };

/** Day and month: «12 كانون الأول», "12 December". */
export const shortDate = (locale: UserLocale, iso: string): string => new Intl.DateTimeFormat(INTL[locale], { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

/** The record after «عن» / "about": an expense, income, or the document by its name and number. */
export function inquiryRecord(locale: UserLocale, record: Pick<InquiryLabel, 'kind' | 'number'>): string {
  const title = (DOC_TYPE_TITLES[locale] as Record<string, string>)[record.kind];
  if (title) return `${locale === 'en' ? title.toLowerCase() : title}${record.number ? ` ${record.number}` : ''}`;
  const expense = record.kind === 'expense';
  return { ar: expense ? 'مصروف' : 'دخل', en: expense ? 'an expense' : 'income', he: expense ? 'הוצאה' : 'הכנסה' }[locale];
}

/** The reason chip as the client reads it; it follows the record. */
export function reasonLabel(locale: UserLocale, reason: InquiryReason, record: Pick<InquiryLabel, 'kind' | 'hasFile'>): string {
  const expense = record.kind === 'expense';
  switch (reason) {
    case 'missing_receipt':
      if (!expense) return { ar: 'المستند ناقص', en: 'Document missing', he: 'חסר מסמך' }[locale];
      return record.hasFile ? { ar: 'الإيصال غير واضح', en: 'Receipt unclear', he: 'הקבלה לא ברורה' }[locale] : { ar: 'الإيصال ناقص', en: 'Receipt missing', he: 'חסרה קבלה' }[locale];
    case 'unclear_amount':
      return { ar: 'المبلغ غير واضح', en: 'Amount unclear', he: 'הסכום לא ברור' }[locale];
    case 'wrong_category':
      return { ar: 'التصنيف صحيح؟', en: 'Is the category right?', he: 'הקטגוריה נכונה?' }[locale];
    case 'unknown_counterparty':
      return expense ? { ar: 'مَن هذا المورّد؟', en: 'Who is this supplier?', he: 'מי הספק הזה?' }[locale] : { ar: 'مَن هذا الزبون؟', en: 'Who is this customer?', he: 'מי הלקוח הזה?' }[locale];
  }
}
