import type { UserLocale } from '../../repositories/ports.js';

/**
 * MUT-684 (D12): the languages the mail copy is written in. Hebrew mail is MUT-685; until then a `he` person's mail
 * reads English, so every `Copy` record stays ar/en. MUT-685 deletes this file and widens the records.
 */
export type MailLocale = 'en' | 'ar';

export function mailLocale(locale: UserLocale): MailLocale {
  return locale === 'ar' ? 'ar' : 'en';
}
