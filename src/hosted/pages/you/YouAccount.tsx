import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { EmailInIcon } from '../../../components/icons/generated';
import { api } from '../../api/client';
import { CONNECTED_APPS_KEY } from '../../data/oauthQueries';
import { useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { HostedProfile, Schemas } from '../../api/client';
import { RowButton, RowGroup, RowNavLink } from '../../components/YouRows';
import { billingRowOf, type BillingRow } from '../../data/trialPrompt';
import { useMe } from '../../session/me';
import { useHasFeature, useIsOperator } from '../../session/features';
import { useReceiptEmail } from '../../data/receiptEmailQueries';
import { useIsLocalMode } from '../../session/mode';
import { useSelfServiceDoors } from '../../session/selfServiceDoors';
import { useAccountDrawers } from '../../shell/AccountDrawers';
import { passkeySupport } from '../../passkeys/webauthn';
import { youPath, type YouSearch } from '../../shell/youRoutes';

/**
 * You › Account (MUT-425; was the account menu, hosted-portal.md §7.1): Billing with the trial or the open profile's
 * lapse state (eng D6), Your data, Change password, Passkeys (MUT-115), and one row to the second screen where Sign out
 * and Close my account are (MUT-333). Signed out on this device (MUT-286) there is no account: Sign in and Your data
 * instead, nothing that needs one.
 */
export function YouAccount({ profile, search }: { profile: HostedProfile | null; search: YouSearch }) {
  const t = useT();
  const openSignup = useSelfServiceDoors().openSignup;
  const local = useIsLocalMode();
  const drawers = useAccountDrawers();
  const navigate = useNavigate();
  const agentAccess = useHasFeature('agent_access');
  const operator = useIsOperator();
  // MUT-596: the row shows only where the server has Malafat access on (the list answers 404 elsewhere).
  const me = useMe();
  // MUT-1075: the row shows only where the server has receipts by email on for the person (the read answers 404 elsewhere).
  const emailIn = useReceiptEmail(undefined, !local);
  const connectedApps = useQuery({ queryKey: CONNECTED_APPS_KEY, queryFn: ({ signal }) => api.listConnectedApps(signal), enabled: !local, retry: false });

  if (local) {
    return (
      <RowGroup>
        <RowButton tone="action" label={t('hosted.local.signIn')} onClick={() => void navigate({ to: '/sign-in' })} />
        <RowButton label={t('hosted.local.yourData')} sub={t('hosted.local.data.download')} onClick={drawers.openYourData} />
        {/* MUT-513: the welcome again, with Continue on this device */}
        <RowButton label={t('hosted.welcome.whatIs')} onClick={() => void navigate({ to: '/welcome' })} />
      </RowGroup>
    );
  }
  return (
    <>
      <RowGroup>
        <RowButton label={t('hosted.billing.title')} sub={<BillingSub profile={profile} />} onClick={() => drawers.openBilling()} />
        {/* MUT-325: the account's own Download my records */}
        <RowButton label={t('hosted.yourData.title')} sub={t('hosted.local.data.download')} onClick={drawers.openYourData} />
        <RowButton label={t('hosted.auth.changePassword')} onClick={drawers.open} />
        {/* MUT-762: the person's own phone, shown to an accountant they share books with */}
        <RowButton label={t('hosted.phone.title')} sub={me.user.phone ? <bdi dir="ltr">{me.user.phone}</bdi> : t('hosted.phone.rowAdd')} onClick={drawers.openPhone} />
        {/* MUT-115 (DR2): directly after Change password, where passkeys work on this host */}
        {passkeySupport() && <RowButton label={t('hosted.account.passkeys.title')} sub={t('hosted.account.passkeys.rowSub')} onClick={drawers.openPasskeys} />}
        {/* MUT-710: after the other ways in (wireframe "Turn on"); an API older than 1.135.0 sends no twoFactor */}
        {me.user.twoFactor && <RowButton label={t('hosted.twoFactor.title')} sub={twoFactorRowSub(me.user.twoFactor, t)} onClick={drawers.openTwoFactor} />}
        {/* MUT-434: only for a person the operator gave agent_access */}
        {agentAccess && <RowButton label={t('hosted.connect.title')} sub={t('hosted.connect.rowSub')} onClick={drawers.openConnectClaude} />}
        {emailIn.data && <RowButton lead={
            <span className="hp-you-row-icon" aria-hidden="true">
              <EmailInIcon size={22} />
            </span>
          } label={t('hosted.emailIn.title')} sub={!emailIn.data.available ? t('hosted.emailIn.paidOnly') : !emailIn.data.enabled ? t('hosted.emailIn.off') : t('hosted.emailIn.count', { used: emailIn.data.month.used, cap: emailIn.data.month.cap })} onClick={drawers.openEmailReceipts} />}
        {connectedApps.data && <RowButton label={t('hosted.connectedApps.title')} onClick={drawers.openConnectedApps} />}
      </RowGroup>
      {/* MUT-787 (ADR-363): the person's own business role */}
      {/* MUT-460 (6A): the operator console's way in, for operators only */}
      {operator && (
        <RowGroup>
          {/* MUT-737: with open sign-up the console opens on Accounts (no review queue). */}
          <RowNavLink label={t('hosted.operator.title')} to={openSignup ? '/operator/accounts' : '/operator/signups'} />
        </RowGroup>
      )}
      {/* MUT-333: Sign out and Close my account are one screen deeper, so neither is an everyday action */}
      <RowGroup>
        <RowNavLink label={t('hosted.you.endRow')} to={youPath(profile?.id ?? null, 'end')} search={{ ...(search.from ? { from: search.from } : {}), ...(search.back ? { back: search.back } : {}) }} />
      </RowGroup>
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

function useBillingRowText(row: BillingRow | null): string | null {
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

