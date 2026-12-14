import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { NextStep } from '../../api/client';
import { useIssueDue } from '../../data/documentsDueQueries';
import { nextOfIssueResult, type MoneyPath } from '../../data/nextStep';
import { useToast } from '../Toast';
import { NextStepCard } from './NextStepCard';

/**
 * MUT-1957: what a drawer keeps after a money-in save when the server's `next` has something to show (a card). One value
 * per drawer; the drawer renders `<NextStepResult>` in place of its form and `<NextStepFooter>` in place of its buttons.
 */
export interface NextStepOutcome {
  /** The saved line. */
  saved: string;
  next: NextStep;
  path: MoneyPath;
  currency: string;
  preference?: string | null;
  /** The drawer's own close: the page's `onSettled` or `onSaved`, which decides where focus goes and closes. */
  onDone: () => void;
  /**
   * OFFER on a recorded payment: Issue goes through Issue all's call for this payment, and the card shows what came back.
   * Absent for a Received or a bundle, which open the issue flow (`openIssue`).
   */
  payment?: { id: string; customerId: string | null };
  /** OFFER: open the issue flow for the entry or bundle just saved (the profile's issue drawer). */
  openIssue?: (offer: NextStep['offers'][number]) => void;
  /** NEEDS_CUSTOMER: the seam MUT-1956 builds its customer step on (see NextStepCard). */
  onCustomerChosen?: (customerId: string) => void;
}

export function NextStepResult({ profileId, outcome }: { profileId: string; outcome: NextStepOutcome }) {
  const { t } = useLanguage();
  const toast = useToast();
  const issueDue = useIssueDue(profileId);
  const [next, setNext] = useState<NextStep>(outcome.next);

  const onIssue = async (offer: NextStep['offers'][number]) => {
    if (outcome.payment) {
      try {
        const answer = await issueDue.mutateAsync({ customerId: outcome.payment.customerId, items: [{ kind: 'received', id: outcome.payment.id }] });
        setNext(nextOfIssueResult(answer.results[0]));
      } catch {
        toast(t('hosted.documentsDue.issueFailed'));
      }
      return;
    }
    outcome.openIssue?.(offer);
    outcome.onDone();
  };

  // Later is not a call: the document is already due, so it is already in To issue (the server answers the same WAITS).
  // A sale the person skipped the customer for stays customer-less, so it is kept Without document.
  const later = () =>
    setNext((current) => ({
      state: 'WAITS',
      document: null,
      offers: [],
      place: current.offers[0]?.skipCustomer ? 'WITHOUT_DOCUMENT' : 'TO_ISSUE',
      why: current.offers[0]?.skipCustomer ? 'NO_CUSTOMER' : 'LATER',
      reason: null,
      canSkip: null,
    }));

  return (
    <NextStepCard
      profileId={profileId}
      next={next}
      saved={outcome.saved}
      path={outcome.path}
      currency={outcome.currency}
      preference={outcome.preference}
      onIssue={onIssue}
      onLater={later}
      onLeave={outcome.onDone}
      onCustomerChosen={outcome.onCustomerChosen}
    />
  );
}

/** The result's one footer button: the money is saved, so there is nothing to cancel. */
export function NextStepFooter({ onDone }: { onDone: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="drawer-footer-right">
      <Button type="button" onClick={onDone} data-testid="next-step-done">
        {t('common.close')}
      </Button>
    </div>
  );
}
