/* eslint-disable react-refresh/only-export-components */
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import type { HostedProfile } from '../api/client';
import { CATEGORIES_LIST, CATEGORIES_NEW, omitShellOverlay, parseProfileDrawer, type ProfileDrawerSearch } from '../data/filters';
import { ProfileCreateDrawer } from '../components/ProfileCreateDrawer';
import { ProfilesManageDrawer } from '../components/ProfilesManageDrawer';
import { CategoriesDrawer } from '../components/CategoriesDrawer';
import { BusinessDetailsDrawer } from '../components/BusinessDetailsDrawer';
import { ScheduleDrawer } from '../components/ScheduleDrawer';
import { usePersonWritable, useWritableFor } from '../session/me';
import { profilePagePath, type ProfileSection } from './youRoutes';

/**
 * The shell's profile drawers (MUT-183), on every page and on the empty state.
 * Their state is the URL (ADR-008, eng review R1): opening pushes a history
 * entry, so Back closes the drawer; closing replaces, so Back never reopens it.
 * The router strips these keys before any page sees them (`omitShellOverlay`).
 */

type Raw = Record<string, unknown>;

export function useProfileDrawers() {
  const navigate = useNavigate();
  const state = parseProfileDrawer(useSearch({ strict: false }) as Raw);
  // MUT-1389: a drawer opened from the chip's sheet takes the sheet's history entry, so Back returns to the page, not to the sheet
  const go = (next: ProfileDrawerSearch, replace: boolean) =>
    void navigate({ to: '.', search: (prev: Raw) => ({ ...omitShellOverlay(prev), ...next }), replace: replace || state.profiles === true } as never);
  return {
    state,
    /** MUT-1389: the profile chip's sheet (`?profiles=1`). */
    openProfiles: () => go({ profiles: 1 }, false),
    /** MUT-1430: the ✦ Special corner's menu (`?special=1`). */
    openSpecial: () => go({ special: 1 }, false),
    openNew: () => go({ newProfile: true }, false),
    openManage: () => go({ manageProfiles: true }, false),
    /** Within the Manage drawer: swap panes in place, no extra history entry. */
    showEdit: (profileId: string) => go({ editProfile: profileId }, true),
    showList: () => go({ manageProfiles: true }, true),
    /** MUT-604: the accountant's schedule of one profile (`?schedule=<id>`). */
    openSchedule: (profileId: string) => go({ schedule: profileId }, false),
    /** MUT-1409: the business profile's Business details (`?businessDetails=<id>`). */
    openBusinessDetails: (profileId: string) => go({ businessDetails: profileId }, false),
    /** MUT-964: the expense category editor, beside the Expenses title. */
    openCategories: () => go({ categories: CATEGORIES_LIST }, false),
    showCategoryPane: (pane: string) => go({ categories: pane }, true),
    close: () => go({}, true),
  };
}

export function ProfileDrawers({ active }: { active: HostedProfile | null }) {
  const drawers = useProfileDrawers();
  const { state } = drawers;
  // MUT-361 (review R4): a `?newProfile` link opens nothing while the lapse gate holds every profile the person has.
  const mayCreate = usePersonWritable();
  if (state.newProfile && mayCreate) return <ProfileCreateDrawer active={active} onClose={drawers.close} />;
  // MUT-1657 (ux R5): a profile's own things are sections of its settings page; their old drawer keys land there.
  const moved = active ? movedToProfilePage(state) : null;
  if (active && moved) return <Navigate to={profilePagePath(active.id, moved.profileId, moved.section)} replace />;
  if (state.businessDetails) return <BusinessDetailsDrawer profileId={state.businessDetails} onClose={drawers.close} />;
  if (state.schedule) return <ScheduleDrawer profileId={state.schedule} onClose={drawers.close} />;
  if (state.categories && active) {
    return <CategoriesHost profile={active} pane={state.categories} drawers={drawers} />;
  }
  if (state.manageProfiles || state.editProfile) {
    return (
      <ProfilesManageDrawer
        active={active}
        editId={state.editProfile}
        onEdit={drawers.showEdit}
        onBack={drawers.showList}
        onNew={drawers.openNew}
        onClose={drawers.close}
      />
    );
  }
  return null;
}

/** MUT-1657: `?editProfile=<id>` → Details, `?schedule=<id>` → Accountant, `?businessDetails=<id>` → Business details. */
export function movedToProfilePage(state: ProfileDrawerSearch): { profileId: string; section: ProfileSection } | null {
  if (state.editProfile) return { profileId: state.editProfile, section: 'details' };
  if (state.schedule) return { profileId: state.schedule, section: 'accountant' };
  if (state.businessDetails) return { profileId: state.businessDetails, section: 'business' };
  return null;
}

/** MUT-964: a `?categories` link on a read-only profile opens nothing, as `?newExpense` does. */
function CategoriesHost({ profile, pane, drawers }: { profile: HostedProfile; pane: string; drawers: ReturnType<typeof useProfileDrawers> }) {
  const writable = useWritableFor(profile);
  if (!writable) return null;
  return <CategoriesDrawer profileId={profile.id} pane={pane} onPane={drawers.showCategoryPane} onList={() => drawers.showCategoryPane(CATEGORIES_LIST)} onNew={() => drawers.showCategoryPane(CATEGORIES_NEW)} onClose={drawers.close} />;
}
