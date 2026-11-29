import type { ReactNode } from 'react';
import type { Currency } from '../api/client';
import { DecimalAmount, isZeroDecimal } from '../format/DecimalAmount';

/**
 * One currency's figures in a row (`.hp-strip`): Owed's Owed · Overdue · Proposed, and since MUT-309 Bills' and Owed's
 * We owe · Overdue. Lifted out of OverviewPage unchanged so both pages draw the same strip. `label` names the group for
 * a screen reader (its title and currency); `title` shows a heading inside the strip (Owed to us, We owe) and `action`
 * a link beside it. Never sums across currencies (ADR-004): the caller passes one currency's block.
 */
export interface MoneyStat {
  label: string;
  value: string;
  /** Rose ink when not zero (Overdue). */
  danger?: boolean;
  /** MUT-309: draws the figure instead of the plain amount (a bill's Left counting to 0.00 after the last payment). */
  figure?: ReactNode;
}

export function MoneyStrip({ label, currency, stats, title, action, className = '' }: { label: string; currency: Currency; stats: MoneyStat[]; title?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={`hp-strip ${title ? 'hp-strip--titled' : ''} ${className}`.trim()} role="group" aria-label={label}>
      {title && (
        <div className="hp-strip-head">
          <span className="hp-strip-title">{title}</span>
          {action}
        </div>
      )}
      {stats.map((stat) => (
        <MoneyStatCell key={stat.label} {...stat} currency={currency} />
      ))}
    </div>
  );
}

export function MoneyStatCell({ label, value, currency, danger = false, figure }: MoneyStat & { currency: Currency }) {
  return (
    <div className="hp-stat">
      <span className="hp-stat-label">{label}</span>
      <span className={`hp-stat-value ${danger && !isZeroDecimal(value) ? 'hp-danger' : ''}`}>
        {figure ?? <DecimalAmount value={value} currency={currency} />}
      </span>
    </div>
  );
}
