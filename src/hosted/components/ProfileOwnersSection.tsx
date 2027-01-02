import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { useLanguage, useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import type { HostedProfile, Me, OwnerInvite, ProfileOwner } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { ownerActions, ownerLabel, ownersSectionVisible } from '../data/profileRules';
import { handoverOfferFor, inviteDay, inviteRefusal, ownersView, takeOverRefusal, type TakeOverRefusal } from '../data/ownerInvites';
import { EarlierAccessNotice } from './EarlierAccessNotice';
import { earlierAccessOf, type EarlierAccess } from '../data/earlierAccess';
import { useAnswerHandover, useCancelHandover, useEndOwnerInvite, useInviteOwner, useRemoveProfileOwner, useRequestHandover, withOwnerRemoved } from '../data/profileQueries';
import { ME_KEY, useMe } from '../session/me';
import { useSupportDrawers } from '../support/useSupportDrawers';
import { ProfileBanner } from './ProfileBanner';
import { mapOwnerError, type ProfileBanner as Banner } from './profileApiErrors';
import { useToast } from './Toast';
import { useShownName } from '../data/businessName';

/**
 * MUT-373 (ADR-163): who owns a Business profile, in its edit pane between the form and firm features (design
 * review DR1). The main owner removes a co-owner from that person's row; a co-owner leaves from the foot of the section
 * (AD1). Both confirm in place, under what they act on, with the person or profile named in full (AD2, AD3). It
 * reads the profile from `/v1/me`, so an owner removed elsewhere drops out at the next read.
 *
 * MUT-1099 (layout A, "Owners, in place"; MUT-1098, MUT-834 Q2 = B): with OWNER_INVITES on (`ownerInvites` is an array)
 * the main owner invites a partner in place, sees pending rows with Cancel and declined or ended rows with Invite again
 * and Dismiss, and hands the profile over to a co-owner, who takes over or declines from a card at the top. Off, the
 * section is what MUT-373 shipped (the write-to-us line).
 */

type Confirm =
  | { kind: 'remove'; owner: ProfileOwner }
  | { kind: 'leave' }
  | { kind: 'cancelInvite'; invite: OwnerInvite }
  /** `to` null: two co-owners, the main owner chooses first. */
  | { kind: 'handover'; to: ProfileOwner | null }
  | { kind: 'cancelHandover' }
  | null;

/**
 * A removed row collapses, then the cache forgets it (DR6): at the transition's end, or after this, whichever is
 * first. Past the collapse (--duration-toggle, 350ms) so the fallback never cuts it short.
 */
const EXIT_FALLBACK_MS = 450;

/** Loose: the address parses (the server checks it properly). */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ProfileOwnersSectionProps {
  profileId: string;
  /** The leave succeeded: the drawer closes and, if this profile was open, the portal moves to the personal profile (DR4). */
  onLeft: (profile: HostedProfile) => void;
  /** A leave or removal is in flight: the drawer must not close under it (DR5). */
  onBusyChange: (busy: boolean) => void;
  /** The leave confirm is open: the form's footer steps aside so nothing is half-saved (DR4). */
  onLeaveConfirmChange: (open: boolean) => void;
  /** On the profile page the pane's own title is the heading; this one stays for focus and the region name (MUT-1657). */
  quietHeading?: boolean;
  /** MUT-1551: on an accountant office, how many clients each person manages; owners are listed here, not as members. */
  clientCounts?: Map<string, number> | null;
}

export function ProfileOwnersSection({ profileId, onLeft, onBusyChange, onLeaveConfirmChange, quietHeading = false, clientCounts }: ProfileOwnersSectionProps) {
  const bizName = useShownName();
  const t = useT();
  const tp = useTp();
  const support = useSupportDrawers();
  const { language } = useLanguage();
  const ids = useId();
  const me = useMe();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const remove = useRemoveProfileOwner(profileId);
  const invite = useInviteOwner(profileId);
  const endInvite = useEndOwnerInvite(profileId);
  const requestHandover = useRequestHandover(profileId);
  const cancelHandover = useCancelHandover(profileId);
  const answer = useAnswerHandover();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [exiting, setExiting] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [email, setEmail] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  // MUT-2781: set by the server's answer to the first send; the next send confirms it.
  const [earlier, setEarlier] = useState<EarlierAccess | null>(null);
  const [takeOverError, setTakeOverError] = useState<TakeOverRefusal | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement | null>());
  const pendingExit = useRef<{ owner: ProfileOwner; index: number; timer: number } | null>(null);
  const profile = me.profiles.find((p) => p.id === profileId);
  const busy = remove.isPending || endInvite.isPending || requestHandover.isPending || cancelHandover.isPending || answer.isPending;

  useEffect(() => {
    onBusyChange(busy);
    // Unmounted mid-request (a /v1/me read dropped the profile): the drawer must not stay locked open.
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);

  if (!profile || !ownersSectionVisible(profile)) return null;
  const owners = profile.owners ?? [];
  const viewer = me.user.id;
  const actions = ownerActions(profile, viewer);
  const view = ownersView(profile, viewer);
  const offer = handoverOfferFor(me, profileId);
  const day = (iso: string) => inviteDay(iso, language);

  const refreshMe = () => void queryClient.invalidateQueries({ queryKey: ME_KEY });
  const focusLater = (key: string) => queueMicrotask(() => (triggers.current.get(key) ?? headingRef.current)?.focus());

  const close = (focusKey: string) => {
    setConfirm(null);
    if (focusKey === 'leave') onLeaveConfirmChange(false);
    focusLater(focusKey);
  };

  const open = (next: NonNullable<Confirm>) => {
    setBanner(null);
    setConfirm(next);
    if (next.kind === 'leave') onLeaveConfirmChange(true);
  };

  /** After the row has gone (DR6): forget it, re-read, say so, and land focus on the next row or the heading. */
  const forget = (owner: ProfileOwner, index: number) => {
    const rest = owners.filter((o) => o.userId !== owner.userId);
    queryClient.setQueryData<Me>(ME_KEY, (current) => withOwnerRemoved(current, profileId, owner.userId));
    refreshMe();
    setExiting(null);
    showToast(t('hosted.profiles.owners.removed', { name: ownerLabel(owner), profile: bizName(profile) }), { tone: 'info' });
    const next = rest[index] ?? rest[index - 1];
    queueMicrotask(() => ((next && triggers.current.get(next.userId)) || headingRef.current)?.focus());
  };

  const runRemove = async (owner: ProfileOwner) => {
    if (remove.isPending) return;
    const index = owners.findIndex((o) => o.userId === owner.userId);
    try {
      await remove.mutateAsync(owner.userId);
      void trackPortal('co_owner_removed', {});
    } catch (error) {
      const mapped = mapOwnerError(error);
      if (mapped.refetchMe) refreshMe();
      if (!mapped.done) {
        setBanner(mapped.banner ?? null);
        return;
      }
    }
    setConfirm(null);
    setExiting(owner.userId);
    pendingExit.current = { owner, index, timer: window.setTimeout(finishExit, EXIT_FALLBACK_MS) };
  };

  /** Once, whichever comes first: the collapse's transitionend or the fallback (reduced motion has no transition). */
  function finishExit() {
    const exit = pendingExit.current;
    if (!exit) return;
    pendingExit.current = null;
    window.clearTimeout(exit.timer);
    forget(exit.owner, exit.index);
  }

  const runLeave = async () => {
    if (remove.isPending) return;
    try {
      await remove.mutateAsync(viewer);
      void trackPortal('co_owner_left', {});
    } catch (error) {
      const mapped = mapOwnerError(error);
      if (!mapped.done) {
        if (mapped.refetchMe) refreshMe();
        setBanner(mapped.banner ?? null);
        return;
      }
    }
    onLeaveConfirmChange(false);
    onLeft(profile);
  };

  // ---- Invite a partner (F-1) ----

  const openInvite = (prefill = '') => {
    setBanner(null);
    setInviteError(null);
    setEmail(prefill);
    setEarlier(null);
    setInviting(true);
  };

  const closeInvite = () => {
    setInviting(false);
    setInviteError(null);
    focusLater('invite');
  };

  const sendInvite = async (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    if (!EMAIL_SHAPE.test(address)) {
      setInviteError('hosted.profiles.owners.errors.email');
      return;
    }
    if (invite.isPending) return;
    try {
      await invite.mutateAsync({ email: address, earlierAccess: earlier ? 'NEW_ONLY' : 'ASK' });
      void trackPortal('co_owner_invited', {});
      showToast(t('hosted.profiles.owners.sent', { email: address }), { tone: 'info' });
      setInviting(false);
      setEmail('');
      focusLater('invite');
    } catch (error) {
      const had = earlierAccessOf(error);
      if (had) {
        setEarlier(had);
        return;
      }
      const refusal = inviteRefusal(error);
      if (refusal.refetchMe) refreshMe();
      if (refusal.seatsFull) {
        setInviting(false);
        setBanner({ tone: 'info', key: refusal.key });
        return;
      }
      setInviteError(refusal.key);
    }
  };

  // ---- Cancel, dismiss (F-2, F-7) ----

  const runEnd = async (target: OwnerInvite, cancelled: boolean) => {
    if (endInvite.isPending) return;
    try {
      await endInvite.mutateAsync(target.id);
      if (cancelled) {
        void trackPortal(target.kind === 'HANDOVER' ? 'handover_cancelled' : 'co_owner_invite_cancelled', {});
        showToast(t('hosted.profiles.owners.cancelled'), { tone: 'info' });
      }
    } catch (error) {
      refreshMe();
      setBanner(mapOwnerError(error).banner ?? { tone: 'error', key: 'hosted.profiles.owners.errors.generic' });
    }
    setConfirm(null);
    queueMicrotask(() => headingRef.current?.focus());
  };

  // ---- Hand over (F-5, Q2 = B) ----

  const startHandover = () => open({ kind: 'handover', to: view.coOwners.length === 1 ? view.coOwners[0]! : null });

  const runHandover = async (to: ProfileOwner) => {
    if (requestHandover.isPending) return;
    try {
      await requestHandover.mutateAsync(to.userId);
      void trackPortal('handover_requested', {});
    } catch (error) {
      refreshMe();
      setBanner(mapOwnerError(error).banner ?? { tone: 'error', key: 'hosted.profiles.owners.errors.generic' });
    }
    setConfirm(null);
    queueMicrotask(() => headingRef.current?.focus());
  };

  const runCancelHandover = async () => {
    if (cancelHandover.isPending) return;
    try {
      await cancelHandover.mutateAsync();
      void trackPortal('handover_cancelled', {});
      showToast(t('hosted.profiles.owners.handover.cancelled'), { tone: 'info' });
    } catch {
      refreshMe();
    }
    setConfirm(null);
    queueMicrotask(() => headingRef.current?.focus());
  };

  const runAnswer = async (verdict: 'accept' | 'decline') => {
    if (!offer || answer.isPending) return;
    setTakeOverError(null);
    try {
      await answer.mutateAsync({ inviteId: offer.inviteId, answer: verdict });
      if (verdict === 'accept') {
        void trackPortal('handover_accepted', {});
        void trackPortal('profile_handed_over', { mode: 'accepted' });
        showToast(t('hosted.profiles.owners.takeover.done', { profile: bizName(profile) }), { tone: 'info' });
      } else {
        void trackPortal('handover_declined', {});
      }
    } catch (error) {
      const refusal = takeOverRefusal(error);
      if (refusal.kind === 'gone') refreshMe();
      else setTakeOverError(refusal);
    }
  };

  const handoverName = (receiver: ProfileOwner | null, fallback: string) => (receiver ? ownerLabel(receiver) : fallback);

  return (
    <section className="hp-owners" aria-labelledby={`${ids}-heading`}>
      <h2 id={`${ids}-heading`} ref={headingRef} tabIndex={-1} className={quietHeading ? 'sr-only' : 'form-label'}>
        {t('hosted.profiles.owners.title')}
      </h2>
      {banner && <ProfileBanner banner={banner} />}
      {offer && (
        <div className="hp-confirm hp-owner-takeover" role="group" aria-labelledby={`${ids}-takeover`}>
          <h3 id={`${ids}-takeover`}>{t('hosted.profiles.owners.takeover.title', { name: offer.fromName ?? offer.fromEmail ?? '', profile: bizName(profile) })}</h3>
          <p>{t('hosted.profiles.owners.takeover.fact')}</p>
          {takeOverError?.kind === 'planLimit' && (
            <p className="form-hint">
              {t('hosted.profiles.owners.takeover.planLimit', { n: String(takeOverError.cap) })}{' '}
              <Link className="hp-link" to="/" search={{ billing: true }}>
                {t('hosted.profiles.owners.takeover.plans')}
              </Link>
            </p>
          )}
          {takeOverError?.kind === 'profileLimit' && <p className="form-hint">{t('hosted.profiles.owners.takeover.profileLimit')}</p>}
          {takeOverError?.kind === 'generic' && <p className="form-hint">{t('hosted.profiles.owners.errors.generic')}</p>}
          <div className="hp-empty-actions">
            <Button type="button" variant="secondary" aria-disabled={answer.isPending || undefined} onClick={() => void runAnswer('decline')}>
              {t('hosted.profiles.owners.takeover.decline')}
            </Button>
            <Button type="button" aria-disabled={answer.isPending || undefined} aria-busy={answer.isPending || undefined} onClick={() => void runAnswer('accept')}>
              {answer.isPending ? t('hosted.profiles.owners.takeover.accepting') : t('hosted.profiles.owners.takeover.accept')}
            </Button>
          </div>
        </div>
      )}
      <ul className="hp-profile-list hp-owner-list" aria-labelledby={`${ids}-heading`}>
        {owners.map((owner) => {
          const you = owner.userId === viewer;
          const removable = actions.canRemove && !you && !owner.creator;
          const confirming = confirm?.kind === 'remove' && confirm.owner.userId === owner.userId;
          const label = ownerLabel(owner);
          const receivesHandover = view.handover?.invite.targetUserId === owner.userId;
          const removeBody = t('hosted.profiles.owners.removeBody', { name: label, profile: bizName(profile) });
          return (
            <li
              key={owner.userId}
              className="hp-owner-item"
              data-exiting={exiting === owner.userId || undefined}
              onTransitionEnd={(event) => event.target === event.currentTarget && exiting === owner.userId && finishExit()}
            >
              <div className="hp-profile-row hp-owner-row">
                <span className="hp-profile-row-text">
                  <span className="hp-profile-row-line">
                    <span className="hp-profile-row-name" dir="auto" title={label}>
                      {label}
                    </span>
                    {you && <span className="hp-pill-open">{t('hosted.profiles.owners.you')}</span>}
                  </span>
                  <span className="hp-option-sub">
                    {owner.name && <bdi dir="ltr">{owner.email}</bdi>}
                    {owner.name && owner.creator && ' · '}
                    {owner.creator && t('hosted.profiles.owners.creator')}
                  </span>
                  {clientCounts && (
                    <span className="hp-option-sub" data-testid="member-client-count">
                      {tp('hosted.office.clients', clientCounts.get(owner.userId) ?? 0)}
                    </span>
                  )}
                </span>
                {removable && !confirming && exiting !== owner.userId && (
                  <button
                    type="button"
                    ref={(node) => void triggers.current.set(owner.userId, node)}
                    className="hp-link-button hp-danger press hp-owner-action"
                    aria-label={t('hosted.profiles.owners.removeAria', { name: label })}
                    onClick={() => open({ kind: 'remove', owner })}
                  >
                    {t('hosted.profiles.owners.remove')}
                  </button>
                )}
              </div>
              {confirming && (
                <OwnerConfirm
                  title={t('hosted.profiles.owners.removeTitle', { name: label })}
                  body={receivesHandover ? `${removeBody} ${t('hosted.profiles.owners.handover.endsOnRemove')}` : removeBody}
                  action={remove.isPending ? t('hosted.profiles.owners.removing') : t('hosted.profiles.owners.removeConfirm', { name: label })}
                  pending={remove.isPending}
                  onCancel={() => close(owner.userId)}
                  onConfirm={() => void runRemove(owner)}
                />
              )}
            </li>
          );
        })}
        {view.pending.map((row) => {
          const confirming = confirm?.kind === 'cancelInvite' && confirm.invite.id === row.id;
          return (
            <li key={row.id} className="hp-owner-item" data-invite="pending">
              <div className="hp-profile-row hp-owner-row">
                <span className="hp-profile-row-text">
                  <span className="hp-profile-row-line">
                    <bdi dir="ltr" className="hp-profile-row-name" title={row.email}>
                      {row.email}
                    </bdi>
                  </span>
                  <span className="hp-option-sub">{t('hosted.profiles.owners.pending', { date: day(row.expiresAt) })}</span>
                </span>
                {view.mainOwner && !confirming && (
                  <button
                    type="button"
                    ref={(node) => void triggers.current.set(row.id, node)}
                    className="hp-link-button press hp-owner-action"
                    aria-label={t('hosted.profiles.owners.cancelAria', { email: row.email })}
                    onClick={() => open({ kind: 'cancelInvite', invite: row })}
                  >
                    {t('hosted.profiles.owners.cancel')}
                  </button>
                )}
              </div>
              {confirming && (
                <OwnerConfirm
                  title={t('hosted.profiles.owners.cancelTitle', { email: row.email })}
                  cancelLabel={t('hosted.profiles.owners.keep')}
                  action={endInvite.isPending ? t('hosted.profiles.owners.cancelling') : t('hosted.profiles.owners.cancel')}
                  pending={endInvite.isPending}
                  onCancel={() => close(row.id)}
                  onConfirm={() => void runEnd(row, true)}
                />
              )}
            </li>
          );
        })}
        {view.closed.map((row) => (
          <li key={row.id} className="hp-owner-item hp-owner-closed" data-invite={row.state}>
            <div className="hp-profile-row hp-owner-row">
              <span className="hp-profile-row-text">
                <bdi dir="ltr" className="hp-profile-row-name hp-muted" title={row.email}>
                  {row.email}
                </bdi>
                <span className="hp-option-sub">{row.state === 'declined' ? t('hosted.profiles.owners.declinedRow') : t('hosted.profiles.owners.endedRow', { date: day(row.expiresAt) })}</span>
              </span>
              <span className="hp-owner-row-actions">
                {view.canInvite && (
                  <button type="button" className="hp-link-button press hp-owner-action" onClick={() => openInvite(row.email)}>
                    {t('hosted.profiles.owners.inviteAgain')}
                  </button>
                )}
                <button
                  type="button"
                  className="hp-link-button press hp-owner-action"
                  aria-label={t('hosted.profiles.owners.dismissAria', { email: row.email })}
                  aria-disabled={endInvite.isPending || undefined}
                  onClick={() => void runEnd(row, false)}
                >
                  {t('hosted.profiles.owners.dismiss')}
                </button>
              </span>
            </div>
          </li>
        ))}
      </ul>
      {view.invitesOn && view.mainOwner && owners.length === 1 && view.pending.length === 0 && <p className="form-hint">{t('hosted.profiles.owners.solo')}</p>}
      {view.invitesOn &&
        view.mainOwner &&
        (inviting ? (
          <form className="hp-owner-invite" onSubmit={(event) => void sendInvite(event)} noValidate>
            <label className="form-label" htmlFor={`${ids}-email`}>
              {t('hosted.profiles.owners.emailLabel')}
            </label>
            <input
              id={`${ids}-email`}
              className="form-input"
              type="email"
              inputMode="email"
              autoComplete="email"
              dir="ltr"
              autoFocus
              value={email}
              aria-invalid={inviteError ? true : undefined}
              aria-describedby={inviteError ? `${ids}-email-error` : undefined}
              onChange={(event) => {
                setEmail(event.target.value);
                setInviteError(null);
                setEarlier(null);
              }}
            />
            {inviteError && (
              <p id={`${ids}-email-error`} className="form-error" role="alert">
                {t(inviteError, { email: email.trim() })}
              </p>
            )}
            {earlier && <EarlierAccessNotice earlier={earlier} invitedAs="OWNER" />}
            <div className="hp-empty-actions">
              <Button type="button" variant="secondary" aria-disabled={invite.isPending || undefined} onClick={() => !invite.isPending && closeInvite()}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={!EMAIL_SHAPE.test(email.trim())} aria-busy={invite.isPending || undefined}>
                {invite.isPending ? t('hosted.profiles.owners.sending') : t('hosted.profiles.owners.send')}
              </Button>
            </div>
          </form>
        ) : view.canInvite ? (
          <button type="button" ref={(node) => void triggers.current.set('invite', node)} className="hp-link-button press hp-owner-action" onClick={() => openInvite()}>
            {t('hosted.profiles.owners.invite')}
          </button>
        ) : (
          <p className="form-hint hp-owner-seats">{t('hosted.profiles.owners.seats', { n: String(view.seats.used), limit: String(view.seats.limit) })}</p>
        ))}
      {view.handover && (
        <div className="hp-profile-row hp-owner-row hp-owner-handover" data-handover="pending">
          <span className="hp-option-sub">
            {t('hosted.profiles.owners.handover.waiting', { name: handoverName(view.handover.receiver, view.handover.invite.email), date: day(view.handover.invite.expiresAt) })}
          </span>
          {view.mainOwner && confirm?.kind !== 'cancelHandover' && (
            <button type="button" ref={(node) => void triggers.current.set('cancelHandover', node)} className="hp-link-button press hp-owner-action" onClick={() => open({ kind: 'cancelHandover' })}>
              {t('hosted.profiles.owners.handover.cancel')}
            </button>
          )}
        </div>
      )}
      {confirm?.kind === 'cancelHandover' && (
        <OwnerConfirm
          title={t('hosted.profiles.owners.handover.cancelTitle')}
          cancelLabel={t('hosted.profiles.owners.keep')}
          action={cancelHandover.isPending ? t('hosted.profiles.owners.cancelling') : t('hosted.profiles.owners.handover.cancel')}
          pending={cancelHandover.isPending}
          onCancel={() => close('cancelHandover')}
          onConfirm={() => void runCancelHandover()}
        />
      )}
      {view.closedHandover && (
        <div className="hp-profile-row hp-owner-row hp-owner-closed" data-handover={view.closedHandover.invite.state}>
          <span className="hp-option-sub">
            {view.closedHandover.invite.state === 'declined'
              ? t('hosted.profiles.owners.handover.declined', { name: handoverName(view.closedHandover.receiver, view.closedHandover.invite.email) })
              : t('hosted.profiles.owners.endedRow', { date: day(view.closedHandover.invite.expiresAt) })}
          </span>
          <button type="button" className="hp-link-button press hp-owner-action" aria-disabled={endInvite.isPending || undefined} onClick={() => void runEnd(view.closedHandover!.invite, false)}>
            {t('hosted.profiles.owners.dismiss')}
          </button>
        </div>
      )}
      {view.canHandOver &&
        (confirm?.kind === 'handover' ? (
          confirm.to ? (
            <OwnerConfirm
              title={t('hosted.profiles.owners.handover.title', { profile: bizName(profile), name: ownerLabel(confirm.to) })}
              body={`${t('hosted.profiles.owners.handover.fact1', { name: ownerLabel(confirm.to) })} ${t('hosted.profiles.owners.handover.fact2', { name: ownerLabel(confirm.to) })}`}
              variant="primary"
              action={requestHandover.isPending ? t('hosted.profiles.owners.sending') : t('hosted.profiles.owners.handover.confirm', { name: ownerLabel(confirm.to) })}
              pending={requestHandover.isPending}
              onCancel={() => close('handover')}
              onConfirm={() => void runHandover(confirm.to!)}
            />
          ) : (
            <div className="hp-confirm hp-owner-confirm" role="group" aria-labelledby={`${ids}-choose`}>
              <h3 id={`${ids}-choose`}>{t('hosted.profiles.owners.handover.choose')}</h3>
              <div className="hp-empty-actions">
                {view.coOwners.map((o) => (
                  <Button key={o.userId} type="button" variant="secondary" onClick={() => setConfirm({ kind: 'handover', to: o })}>
                    {ownerLabel(o)}
                  </Button>
                ))}
                <Button type="button" variant="secondary" onClick={() => close('handover')}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          )
        ) : (
          <button type="button" ref={(node) => void triggers.current.set('handover', node)} className="hp-link-button press hp-owner-action" onClick={startHandover}>
            {t('hosted.profiles.owners.handover.action')}
          </button>
        ))}
      {actions.canLeave &&
        (confirm?.kind === 'leave' ? (
          <OwnerConfirm
            title={t('hosted.profiles.owners.leaveTitle', { profile: bizName(profile) })}
            body={t('hosted.profiles.owners.leaveBody', { profile: bizName(profile) })}
            action={remove.isPending ? t('hosted.profiles.owners.leaving') : t('hosted.profiles.owners.leaveConfirm', { profile: bizName(profile) })}
            pending={remove.isPending}
            onCancel={() => close('leave')}
            onConfirm={() => void runLeave()}
          />
        ) : (
          <button
            type="button"
            ref={(node) => void triggers.current.set('leave', node)}
            className="hp-link-button hp-danger press hp-owner-action"
            aria-label={t('hosted.profiles.owners.leaveAria', { profile: bizName(profile) })}
            onClick={() => open({ kind: 'leave' })}
          >
            {t('hosted.profiles.owners.leave')}
          </button>
        ))}
      {/* MUT-1657 (ux §5.1, Basel mut-1298-1210202503): with invites off, adding a partner is a question to us, its subject written */}
      {!view.invitesOn && actions.canRemove && (
        <p className="form-hint hp-owner-add">
          <button type="button" className="hp-link-button press" onClick={() => support.openAsk({ door: 'help', subject: 'owners' })}>
            {t('hosted.profilePage.ownersAsk')}
          </button>
        </p>
      )}
    </section>
  );
}

interface OwnerConfirmProps {
  title: string;
  body?: string;
  action: string;
  /** The dismiss button's label; Cancel by default. */
  cancelLabel?: string;
  /** danger (remove, leave, cancel an invite) or primary (hand over). */
  variant?: 'danger' | 'primary';
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** The in-place confirm (GroupDrawer's pattern, AD2): its heading takes focus; Cancel waits while the request runs (DR5). */
function OwnerConfirm({ title, body, action, cancelLabel, variant = 'danger', pending, onCancel, onConfirm }: OwnerConfirmProps) {
  const t = useT();
  const ids = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="hp-confirm hp-owner-confirm" role="group" aria-labelledby={`${ids}-title`}>
      <h3 id={`${ids}-title`} ref={heading} tabIndex={-1}>
        {title}
      </h3>
      {body && <p>{body}</p>}
      <div className="hp-empty-actions">
        <Button type="button" variant="secondary" aria-disabled={pending || undefined} onClick={() => !pending && onCancel()}>
          {cancelLabel ?? t('common.cancel')}
        </Button>
        <Button type="button" variant={variant} aria-disabled={pending || undefined} aria-busy={pending || undefined} onClick={() => !pending && onConfirm()}>
          {action}
        </Button>
      </div>
    </div>
  );
}
