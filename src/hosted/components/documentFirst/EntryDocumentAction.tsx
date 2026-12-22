import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile, UndocumentedAmount } from '../../api/client';
import { useDocumentsDue } from '../../data/documentsDueQueries';
import { useCanIssue } from '../../data/issuingAccess';
import { issueStartForDue } from '../../pages/views/issueStartForDue';
import { AttachExternalInvoiceDrawer } from '../AttachExternalInvoiceDrawer';
import { useOfferIssue } from '../IssueOffer';

/**
 * MUT-2387: what the drawer of an undocumented entry offers, with the To issue page's own rules and words. To issue: Issue,
 * from the entry's due item (none, or nothing to issue: Attach, as there). To attach and Without document: Attach invoice.
 */
export interface EntryDocumentActionProps {
  profile: HostedProfile;
  entry: UndocumentedAmount;
  /** The record drawer closes before the issue drawer opens. */
  onIssuing: () => void;
}

export function EntryDocumentAction({ profile, entry, onIssuing }: EntryDocumentActionProps) {
  const { t } = useLanguage();
  const canAct = useCanIssue(profile);
  const offerIssue = useOfferIssue();
  const [attaching, setAttaching] = useState(false);
  const due = useDocumentsDue(profile.id, 'to-issue', 0, canAct && entry.mark === 'TO_ISSUE');
  if (!canAct || (entry.mark === 'TO_ISSUE' && due.isLoading)) return null;
  const item = entry.mark === 'TO_ISSUE' ? due.data?.groups.flatMap((g) => g.items).find((i) => i.entry.id === entry.id && i.entry.kind === entry.source) : undefined;
  const issue = item && offerIssue && (item.issuable || item.reason === 'NEEDS_CUSTOMER') ? item : undefined;
  return (
    <section className="hp-correct-actions">
      {issue ? (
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
      ) : (
        <Button type="button" variant="secondary" size="sm" data-testid="entry-attach-invoice" onClick={() => setAttaching(true)}>
          {t('hosted.documentFirst.attachInvoice')}
        </Button>
      )}
      {attaching && (
        <AttachExternalInvoiceDrawer
          profile={profile}
          entry={{ kind: entry.source === 'owed' ? 'OWED' : 'RECEIVED', id: entry.id, client: entry.client ?? t('hosted.documentsDue.noClient'), amount: entry.amount, currency: entry.currency }}
          existing={[]}
          onClose={() => setAttaching(false)}
        />
      )}
    </section>
  );
}
