import type { UserLocale } from '../../repositories/ports.js';

/**
 * MUT-615 (ADR-384, deck MUT-602 `mailPrefs.footer`): the footer line of every mail a person can switch off by category
 * (accountant notices, period notices, the daily check-in). One link: the mail-off page for that category
 * (`{portal}/mail-off?mail=<category>#<token>`), beside the one-click `List-Unsubscribe` headers (`unsubscribeHeaders`).
 * Account, security and billing mail never carry it.
 */
export function categoryOptOut(locale: UserLocale, href: string): { text: string; label: string; href: string; after: string } {
  switch (locale) {
    case 'ar':
      return { text: '', label: 'لا أريد هذه الرسائل', href, after: '' };
    case 'he':
      return { text: '', label: 'להפסיק לקבל הודעות אלה', href, after: '' };
    default:
      return { text: '', label: 'Stop these emails', href, after: '' };
  }
}
