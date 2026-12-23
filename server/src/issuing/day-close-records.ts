import type { DayCloseCash, DayCloseFigures } from './day-close.js';

/** MUT-1274: a saved day close (Z). Never changed or removed once written. */
export interface DayCloseRecord extends DayCloseFigures {
  id: string;
  organizationId: string;
  number: number;
  businessDate: string;
  closedAt: Date;
  closedByUserId: string;
  closedByDeviceId: string | null;
  cashCurrency: string;
  openingFloatMinor: bigint | null;
  countedCashMinor: bigint | null;
  requestKey: string;
}

export interface CloseDayInput {
  organizationId: string;
  businessDate: string;
  closedByUserId: string;
  closedByDeviceId: string | null;
  cash: DayCloseCash;
  countedCashMinor: bigint | null;
  requestKey: string;
}

export type CloseDayResult = { kind: 'closed'; close: DayCloseRecord; created: boolean } | { kind: 'already_closed'; number: number; closedAt: Date };

export interface IssuedDayCloseRepository {
  /** What a close would cover now (the X). Saves nothing. */
  draft(organizationId: string, cash: DayCloseCash): Promise<DayCloseFigures>;
  /** One per business day and per request key; numbered from 1 with no gap, atomically with what it covers. */
  close(input: CloseDayInput, at: Date): Promise<CloseDayResult>;
  /** Newest first; `before` is a number. */
  list(organizationId: string, filter: { from?: string; to?: string; before?: number; limit: number }): Promise<DayCloseRecord[]>;
  getById(organizationId: string, id: string): Promise<DayCloseRecord | null>;
}
