import type { IssuedDocType, IssuedDocument } from '../../../api/client';
import type { IssueFrom } from '../../../data/issueFirst';
import type { IssueStart } from '../../../components/IssueDocumentDrawer';

/**
 * MUT-2142 (epic MUT-2132, ADR-637): the document page renders what the server sends. `nextSteps` and `chain` come from
 * the jurisdiction pack's flow map while DOCUMENT_FLOW is on; this file decides no step. It names a step (the button's
 * words, the line under Next step) and maps it to the drawer that takes it.
 */
export type NextSteps = NonNullable<IssuedDocument['nextSteps']>;
export type FlowStep = NonNullable<NextSteps['main']>;
export type ChainItem = NonNullable<IssuedDocument['chain']>[number];

type Translate = (key: string, vars?: Record<string, string>) => string;

/** The step's button, and the line under it: `{type} · {amount}`; a credit note has no line, any other issue only its amount. */
export function stepText(step: FlowStep, t: Translate, amount: string): { label: string; meta: string | null } {
  const type = t(`hosted.issue.types.${step.docType}`);
  const typed = t('hosted.issueFirst.stepMeta', { type, amount });
  if (step.action === 'ISSUE_FROM_QUOTE') return { label: t('hosted.issueFirst.issueFromQuote'), meta: typed };
  if (step.action === 'RECORD_PAYMENT') return { label: t('hosted.issue.action.recordPayment'), meta: typed };
  if (step.fromEntry) return { label: t('hosted.issueFirst.issueForRecordedPayment'), meta: typed };
  if (step.docType === 'CREDIT_NOTE') return { label: t('hosted.issue.creditNote'), meta: null };
  return { label: t('hosted.issueFirst.issueType', { type }), meta: amount };
}

/** What taking a step opens: the Record payment drawer, or the issue drawer with this start. */
export type StepOpening = 'record_payment' | IssueStart;

/**
 * The Step → `IssueStart` mapper. `quoteStart` and `creditStart` are the page's own starts for the two documents that
 * carry their own lines (a quote's remaining share, the credit note's lines); every other step starts from the step's amount.
 */
export function stepStart(doc: Pick<IssuedDocument, 'id' | 'customerId' | 'currency' | 'receivableId' | 'docType'>, step: FlowStep, ctx: { t: Translate; from: IssueFrom; quoteStart: () => IssueStart | null; creditStart: () => IssueStart }): StepOpening | null {
  const base = { from: ctx.from, typeSource: 'next_step' as const, docType: step.docType as IssuedDocType };
  if (step.action === 'RECORD_PAYMENT' && doc.receivableId && (step.appliesToDocumentId === null || step.appliesToDocumentId === doc.id)) return 'record_payment';
  if (step.action === 'ISSUE_FROM_QUOTE') {
    const quote = ctx.quoteStart();
    return quote ? { ...quote, ...base } : null;
  }
  if (step.action === 'ISSUE' && step.docType === 'CREDIT_NOTE' && !step.fromEntry) return { ...ctx.creditStart(), ...base };
  return {
    ...base,
    ...(doc.customerId ? { customerId: doc.customerId } : {}),
    ...(doc.currency !== 'ILS' ? { currency: doc.currency } : {}),
    ...(step.appliesToDocumentId ? { appliesToDocumentId: step.appliesToDocumentId } : {}),
    ...(step.docType === 'TAX_INVOICE' && step.appliesToDocumentId === doc.id && (doc.docType === 'RECEIPT' || doc.docType === 'PAYMENT_REQUEST') ? { appliesToType: doc.docType === 'RECEIPT' ? ('receipt' as const) : ('transaction_invoice' as const) } : {}),
    ...(step.fromEntry ? { fromEntry: { kind: 'received' as const, id: step.fromEntry.received, ...(step.fromEntry.shareOf ? { shareOf: step.fromEntry.shareOf } : {}) } } : {}),
    pricesIncludeVat: true,
    lines: [{ description: ctx.t('hosted.issue.offer.line'), kind: 'SERVICE', quantity: '1', unitPrice: step.amount, discount: '', pricesIncludeVat: true }],
  };
}

/** The contract's lower-case document type. */
export const typeProp = (type: IssuedDocType): Lowercase<IssuedDocType> => type.toLowerCase() as Lowercase<IssuedDocType>;
