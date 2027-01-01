import { useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { FirmRole, ProfileMember } from '../../api/client';
import { InPlaceConfirm, useConfirmStep } from '../../components/InPlaceConfirm';
import { RowSwitch } from '../../components/YouRows';
import { ErrorIcon } from '../../../components/icons/generated';
import { inviteEnds } from '../accountant-invite/inviteState';
import { PlanLimitNotice } from '../../components/PlanLimitNotice';
import { FIRM_ROLES, isExpired, isInvitation, isWithoutAccess, type MemberFailure } from './memberRules';

/**
 * MUT-1130 (MUT-298 DR7, ux §3.1): one row of Firm › Members, a member or a pending invitation. A member: name, the role
 * (a select for an owner, who saves on change; plain text for a bookkeeper) and Remove, an in-place confirm. An
 * invitation: the address, "Invited · expires {date}", Resend and Revoke (an in-place confirm). The last owner's row
 * says "Last owner" and keeps role and Remove off. Somebody on the Barmajiyat team with no role here (MUT-1893) reads "No
 * access in MTB3A" where the role is, and has no Remove: the team is managed on the Barmajiyat page. No sentence explains a role (U9).
 */

export interface MemberRowProps {
  member: ProfileMember;
  /** An owner on a firm Malafat doesn't manage: the select and the actions. */
  editable: boolean;
  lastOwner: boolean;
  failure: MemberFailure | null;
  /** MUT-1551: on an accountant office, how many clients this member manages. */
  clientCount?: number | null;
  /** MUT-2574: on an accountant office, for its owner: turns clients' payroll on or off for a staff member. */
  onPayroll?: (member: ProfileMember, on: boolean) => void;
  payrollBusy?: boolean;
  onRole: (member: ProfileMember, role: FirmRole) => void;
  onRemove: (member: ProfileMember) => Promise<boolean>;
  onResend: (member: ProfileMember) => void;
  onRevoke: (member: ProfileMember) => Promise<boolean>;
}

export function MemberRow({ member, editable, lastOwner, failure, clientCount, onPayroll, payrollBusy, onRole, onRemove, onResend, onRevoke }: MemberRowProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const { open, ask, cancel, triggerRef } = useConfirmStep();
  const [busy, setBusy] = useState(false);
  const invited = isInvitation(member);
  const withoutAccess = isWithoutAccess(member);
  const roleLabel = (role: FirmRole) => t(`hosted.members.firmRole.${role}`);

  async function confirmed() {
    setBusy(true);
    const done = await (invited ? onRevoke(member) : onRemove(member));
    setBusy(false);
    if (!done) cancel();
  }

  const expires = member.expiresAt ? inviteEnds(member.expiresAt, language) : '';
  const name = member.name;

  return (
    <li className="hp-passkey-row hp-member-row" data-testid={invited ? 'member-invitation' : 'member-row'} data-role={member.role ?? undefined}>
      <div className="hp-passkey-text">
        <span className="hp-passkey-name" dir="auto">
          {name}
          {member.you && <span className="hp-pill-open hp-member-you">{t('hosted.members.you')}</span>}
        </span>
        {/* MUT-2618: a team Malafat manages names each seat's role there, and who hasn't signed in yet (no role here) */}
        {member.malafatRole && (
          <span className="hp-option-sub">{[t(`hosted.members.role.${member.malafatRole}`), member.pending && t('hosted.members.pending')].filter(Boolean).join(' · ')}</span>
        )}
        {withoutAccess && member.pending && <span className="hp-option-sub">{t('hosted.members.pending')}</span>}
        {invited && <span className="hp-option-sub">{isExpired(member) ? t('hosted.members.invitedExpired') : t('hosted.members.invitedUntil', { date: expires })}</span>}
        {lastOwner && <span className="hp-option-sub">{t('hosted.members.lastOwner')}</span>}
        {clientCount != null && !invited && !withoutAccess && <span className="hp-option-sub" data-testid="member-client-count">{tp('hosted.office.clients', clientCount)}</span>}
      </div>
      {!open && (
        <div className="hp-passkey-actions">
          {withoutAccess && !(editable && member.userId) && <span className="hp-pill-open">{t('hosted.shell.chip.noAccess')}</span>}
          {(member.role || (withoutAccess && editable && member.userId)) && (
            editable && !invited ? (
              <select
                className="input hp-member-role"
                aria-label={t('hosted.members.roleLabel')}
                value={member.role ?? ''}
                disabled={lastOwner}
                onChange={(event) => onRole(member, event.target.value as FirmRole)}
              >
                {!member.role && (
                  <option value="" disabled>
                    {t('hosted.shell.chip.noAccess')}
                  </option>
                )}
                {FIRM_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role)}
                  </option>
                ))}
              </select>
            ) : (
              <span className="hp-pill-open">{member.role && roleLabel(member.role)}</span>
            )
          )}
          {editable && invited && (
            <button type="button" className="hp-link-button" onClick={() => onResend(member)}>
              {t('hosted.members.resend')}
            </button>
          )}
          {editable && !lastOwner && !withoutAccess && (
            <button ref={triggerRef} type="button" className="hp-link-button hp-danger" onClick={ask}>
              {invited ? t('hosted.members.revoke') : member.you ? t('hosted.members.leave') : t('hosted.members.remove')}
            </button>
          )}
        </div>
      )}
      {/* The server sends `clientPayroll` for staff only, and to an owner of the office only */}
      {!open && onPayroll && member.clientPayroll !== undefined && (
        <div className="hp-member-switch">
          <RowSwitch label={t('hosted.office.payroll')} on={member.clientPayroll} busy={payrollBusy} onToggle={() => onPayroll(member, !member.clientPayroll)} />
        </div>
      )}
      {open && (
        <InPlaceConfirm
          appearance="row"
          message={invited ? t('hosted.members.revokeAsk', { name }) : member.you ? t('hosted.members.leaveAsk') : t('hosted.members.removeAsk', { name })}
          cancelLabel={t('common.cancel')}
          confirmLabel={invited ? t('hosted.members.revoke') : member.you ? t('hosted.members.leave') : t('hosted.members.remove')}
          busy={busy}
          onCancel={cancel}
          onConfirm={() => void confirmed()}
        />
      )}
      {failure?.kind === 'planLimit' && <PlanLimitNotice limit={failure.limit} />}
      {failure && failure.kind !== 'planLimit' && (
        <p className="hp-field-error hp-member-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(failure.kind === 'lastOwner' ? 'hosted.members.lastOwner' : 'hosted.members.failed')}</span>
        </p>
      )}
    </li>
  );
}
