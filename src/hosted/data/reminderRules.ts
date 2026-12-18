import type { Currency, HostedProfile, ReminderDraft } from '../api/client';
import { canAddClient } from './incomeAffordances';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay } from '../format/dates';

/**
 * MUT-2212 (epic MUT-2005, server MUT-2006): the rules of Remind that need no screen. The message is composed here from the
 * copy deck and goes out from the person's own WhatsApp or mail; the server never sees its text. Pure, so the phone's
 * behaviour (MUT-2213) and this one stay comparable line by line.
 */

/** `customer_reminders` in /v1/me.features (flag CUSTOMER_REMINDERS). Off: no Remind, no mark, no history. */
export const remindersOn = (features: readonly string[] | undefined): boolean => features?.includes('customer_reminders') === true;

/** Remind is the owner's (the server answers 404 to everyone else): a profile whose records the person writes, not read-only. */
export const canRemind = (profile: HostedProfile, writable: boolean, features: readonly string[] | undefined): boolean => remindersOn(features) && canAddClient(profile, writable);

/** A reminder inside this many days asks first (the server's `askFirst`; the portal reads the flag, never counts). */
export const REMINDER_ASK_FIRST_DAYS = 7;

export type ReminderChannel = 'whatsapp' | 'email' | 'copy';
export type ReminderPlace = 'owed_row' | 'customer_page' | 'home_card';
export type MessageLanguage = 'ar' | 'he' | 'en';

/** Whole calendar days between two instants in the viewer's time zone (same day = 0). */
export function daysSince(iso: string, now: Date): number {
  const then = new Date(iso);
  const a = Date.UTC(then.getFullYear(), then.getMonth(), then.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/** The mark under a late row: nothing when never reminded. */
export type RemindedMark = { kind: 'today' } | { kind: 'ago'; days: number } | null;

export function remindedMark(lastRemindedAt: string | null | undefined, now: Date): RemindedMark {
  if (!lastRemindedAt) return null;
  const days = daysSince(lastRemindedAt, now);
  return days === 0 ? { kind: 'today' } : { kind: 'ago', days };
}

const LANGUAGES: readonly MessageLanguage[] = ['ar', 'he', 'en'];
export const messageLanguageOf = (language: string | undefined): MessageLanguage => (LANGUAGES as readonly string[]).includes(language ?? '') ? (language as MessageLanguage) : 'ar';

/** The document type's name in the message's language: the Tax Authority's own names (glossary). */
const DOC_NAMES: Readonly<Record<MessageLanguage, Readonly<Record<string, string>>>> = {
  ar: { TAX_INVOICE: 'فاتورة ضريبية', TAX_INVOICE_RECEIPT: 'فاتورة ضريبية/إيصال', RECEIPT: 'إيصال', CREDIT_NOTE: 'إشعار دائن', PAYMENT_REQUEST: 'فاتورة صفقة', QUOTE: 'عرض سعر', DELIVERY_NOTE: 'سند تسليم' },
  he: { TAX_INVOICE: 'חשבונית מס', TAX_INVOICE_RECEIPT: 'חשבונית מס/קבלה', RECEIPT: 'קבלה', CREDIT_NOTE: 'חשבונית מס זיכוי', PAYMENT_REQUEST: 'חשבונית עסקה', QUOTE: 'הצעת מחיר', DELIVERY_NOTE: 'תעודת משלוח' },
  en: { TAX_INVOICE: 'Tax invoice', TAX_INVOICE_RECEIPT: 'Tax invoice/receipt', RECEIPT: 'Receipt', CREDIT_NOTE: 'Credit note', PAYMENT_REQUEST: 'Transaction invoice', QUOTE: 'Quote', DELIVERY_NOTE: 'Delivery note' },
};

interface Words {
  greeting: (first: string) => string;
  intro: (business: string) => string;
  due: string;
  total: string;
  statement: string;
  /** MUT-2275: the one line when the link carries ways to pay; the ways themselves are never in the message. */
  viewAndPay: string;
  closing: string;
  subject: (business: string) => string;
  noDocument: string;
}

/** The message deck (MUT-2005 W1, approved 2026-12-18). */
const WORDS: Readonly<Record<MessageLanguage, Words>> = {
  ar: {
    greeting: (first) => `مرحبًا ${first}،`,
    intro: (business) => `تذكير ودّي من ${business} بما لم يُدفع بعد:`,
    due: 'موعد الدفع',
    total: 'المجموع',
    statement: 'كشف الحساب',
    viewAndPay: 'للاطلاع والدفع',
    closing: 'إذا دفعتم، تجاهلوا هذه الرسالة. شكرًا لكم.',
    subject: (business) => `تذكير بالدفع من ${business}`,
    noDocument: 'مبلغ مستحق',
  },
  he: {
    greeting: (first) => `שלום ${first},`,
    intro: (business) => `תזכורת ידידותית מ${business} על מה שטרם שולם:`,
    due: 'לתשלום עד',
    total: 'סה״כ',
    statement: 'דף החשבון',
    viewAndPay: 'לצפייה ולתשלום',
    closing: 'אם כבר שילמתם, אפשר להתעלם מההודעה. תודה!',
    subject: (business) => `תזכורת תשלום מ${business}`,
    noDocument: 'סכום פתוח',
  },
  en: {
    greeting: (first) => `Hello ${first},`,
    intro: (business) => `A friendly reminder from ${business} about what is still open:`,
    due: 'due',
    total: 'Total',
    statement: 'Statement',
    viewAndPay: 'View and pay',
    closing: "If you've already paid, please ignore this message. Thank you.",
    subject: (business) => `Payment reminder from ${business}`,
    noDocument: 'Open amount',
  },
};

/** Sums decimal strings of one currency without floats (two places, as the server writes them). */
export function sumDecimals(values: readonly string[]): string {
  let minor = 0n;
  for (const value of values) {
    const negative = value.startsWith('-');
    const [whole = '0', fraction = ''] = value.replace('-', '').split('.');
    const cents = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
    minor += negative ? -cents : cents;
  }
  const abs = minor < 0n ? -minor : minor;
  return `${minor < 0n ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

export const firstNameOf = (customerName: string): string => customerName.trim().split(/\s+/)[0] ?? customerName;

export interface MessageFacts {
  language: MessageLanguage;
  customerName: string;
  business: string;
  currency: Currency;
  items: ReminderDraft['items'];
  /** The ticked receivable ids; the server's list when absent. */
  ticked?: ReadonlySet<string>;
  statementUrl: string;
  /** The draft names at least one way to pay (MUT-2275): the statement line becomes "View and pay". */
  hasPayMethods?: boolean;
}

export function reminderItems(facts: Pick<MessageFacts, 'items' | 'ticked'>): ReminderDraft['items'] {
  return facts.ticked ? facts.items.filter((i) => facts.ticked!.has(i.receivableId)) : facts.items;
}

/** The text pasted into WhatsApp or mail, in the customer's language. */
export function composeReminder(facts: MessageFacts): string {
  const words = WORDS[facts.language];
  const items = reminderItems(facts);
  const lines = items.map((item) => {
    const doc = item.documentType ? `${DOC_NAMES[facts.language][item.documentType] ?? ''} ${item.documentNumber ?? ''}`.trim() : words.noDocument;
    return `• ${doc} · ${formatDecimal(item.outstanding, facts.currency, facts.language)} · ${words.due} ${formatDay(item.dueDate, facts.language)}`;
  });
  const total = items.length > 1 ? [`${words.total}: ${formatDecimal(sumDecimals(items.map((i) => i.outstanding)), facts.currency, facts.language)}`] : [];
  return [words.greeting(firstNameOf(facts.customerName)), words.intro(facts.business), '', ...lines, ...total, '', `${facts.hasPayMethods ? words.viewAndPay : words.statement}: ${facts.statementUrl}`, '', words.closing].join('\n');
}

export const reminderSubject = (language: MessageLanguage, business: string): string => WORDS[language].subject(business);

/** wa.me with the server's international digits; null without a number. */
export const whatsappUrl = (digits: string | null, text: string): string | null => (digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null);

export const mailtoUrl = (email: string | null, subject: string, body: string): string | null => (email ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null);

/** What one channel tap sends to record: the ticked ids only when some were unticked. */
export function recordedIds(items: ReminderDraft['items'], ticked: ReadonlySet<string>): string[] | undefined {
  return ticked.size === items.length ? undefined : items.filter((i) => ticked.has(i.receivableId)).map((i) => i.receivableId);
}

/** The currencies a customer is late in, from the summary blocks (an overdue figure above zero). */
export function lateCurrencies(blocks: readonly { currency: string; overdue: string }[]): Currency[] {
  return blocks.filter((b) => /[1-9]/.test(b.overdue.replace(/[-.]/g, ''))).map((b) => b.currency as Currency);
}

/* ---- Home's weekly "Late to pay" card (client side; week starts Sunday in the person's own calendar) ---- */

export interface RemindCardRecord {
  /** The Sunday (YYYY-MM-DD) of the week the card was first shown. */
  shownWeek?: string;
  /** The Sunday until which the person hid it (shown again on that day). */
  hiddenUntil?: string;
}

const isoOfUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The Sunday on or before a calendar date. */
export function weekStartOf(date: string): string {
  const ms = Date.parse(`${date}T00:00:00Z`);
  return isoOfUtc(ms - new Date(ms).getUTCDay() * 86_400_000);
}

export const nextWeekStartOf = (date: string): string => isoOfUtc(Date.parse(`${weekStartOf(date)}T00:00:00Z`) + 7 * 86_400_000);

/**
 * The card shows from the first open on a Sunday through the rest of that week, unless the person hid it. `record` is what
 * to store when this open starts the week (so a Wednesday-first open shows nothing until the next Sunday).
 */
export function remindCardState(today: string, stored: RemindCardRecord): { visible: boolean; record: RemindCardRecord } {
  const week = weekStartOf(today);
  const isSunday = today === week;
  const hidden = stored.hiddenUntil !== undefined && today < stored.hiddenUntil;
  const shownThisWeek = stored.shownWeek === week;
  const record: RemindCardRecord = isSunday && !shownThisWeek ? { ...stored, shownWeek: week } : stored;
  return { visible: !hidden && (shownThisWeek || isSunday), record };
}

export const hideRemindCard = (today: string, stored: RemindCardRecord): RemindCardRecord => ({ ...stored, hiddenUntil: nextWeekStartOf(today) });
export const unhideRemindCard = (stored: RemindCardRecord): RemindCardRecord => {
  const rest = { ...stored };
  delete rest.hiddenUntil;
  return rest;
};

export const remindCardKey = (profileId: string, userId: string): string => `mutaba3a-remind-card:${userId}:${profileId}`;
export function readRemindCard(key: string): RemindCardRecord {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as RemindCardRecord) : {};
  } catch {
    return {};
  }
}
export function writeRemindCard(key: string, record: RemindCardRecord): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(record));
  } catch {
    /* private mode: the card simply shows again next open */
  }
}
