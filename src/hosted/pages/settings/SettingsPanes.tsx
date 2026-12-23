import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { EmailInIcon } from '../../../components/icons/generated';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { APP_VERSION } from '../../../lib/appVersion';
import { api, type HostedProfile, type Schemas } from '../../api/client';
import { AppDownloadRows } from '../../components/AppDownloadRows';
import { ConnectClaudeRowSub } from '../../components/ConnectClaudeDrawer';
import { Wordmark } from '../../components/Brand';
import { LoggingStartsInRows } from '../../components/LoggingStartsInRows';
import { MalafatRows } from '../../components/MalafatPortal';
import { ReceiptAiSwitchRow } from '../../components/ReceiptAiSwitchRow';
import { UsageSwitchRow } from '../../components/UsageSwitchRow';
import { RowButton, RowGroup, RowLink, RowNavLink } from '../../components/YouRows';
import { CONNECTED_APPS_KEY } from '../../data/oauthQueries';
import { useReceiptEmail } from '../../data/receiptEmailQueries';
import { billingRowOf, type BillingRow } from '../../data/trialPrompt';
import { passkeySupport } from '../../passkeys/webauthn';
import { useAgentAccess, useIsOperator } from '../../session/features';
import { useMe } from '../../session/me';
import { clientIdentityOn } from '../../data/taxIdentityRules';
import { isAccountantRole } from '../client-books/clientBooksRules';
import { useIsLocalMode } from '../../session/mode';
import { useIsReviewer } from '../../reviews/useReviews';
import { useSelfServiceDoors } from '../../session/selfServiceDoors';
import { useAccountDrawers } from '../../shell/AccountDrawers';
import { termsHref } from '../../terms';

/**
 * MUT-1577 (ADR-49x): the panes of Settings, one per group. Each setting is in exactly one of them (`SETTINGS_ROWS` in
 * `settingsRows.ts` is the list a unit test holds them to); the contextual doors elsewhere write the same state. Every row
 * opens the shell's existing drawer by its URL key, so no drawer lives here.
 */

/** The old sidebar's lockup size: the Arabic name beside it at 16px (design D3, MUT-402). */
const APP_MARK_SIZE = 32;

/** Sign-in & security: the ways in, and the apps and keys that act for the person. */
export function SecurityPane() {
  const t = useT();
  const drawers = useAccountDrawers();
  const me = useMe();
  const local = useIsLocalMode();
  const agentAccess = useAgentAccess();
  const reviewer = useIsReviewer();
  // MUT-596: the row shows only where the server has Malafat access on (the list answers 404 elsewhere).
  const connectedApps = useQuery({ queryKey: CONNECTED_APPS_KEY, queryFn: ({ signal }) => api.listConnectedApps(signal), enabled: !local, retry: false });
  return (
    <RowGroup>
      <RowButton label={t('hosted.auth.changePassword')} onClick={drawers.open} />
      {/* MUT-762: the person's own phone, shown to an accountant they share books with */}
      <RowButton label={t('hosted.phone.title')} sub={me.user.phone ? <bdi dir="ltr">{me.user.phone}</bdi> : t('hosted.phone.rowAdd')} onClick={drawers.openPhone} />
      {/* MUT-115 (DR2): directly after Change password, where passkeys work on this host */}
      {passkeySupport() && <RowButton label={t('hosted.account.passkeys.title')} sub={t('hosted.account.passkeys.rowSub')} onClick={drawers.openPasskeys} />}
      {/* MUT-710: after the other ways in; an API older than 1.135.0 sends no twoFactor */}
      {me.user.twoFactor && <RowButton label={t('hosted.twoFactor.title')} sub={twoFactorRowSub(me.user.twoFactor, t)} onClick={drawers.openTwoFactor} />}
      {/* MUT-1158: for everyone signed in; the person's own switch is inside the drawer */}
      {!local && <RowButton label={t('hosted.connect.title')} sub={<ConnectClaudeRowSub on={agentAccess} />} onClick={drawers.openConnectClaude} />}
      {connectedApps.data && <RowButton label={t('hosted.connectedApps.title')} onClick={drawers.openConnectedApps} />}
      {/* MUT-1631: an accountant's client number ranges (the desk's own button opens the same drawer) */}
      {!local && clientIdentityOn(me) && isAccountantRole(me) && <RowNavLink label={t('hosted.desk.identity.ranges.title')} to="/client-books" search={{ ranges: true }} />}
      {/* MUT-2270 (ux.md R4.5): reviewers only; a change applies to later approvals, a published byline never changes */}
      {reviewer && <RowNavLink label={t('hosted.account.reviewerName')} to="/client-books/reviews" search={{ name: true, via: 'account' }} />}
    </RowGroup>
  );
}

/** Plan: Billing with the trial or the open profile's lapse state (eng D6). */
export function PlanPane({ profile }: { profile: HostedProfile | null }) {
  const t = useT();
  const drawers = useAccountDrawers();
  return (
    <RowGroup>
      <RowButton label={t('hosted.billing.title')} sub={<BillingSub profile={profile} />} onClick={() => drawers.openBilling()} />
    </RowGroup>
  );
}

/** Privacy & data: what is shared, and the person's records (this device's, signed out). */
export function PrivacyPane() {
  const t = useT();
  const local = useIsLocalMode();
  const drawers = useAccountDrawers();
  return (
    <RowGroup>
      {!local && <UsageSwitchRow />}
      {!local && <ReceiptAiSwitchRow />}
      {/* MUT-325: the account's own Download my records; signed out, this device's (Download and Restore) */}
      <RowButton label={local ? t('hosted.local.yourData') : t('hosted.yourData.title')} sub={t('hosted.local.data.download')} onClick={drawers.openYourData} />
    </RowGroup>
  );
}

/** Ways to log: where logging starts (MUT-2124), receipts by email, Malafat, the phone apps. */
export function WaysPane({ profile }: { profile: HostedProfile | null }) {
  const t = useT();
  const drawers = useAccountDrawers();
  // MUT-1075: the row shows only where the server has receipts by email on for the person (the read answers 404 elsewhere).
  const emailIn = useReceiptEmail(undefined, true);
  return (
    <>
      <LoggingStartsInRows />
      {emailIn.data && (
        <RowGroup>
          <RowButton
            lead={
              <span className="hp-you-row-icon" aria-hidden="true">
                <EmailInIcon size={22} />
              </span>
            }
            label={t('hosted.emailIn.title')}
            sub={!emailIn.data.available ? t('hosted.emailIn.paidOnly') : !emailIn.data.enabled ? t('hosted.emailIn.off') : t('hosted.emailIn.count', { used: emailIn.data.month.used, cap: emailIn.data.month.cap })}
            onClick={drawers.openEmailReceipts}
          />
        </RowGroup>
      )}
      <RowGroup>
        <MalafatRows profile={profile} />
        <AppDownloadRows />
      </RowGroup>
    </>
  );
}

/** About MTB3A: the name, the terms, the version, and (signed out) what MTB3A is. */
export function AboutPane() {
  const { t, language } = useLanguage();
  const local = useIsLocalMode();
  const navigate = useNavigate();
  const operator = useIsOperator();
  const openSignup = useSelfServiceDoors().openSignup;
  const termsLink = termsHref(language);
  return (
    <>
      <Wordmark className="hp-you-wordmark" markSize={APP_MARK_SIZE} />
      <RowGroup>
        {termsLink && <RowLink label={t('hosted.terms.link')} href={termsLink} />}
        {/* MUT-513: the welcome again, with Continue on this device */}
        {local && <RowButton label={t('hosted.welcome.whatIs')} onClick={() => void navigate({ to: '/welcome' })} />}
        <p className="hp-you-row hp-you-row--note">
          <span className="hp-you-row-text">
            <span className="hp-you-row-label">{t('hosted.settings.version')}</span>
            <small dir="ltr">{APP_VERSION}</small>
          </span>
        </p>
      </RowGroup>
      {/* MUT-460 (6A): the operator console's way in, for operators only; MUT-737: with open sign-up it opens on Accounts. */}
      {!local && operator && (
        <RowGroup>
          <RowNavLink label={t('hosted.operator.title')} to={openSignup ? '/operator/accounts' : '/operator/signups'} />
        </RowGroup>
      )}
    </>
  );
}

type TwoFactorState = Schemas['TwoFactorState'];

/** "Off" reads as what it is for; on, how the code comes. */
function twoFactorRowSub(state: TwoFactorState, t: ReturnType<typeof useT>): string {
  if (!state.enabled) return t('hosted.twoFactor.rowOff');
  return t(state.method === 'email' ? 'hosted.twoFactor.rowOnEmail' : 'hosted.twoFactor.rowOnApp');
}

function BillingSub({ profile }: { profile: HostedProfile | null }) {
  const row = billingRowOf(useMe(), profile, new Date());
  const text = useBillingRowText(row);
  return text ? <>{text}</> : null;
}

/** The plan row's value, also shown beside Plan on the list. */
// eslint-disable-next-line react-refresh/only-export-components -- a hook shared by the pane and the list
export function useBillingRowText(row: BillingRow | null): string | null {
  const t = useT();
  const tp = useTp();
  if (!row) return null;
  switch (row.kind) {
    case 'trial':
      return tp('hosted.billing.headline.trialDaysLeft', row.daysLeft);
    case 'grace':
      return t('hosted.billing.chip.grace');
    case 'read-only':
      return t('hosted.billing.gate.readOnlyTitle');
    case 'locked':
      return t('hosted.billing.chip.locked');
    case 'paused':
      return t('hosted.billing.chip.paused');
  }
}
