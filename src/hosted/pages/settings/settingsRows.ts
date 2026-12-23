import type { SettingsGroup } from '../../shell/youRoutes';

/**
 * MUT-1577 (ux §1.1, §14.1): the person-level settings, each in exactly one group, in the order the panes show them. A unit
 * test holds `SettingsPanes` to this table, so a setting added to a pane without a row here (or twice) fails.
 * `local` marks what this device's signed-out portal shows; everything else is hidden there, not disabled.
 */
export interface SettingsRow {
  id: string;
  group: SettingsGroup;
  local?: boolean;
}

export const SETTINGS_ROWS: readonly SettingsRow[] = [
  { id: 'changePassword', group: 'security' },
  { id: 'phone', group: 'security' },
  { id: 'passkeys', group: 'security' },
  { id: 'twoFactor', group: 'security' },
  { id: 'connectClaude', group: 'security' },
  { id: 'connectedApps', group: 'security' },
  { id: 'clientNumbers', group: 'security' },
  { id: 'reviewerName', group: 'security' },
  { id: 'billing', group: 'plan' },
  { id: 'phoneReminders', group: 'notifications' },
  { id: 'tips', group: 'notifications' },
  { id: 'emailPrefs', group: 'notifications' },
  { id: 'accountantMessages', group: 'notifications' },
  { id: 'dailyCheckin', group: 'notifications' },
  { id: 'usage', group: 'privacy' },
  { id: 'receiptAi', group: 'privacy' },
  { id: 'yourData', group: 'privacy', local: true },
  { id: 'loggingStartsIn', group: 'ways' },
  { id: 'receiptsByEmail', group: 'ways' },
  { id: 'malafat', group: 'ways' },
  { id: 'phoneApps', group: 'ways' },
  { id: 'terms', group: 'about', local: true },
  { id: 'version', group: 'about', local: true },
  { id: 'getStarted', group: 'get-started' },
  { id: 'help', group: 'help', local: true },
  { id: 'signOut', group: 'end' },
  { id: 'closeAccount', group: 'end' },
];

/** The groups this device's signed-out portal shows (Language is the list's own row). */
export const LOCAL_GROUPS: readonly SettingsGroup[] = ['privacy', 'about', 'help'];
