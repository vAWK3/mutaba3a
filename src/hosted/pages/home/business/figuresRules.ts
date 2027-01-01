import type { ActivitySummary, Currency, HostedProfile, WithholdingSummary } from '../../../api/client';
import { canReadReports } from '../../../data/reports';
import { isZeroDecimal } from '../../../format/DecimalAmount';
import type { HomeRead } from './useHomeViewed';

/**
 * MUT-2146 (epic MUT-2131, ADR-641): the pure part of This month's reveal. Currencies are never added together: each side
 * lists its own currencies, the profile's main one first.
 */

export type FigureSide = 'received' | 'spent';
export interface FigureLine {
  currency: Currency;
  value: string;
}

const ZERO = '0';

/** One line per currency that has a figure on this side; none at all is a zero in the main currency. */
export function figureLines(currencies: ActivitySummary['currencies'], side: FigureSide, main: Currency): FigureLine[] {
  const lines = currencies.filter((c) => !isZeroDecimal(c[side])).map((c) => ({ currency: c.currency, value: c[side] }));
  const rank = (line: FigureLine) => (line.currency === main ? 0 : 1);
  lines.sort((a, b) => rank(a) - rank(b));
  return lines.length > 0 ? lines : [{ currency: main, value: ZERO }];
}

export type WithheldTotals = NonNullable<WithholdingSummary['totals']>;

/** MUT-2763: one line per currency something was withheld in, the main one first; never added together. */
export function withheldLines(totals: WithheldTotals, main: Currency): FigureLine[] {
  const lines = totals.map((t) => ({ currency: t.currency, value: t.withheld }));
  return lines.sort((a, b) => (a.currency === main ? 0 : 1) - (b.currency === main ? 0 : 1));
}

/** Staff who can read neither income nor expenses don't get the block (reports' own rule). */
export function canSeeFigures(profile: Pick<HostedProfile, 'access'>): boolean {
  return canReadReports(profile);
}

/**
 * A new business is told apart by the Home read: its three lists answered and all are empty. A section that failed, or a
 * read still on its way, never hides the block.
 */
export function isNewBusiness(home: HomeRead): boolean {
  const data = home.data;
  if (!data) return false;
  return [data.documents, data.received, data.customers].every((s) => s.status === 'ok' && s.items.length === 0);
}

/** How a hide came about, for `home_figures_hidden` (a closed list; never an amount). */
export type HideHow = 'button' | 'escape' | 'left' | 'background';
