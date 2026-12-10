/**
 * MUT-1240 (epic MUT-1238, plan D7): the support desk's settings. One row in `support_settings`; no row = these
 * defaults. The values are data Basel can change from the console (PUT /v1/operator/support/settings), so none of them
 * is a constant anywhere else:
 *
 *   - working hours: Monday to Friday, 09:00 to 17:00, Asia/Jerusalem (plan's recommended answer, pending Basel);
 *   - the name on a reply: `team` (Basel, 2026-12-07): the person sees the team («دعم MTB3A», "MTB3A support",
 *     «התמיכה של MTB3A») on every staff reply, never a staff member; `first_name` / `full_name` stay possible;
 *   - screenshots are kept 12 months (`screenshotRetentionMonths`; threads 24), everything goes at once on account closure;
 *   - retention: 24 months after the thread's last message (the sweep, MUT-1374, purges);
 *   - the hourly cost for the support numbers (MUT-1246): ₪60 = 6000 agorot;
 *   - calls a quarter per plan (MUT-1245): starter 0, solo by exception, business 1, firm 4.
 */
/**
 * M1 (security review, epic MUT-1238): the shortest retention the desk accepts, in months. The settings route refuses
 * less (422) and the sweep never purges sooner, even if a lower value is in the row: one wrong value can't empty the desk.
 */
export const SUPPORT_RETENTION_FLOOR_MONTHS = 6;

export const SUPPORT_REPLY_NAMES = ['team', 'first_name', 'full_name'] as const;
export type SupportReplyName = (typeof SUPPORT_REPLY_NAMES)[number];

/**
 * MUT-1245 (ADR-499): calls (online and callback) offered per calendar quarter (Asia/Jerusalem), per plan. `null` = by
 * exception only. Data the operators change, never a plan limit: plan limits feed the person-facing plan notices and
 * prices, and calls are never promised there. A plan not listed here (none, freelancer, malafat) is by exception only.
 */
export const SUPPORT_CALL_PLANS = ['starter', 'solo', 'business', 'firm'] as const;
export type SupportCallPlan = (typeof SUPPORT_CALL_PLANS)[number];
export type SupportCallAllowance = Record<SupportCallPlan, number | null>;
export const DEFAULT_CALL_ALLOWANCE: Readonly<SupportCallAllowance> = Object.freeze({ starter: 0, solo: null, business: 1, firm: 4 });

/** The quarter's calls a plan includes: a number, or null (by exception only). */
export function callAllowanceOf(allowance: SupportCallAllowance, plan: string): number | null {
  return (SUPPORT_CALL_PLANS as readonly string[]).includes(plan) ? (allowance[plan as SupportCallPlan] ?? null) : null;
}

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
  /** Months a screenshot on a thread is kept (Basel 2026-12-07: 12); the thread itself keeps `retentionMonths`. */
  screenshotRetentionMonths: number;
  hourlyCostMinor: number;
  /** MUT-1245: calls a quarter per plan (DEFAULT_CALL_ALLOWANCE until changed). */
  callAllowance: SupportCallAllowance;
  updatedAt: Date | null;
}

export const DEFAULT_SUPPORT_SETTINGS: Readonly<SupportSettingsRecord> = Object.freeze({
  timezone: 'Asia/Jerusalem',
  workingDays: [1, 2, 3, 4, 5],
  startMinute: 9 * 60,
  endMinute: 17 * 60,
  holidays: [],
  replyName: 'team',
  retentionMonths: 24,
  screenshotRetentionMonths: 12,
  hourlyCostMinor: 6000,
  callAllowance: DEFAULT_CALL_ALLOWANCE,
  updatedAt: null,
});

export function defaultSupportSettings(): SupportSettingsRecord {
  return { ...DEFAULT_SUPPORT_SETTINGS, workingDays: [...DEFAULT_SUPPORT_SETTINGS.workingDays], holidays: [...DEFAULT_SUPPORT_SETTINGS.holidays], callAllowance: { ...DEFAULT_CALL_ALLOWANCE } };
}

/**
 * A staff member's own name (plan D2): the support name when set, else the first or full display name. Under `team` the
 * person never sees it (views.ts sends `fromTeam`); the operators' console still shows who replied, by first name.
 */
export function staffNameOf(user: { supportName: string | null; displayName: string; email: string }, style: SupportReplyName): string {
  const own = user.supportName?.trim();
  if (own) return own;
  const display = user.displayName.trim();
  if (!display) return user.email.split('@')[0] ?? '';
  return style === 'full_name' ? display : (display.split(/\s+/)[0] ?? display);
}
