import type { HoursFigures, HoursItem } from '../hoursRules';

/** MUT-2576: a filed month as GET /v1/clients/{id}/payroll/hours answers it. Figures are fixtures, never real people's. */
export const figures = (over: Partial<HoursFigures> = {}): HoursFigures => ({
  amended: false,
  days: 20,
  minutes: 10110,
  perDay: [],
  overtimeMinutes: { band1: 0, band2: 0, rest: 0 },
  vacationDays: 0,
  vacationLeft: 7.5,
  sickDays: 0,
  sickLeft: 40,
  sickPeriods: [],
  unpaidLeaveDays: 0,
  otherLeaveDays: 0,
  paidHolidayDays: 0,
  ...over,
});

export const hoursItem = (employeeId: string, over: Partial<HoursItem> = {}): HoursItem => ({
  employeeId,
  filingId: `f-${employeeId}`,
  version: 1,
  figuresAt: '2026-12-01T09:00:00.000Z',
  payslipOutdated: false,
  figures: figures(),
  changed: null,
  ...over,
});
