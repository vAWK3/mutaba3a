import { createHmac, hkdfSync } from 'node:crypto';
import { TokenBox } from '../../jurisdictions/index.js';

/**
 * MUT-2431 (ADR-780): one employee's month of hours as an HR app files it, and its seal. The whole month is one sealed
 * value (PAYROLL_PII_KEY, a context of its own), so a query, export or log that forgets the rule holds ciphertext. The
 * digest answers "the same figures?" and is keyed, so it can't be tried offline. Pure, apart from the crypto.
 */
export interface HoursSession {
  start: string;
  end: string;
  /** Nobody checked out: the end is not a real check-out. */
  autoClosed: boolean;
}
export interface HoursDay {
  date: string;
  minutes: number;
  /** Null = not known. */
  sessions: HoursSession[] | null;
}
export interface SickPeriod {
  from: string;
  /** Null = goes on after the month. */
  to: string | null;
  days: number;
}
export interface OvertimeMinutes {
  band1: number;
  band2: number;
  rest: number;
}
/** Null = not known. */
export interface HoursFigures {
  amended: boolean;
  days: number;
  minutes: number;
  perDay: HoursDay[];
  overtimeMinutes: OvertimeMinutes | null;
  vacationDays: number;
  vacationLeft: number | null;
  sickDays: number;
  sickLeft: number | null;
  sickPeriods: SickPeriod[];
  unpaidLeaveDays: number;
  otherLeaveDays: number;
  paidHolidayDays: number | null;
}

/** The totals whose earlier value is kept when a new version changes them. */
const TOTALS = ['days', 'minutes', 'vacationDays', 'vacationLeft', 'sickDays', 'sickLeft', 'unpaidLeaveDays', 'otherLeaveDays', 'paidHolidayDays'] as const;
/** The totals that changed, with what they were; null = was not known. */
export type EarlierFigures = Partial<Pick<{ [K in (typeof TOTALS)[number]]: number | null } & { overtimeMinutes: OvertimeMinutes | null }, (typeof TOTALS)[number] | 'overtimeMinutes'>>;

/** What the sealed value holds: the current version, and the earlier value of the totals it changed. */
export interface StoredFigures {
  figures: HoursFigures;
  earlier: EarlierFigures | null;
}

const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The same figures always give the same value, whatever order their fields and days came in. */
export function canonicalFigures(f: HoursFigures): HoursFigures {
  return {
    amended: f.amended,
    days: f.days,
    minutes: f.minutes,
    perDay: [...f.perDay].sort((a, b) => text(a.date, b.date)).map((d) => ({ date: d.date, minutes: d.minutes, sessions: d.sessions && d.sessions.map((s) => ({ start: s.start, end: s.end, autoClosed: s.autoClosed })) })),
    overtimeMinutes: f.overtimeMinutes && { band1: f.overtimeMinutes.band1, band2: f.overtimeMinutes.band2, rest: f.overtimeMinutes.rest },
    vacationDays: f.vacationDays,
    vacationLeft: f.vacationLeft,
    sickDays: f.sickDays,
    sickLeft: f.sickLeft,
    sickPeriods: [...f.sickPeriods].sort((a, b) => text(a.from, b.from) || text(a.to ?? '~', b.to ?? '~') || a.days - b.days).map((p) => ({ from: p.from, to: p.to, days: p.days })),
    unpaidLeaveDays: f.unpaidLeaveDays,
    otherLeaveDays: f.otherLeaveDays,
    paidHolidayDays: f.paidHolidayDays,
  };
}

/** The totals `after` changed, with the value they had; null when it changed none. */
export function changedFrom(before: HoursFigures, after: HoursFigures): EarlierFigures | null {
  const earlier: EarlierFigures = {};
  for (const key of TOTALS) if (before[key] !== after[key]) earlier[key] = before[key];
  const [was, is] = [before.overtimeMinutes, after.overtimeMinutes];
  if (was?.band1 !== is?.band1 || was?.band2 !== is?.band2 || was?.rest !== is?.rest) earlier.overtimeMinutes = was;
  return Object.keys(earlier).length > 0 ? earlier : null;
}

const SEAL_CONTEXT = 'mutaba3a/payroll-hours/v1';
const DIGEST_CONTEXT = 'mutaba3a/payroll-hours-digest/v1';

/** Seals and opens months of hours. One instance per server; `secret` is PAYROLL_PII_KEY (else from the pepper, outside production and staging). */
export class HoursSealer {
  private readonly box: TokenBox;
  private readonly digestKey: Buffer;

  constructor(secret: string) {
    this.box = new TokenBox(secret, SEAL_CONTEXT);
    this.digestKey = Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.alloc(0), DIGEST_CONTEXT, 32));
  }

  digest(of: { organizationId: string; employeeId: string; month: string }, figures: HoursFigures): string {
    return createHmac('sha256', this.digestKey).update(JSON.stringify([of.organizationId, of.employeeId, of.month, canonicalFigures(figures)])).digest('hex');
  }

  /** `before`: the sealed value this one replaces, for the same accountant; null when there is none they have read. */
  seal(figures: HoursFigures, before: string | null = null): string {
    const current = canonicalFigures(figures);
    const previous = before === null ? null : this.open(before);
    const stored: StoredFigures = { figures: current, earlier: previous && changedFrom(previous.figures, current) };
    return this.box.seal(JSON.stringify(stored));
  }

  /** Null when it doesn't open (another key or context). */
  open(sealed: string): StoredFigures | null {
    const plain = this.box.open(sealed);
    return plain === null ? null : (JSON.parse(plain) as StoredFigures);
  }
}
