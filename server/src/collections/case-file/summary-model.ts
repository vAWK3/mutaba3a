import { todayIn } from '../../dates.js';
import { docTypeName, type DocumentLanguage } from '../../issuing/labels.js';
import { documentNumberLabel } from '../../issuing/labels.js';
import { coreVersionOf } from '../../jurisdictions/core.js';
import type { Currency } from '../../money.js';
import type { OverdueItem } from '../../reminders/customer-reminder.js';
import type { CustomerRecord, CustomerReminderLogRecord, IssuerDetailsRecord } from '../../repositories/ports.js';
import { businessOf, printedAt, shortDate, withSign } from '../../statements/pdf/model.js';
import type { CaseView } from '../case.js';
import { CASE_FILE_LABELS, type CaseFileLabels } from './labels.js';

/**
 * MUT-2333 (epic MUT-2321): what case-summary.pdf says, as plain view data, pure. The open debt in the one currency
 * (ADR-004) from the overdue items, the contact log (date, how, step; never a message), the checklist and the facts
 * the file was judged on. The layout decides where things go, never what they say.
 */
export interface CaseSummaryModel {
  language: DocumentLanguage;
  rtl: boolean;
  labels: CaseFileLabels;
  business: { name: string; idLine: string | null; address: string | null; contact: string[] };
  customer: { name: string; idLine: string | null; address: string | null };
  currency: Currency;
  printed: string;
  debt: Array<{ document: string; due: string; daysLate: string; outstanding: string }>;
  total: string;
  timeline: Array<{ date: string; how: string; step: string }>;
  checklist: Array<{ item: string; state: string; met: boolean }>;
  facts: Array<{ label: string; value: string }>;
}

export interface CaseSummaryInput {
  language: DocumentLanguage;
  currency: Currency;
  organizationName: string;
  timezone: string;
  issuer: IssuerDetailsRecord | null;
  customer: CustomerRecord;
  overdue: readonly OverdueItem[];
  log: readonly CustomerReminderLogRecord[];
  file: CaseView;
  printedAt: Date;
}

export function caseSummaryModel(input: CaseSummaryInput): CaseSummaryModel {
  const { language, currency } = input;
  const l = CASE_FILE_LABELS[language];
  const money = (minor: bigint) => withSign(minor, currency, language);
  const total = input.overdue.reduce((sum, i) => sum + i.outstandingMinor, 0n);
  return {
    language,
    rtl: language !== 'en',
    labels: l,
    business: businessOf({ issuer: input.issuer, language, organizationName: input.organizationName }),
    customer: { name: input.customer.name, idLine: input.customer.taxId ? `${input.customer.taxId}` : null, address: input.customer.address?.trim() || null },
    currency,
    printed: printedAt(input.printedAt, input.timezone),
    debt: input.overdue.map((i) => ({
      document: i.document ? `${docTypeName(language, i.document.docType, coreVersionOf(input.issuer))} ${documentNumberLabel(i.document.docType, i.document.number)}` : l.noDocument,
      due: shortDate(i.receivable.dueDate),
      daysLate: String(i.daysLate),
      outstanding: money(i.outstandingMinor),
    })),
    total: money(total),
    // Oldest first, as a court reads a timeline. Undone rows never reach here (the store's log leaves them out).
    timeline: input.log.map((r) => ({
      date: shortDate(todayIn(input.timezone, r.remindedAt)),
      how: r.channel === 'LETTER' && r.registered ? l.registered : l.channel[r.channel],
      step: r.stage ? l.stage[r.stage] : '',
    })),
    checklist: input.file.checklist.map((c) => ({ item: l.item[c.item], state: c.state === 'met' ? l.met : l.missing, met: c.state === 'met' })),
    facts: [
      { label: l.daysOverdue, value: String(input.file.daysOverdue) },
      { label: l.attempts, value: String(input.file.attempts) },
      ...(input.file.smallClaimsCeilingMinor !== null ? [{ label: l.smallClaimsCeiling, value: money(input.file.smallClaimsCeilingMinor) }] : []),
    ],
  };
}
