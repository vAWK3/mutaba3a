import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { BusinessDetailsEntryRow } from '../components/BusinessDetailsEntryRow';
import { EmployeesEntryRow } from '../components/EmployeesEntryRow';
import { InvoicingEntryRow } from '../components/InvoicingEntryRow';
import { MalafatMembersSection } from '../components/MalafatMembersSection';
import { ProfileLogo } from '../components/ProfileLogo';
import { ScheduleEntryRow } from '../components/ScheduleEntryRow';
import { SharingEntryRow } from '../components/SharingEntryRow';
import { RowButton, RowGroup, RowNavLink } from '../components/YouRows';
import { YouAccountantMessagesRow } from '../components/YouAccountantMessagesRow';
import { atProfileCap, canCreateProfile, profileMarkOf } from '../data/profileRules';
import { maySeeFirmPage, maySeeMembers } from '../data/roleAccess';
import { useMe, useWritableFor } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { PROFILE_CHIP_ID, PROFILE_SHEET_ID } from './ProfileChip';
import { useProfileDrawers } from './ProfileDrawers';
import { switchTarget } from './profileSwitch';
import { useTp } from '../../lib/i18n/plural';

/**
 * The profile chip's sheet (MUT-1389, Model 2): every profile with one mark (Yours, Co-owned, Personal, Member; a firm's
 * invitation says Invited), then «This profile» (everything that belongs to the open profile: what You › Profiles held,
 * plus Categories), then New profile and Manage profiles. A popover under the chip on a desktop and a bottom sheet on a phone
 * (one DOM, CSS decides). Its state is the URL key `?profiles=1` (Back closes it), so the old You › Profiles address can
 * open it. A dialog: focus goes in, Tab stays in, the arrow keys walk the profiles, Escape and a tap outside close it and
 * give focus back to the chip. `active` is null on the Glance's cross-profile page only when no profile is open.
 */

/**
 * Where the sheet's start edge and top go to sit under the chip; only the desktop layout reads them (the phone's is a
 * bottom sheet). Measured once when the sheet mounts, which is when it opens.
 */
function chipAnchor(): CSSProperties | undefined {
  const chip = document.getElementById(PROFILE_CHIP_ID);
  if (!chip) return undefined;
  const rect = chip.getBoundingClientRect();
  const rtl = document.documentElement.dir === 'rtl';
  return { '--hp-sheet-x': `${rtl ? window.innerWidth - rect.right : rect.left}px`, '--hp-sheet-top': `${rect.bottom + 8}px` } as CSSProperties;
}

export function ProfileSheet({ active }: { active: HostedProfile | null }) {
  const drawers = useProfileDrawers();
  if (!drawers.state.profiles) return null;
  return <OpenSheet active={active} />;
}

function OpenSheet({ active }: { active: HostedProfile | null }) {
  const t = useT();
  const tp = useTp();
  const me = useMe();
  const local = useIsLocalMode();
  const drawers = useProfileDrawers();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const panelRef = useRef<HTMLDivElement>(null);
  const [anchor] = useState(chipAnchor);
  const canCreate = canCreateProfile(me);
  const atCap = atProfileCap(me);
  const newProfileSub = atCap
    ? tp('hosted.profiles.used', me.limits.maxOwnedProfiles, { owned: String(me.limits.ownedProfiles) })
    : !canCreate
      ? t('hosted.billing.gate.newProfileBlocked')
      : undefined;

  const dismiss = useCallback(() => {
    drawers.close();
    document.getElementById(PROFILE_CHIP_ID)?.focus();
  }, [drawers]);

  // Focus goes in: the open profile's row, else the first
  useEffect(() => {
    const panel = panelRef.current;
    const start = panel?.querySelector<HTMLElement>('[data-profile-row][aria-current="true"]') ?? panel?.querySelector<HTMLElement>('[data-profile-row]');
    start?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const panel = panelRef.current;
    if (!panel) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      dismiss();
      return;
    }
    if (event.key === 'Tab') {
      const focusable = [...panel.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const rows = [...panel.querySelectorAll<HTMLElement>('[data-profile-row]')];
      const at = rows.indexOf(document.activeElement as HTMLElement);
      if (at === -1) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      rows[(at + step + rows.length) % rows.length].focus();
    }
  };

  return (
    <div className="hp-sheet-layer">
      <div className="hp-sheet-scrim" onClick={dismiss} aria-hidden="true" />
      <div
        ref={panelRef}
        id={PROFILE_SHEET_ID}
        role="dialog"
        aria-modal="true"
        aria-label={t('hosted.shell.chip.sheet')}
        className="hp-sheet"
        style={anchor}
        onKeyDown={onKeyDown}
      >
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
                tail={<span className="hp-profile-mark">{t(`hosted.shell.chip.mark.${profileMarkOf(profile)}`)}</span>}
                profileRow
                onClick={() => void navigate({ to: switchTarget(pathname, profile.id, profile) })}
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
                  </span>
                }
                tail={<span className="hp-profile-mark">{t('hosted.members.invited')}</span>}
                onClick={() => void navigate({ to: '/firm-invite', search: { id: invitation.id } })}
              />
            ))}
        </RowGroup>
        {active && <ThisProfile profile={active} local={local} />}
        <RowGroup>
          <RowButton tone="action" inert={!canCreate} label={t('hosted.shell.switcher.newProfile')} sub={newProfileSub} onClick={drawers.openNew} />
          <RowButton tone="action" label={t('hosted.shell.switcher.manage')} onClick={drawers.openManage} />
        </RowGroup>
      </div>
    </div>
  );
}

/** «This profile»: what belongs to the open profile. Each row shows only where its page would open (the same rules as before). */
function ThisProfile({ profile, local }: { profile: HostedProfile; local: boolean }) {
  const t = useT();
  const drawers = useProfileDrawers();
  const writable = useWritableFor(profile);
  return (
    <section className="hp-sheet-this" aria-label={t('hosted.shell.chip.thisProfile')}>
      <h2 className="hp-you-group-label">{t('hosted.shell.chip.thisProfile')}</h2>
      {/* MUT-1409: the business profile's registration details */}
      <BusinessDetailsEntryRow profile={profile} />
      {/* MUT-561: the profile's Sharing page, for its owner on a server with accountant access */}
      <SharingEntryRow profile={profile} place="you" />
      {/* MUT-984: what the person's accountants sent them (the list is the person's; the server holds no profile on a message) */}
      {!local && <YouAccountantMessagesRow />}
      {/* MUT-604: the Business profile's accountant's schedule */}
      <ScheduleEntryRow profile={profile} />
      {/* MUT-646: the profile's invoicing setup, where issuing is on for it */}
      <InvoicingEntryRow profile={profile} />
      {/* MUT-995: the profile's Employees, for its owner where payroll is on */}
      <EmployeesEntryRow profile={profile} />
      {/* MUT-964: the expense category editor, which only a person who can write may open */}
      {writable && (
        <RowGroup>
          <RowButton label={t('hosted.categories.title')} onClick={drawers.openCategories} />
        </RowGroup>
      )}
      {/* MUT-1430: Firm left the pill; a firm's owner and bookkeeper open its page from here */}
      {maySeeFirmPage(profile) && (
        <RowGroup>
          <RowNavLink label={t('hosted.shell.chip.firm')} to={`/p/${profile.id}/firm`} />
        </RowGroup>
      )}
      {/* MUT-596: the firm's members, read-only, when Malafat manages them; MUT-305: not for a firm submitter */}
      {profile.managedInMalafat && !local && maySeeMembers(profile) && <MalafatMembersSection profileId={profile.id} />}
    </section>
  );
}
