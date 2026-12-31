import { pluralKey } from '../../../lib/i18n/plural';
import type { Language } from '../../../lib/i18n/types';
import type { Currency } from '../../api/client';
import type { WaitingItem, WaitingSource } from '../../data/waitingQueries';
import { formatDay, formatInstantTime } from '../../format/dates';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatMonth } from '../../format/ledger';
import { minorStringToDecimal } from '../../format/minor';
import { vatPeriodWords } from '../client-books/vatPeriodRules';
import { isolate } from '../sharing/sharingRules';

/** MUT-2542: what a row of Waiting for you says: a name, one line of facts, an amount. */

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Each group's heading; a word the portal already has keeps its key. */
export const SOURCE_TITLE: Record<WaitingSource, string> = {
  review: 'hosted.review.title',
  invoice_copy: 'hosted.invoices.tabs.invoices',
  // MUT-2817: only with `books=1`, which the portal does not send yet.
  statements: 'hosted.statements.title',
  sent_back: 'hosted.waiting.source.sent_back',
  cheque_intake: 'hosted.waiting.source.cheque_intake',
  form_101: 'hosted.employees.form101.partTab',
  books_check: 'hosted.booksCheck.title',
  expense_approval: 'hosted.approval.home.title',
  handover: 'hosted.ownerInvite.takeOver',
  accountant_request: 'hosted.waiting.source.accountant_request',
  budget: 'hosted.budget.title',
  document_request: 'hosted.waiting.source.document_request',
  vat_period: 'hosted.waiting.source.vat_period',
  period_request: 'hosted.vat.client.more',
  to_issue: 'hosted.documentsDue.title',
  to_attach: 'hosted.invoices.tabs.toAttach',
  quote_changes_asked: 'hosted.waiting.source.quote_changes_asked',
  quote_accepted: 'hosted.waiting.source.quote_accepted',
  allocation_hold: 'hosted.clientBooks.holds.title',
  payroll_hours: 'hosted.waiting.source.payroll_hours',
  needs_receipt: 'hosted.statements.needs.title',
  month_not_closed: 'hosted.close.tab',
  bill: 'hosted.bills.home.title',
  cheque_out: 'hosted.waiting.source.cheque_out',
  cheque_in: 'hosted.waiting.source.cheque_in',
  conversation: 'hosted.msg.title',
  inquiry: 'hosted.waiting.source.inquiry',
  vat_ready: 'hosted.waiting.source.vat_ready',
  vat_missing: 'hosted.waiting.source.vat_missing',
  client_invite: 'hosted.waiting.source.client_invite',
};

/** MUT-2694: why an office's request waits, in the words its own page has. */
const REQUEST_REASON: Record<string, string> = { DECLINED: 'state.declined', NOT_DELIVERED: 'state.notDelivered', TO_REVIEW: 'doc.received' };

const DUE_SOURCES: ReadonlySet<WaitingSource> = new Set(['document_request', 'bill', 'cheque_out', 'cheque_in', 'vat_period', 'vat_ready', 'vat_missing', 'period_request', 'to_issue']);

export function titleOf(source: WaitingSource, item: WaitingItem, t: T, language: Language): string {
  const party = item.party ? isolate(item.party) : null;
  switch (source) {
    case 'review':
    case 'invoice_copy':
      return `${t(`hosted.review.kind.${item.opens.params?.kind ?? 'UNKNOWN'}`)} ${party ?? t('hosted.review.unnamed')}`;
    case 'accountant_request':
      return t('hosted.invites.request.title', { name: party ?? '' }).trim();
    case 'document_request':
      // MUT-2694: on the desk it is the office's own request, named by its client
      if (item.client) break;
      return t(item.opens.params?.kind === 'SIGN' ? 'hosted.waiting.toSign' : 'hosted.waiting.documentsFor', { office: party ?? '' }).trim();
    case 'budget':
      return `${t('hosted.budget.title')} ${item.opens.params?.year ?? ''}`.trim();
    case 'month_not_closed':
      return t('hosted.close.home', { month: formatMonth(item.opens.id, language) });
    case 'books_check':
      return t('hosted.booksCheck.title');
    case 'inquiry':
      if (!item.client) return t('hosted.notifications.inquiry', { accountant: party ?? '' });
      break;
    case 'vat_period':
    case 'period_request':
      return item.period ? t('hosted.vat.title', { period: vatPeriodWords(item.period, language) }) : t('hosted.waiting.source.vat_period');
    default:
      break;
  }
  return item.client ? isolate(item.client.name) : (party ?? t(source === 'to_issue' || source === 'to_attach' ? 'hosted.documentsDue.noClient' : 'hosted.review.unnamed'));
}

/** The facts under the name: whose it is on the desk, its number, its day, someone's own words. */
export function factsOf(source: WaitingSource, item: WaitingItem, t: T, language: Language): string[] {
  const facts: Array<string | null> = [];
  if (item.client && source !== 'conversation' && item.party) facts.push(isolate(item.party));
  // MUT-2576: a month of hours says which month and for how many, in place of the day it arrived
  if (source === 'payroll_hours') {
    const count = item.count ?? 1;
    return [t(`hosted.waiting.hoursLine.${pluralKey(language, count)}`, { month: formatMonth(item.opens.id, language), count })];
  }
  if (source === 'document_request' && item.client) {
    const reason = REQUEST_REASON[item.opens.params?.reason ?? ''];
    if (reason) facts.push(`${t(`hosted.docRequests.${reason}`)}${item.count ? `: ${item.count}` : ''}`);
  }
  if (source === 'form_101') facts.push(item.opens.params?.taxYear ?? null);
  if (item.client && item.period) facts.push(vatPeriodWords(item.period, language));
  if (item.number) facts.push(t('hosted.deliveryNote.numberMeta', { n: isolate(item.number) }));
  if (item.dueOn && DUE_SOURCES.has(source)) facts.push(t('hosted.issue.line.due', { date: formatDay(item.dueOn, language) }));
  else if (item.at) facts.push(source === 'conversation' || source === 'inquiry' ? `${formatDay(item.at.slice(0, 10), language)} ${formatInstantTime(item.at, language)}` : formatDay(item.at.slice(0, 10), language));
  if (item.note) facts.push(isolate(item.note));
  if (source === 'books_check' && item.count) facts.push(String(item.count));
  if ((source === 'vat_missing' || source === 'period_request') && item.count) facts.push(t('hosted.waiting.missing', { count: item.count }));
  return facts.filter((fact): fact is string => Boolean(fact));
}

export function amountOf(item: WaitingItem, language: Language): string | null {
  if (!item.amountMinor || !item.currency) return null;
  const currency = item.currency as Currency;
  return formatDecimal(minorStringToDecimal(item.amountMinor, currency), currency, language);
}
