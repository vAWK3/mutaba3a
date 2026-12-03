/** MUT-603 (plan TD-11): the operator's reminder settings (REMINDERS_ENABLED, REMINDER_DEFAULT_SLOT, REMINDER_CAP_PER_*). */
export interface ReminderServerSettings {
  enabled: boolean;
  slot: 'morning' | 'afternoon' | 'evening';
  caps: { perDay: number; perWeek: number };
  /** MUT-1002 (DAILY_CHECKIN_ENABLED): the apps offer the check-in and the sweep sends it. */
  dailyCheckin: boolean;
}

/** Off, morning, 1 a day and 2 a week: Basel's cap (MUT-601). */
export const REMINDERS_OFF: ReminderServerSettings = { enabled: false, slot: 'morning', caps: { perDay: 1, perWeek: 2 }, dailyCheckin: false };
