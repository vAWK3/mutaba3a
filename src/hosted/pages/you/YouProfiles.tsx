import { useNavigate } from '@tanstack/react-router';
import { MalafatMembersSection } from '../../components/MalafatMembersSection';
import { useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { HostedProfile } from '../../api/client';
import { ProfileKindLine } from '../../components/ProfileKindLine';
import { ProfileLogo } from '../../components/ProfileLogo';
import { RowButton, RowGroup } from '../../components/YouRows';
import { SharingEntryRow } from '../../components/SharingEntryRow';
import { InvoicingEntryRow } from '../../components/InvoicingEntryRow';
import { EmployeesEntryRow } from '../../components/EmployeesEntryRow';
import { ScheduleEntryRow } from '../../components/ScheduleEntryRow';
import { atProfileCap, canCreateProfile } from '../../data/profileRules';
import { maySeeMembers } from '../../data/roleAccess';
import { useMe } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { useProfileDrawers } from '../../shell/ProfileDrawers';
import { switchTarget } from '../../shell/youRoutes';

/**
 * You › Profiles (MUT-425; was the profile switcher, hosted-portal.md §7.2): each profile with its logo, kind and the
 * shared cue; New profile and Manage profiles (MUT-183); the note that local profiles stay on the device.
 * Picking a profile, the open one included, goes to its home (MUT-657 E-3), never the record: a client id from one
 * firm means nothing in another. At the cap, New profile stays focusable and says why it does
 * nothing (`aria-disabled`, plan §2.2).
 */
export function YouProfiles({ active }: { active: HostedProfile | null }) {
  const t = useT();
  const tp = useTp();
  const me = useMe();
  // MUT-286: signed out, the local-mode note and the profile logos stay off (no server holds them)
  const local = useIsLocalMode();
  const drawers = useProfileDrawers();
  const navigate = useNavigate();
  const canCreate = canCreateProfile(me);
  const atCap = atProfileCap(me);

  // MUT-361 (review): say why New profile is off when the lapse gate, not the cap, holds it
  const newProfileSub = atCap
    ? tp('hosted.profiles.used', me.limits.maxOwnedProfiles, { owned: String(me.limits.ownedProfiles) })
    : !canCreate
      ? t('hosted.billing.gate.newProfileBlocked')
      : undefined;

  return (
    <>
      <RowGroup>
        {me.profiles.map((profile) => {
          const current = profile.id === active?.id;
          return (
            <RowButton
              key={profile.id}
              current={current}
              lead={
                <span className="hp-check" aria-hidden="true">
                  {current ? '✓' : ''}
                </span>
              }
              label={
                <span className="hp-option-line">
                  {!local && <ProfileLogo profile={profile} />}
                  <span dir="auto">{profile.name}</span>
                </span>
              }
              sub={<ProfileKindLine profile={profile} viewerId={me.user.id} />}
              onClick={() => void navigate({ to: switchTarget(profile.id) })}
            />
          );
        })}
        {/* MUT-1130 (MUT-306): a firm that invited this person; the row reopens "Join {firm}?" */}
        {!local &&
          (me.invitations ?? []).map((invitation) => (
            <RowButton
              key={invitation.id}
              lead={<span className="hp-check" aria-hidden="true" />}
              label={
                <span className="hp-option-line">
                  <span dir="auto">{invitation.firmName}</span>
                  <span className="hp-pill-open">{t('hosted.members.invited')}</span>
                </span>
              }
              onClick={() => void navigate({ to: '/firm-invite', search: { id: invitation.id } })}
            />
          ))}
      </RowGroup>
      {/* MUT-561: the open profile's Sharing page, for its owner on a server with accountant access */}
      {active && <SharingEntryRow profile={active} place="you" />}
      {/* MUT-604: the open Business profile's accountant's schedule */}
      {active && <ScheduleEntryRow profile={active} />}
      {/* MUT-646: the open profile's invoicing setup, where issuing is on for it */}
      {active && <InvoicingEntryRow profile={active} />}
      {/* MUT-995: the open profile's Employees, for its owner where payroll is on */}
      {active && <EmployeesEntryRow profile={active} />}
      {/* MUT-596: the open firm's members, read-only, when Malafat manages them */}
      {/* MUT-305: not for a firm submitter (the server answers 403) */}
      {active?.managedInMalafat && !local && maySeeMembers(active) && <MalafatMembersSection profileId={active.id} />}
      <RowGroup>
        <RowButton tone="action" inert={!canCreate} label={t('hosted.shell.switcher.newProfile')} sub={newProfileSub} onClick={drawers.openNew} />
        <RowButton tone="action" label={t('hosted.shell.switcher.manage')} onClick={drawers.openManage} />
      </RowGroup>
    </>
  );
}
