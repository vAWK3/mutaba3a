import { useId, useMemo, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackPortal } from '../../analytics/portalAnalytics';
import { api, type HostedProfile, type ReceivedAccountantRequest } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { ProfileBanner } from '../../components/ProfileBanner';
import { Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { useAcceptRequest, useAccountantRequestsOn, useDeclineRequest, useReceivedRequests } from '../../data/accountantRequestQueries';
import { useOnline } from '../../data/useOnline';
import { accountantsKey } from '../../data/sharingQueries';
import { useMe } from '../../session/me';
import { isolate, shortDay } from '../sharing/sharingRules';
import { pickableProfiles, pickState, preticked, type PickState } from './acceptRequestRules';
import { visibleProfiles } from '../../data/visibleProfiles';
import { useShownName } from '../../data/businessName';

/**
 * MUT-2002 (MUT-1425 R2, wireframe B): the accept drawer, over whatever page is open (`?request=<id>`: the Home card, the push,
 * the mail). Who is asking (name, address), their note as a quote, then the person's own profiles to tick: businesses first,
 * Personal last; one already shared with this accountant or one holding the most accountants is shown but cannot be ticked.
 * One profile to choose from starts ticked, two or more start empty. Accept is on once something is ticked; Decline ends the
 * request. A request that ended (answered, expired, cancelled, not this account's) says so with Close.
 */
export function AcceptRequestDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useLanguage();
  const on = useAccountantRequestsOn();
  const received = useReceivedRequests(on);
  const request = received.data?.items.find((item) => item.id === id);
  const title = request ? t('hosted.invites.request.title', { name: isolate(request.accountant.name) }) : t('hosted.invites.request.gone');

  if (received.isPending && on) {
    return (
      <Drawer title={t('hosted.invites.send')} onClose={onClose} closeLabel={t('common.close')}>
        <Skeleton rows={3} />
      </Drawer>
    );
  }
  if (!request) {
    return (
      <Drawer
        title={title}
        onClose={onClose}
        closeLabel={t('common.close')}
        footer={
          <div className="drawer-footer-right">
            <Button type="button" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        }
      >
        {null}
      </Drawer>
    );
  }
  return <RequestBody request={request} title={title} onClose={onClose} />;
}

function RequestBody({ request, title, onClose }: { request: ReceivedAccountantRequest; title: string; onClose: () => void }) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const tp = useTp();
  const me = useMe();
  const online = useOnline();
  const showToast = useToast();
  const accept = useAcceptRequest();
  const decline = useDeclineRequest();
  const headingId = useId();
  const owned = useMemo(() => pickableProfiles(visibleProfiles(me, me.profiles)), [me]);
  const lists = useQueries({
    queries: owned.map((profile) => ({ queryKey: accountantsKey(profile.id), queryFn: ({ signal }: { signal: AbortSignal }) => api.listAccountants(profile.id, signal), staleTime: 30_000 })),
  });
  const loading = lists.some((list) => list.isPending);
  const states = useMemo(() => new Map<string, PickState>(owned.map((profile, index) => [profile.id, pickState(lists[index]?.data, request.accountant.email)])), [owned, lists, request.accountant.email]);
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const ticked = chosen ?? preticked(owned, states);
  const [problem, setProblem] = useState(false);
  const busy = accept.isPending || decline.isPending;

  const toggle = (profileId: string) => {
    const next = new Set(ticked);
    if (next.has(profileId)) next.delete(profileId);
    else next.add(profileId);
    setChosen(next);
  };

  const onAccept = async () => {
    if (busy || ticked.size === 0) return;
    setProblem(false);
    try {
      const done = await accept.mutateAsync({ id: request.id, profileIds: [...ticked] });
      const names = done.granted.flatMap((grant) => owned.filter((profile) => profile.id === grant.profileId).map((profile) => bizName(profile)));
      if (done.granted.length > 0) {
        void trackPortal('accountant_request_answered', { answer: 'accepted', profiles: done.granted.length > 1 ? 'several' : 'one' });
        const name = isolate(request.accountant.name);
        showToast(names.length === 1 ? t('hosted.invites.request.sharedWith', { profile: isolate(names[0]!), name }) : tp('hosted.invites.request.sharedWithMany', done.granted.length, { name }), { tone: 'info' });
      }
      onClose();
    } catch {
      setProblem(true);
    }
  };

  const onDecline = async () => {
    if (busy) return;
    setProblem(false);
    try {
      await decline.mutateAsync(request.id);
      void trackPortal('accountant_request_answered', { answer: 'declined' });
      showToast(t('hosted.invites.request.declined'), { tone: 'info' });
      onClose();
    } catch {
      setProblem(true);
    }
  };

  return (
    <Drawer
      title={title}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={() => void onDecline()} disabled={busy || !online} isLoading={decline.isPending}>
            {t('hosted.invites.actions.decline')}
          </Button>
          <Button type="button" onClick={() => void onAccept()} disabled={busy || !online || loading || ticked.size === 0} isLoading={accept.isPending}>
            {t('hosted.invites.actions.accept')}
          </Button>
        </div>
      }
    >
      {!online && <ProfileBanner banner={{ tone: 'info', key: 'hosted.invites.offline' }} />}
      {problem && <ProfileBanner banner={{ tone: 'error', key: 'hosted.desk.errors.failed' }} />}
      <p className="hp-muted" dir="auto">
        <bdi>{request.accountant.email}</bdi> · {t('hosted.invites.state.ends', { date: shortDay(request.expiresAt, language) })}
      </p>
      {request.note && <blockquote dir="auto">{request.note}</blockquote>}
      <fieldset className="hp-your-data-profiles" disabled={busy}>
        <legend id={headingId}>{t('hosted.invites.request.profiles')}</legend>
        {loading ? (
          <Skeleton rows={2} />
        ) : (
          <ul className="hp-pick-list" aria-labelledby={headingId}>
            {owned.map((profile) => (
              <ProfilePick key={profile.id} profile={profile} state={states.get(profile.id) ?? 'open'} checked={ticked.has(profile.id)} onToggle={() => toggle(profile.id)} />
            ))}
          </ul>
        )}
      </fieldset>
    </Drawer>
  );
}

function ProfilePick({ profile, state, checked, onToggle }: { profile: HostedProfile; state: PickState; checked: boolean; onToggle: () => void }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const id = useId();
  const locked = state !== 'open';
  return (
    <li>
      <label className="hp-pick" htmlFor={id}>
        <input id={id} type="checkbox" checked={locked ? state === 'shared' : checked} disabled={locked} onChange={onToggle} />
        <span className="hp-pick-text">
          <bdi dir="auto">{bizName(profile)}</bdi>
        </span>
        {locked && <span className="hp-muted">{t(state === 'shared' ? 'hosted.invites.request.shared' : 'hosted.invites.request.full')}</span>}
      </label>
    </li>
  );
}
