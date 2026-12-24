import { useLostAccess } from './lostAccess';
import type { QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import { useSavedFlashStore } from '../../lib/savedFlashStore';
import { useMalafatPortalMoments } from './malafatMoments';
import { resetTrialWelcomeOffer } from './trialWelcomeOffer';
import { resetPilotWelcomeOffer } from './pilotWelcomeOffer';
import { clearTabMoment } from '../moments/momentSession';
import { useMomentStore } from '../moments/momentStore';
import { endPortalUsage } from '../analytics/portalAnalytics';
import { setReporterUser } from '../observability/errorReporting';
import { leaveFor } from './landingUrl';
import { setSignedIn } from './signedIn';
import { forgetClientBookOrder } from '../pages/client-books/clientBookWriteRules';
import { forgetDeskPlace } from '../pages/client-books/deskPlace';

/**
 * End the session on this tab (mut-43-auth-states.md E1–E3): drop every cached
 * figure synchronously, *then* go to sign-in, so nothing can render there. The
 * after-save store is cleared too (MUT-91): it holds a record id and profile.
 * MUT-2548: a sign-out names the website's address and leaves the portal for it.
 */
export function endSession(queryClient: QueryClient, router: AnyRouter, search: { reason: 'expired' | 'signed_out'; next?: string }, landing: string | null = null) {
  queryClient.clear();
  useSavedFlashStore.getState().clear();
  // MUT-191: the next person in this tab starts with no Malafat moment pending
  useMalafatPortalMoments.getState().reset();
  useLostAccess.getState().reset();
  resetTrialWelcomeOffer();
  resetPilotWelcomeOffer();
  // MUT-1226: the next person in this tab gets their own moment, and none of ours is pending
  clearTabMoment();
  useMomentStore.getState().reset();
  // MUT-155: sign-out (this tab or another) forgets the usage choice and its random ID, sending
  // nothing; an expired session is the same person, so the choice stays (rule 6, B4)
  if (search.reason === 'signed_out') {
    endPortalUsage();
    // MUT-2543: where the accountant's desk stood, its search text and its order
    forgetDeskPlace();
    forgetClientBookOrder();
    setSignedIn('out');
  }
  // MUT-149: whoever signs in next is not this person
  setReporterUser(null);
  if (landing) leaveFor(landing);
  else void router.navigate({ to: '/sign-in', search, replace: true });
}
