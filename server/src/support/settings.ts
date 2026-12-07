/**
 * MUT-1240 (epic MUT-1238, plan D7): the support desk's settings. One row in `support_settings`; no row = these
 * defaults. The values are data Basel can change from the console (PUT /v1/operator/support/settings), so none of them
 * is a constant anywhere else:
 *
 *   - working hours: Monday to Friday, 09:00 to 17:00, Asia/Jerusalem (plan's recommended answer, pending Basel);
 *   - the name on a reply: the operator's first name unless their support name is set (`replyName`);
 *   - retention: 24 months after the thread's last message (the sweep, MUT-1374, purges);
 *   - the hourly cost for the support numbers (MUT-1246): ₪60 = 6000 agorot.
 */
export type SupportReplyName = 'first_name' | 'full_name';

export interface SupportSettingsRecord {
  timezone: string;
  /** 0 = Sunday … 6 = Saturday, as Date#getUTCDay. */
  workingDays: number[];
  /** Minutes after local midnight. */
  startMinute: number;
  endMinute: number;
  /** Local dates, YYYY-MM-DD. */
  holidays: string[];
  replyName: SupportReplyName;
  retentionMonths: number;
  hourlyCostMinor: number;
  updatedAt: Date | null;
}

export const DEFAULT_SUPPORT_SETTINGS: Readonly<SupportSettingsRecord> = Object.freeze({
  timezone: 'Asia/Jerusalem',
  workingDays: [1, 2, 3, 4, 5],
  startMinute: 9 * 60,
  endMinute: 17 * 60,
  holidays: [],
  replyName: 'first_name',
  retentionMonths: 24,
  hourlyCostMinor: 6000,
  updatedAt: null,
});

export function defaultSupportSettings(): SupportSettingsRecord {
  return { ...DEFAULT_SUPPORT_SETTINGS, workingDays: [...DEFAULT_SUPPORT_SETTINGS.workingDays], holidays: [...DEFAULT_SUPPORT_SETTINGS.holidays] };
}

/** The name a person sees on a staff reply (plan D2): the support name when set, else the first or full display name. */
export function staffNameOf(user: { supportName: string | null; displayName: string; email: string }, style: SupportReplyName): string {
  const own = user.supportName?.trim();
  if (own) return own;
  const display = user.displayName.trim();
  if (!display) return user.email.split('@')[0] ?? '';
  return style === 'full_name' ? display : (display.split(/\s+/)[0] ?? display);
}
