import { daysBetween, todayIn } from '../dates.js';
import { outstandingMinorOf } from '../money/outstanding.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { formatMoney, type Currency } from '../money.js';
import { whatsappDigits } from '../phone.js';
import type { IssuedDocType } from '../issuing/types.js';
import type { CustomerRecord, LedgerStore, Organization, ReceivableRecord, ReminderChannel } from '../repositories/ports.js';

/**
 * MUT-2006 (epic MUT-2005, amends ADR-630 d7): remind a customer about what is overdue. The server drafts the facts (the
 * overdue items in one currency, the customer's contact, the live statement link) and records that the person sent it.
 * The message itself is the client's to compose from the shared copy deck and goes out from the person's own WhatsApp
 * or mail; it is never sent to or kept by the server.
 */

/** A second reminder inside this many days asks first. */
export const REMINDER_ASK_FIRST_DAYS = 7;

/** How long the person can undo a recorded reminder (the sheet's Undo after Copy). */
export const REMINDER_UNDO_WINDOW_MS = 10_000;

/** Drafts one person may ask for per hour (each may mint a statement link). */
export const REMINDER_DRAFT_POLICY = { perUserPerHour: 30 } as const;

/** The most overdue items one draft lists. */
export const REMINDER_MAX_ITEMS = 50;

export const CHANNEL_OF_WIRE: Readonly<Record<string, ReminderChannel>> = { whatsapp: 'WHATSAPP', email: 'EMAIL', copy: 'COPY', document_email: 'DOCUMENT_EMAIL' };
export const WIRE_OF_CHANNEL: Readonly<Record<ReminderChannel, string>> = { WHATSAPP: 'whatsapp', EMAIL: 'email', COPY: 'copy', DOCUMENT_EMAIL: 'document_email', PHONE_CALL: 'phone_call', IN_PERSON: 'in_person', LETTER: 'letter' };

/** MUT-2322: the channels a person logs by hand (Collections' contact log); the reminder routes never show them (the shipped phone knows only the four sends). */
export const CONTACT_CHANNEL_OF_WIRE: Readonly<Record<string, ReminderChannel>> = { phone_call: 'PHONE_CALL', in_person: 'IN_PERSON', letter: 'LETTER' };


export interface OverdueItem {
  receivable: ReceivableRecord;
  outstandingMinor: bigint;
  daysLate: number;
  document: { id: string; docType: IssuedDocType; number: number } | null;
}

/** The customer's open Owed in one currency that is past its due date on the profile's day, oldest first. */
export async function overdueItemsOf(store: LedgerStore, organization: Organization, customerId: string, currency: string, now: Date): Promise<OverdueItem[]> {
  const today = todayIn(organization.timezone, now);
  const page = await store.receivables.list(organization.id, { customerId, currency, status: 'OPEN', dueBefore: today }, { limit: REMINDER_MAX_ITEMS * 2, cursor: null });
  const due = page.items
    // MUT-2322 (T8): the one outstanding definition, so a written-off part is never listed as owed.
    .filter((r) => !r.deletedAt && r.dueDate < today && outstandingMinorOf(r) > 0n)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id))
    .slice(0, REMINDER_MAX_ITEMS);
  return Promise.all(
    due.map(async (receivable) => ({
      receivable,
      outstandingMinor: outstandingMinorOf(receivable),
      daysLate: daysBetween(receivable.dueDate, today),
      document: await store.issuing.invoiceDocumentOn(organization.id, receivable.id),
    })),
  );
}

/** Bucketed so no figure travels in an event (the contract's `items_bucket`, `days_late_bucket`). */
export function itemsBucket(count: number): 'one' | 'two_to_three' | 'four_plus' {
  return count <= 1 ? 'one' : count <= 3 ? 'two_to_three' : 'four_plus';
}

export function daysLateBucket(days: number): 'd1_7' | 'd8_30' | 'd31_90' | 'd91_plus' {
  return days <= 7 ? 'd1_7' : days <= 30 ? 'd8_30' : days <= 90 ? 'd31_90' : 'd91_plus';
}

/** Whether the person reminded this customer in this currency in the last REMINDER_ASK_FIRST_DAYS days. */
export function askFirst(last: Date | null, now: Date): boolean {
  return last !== null && now.getTime() - last.getTime() < REMINDER_ASK_FIRST_DAYS * 24 * 3_600_000;
}

export function serializeDraftItem(item: OverdueItem, currency: Currency) {
  return {
    receivableId: item.receivable.id,
    documentType: item.document?.docType ?? null,
    documentNumber: item.document ? documentNumberLabel(item.document.docType, item.document.number) : null,
    dueDate: item.receivable.dueDate,
    daysLate: item.daysLate,
    outstanding: formatMoney({ minor: item.outstandingMinor, currency }),
  };
}

export function contactOf(customer: CustomerRecord): { email: string | null; whatsapp: string | null } {
  return { email: customer.email ?? null, whatsapp: whatsappDigits(customer.phone) };
}

/** `{ lastRemindedAt }` for a read model while CUSTOMER_REMINDERS is on, else nothing (the field is absent). */
export async function remindedFieldOf(store: LedgerStore, organizationId: string, enabled: boolean, customerIds: readonly string[]): Promise<(customerId: string) => { lastRemindedAt?: string | null }> {
  if (!enabled || customerIds.length === 0) return () => ({});
  const last = await store.customerReminders.lastRemindedOf(organizationId, [...new Set(customerIds)]);
  return (customerId) => ({ lastRemindedAt: last.get(customerId)?.toISOString() ?? null });
}
