import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { ExternalInvoice, HostedProfile, UndocumentedAmount } from '../../api/client';
import { useDocumentsDue } from '../../data/documentsDueQueries';
import { useExternalInvoices } from '../../data/externalInvoiceQueries';
import { useCanIssue } from '../../data/issuingAccess';
import { issueStartForDue } from '../../pages/views/issueStartForDue';
import { useOfferIssue } from '../IssueOffer';

/**
 * MUT-2387: what the drawer of an undocumented entry offers, with the To issue page's own rules and words. To issue: Issue,
 * from the entry's due item, with Attach invoice beside it (MUT-2595; alone when there is nothing to issue). To attach and Without document: Attach invoice. Issued elsewhere: the attached
 * invoice, whose drawer opens the file and takes it off.
 */
export interface EntryDocumentActionProps {
  profile: HostedProfile;
  entry: UndocumentedAmount;
  /** The record drawer closes before the issue drawer opens. */
  onIssuing: () => void;
  /** The host opens the attach drawer beside this one: it has a form of its own, and this stands inside the record's form. */
  onAttach: (existing?: ExternalInvoice[]) => void;
}

export function EntryDocumentAction({ profile, entry, onIssuing, onAttach }: EntryDocumentActionProps) {
  const { t } = useLanguage();
  const canAct = useCanIssue(profile);
  const offerIssue = useOfferIssue();
  const due = useDocumentsDue(profile.id, 'to-issue', 0, canAct && entry.mark === 'TO_ISSUE');
  const elsewhere = entry.mark === 'ISSUED_ELSEWHERE';
  const attached = useExternalInvoices(profile.id, entry.source === 'owed' ? 'OWED' : 'RECEIVED', [entry.id], elsewhere).data?.get(entry.id);
  if (elsewhere) {
    return attached?.[0] ? (
      <section className="hp-correct-actions">
        <Button type="button" variant="secondary" size="sm" data-testid="entry-attached-invoice" onClick={() => onAttach(attached)}>
          {attached.length > 1 || attached[0].part ? t('hosted.invoices.external.daily', { count: attached.length }) : t('hosted.external.invoiceNumber', { number: attached[0].number })}
        </Button>
      </section>
    ) : null;
  }
  if (!canAct || (entry.mark === 'TO_ISSUE' && due.isLoading)) return null;
  const item = entry.mark === 'TO_ISSUE' ? due.data?.groups.flatMap((g) => g.items).find((i) => i.entry.id === entry.id && i.entry.kind === entry.source) : undefined;
  const issue = item && offerIssue && (item.issuable || item.reason === 'NEEDS_CUSTOMER') ? item : undefined;
  return (
    <section className="hp-correct-actions">
      {issue && (
        <Button
          type="button"
          size="sm"
          data-testid="entry-issue-document"
          onClick={() => {
            onIssuing();
            offerIssue!(issueStartForDue(issue, t, entry.source === 'owed' ? 'owed_row' : 'received_row'));
          }}
        >
          {t('hosted.issueFirst.issueDocument')}
        </Button>
      )}
      <Button type="button" variant="secondary" size="sm" data-testid="entry-attach-invoice" onClick={() => onAttach()}>
        {t('hosted.documentFirst.attachInvoice')}
      </Button>
    </section>
  );
}
