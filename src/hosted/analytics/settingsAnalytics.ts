import { trackPortal } from './portalAnalytics';

/**
 * MUT-1577 (contract 2.74.0): the Settings events. Ids go with dashes as underscores (the contract's enum values);
 * never a value a person set. They leave through `trackPortal`, so they reach PostHog only for an opted-in person.
 */
const contractId = (id: string) => id.replaceAll('-', '_');

export type SettingsScreen = 'list' | 'security' | 'plan' | 'notifications' | 'privacy' | 'ways' | 'about' | 'help' | 'get-started' | 'end';
export type SettingInfo = 'usage' | 'receipt_ai' | 'tips' | 'quiet_days' | 'unclaimed_alerts' | 'hide_personal' | 'marketing_email' | 'weekly_guide';

export const trackSettingsOpened = (group: SettingsScreen) => void trackPortal('settings_opened', { group: contractId(group) });
export const trackSettingInfoOpened = (setting: SettingInfo) => void trackPortal('setting_info_opened', { setting });
export const trackLanguageChanged = (from: string, to: string, source: 'settings' | 'first_run') => void trackPortal('language_changed', { from, to, source });
