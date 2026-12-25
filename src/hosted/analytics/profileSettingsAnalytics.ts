import type { ProfileSection } from '../shell/youRoutes';
import type { CreateId } from '../shell/create/createEntries';
import type { QuickEntryId } from '../shell/quickEntries';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-1657 (contract 2.90.0): a profile's settings page opened on a section, and how it was reached. Never the profile's
 * name or id. Leaves through `trackPortal`, so it reaches PostHog only for an opted-in person.
 */
export type ProfileSettingsEntry = 'chip' | 'gear' | 'business' | 'deeplink';
export type MoreItem = 'client_books' | 'reports' | 'budget' | 'ledger' | 'exchange' | 'groups' | 'matters' | 'events' | QuickEntryId | CreateId;

export const trackProfileSettingsOpened = (section: ProfileSection, entry: ProfileSettingsEntry) => void trackPortal('profile_settings_opened', { section, entry });
export const trackMoreItemOpened = (item: MoreItem, entryPoint?: 'plus') => void trackPortal('more_item_opened', { item, ...(entryPoint ? { entry_point: entryPoint } : {}) });
