import type { ReactNode } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { isolateAmount, parseAmountInput } from '../../lib/utils';
import type { Currency, Receivable } from '../api/client';
import { rowOutcome, type LumpSumAllocation, type SettleCandidate } from '../data/lumpSumAllocation';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay } from '../format/dates';
import { minorToDecimal } from './incomeForm';

/** One Owed entry a payment may cover, with what the amount does to it: Record payment for several, and Add income on a Malafat firm. */

export const SETTLE_ROW_ATTR = 'data-settle-row';

export type SettleRow = SettleCandidate & { receivable: Receivable };

export function toMinor(value: string, currency: Currency): number {
  return parseAmountInput(value, { currency }) ?? 0;
}

export function toSettleRow(r: Receivable): SettleRow {
  const c = r.currency as Currency;
  return { id: r.id, outstandingMinor: toMinor(r.outstanding, c), paidMinor: toMinor(r.paid, c), creditedMinor: toMinor(r.credited, c), dueDate: r.dueDate, postingDate: r.postingDate, receivable: r };
}

export interface SettleEntryRowProps {
  row: SettleRow;
  title: string;
  currency: Currency;
  /** Not owed yet: dated after today. */
  future: boolean;
  selected: boolean;
  allocation: LumpSumAllocation;
  onToggle: (id: string, on: boolean) => void;
  tag?: ReactNode;
}

export function SettleEntryRow({ row, title, currency, future, selected, allocation, onToggle, tag }: SettleEntryRowProps) {
  const { t, language } = useLanguage();
  const r = row.receivable;
  const box = `hosted-settle-row-${row.id}`;
  const text = (minor: number) => isolateAmount(formatDecimal(minorToDecimal(minor, currency), currency, language));

  const outcomeText = (): { kind: string; text: string } => {
    const outcome = rowOutcome(row, selected, allocation);
    switch (outcome.kind) {
      case 'full':
        return { kind: 'full', text: t('hosted.settle.paidInFull') };
      case 'partial':
        return { kind: 'partial', text: t('hosted.settleClient.outcome.partial', { now: text(outcome.nowMinor), left: text(outcome.leftMinor) }) };
      case 'futurePartial':
        return { kind: 'partial', text: t('hosted.settleClient.outcome.futurePartial', { rest: text(outcome.restMinor) }) };
      case 'notReached':
        return { kind: 'muted', text: t('hosted.settleClient.outcome.notReached') };
      case 'skipped':
        return { kind: 'muted', text: t('hosted.settleClient.outcome.skipped') };
    }
  };
  const outcome = outcomeText();

  return (
    <li className="hp-settle-row" data-testid="settle-client-row">
      <div className="hp-settle-row-main">
        <input
          id={box}
          type="checkbox"
          checked={selected}
          onChange={(e) => onToggle(row.id, e.target.checked)}
          aria-describedby={`${box}-meta ${box}-outcome`}
          {...{ [SETTLE_ROW_ATTR]: row.id }}
        />
        <label htmlFor={box} className="hp-settle-row-title">
          {title}
        </label>
        <span className="hp-settle-row-amount">
          <bdi dir="ltr">{formatDecimal(minorToDecimal(row.outstandingMinor, currency), currency, language)}</bdi>
        </span>
      </div>
      <p id={`${box}-meta`} className="hp-settle-row-meta">
        {future ? t('hosted.settleClient.countsFrom', { date: formatDay(r.postingDate, language) }) : t('hosted.settle.due', { date: formatDay(r.dueDate, language) })}
        {tag}
      </p>
      <p id={`${box}-outcome`} className={`hp-settle-row-outcome hp-settle-row-outcome-${outcome.kind}`} data-testid="settle-client-outcome">
        {outcome.text}
      </p>
    </li>
  );
}
