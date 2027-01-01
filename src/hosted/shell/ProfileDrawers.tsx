/* eslint-disable react-refresh/only-export-components */
import { Navigate, useNavigate, useRouterState, useSearch } from '@tanstack/react-router';
import type { HostedProfile } from '../api/client';
import { CATEGORIES_LIST, CATEGORIES_NEW, clearOverlay, parseProfileDrawer, type ProfileDrawerSearch } from '../data/filters';
import { ProfileCreateDrawer } from '../components/ProfileCreateDrawer';
import { CategoriesDrawer } from '../components/CategoriesDrawer';
import { AddInvoicesDrawer } from '../components/invoices/AddInvoicesDrawer';
import { BillingAddressDrawer } from '../components/BillingAddressDrawer';
import { BusinessDetailsDrawer } from '../components/BusinessDetailsDrawer';
import { AskedDrawer } from '../components/asked/AskedDrawer';
import { ScheduleDrawer } from '../components/ScheduleDrawer';
import { useMe, usePersonWritable, useWritableFor } from '../session/me';
import { ChaseDrawer } from '../components/collections/ChaseDrawer';
import { collectionsFor, parseChase } from '../data/collectionRules';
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
    void navigate({ to: '.', search: (prev: Raw) => ({ ...clearOverlay(prev), ...next }), replace: replace || state.profiles === true } as never);
  return {
    state,
    /** MUT-1389: the profile chip's sheet (`?profiles=1`). */
    openProfiles: () => go({ profiles: 1 }, false),
    /** MUT-1430: the ✦ Special corner's menu (`?special=1`). */
    openSpecial: () => go({ special: 1 }, false),
    /** MUT-2546: the search (`?find=1`). */
    openFind: () => go({ find: 1 }, false),
    openNew: () => go({ newProfile: true }, false),
    /** MUT-2324: one customer's chase card in one currency (`?chase=`). */
    openChase: (customerId: string, currency: string) => go({ chase: `${customerId}:${currency}` }, false),
    /** MUT-604: the accountant's schedule of one profile (`?schedule=<id>`). */
    openSchedule: (profileId: string) => go({ schedule: profileId }, false),
    /** MUT-1409: the business profile's Business details (`?businessDetails=<id>`). */
    openBusinessDetails: (profileId: string) => go({ businessDetails: profileId }, false),
    /** MUT-2420: a business's billing address (`?billingAddress=<id>`), to confirm or change. */
    openBillingAddress: (profileId: string) => go({ billingAddress: profileId }, false),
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
  const { user, profiles } = useMe();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (state.newProfile && mayCreate) return <ProfileCreateDrawer active={active} onClose={drawers.close} />;
  // MUT-1657 (ux R5): a profile's own things are sections of its settings page; their old drawer keys land there.
  const moved = active ? movedToProfilePage(state) : null;
  if (active && moved) return <Navigate to={profilePagePath(active.id, moved.profileId, moved.section)} replace />;
  // MUT-1941: the ✦ corner's Invoice tile; opens nothing where the inbox is off for the profile.
  if (state.addInvoices && active) return <AddInvoicesDrawer profile={active} onClose={drawers.close} />;
  // MUT-2690: an owner's; the page under it stays.
  if (state.asked && active?.owned === true) return <AskedDrawer key={state.asked} profile={active} requestId={state.asked} onClose={drawers.close} />;
  if (state.businessDetails) return <BusinessDetailsDrawer profileId={state.businessDetails} onClose={drawers.close} />;
  // MUT-2420: an owner's, where the server asks for it; read-only doesn't hold it back.
  const billed = state.billingAddress ? profiles.find((p) => p.id === state.billingAddress && p.owned === true && p.jurisdiction) : undefined;
  if (billed) return <BillingAddressDrawer key={billed.id} profileId={billed.id} onClose={drawers.close} />;
  if (state.schedule) return <ScheduleDrawer profileId={state.schedule} onClose={drawers.close} />;
  if (state.categories && active) {
    return <CategoriesHost profile={active} pane={state.categories} drawers={drawers} />;
  }
  const chase = active && collectionsFor(active, user.features) ? parseChase(state.chase) : null;
  if (chase && active) return <ChaseDrawer key={state.chase} profile={active} customerId={chase.customerId} currency={chase.currency} place={pathname.includes('/owed') ? 'owed_row' : 'home_card'} customerLink onClose={drawers.close} />;
  // MUT-1658: Manage profiles is gone; its old address opens the chip's sheet.
  if (state.manageProfiles) return <Navigate to="." search={((prev: Raw) => ({ ...clearOverlay(prev), profiles: 1 })) as never} replace />;
  return null;
}

/** MUT-1657: `?editProfile=<id>` → Details, `?schedule=<id>` → Accountant, `?businessDetails=<id>` → Business details. */
export function movedToProfilePage(state: ProfileDrawerSearch): { profileId: string; section: ProfileSection } | null {
  if (state.editProfile) return { profileId: state.editProfile, section: 'details' };
  if (state.schedule) return { profileId: state.schedule, section: 'accountant' };
  if (state.businessDetails) return { profileId: state.businessDetails, section: 'details' };
  return null;
}

/** MUT-964: a `?categories` link on a read-only profile opens nothing, as `?newExpense` does. */
function CategoriesHost({ profile, pane, drawers }: { profile: HostedProfile; pane: string; drawers: ReturnType<typeof useProfileDrawers> }) {
  const writable = useWritableFor(profile);
  if (!writable) return null;
  return <CategoriesDrawer profileId={profile.id} pane={pane} onPane={drawers.showCategoryPane} onList={() => drawers.showCategoryPane(CATEGORIES_LIST)} onNew={() => drawers.showCategoryPane(CATEGORIES_NEW)} onClose={drawers.close} />;
}
