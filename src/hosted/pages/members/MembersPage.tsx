import { useState } from 'react';
import { Navigate, useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { FirmRole, HostedProfile, ProfileMember } from '../../api/client';
import { Empty, QueryView } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { useToast } from '../../components/Toast';
import { mayManageMembers, maySeeTeam, maySeeTeamPage } from '../../data/roleAccess';
import { ownersSectionVisible } from '../../data/profileRules';
import { ProfileOwnersSection } from '../../components/ProfileOwnersSection';
import { useLeftProfile } from '../../session/useLeftProfile';
import { useChangeRole, useMembers, useRemoveMember, useResendInvite, useRevokeInvite, useSetMemberPayroll, useTeamRole } from '../../data/memberQueries';
import { useWriteGate } from '../../session/me';
import { destinationPath } from '../../shell/destinations';
import { useBusinessBack } from '../../shell/nav/useBusinessBack';
import { PageHeader } from '../views/shared';
import { MalafatMark } from '../../components/MalafatMark';
import { InviteDrawer } from './InviteDrawer';
import { useOfficeCounts } from '../../data/clientManagerQueries';
import { useFirmTabs } from './firmTabs';
import { SectionTabs } from '../../components/SectionTabs';
import { RowGroup, RowSwitch } from '../../components/YouRows';
import { useSetFirmApproval } from '../../data/approvalQueries';
import { MemberRow } from './MemberRow';
import { isInvitation, isLastOwner, isWithoutAccess, memberFailure, type MemberFailure } from './memberRules';

/**
 * MUT-1130 (MUT-298 DR1, DR7, ux §3.1): Firm › Members, `/p/$profileId/firm`. The owner sees every row and acts on it;
 * the bookkeeper reads the same list with nothing to press (access comes from GET /v1/me's role, never a role list
 * here). Invite opens a drawer.
 * A firm Malafat manages is a list to read, and says so: its changes happen there (MUT-2618: it was also the profile's
 * Members section).
 * MUT-2617: everyone who can sign in is here, so a business that can be co-owned lists its owners first (invite, remove,
 * leave, hand over, as the Owners card did), and they aren't repeated among the members.
 * MUT-1893: somebody on the business's Barmajiyat team with no role here is in the list too, for an owner: the role is
 * chosen in their row, saved at once with Undo.
 */

export function MembersPage({ profile }: { profile: HostedProfile }) {
  if (!maySeeTeam(profile)) return <Navigate to={destinationPath(profile.id, 'home')} replace />;
  return <MembersBody profile={profile} />;
}

function MembersBody({ profile }: { profile: HostedProfile }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const showToast = useToast();
  const { writable } = useWriteGate();
  const firmTabs = useFirmTabs(profile);
  const back = useBusinessBack(undefined);
  const owners = ownersSectionVisible(profile);
  const leftProfile = useLeftProfile();
  const members = useMembers(profile.id);
  const changeRole = useChangeRole(profile.id);
  const teamRole = useTeamRole(profile.id);
  const remove = useRemoveMember(profile.id);
  const resend = useResendInvite(profile.id);
  const revoke = useRevokeInvite(profile.id);
  const setPayroll = useSetMemberPayroll(profile.id);
  const [inviting, setInviting] = useState(false);
  // MUT-1551: an accountant office's team shows how many clients each member manages (the desk's rows carry it).
  const counts = useOfficeCounts(profile.accountantOffice === true);
  const [failed, setFailed] = useState<{ key: string; failure: MemberFailure } | null>(null);

  const managed = members.data?.managedInMalafat === true;
  const editable = mayManageMembers(profile) && !managed && writable;
  const items = members.data?.items ?? [];
  const rowKey = (member: ProfileMember) => member.userId ?? member.invitationId ?? member.name;

  function onGiveRole(member: ProfileMember, role: FirmRole) {
    if (!member.userId) return;
    const userId = member.userId;
    const onError = (error: unknown) => setFailed({ key: userId, failure: memberFailure(error) });
    setFailed(null);
    teamRole.mutate(
      { userId, role },
      {
        onSuccess: () =>
          showToast(t('hosted.members.saved'), {
            tone: 'info',
            motion: 'undo',
            action: { label: t('hosted.members.undo'), onAction: () => teamRole.mutate({ userId, role: null }, { onError }) },
          }),
        onError,
      },
    );
  }

  function onRole(member: ProfileMember, role: FirmRole) {
    if (isWithoutAccess(member)) {
      onGiveRole(member, role);
      return;
    }
    const previous = member.role;
    if (!member.userId || !previous || role === previous) return;
    const userId = member.userId;
    setFailed(null);
    changeRole.mutate(
      { userId, role },
      {
        onSuccess: () =>
          showToast(t('hosted.members.saved'), {
            tone: 'info',
            motion: 'undo',
            action: { label: t('hosted.members.undo'), onAction: () => changeRole.mutate({ userId, role: previous }) },
          }),
        onError: (error) => setFailed({ key: rowKey(member), failure: memberFailure(error) }),
      },
    );
  }

  // MUT-2574: also on a team Malafat manages and on a read-only plan: the switch is the office's own, and nobody else can turn it on.
  function onPayroll(member: ProfileMember, on: boolean) {
    if (!member.userId) return;
    setFailed(null);
    setPayroll.mutate({ userId: member.userId, on }, { onError: (error) => setFailed({ key: rowKey(member), failure: memberFailure(error) }) });
  }

  async function onRemove(member: ProfileMember): Promise<boolean> {
    setFailed(null);
    try {
      await remove.mutateAsync(member);
      // Leaving the firm: it is no longer one of this person's profiles
      if (member.you) void navigate({ to: '/' });
      return true;
    } catch (error) {
      setFailed({ key: rowKey(member), failure: memberFailure(error) });
      return false;
    }
  }

  async function onRevoke(member: ProfileMember): Promise<boolean> {
    setFailed(null);
    try {
      await revoke.mutateAsync(member);
      return true;
    } catch (error) {
      setFailed({ key: rowKey(member), failure: memberFailure(error) });
      return false;
    }
  }

  function onResend(member: ProfileMember) {
    if (!member.invitationId) return;
    setFailed(null);
    resend.mutate(member.invitationId, {
      onSuccess: () => showToast(t('hosted.members.sent', { email: `⁨${member.name}⁩` }), { tone: 'info' }),
      onError: (error) => setFailed({ key: rowKey(member), failure: memberFailure(error) }),
    });
  }

  const pending = items.filter(isInvitation);
  const people = items.filter((item) => !isInvitation(item) && !(owners && item.role === 'OWNER'));

  return (
    <>
      <PageHeader title={t('hosted.profilePage.sections.firm')} back={back}>
        {editable && (
          <div className="hp-member-head">
            <Button onClick={() => setInviting(true)}>{t('hosted.members.invite')}</Button>
          </div>
        )}
      </PageHeader>
      {/* MUT-312: Members · Month close */}
      {/* VAT and Month close admit the Team rule only, so an owner without a team sees no tabs */}
      {!managed && maySeeTeamPage(profile) && <SectionTabs {...firmTabs} />}
      {managed && (
        <p className="form-hint hp-title-with-mark">
          <MalafatMark size={16} />
          <span>{t('hosted.members.managed')}</span>
        </p>
      )}
      {!writable && <ReadOnlyNotice profile={profile} />}
      {/* MUT-307 (ux §1.2): the owner's one approval switch, at the top of Members */}
      {mayManageMembers(profile) && <ApprovalSwitch profile={profile} writable={writable} />}
      {owners && <ProfileOwnersSection profileId={profile.id} clientCounts={counts} onLeft={(left) => void leftProfile(left)} onBusyChange={() => undefined} onLeaveConfirmChange={() => undefined} />}
      <QueryView queries={[members]} data={members.data} isEmpty={(data) => data.items.length === 0} empty={<Empty title={t('hosted.members.title')} />}>
        {() => people.length + pending.length > 0 && (
          <ul className="hp-passkey-list hp-member-list" aria-label={t('hosted.members.title')}>
            {[...people, ...pending].map((member, index) => (
              <MemberRow
                // Somebody who hasn't signed in yet has no id, and their name may not be known.
                key={member.userId ?? member.invitationId ?? `waiting-${index}`}
                member={member}
                editable={editable}
                lastOwner={isLastOwner(items, member)}
                clientCount={counts && member.userId ? (counts.get(member.userId) ?? 0) : null}
                failure={failed?.key === rowKey(member) ? failed.failure : null}
                onPayroll={onPayroll}
                payrollBusy={setPayroll.isPending && setPayroll.variables?.userId === member.userId}
                onRole={onRole}
                onRemove={onRemove}
                onResend={onResend}
                onRevoke={onRevoke}
              />
            ))}
          </ul>
        )}
      </QueryView>
      {inviting && (
        <InviteDrawer
          profileId={profile.id}
          office={profile.accountantOffice === true}
          items={items}
          onRevokeOne={() => setInviting(false)}
          onClose={() => setInviting(false)}
        />
      )}
    </>
  );
}

/** MUT-307: "Approve submitters' expenses". Off decides nothing: waiting rows stay waiting (§5.3). */
function ApprovalSwitch({ profile, writable }: { profile: HostedProfile; writable: boolean }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const set = useSetFirmApproval(profile.id);
  const on = set.isPending && set.variables !== undefined ? set.variables : profile.requireApproval;
  return (
    <RowGroup>
      <RowSwitch
        label={t('hosted.approval.switch')}
        on={on}
        busy={set.isPending}
        inert={!writable}
        onToggle={() => set.mutate(!profile.requireApproval, { onError: () => showToast(t('hosted.members.failed'), { tone: 'error' }) })}
      />
    </RowGroup>
  );
}
