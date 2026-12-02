import type { UserLocale } from '../repositories/ports.js';
import type { PushKind } from './ports.js';

/**
 * MUT-780 (ADR-352): the words of each push, Arabic, English and Hebrew, minimal. Counts only: a lock screen must not show a
 * client's name or address (ADR-300 d3).
 */
export interface PushCopy {
  title: string;
  body: string;
}

type Vars = Readonly<Record<string, number>>;

const EN_TITLE = 'MTB3A';
const AR_TITLE = 'متابعة';
const HE_TITLE = 'MTB3A';

/** Arabic counted noun: 1, 2, 3 to 10, 11 and over. */
function arClients(n: number): string {
  if (n === 1) return 'عميل واحد لم يستلم حسابه';
  if (n === 2) return 'عميلان لم يستلما حسابيهما';
  if (n <= 10) return `${n} عملاء لم يستلموا حساباتهم`;
  return `${n} عميلًا لم يستلموا حساباتهم`;
}

/** Hebrew counted noun (D9): one, two, and everything else (ICU `one`, `two`, `other`); gender-neutral (D15). */
function heCustomers(n: number): string {
  if (n === 1) return 'לקוח אחד עדיין לא קיבל את החשבון שלו';
  if (n === 2) return 'שני לקוחות עדיין לא קיבלו את החשבון שלהם';
  return `${n} לקוחות עדיין לא קיבלו את החשבון שלהם`;
}

const COPY: Record<PushKind, Record<UserLocale, (v: Vars) => PushCopy>> = {
  unclaimed_digest: {
    en: ({ waiting = 0, removingSoon = 0 }) => ({
      title: EN_TITLE,
      body: `${waiting === 1 ? '1 client hasn’t claimed their account' : `${waiting} clients haven’t claimed their accounts`}${removingSoon > 0 ? ` · ${removingSoon} removed within a week` : ''}`,
    }),
    ar: ({ waiting = 0, removingSoon = 0 }) => ({
      title: AR_TITLE,
      body: `${arClients(waiting)}${removingSoon > 0 ? ` · ${removingSoon} تُحذف خلال أسبوع` : ''}`,
    }),
    he: ({ waiting = 0, removingSoon = 0 }) => ({
      title: HE_TITLE,
      body: `${heCustomers(waiting)}${removingSoon > 0 ? ` · ${removingSoon} יוסרו בתוך שבוע` : ''}`,
    }),
  },
};

export function renderPush(kind: PushKind, vars: Vars, locale: UserLocale): PushCopy {
  const copy = COPY[kind];
  return copy[locale](vars);
}
