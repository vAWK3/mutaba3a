import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { AccountantGrant, HostedProfile } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { AccessScopeList } from '../../components/AccessScopeList';
import { GuideButton } from '../../components/GuideButton';
import { Skeleton } from '../../components/QueryView';
import { Scene } from '../../components/Scene';
import { useToast } from '../../components/Toast';
import { omitShellOverlay } from '../../data/filters';
import { earlierAccessOf, type EarlierAccess } from '../../data/earlierAccess';
import { accountantsKey, refetchAfterRefusal, useAccountants, useInviteAccountant, useInviteOfferStopped, useShareLinks } from '../../data/sharingQueries';
import { useMe, useWritableFor } from '../../session/me';
import { profileSheetPath } from '../../shell/youRoutes';
import { AccountantsColumn } from './AccountantsColumn';
import { DownloadPeriodRow } from './DownloadPeriodRow';
import { InviteAccountantDrawer } from './InviteAccountantDrawer';
import { LinksColumn } from './LinksColumn';
import { NewShareLinkDrawer } from './NewShareLinkDrawer';
import { SHARING_DRAWER_KEYS, inviteErrorOf, isolate, linksGranted, sharingOpen, type SharingSearch } from './sharingRules';
import { useShownName } from '../../data/businessName';

/**
 * MUT-561 (layout B, Basel 13236): one profile's Sharing page, `/p/$profileId/you/sharing`. Two columns, Accountants
 * and Links with a PIN (one column at 760 px and below). Invite and New link open side drawers by their URL keys
 * (`?invite=true`, `?newLink=true`; Basel 13244). Only an owner of the profile, signed in, on a server with
 * accountant access gets it (D8); anyone else goes back to You › Profiles. Nothing shared yet: the empty page (B5).
 * A server with SHARE_LINKS off answers the links list 404: the Links column hides and Accountants takes the page; the
 * same for an owner without the `accountant_access` grant, who also gets no download row (MUT-2892).
 */

/** MUT-1657: `embedded` is the Accountant section of the profile's settings page, which names the profile and leads back itself. */
export function SharingPage({ profile, search, embedded = false }: { profile: HostedProfile; search: SharingSearch; embedded?: boolean }) {
  const me = useMe();
  if (!sharingOpen(me, profile)) return <Navigate to={`/p/${profile.id}`} replace />;
  return <SharingBody profile={profile} search={search} embedded={embedded} />;
}

type Raw = Record<string, unknown>;

function SharingBody({ profile, search, embedded }: { profile: HostedProfile; search: SharingSearch; embedded: boolean }) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const writable = useWritableFor(profile);
  const accountants = useAccountants(profile.id);
  const granted = linksGranted(useMe());
  const links = useShareLinks(profile.id, granted);
  const reinvite = useInviteAccountant(profile.id);
  // MUT-609: "I don't have an accountant" was the answer to the offer, and still nobody is invited or pending.
  const offerStopped = useInviteOfferStopped(profile.id, profile.type === 'BUSINESS').data === true;
  const noneYet = accountants.data !== undefined && !accountants.data.items.some((grant) => grant.status === 'active' || grant.status === 'pending');
  const [flashId, setFlashId] = useState<string | null>(null);
  const [reinviting, setReinviting] = useState<string | null>(null);
  const [before, setBefore] = useState<{ email: string; earlier: EarlierAccess } | null>(null);

  /** Opening pushes (Back closes); closing replaces (Back never reopens). The shell's own keys stay as they are (review g). */
  const setDrawer = (next: SharingSearch) =>
    void navigate({
      to: '.',
      search: (prev: Raw) => {
        const rest: Raw = { ...prev };
        for (const key of SHARING_DRAWER_KEYS) delete rest[key];
        return { ...rest, ...omitShellOverlay(next) };
      },
      replace: Object.keys(next).length === 0,
    } as never);

  const invited = (grant: AccountantGrant) => {
    setFlashId(grant.id);
    setDrawer({});
    showToast(t('hosted.sharing.invite.sent', { email: isolate(grant.email) }), { tone: 'info' });
  };

  /** The Invite buttons: an empty form, without the last "Invite again" notice. */
  const openInvite = () => {
    setBefore(null);
    setDrawer({ invite: true });
  };

  /** Invite again (no confirm, D7): the same address, a fresh invite; refusals refetch as the drawer's do (review b). */
  const inviteAgain = async (grant: AccountantGrant) => {
    if (reinviting) return;
    setReinviting(grant.id);
    try {
      const fresh = await reinvite.mutateAsync({ email: grant.email, locale: language, earlierAccess: 'ASK' });
      void trackPortal('accountant_invited', {});
      setFlashId(fresh.id);
      showToast(t('hosted.sharing.invite.sent', { email: isolate(fresh.email) }), { tone: 'info' });
    } catch (error) {
      // MUT-2781: they had access before, so the invite drawer says so before anything is sent.
      const earlier = earlierAccessOf(error);
      if (earlier) {
        setBefore({ email: grant.email, earlier });
        setDrawer({ invite: true });
        return;
      }
      const mapped = inviteErrorOf(error, grant.email, accountants.data?.limit);
      if (mapped.refetch) refetchAfterRefusal(queryClient, accountantsKey(profile.id));
      const line = mapped.banner ?? { key: mapped.field ?? 'hosted.sharing.invite.errors.unreachable' };
      showToast(t(line.key, line.vars));
    } finally {
      setReinviting(null);
    }
  };

  const linksOff = !granted || links.data?.off === true;
  const linksEmpty = linksOff || (links.data?.off === false && links.data.items.length === 0);
  const empty = accountants.data !== undefined && !accountants.isError && accountants.data.items.length === 0 && !links.isError && linksEmpty;
  const linkLimit = links.data?.off === false ? links.data.limit : undefined;
  // No accountants yet and the links still loading: wait, rather than show the columns and swap to the empty page
  const deciding = accountants.data?.items.length === 0 && granted && links.data === undefined && !links.isError;

  return (
    <div className="hp-sharing">
      {!embedded && (
        <>
          <Link className="hp-link hp-sharing-back" {...profileSheetPath(profile.id)}>
            <span className="hp-sharing-back-arrow" aria-hidden="true">
              ‹
            </span>{' '}
            {t('hosted.sharing.back')}
          </Link>
          <h1 className="hp-sharing-title">{t('hosted.sharing.title', { profile: isolate(bizName(profile)) })}</h1>
        </>
      )}
      {offerStopped && noneYet && (
        <p className="hp-sharing-have-one" data-testid="have-accountant-row">
          <span>{t('hosted.sharing.haveOne')}</span>
          <button type="button" className="hp-link-button press" onClick={openInvite}>
            {t('hosted.tips.inviteAccountant.invite')}
          </button>
        </p>
      )}

      {deciding ? (
        <Skeleton />
      ) : empty ? (
        <SharingEmpty linksOn={!linksOff} onInvite={openInvite} onNewLink={() => setDrawer({ newLink: true })} />
      ) : (
        <div className={`hp-sharing-columns${linksOff ? ' hp-sharing-columns--one' : ''}`}>
          <AccountantsColumn
            profile={profile}
            query={accountants}
            flashId={flashId}
            writable={writable}
            reinviting={reinviting}
            onInvite={openInvite}
            onInviteAgain={(grant) => void inviteAgain(grant)}
          />
          {!linksOff && <LinksColumn profile={profile} query={links} onCreate={() => setDrawer({ newLink: true })} />}
        </div>
      )}

      {/* MUT-314 (Basel 13244): the owner's own "Download a period", at the bottom of the page; hidden while the server has it off */}
      {granted && <DownloadPeriodRow profile={profile} />}

      {search.invite && <InviteAccountantDrawer profile={profile} listLimit={accountants.data?.limit} before={before ?? undefined} onClose={() => { setBefore(null); setDrawer({}); }} onInvited={(grant) => { setBefore(null); invited(grant); }} />}
      {search.newLink && !search.invite && !linksOff && <NewShareLinkDrawer profile={profile} listLimit={linkLimit} onClose={() => setDrawer({})} />}
    </div>
  );
}

/**
 * B5: nothing shared yet. The scene, the four promises and the ways to share: Invite, and Create a link while share
 * links are on. Under the lapse gate each still opens its drawer, which says why it is read-only (MUT-361).
 */
function SharingEmpty({ linksOn, onInvite, onNewLink }: { linksOn: boolean; onInvite: () => void; onNewLink: () => void }) {
  const { t } = useLanguage();
  return (
    <section className="hp-sharing-empty" aria-labelledby="hp-sharing-empty-title">
      <Scene name="accountant-empty" size={160} motion="drop-in" />
      <h2 id="hp-sharing-empty-title">{t('hosted.sharing.empty.title')}</h2>
      <AccessScopeList />
      <div className="hp-empty-actions">
        <Button onClick={onInvite}>{t('hosted.sharing.accountants.invite')}</Button>
        {linksOn && (
          <Button variant="secondary" onClick={onNewLink}>
            {t('hosted.sharing.empty.createLink')}
          </Button>
        )}
        {/* MUT-786: the accountant guide, before the first invite */}
        <GuideButton guide="accountant-access" label={t('hosted.sharing.guide')} />
      </div>
    </section>
  );
}
