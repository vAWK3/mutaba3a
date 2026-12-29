import type { IssueStart } from '../../components/IssueDocumentDrawer';
import type { DueItem } from '../../api/client';
import type { IssueFrom } from '../../data/issueFirst';
import { carriedRate } from '../../data/ownTax';

/** The Issue drawer's start for one due entry: its document type, the entry it takes over and one line for its amount. */
export function issueStartForDue(item: DueItem, t: (key: string) => string, from?: IssueFrom): IssueStart {
  return {
    ...(from ? { from } : {}),
    ...(item.customerId ? { customerId: item.customerId } : {}),
    // MUT-1956 (S3b): a private sale opens with Skip already pressed.
    ...(!item.customerId && item.privateSale ? { skipCustomer: true } : {}),
    docType: item.kind as IssueStart['docType'],
    // MUT-2008: REPEAT rows (entry kind `repeat`) start from the schedule's issue-start instead (the repeat UI ticket).
    fromEntry: { kind: item.entry.kind as 'owed' | 'received', id: item.entry.id },
    pricesIncludeVat: true,
    currency: item.currency,
    lines: [{ description: t('hosted.issue.offer.line'), kind: 'SERVICE', quantity: '1', unitPrice: item.amount, discount: '', pricesIncludeVat: true }],
    ...(item.appliesToDocumentId ? { appliesToDocumentId: item.appliesToDocumentId } : {}),
  };
}

type RepeatLine = { description?: string; kind?: 'GOODS' | 'SERVICE'; quantity?: string; unitPrice?: string; discount?: string; pricesIncludeVat?: boolean; vatExempt?: boolean; taxRateBasisPoints?: number };

/**
 * MUT-2219 (MUT-2008): the Issue drawer's start for one date of a repeat schedule, from the schedule's issue-start (the body
 * of POST /v1/issued-documents). The drawer dates it today and the issue numbers it as any document; `fromRepeat` tells
 * the server which date this issue answers.
 */
export function issueStartForRepeat(body: Record<string, unknown>, repeat: { scheduleId: string; date: string }, t: (key: string) => string): IssueStart {
  const lines = ((body.lines as RepeatLine[] | undefined) ?? []).map((l) => ({
    description: l.description ?? t('hosted.issue.offer.line'),
    kind: l.kind ?? 'SERVICE',
    quantity: l.quantity ?? '1',
    unitPrice: l.unitPrice ?? '',
    discount: l.discount ?? '',
    ...(l.pricesIncludeVat !== undefined ? { pricesIncludeVat: l.pricesIncludeVat } : {}),
    ...(l.vatExempt ? { vatExempt: true } : {}),
    ...carriedRate(l.taxRateBasisPoints),
  }));
  return {
    from: 'to_issue',
    ...(typeof body.customerId === 'string' ? { customerId: body.customerId } : {}),
    docType: body.docType as IssueStart['docType'],
    ...(typeof body.currency === 'string' ? { currency: body.currency as IssueStart['currency'] } : {}),
    ...(typeof body.pricesIncludeVat === 'boolean' ? { pricesIncludeVat: body.pricesIncludeVat } : {}),
    lines,
    fromRepeat: repeat,
    ...(typeof body.customerOrderRef === 'string' && body.customerOrderRef ? { customerOrderRef: body.customerOrderRef } : {}),
  };
}
