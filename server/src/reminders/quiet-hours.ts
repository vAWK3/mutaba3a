import { localClock } from './local-time.js';

/**
 * MUT-601 (Basel): no reminder between 21:00 and 08:30 in the person's or the profile's own zone. Start inclusive, end
 * exclusive. The phone (MUT-606, quiet_hours.dart) holds the same rule; both are tested against
 * docs/reminders/quiet-hours-vectors.json.
 */
export const QUIET_START_MINUTES = 21 * 60;
export const QUIET_END_MINUTES = 8 * 60 + 30;

export function isQuietMinutes(minutes: number): boolean {
  return minutes >= QUIET_START_MINUTES || minutes < QUIET_END_MINUTES;
}

export function isQuietHours(timezone: string, at: Date): boolean {
  return isQuietMinutes(localClock(timezone, at).minutes);
}
