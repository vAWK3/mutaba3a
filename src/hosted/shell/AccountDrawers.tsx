/* eslint-disable react-refresh/only-export-components */
import { InquiryByAddress } from '../inquiries/InquiryDrawer';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { omitShellOverlay, parseProfileDrawer, type ProfileDrawerSearch } from '../data/filters';
import { BillingDrawer } from '../components/BillingDrawer';
import { ChangePasswordDrawer } from '../components/ChangePasswordDrawer';
import { CloseAccountDrawer } from '../components/CloseAccountDrawer';
import { PasskeysDrawer } from '../components/PasskeysDrawer';
import { ConnectClaudeDrawer } from '../components/ConnectClaudeDrawer';
import { ConnectedAppsDrawer } from '../components/ConnectedAppsDrawer';
import { passkeySupport } from '../passkeys/webauthn';
import { HostedYourDataDrawer } from '../components/HostedYourDataDrawer';
import { YourDataDrawer } from '../components/YourDataDrawer';
import { useIsLocalMode } from '../session/mode';
import { TwoFactorDrawer } from '../twoFactor/TwoFactorDrawer';
import { PhoneDrawer } from '../components/PhoneDrawer';
import { ReceiptEmailDrawer } from '../components/ReceiptEmailDrawer';
import { PilotWelcomeDrawer } from '../components/PilotWelcomeDrawer';
import { GuideDrawer } from '../components/GuideDrawer';
import type { HelpFeature } from '../../content/guides/features';
import { HelpDrawer } from '../help/HelpDrawer';
import { SupportDrawers } from '../support/SupportDrawers';
import { AcceptRequestDrawer } from '../pages/home/AcceptRequestDrawer';
import { useSignedOutSupport } from '../support/useSignedOutSupport';

/**
 * The shell's account-menu drawers (MUT-237), on every page, beside `ProfileDrawers`.
 * Its own controller because "change your password" is an account concern, not a
 * profile one — `ProfileDrawers` stays scoped to what its name promises. The URL
 * key itself lives in the shared `ProfileDrawerSearch` (data/filters.ts), the
 * shell's one overlay-key registry every page's filter replace already knows to
 * carry forward (ADR-008, same URL-mirroring rule as the profile drawers).
 */

type Raw = Record<string, unknown>;

export function useAccountDrawers() {
  const navigate = useNavigate();
  const state = parseProfileDrawer(useSearch({ strict: false }) as Raw);
  const go = (next: ProfileDrawerSearch, replace: boolean) =>
    void navigate({ to: '.', search: (prev: Raw) => ({ ...omitShellOverlay(prev), ...next }), replace } as never);
  return {
    state,
    open: () => go({ changePassword: true }, false),
    openYourData: () => go({ yourData: true }, false),
    /** MUT-362: Settings › Billing; the Subscribe step is its own history entry, so Back returns to the status view (DR2). */
    openBilling: (step?: 'subscribe' | 'welcome' | 'switch' | 'cancel' | 'change', replace = false) => go(step ? { billing: true, step } : { billing: true }, replace),
    /** MUT-705: Upgrade to <plan>: the Subscribe step, opened on that plan. */
    openUpgrade: (plan: 'solo' | 'business' | 'firm') => go({ billing: true, step: 'subscribe', billingPlan: plan }, false),
    /** MUT-734: Billing's Change plan pane, opened on a plan (a subscriber's Upgrade, the cancel flow's Move to Starter). */
    openChangePlan: (plan?: 'starter' | 'solo' | 'business' | 'firm') => go(plan ? { billing: true, step: 'change', billingPlan: plan } : { billing: true, step: 'change' }, false),
    /** The step's own Back replaces its entry: browser Back afterwards never reopens the step (review). */
    leaveBillingStep: () => go({ billing: true }, true),
    /** MUT-333: Close my account. */
    openCloseAccount: () => go({ closeAccount: true }, false),
    /** MUT-115: Passkeys (`?passkeys=true`). */
    openPasskeys: () => go({ passkeys: true }, false),
    /** MUT-434: Connect Claude and Connected apps (`?connectClaude=true`). */
    openConnectClaude: () => go({ connectClaude: true }, false),
    /** MUT-596: Connected apps (`?connectedApps=true`): Malafat acting for the person in their firms. */
    openConnectedApps: () => go({ connectedApps: true }, false),
    /** MUT-710: Two-step sign-in (`?twoFactor=true`); over the issue drawer, closing it returns to the invoice. */
    openTwoFactor: () => go({ twoFactor: true }, false),
    /** MUT-762: You › Account › Phone (`?phone=true`). */
    openPhone: () => go({ phone: true }, false),
    /** MUT-1075: Receipts by email (`?emailReceipts=true`), from the Receipts strip and You › Account. */
    openEmailReceipts: () => go({ emailReceipts: true }, false),
    /** MUT-755: the pilot Welcome; it takes the page's entry, so Back never reopens it. */
    openPilotWelcome: () => go({ pilotWelcome: true }, true),
    /** MUT-674: a guide in its drawer (`?guide=<id>`), on any page. Its own history entry, so Back closes it and the page is as it was. */
    openGuide: (id: string) => go({ guide: id }, false),
    /** MUT-1243: Help for a feature (`?help=<feature>`), from the "?" in a page or drawer head; over the page, so closing it returns to the page as it was. */
    openHelp: (feature: HelpFeature) => go({ help: feature }, false),
    /** MUT-1243: a guide from Help's list: both keys, so the guide's back (and Esc, and Done) return to Help. */
    openGuideFromHelp: (id: string, feature: HelpFeature) => go({ help: feature, guide: id }, false),
    /** MUT-2002: an accountant's connection request in its accept drawer (`?request=<id>`), over the current page (the Home card, a push, the mail). */
    openRequest: (id: string) => go({ request: id }, false),
    /** MUT-415: the review after a password change, in Change password's place (Back doesn't reopen the form). */
    reviewPasskeys: () => go({ passkeys: true, review: 'password' }, true),
    close: () => go({}, true),
  };
}

/** Each drawer only in the mode it belongs to: a password is an account's; Your data is this device's signed out (MUT-286) and the account's signed in (MUT-325); billing is the account's (MUT-362). */
export function AccountDrawers() {
  const drawers = useAccountDrawers();
  const router = useRouter();
  const local = useIsLocalMode();
  const signedOutAsk = useSignedOutSupport(local && !!drawers.state.ask); // asked only when an Ask is open: this device otherwise never touches the server
  // MUT-1384: Ask for help and a support thread, over any page (signed in, where the server has support on).
  // MUT-1712: and an accountant's conversation (`?talk`) or a client's list of them (`?talks`), which SupportDrawers also draws.
  if (drawers.state.inquiry && !local) return <InquiryByAddress threadId={drawers.state.inquiry} onClose={drawers.close} />;
  if (drawers.state.ask || drawers.state.thread || drawers.state.talk || drawers.state.talks) return <SupportDrawers state={drawers.state} signedOutAsk={signedOutAsk} />;
  // MUT-674: a guide is static content, so it opens signed out too. Keyed by id: Back between two guides starts the second afresh.
  // MUT-1243: a guide opened from Help goes back to Help (its history entry), not to the page.
  if (drawers.state.guide) return <GuideDrawer key={drawers.state.guide} id={drawers.state.guide} onClose={drawers.state.help ? () => router.history.back() : drawers.close} />;
  if (drawers.state.help) return <HelpDrawer key={drawers.state.help} feature={drawers.state.help} onClose={drawers.close} />;
  // MUT-2002 (MUT-1425 R2): a person's, over any page; the drawer says so when the request has ended.
  if (drawers.state.request && !local) return <AcceptRequestDrawer key={drawers.state.request} id={drawers.state.request} onClose={drawers.close} />;
  if (drawers.state.changePassword && !local) return <ChangePasswordDrawer onClose={drawers.close} onReviewPasskeys={drawers.reviewPasskeys} />;
  if (drawers.state.yourData) return local ? <YourDataDrawer onClose={drawers.close} /> : <HostedYourDataDrawer onClose={drawers.close} />;
  // MUT-333: an account's, never this device's; Download my records opens Your data in its place.
  if (drawers.state.closeAccount && !local) return <CloseAccountDrawer onClose={drawers.close} onDownload={drawers.openYourData} />;
  // MUT-115: an account's, and only where passkeys work on this host (never the legacy run.app portal).
  if (drawers.state.passkeys && !local && passkeySupport()) return <PasskeysDrawer review={drawers.state.review} onClose={drawers.close} />;
  // MUT-434: an account's, and only with agent_access (the drawer checks; the server refuses its list without it).
  if (drawers.state.connectClaude && !local) return <ConnectClaudeDrawer onClose={drawers.close} />;
  // MUT-596: an account's; the drawer says so when the server has Malafat access off.
  if (drawers.state.connectedApps && !local) return <ConnectedAppsDrawer onClose={drawers.close} />;
  // MUT-710: an account's.
  if (drawers.state.twoFactor && !local) return <TwoFactorDrawer onClose={drawers.close} />;
  // MUT-762: an account's.
  if (drawers.state.phone && !local) return <PhoneDrawer onClose={drawers.close} />;
  // MUT-1075: an account's; the drawer closes itself where the server says receipts by email is off for the person.
  if (drawers.state.emailReceipts && !local) return <ReceiptEmailDrawer onClose={drawers.close} />;
  // MUT-755: an account's, on a pilot (the drawer closes itself otherwise).
  if (drawers.state.pilotWelcome && !local) return <PilotWelcomeDrawer onClose={drawers.close} />;
  if (drawers.state.billing && !local) {
    return <BillingDrawer step={drawers.state.step} wantedPlan={drawers.state.billingPlan} wantedInterval={drawers.state.billingInterval} checkout={drawers.state.checkout} portalReturned={drawers.state.portal !== undefined} cardUpdated={drawers.state.portal === 'card'} pilotMail={drawers.state.pilot_mail} onStep={(step, replace) => (step ? drawers.openBilling(step, replace) : drawers.leaveBillingStep())} onClose={drawers.close} />;
  }
  return null;
}
