import type { IssueStart } from '../../components/IssueDocumentDrawer';
import type { DueItem } from '../../api/client';
import type { IssueFrom } from '../../data/issueFirst';

/** The Issue drawer's start for one due entry: its document type, the entry it takes over and one line for its amount. */
export function issueStartForDue(item: DueItem, t: (key: string) => string, from?: IssueFrom): IssueStart {
  return {
    ...(from ? { from } : {}),
    ...(item.customerId ? { customerId: item.customerId } : {}),
    docType: item.kind as IssueStart['docType'],
    // MUT-2008: REPEAT rows (entry kind `repeat`) start from the schedule's issue-start instead (the repeat UI ticket).
    fromEntry: { kind: item.entry.kind as 'owed' | 'received', id: item.entry.id },
    pricesIncludeVat: true,
    ...(item.currency !== 'ILS' ? { currency: item.currency } : {}),
    lines: [{ description: t('hosted.issue.offer.line'), kind: 'SERVICE', quantity: '1', unitPrice: item.amount, discount: '', pricesIncludeVat: true }],
    ...(item.appliesToDocumentId ? { appliesToDocumentId: item.appliesToDocumentId } : {}),
  };
}
