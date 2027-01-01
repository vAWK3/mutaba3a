import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { FirmRole, ProfileMember } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { trackOfficeMemberInvited } from '../../analytics/clientManagerAnalytics';
import { ErrorIcon } from '../../../components/icons/generated';
import { Drawer } from '../../components/Drawer';
import { EarlierAccessNotice } from '../../components/EarlierAccessNotice';
import { earlierAccessOf, type EarlierAccess } from '../../data/earlierAccess';
import { PlanLimitNotice } from '../../components/PlanLimitNotice';
import { useInviteMember, useResendInvite } from '../../data/memberQueries';
import { inviteEnds } from '../accountant-invite/inviteState';
import { FIRM_ROLES, memberFailure, pendingFor, type MemberFailure } from './memberRules';

/**
 * MUT-1130 (MUT-298 ux §3.1, DR12): invite to the firm. Email, the role (Submitter by default) and Send invitation. The
 * answer is always "Invitation sent to {email}", whether or not the address has an account (D3). An address that
 * already has a pending invitation turns Send into Resend. People aren't counted on a paid plan (MUT-2634); a 409
 * PLAN_LIMIT (Starter) shows the plan-limit notice.
 */

const FORM_ID = 'hosted-invite-member-form';
/** Enough to catch a slip before sending; the server decides what an address is. */
const LOOKS_LIKE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface InviteDrawerProps {
  profileId: string;
  /** MUT-1551: the profile is an accountant office (its invites count as `office_member_invited`). */
  office?: boolean;
  items: readonly ProfileMember[];
  onRevokeOne: () => void;
  onClose: () => void;
}

export function InviteDrawer({ profileId, office, items, onRevokeOne, onClose }: InviteDrawerProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const ids = useId();
  const invite = useInviteMember(profileId);
  const resend = useResendInvite(profileId);
  const fieldRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<FirmRole>('SUBMITTER');
  const [problem, setProblem] = useState(false);
  const [failure, setFailure] = useState<MemberFailure | null>(null);
  const [sent, setSent] = useState<{ email: string; expiresAt: string } | null>(null);
  // MUT-2781: set by the server's answer to the first send; the next send confirms it.
  const [earlier, setEarlier] = useState<EarlierAccess | null>(null);

  const existing = pendingFor(items, email);
  const limit = failure?.kind === 'planLimit' ? failure.limit : null;
  const hasPending = items.some((item) => item.kind === 'invitation');
  const busy = invite.isPending || resend.isPending;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const address = email.trim();
    if (!LOOKS_LIKE_EMAIL.test(address)) {
      setProblem(true);
      fieldRef.current?.focus();
      return;
    }
    setProblem(false);
    setFailure(null);
    try {
      const answer = existing?.invitationId
        ? await resend.mutateAsync(existing.invitationId)
        : await invite.mutateAsync({ email: address, role, locale: language, earlierAccess: earlier ? 'NEW_ONLY' : 'ASK' });
      if (office) trackOfficeMemberInvited((existing?.role ?? role).toLowerCase());
      else void trackPortal('member_invited', { role: (existing?.role ?? role).toLowerCase() });
      setSent({ email: address, expiresAt: answer.expiresAt });
    } catch (error) {
      const had = earlierAccessOf(error);
      if (had) setEarlier(had);
      else setFailure(memberFailure(error));
    }
  }

  const footer = sent ? (
    <div className="drawer-footer-right">
      <Button type="button" onClick={onClose}>
        {t('hosted.members.done')}
      </Button>
    </div>
  ) : (
    <div className="drawer-footer-right">
      <Button type="button" variant="secondary" onClick={onClose}>
        {t('common.cancel')}
      </Button>
      {!limit && (
        <Button type="submit" form={FORM_ID} isLoading={busy} keepLabelWhileLoading aria-busy={busy || undefined}>
          {existing ? t('hosted.members.resend') : t('hosted.members.send')}
        </Button>
      )}
    </div>
  );

  return (
    <Drawer title={t('hosted.members.invite')} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      {sent ? (
        <p className="hp-banner" role="status" data-testid="invite-sent">
          <span>
            {t('hosted.members.sent', { email: `⁨${sent.email}⁩` })} · {t('hosted.members.expires', { date: inviteEnds(sent.expiresAt, language) })}
          </span>
        </p>
      ) : limit ? (
        <PlanLimitNotice limit={limit}>
          {hasPending && (
            <Button variant="secondary" size="sm" onClick={onRevokeOne}>
              {t('hosted.members.limit.revoke')}
            </Button>
          )}
        </PlanLimitNotice>
      ) : (
        <>
          {failure?.kind === 'rateLimited' && (
            <div className="hp-banner hp-banner-error" role="alert">
              <ErrorIcon className="hp-banner-icon" />
              <span>{tp('hosted.members.rateLimited', failure.minutes)}</span>
            </div>
          )}
          {(failure?.kind === 'unreachable' || failure?.kind === 'stale') && (
            <div className="hp-banner hp-banner-error" role="alert">
              <ErrorIcon className="hp-banner-icon" />
              <span>{t('hosted.members.failed')}</span>
            </div>
          )}
            <form id={FORM_ID} noValidate onSubmit={(event) => void onSubmit(event)}>
              <div className="form-group">
                <label className="form-label" htmlFor={`${ids}-email`}>
                  {t('hosted.members.email')}
                </label>
                <input
                  ref={fieldRef}
                  id={`${ids}-email`}
                  className={`input ${problem ? 'input-error' : ''}`}
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  dir="ltr"
                  autoFocus
                  readOnly={busy}
                  value={email}
                  aria-invalid={problem}
                  aria-describedby={problem ? `${ids}-error` : undefined}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setEarlier(null);
                  }}
                />
                {problem && (
                  <p className="form-error" id={`${ids}-error`}>
                    {t('hosted.sharing.invite.errors.invalid')}
                  </p>
                )}
              </div>
              <div className="form-group">
                <span className="form-label" id={`${ids}-role`}>
                  {t('hosted.members.roleLabel')}
                </span>
                <SegmentedControl
                  labelledBy={`${ids}-role`}
                  value={role}
                  onChange={setRole}
                  options={FIRM_ROLES.map((value) => ({ value, label: t(`hosted.members.firmRole.${value}`) }))}
                />
              </div>
              {earlier && <EarlierAccessNotice earlier={earlier} invitedAs={role} />}
            </form>
        </>
      )}
    </Drawer>
  );
}
