import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Currency, ReviewItem } from '../../api/client';
import { dayPick, paperName, type ReviewDay } from '../../data/reviewRows';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal } from '../../format/minor';

/**
 * MUT-2793: a day's walk-in receipts as one row with one Confirm, which adds them as that day's total. Opening it lists the
 * papers, each of which can be left out (it stays To review).
 */
export function DayRow({
  day,
  expanded,
  leftOut,
  selected,
  busy,
  onToggle,
  onSelect,
  onLeaveOut,
  onConfirm,
  onOpenPaper,
}: {
  day: ReviewDay;
  expanded: boolean;
  leftOut: ReadonlySet<string>;
  selected: boolean;
  busy: boolean;
  onToggle: () => void;
  onSelect: (selected: boolean) => void;
  onLeaveOut: (invoiceId: string) => void;
  onConfirm: () => void;
  onOpenPaper: (item: ReviewItem) => void;
}) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const pick = dayPick(day, leftOut);
  const bad = pick.ids.length === 0 || pick.short;
  const money = (minor: string) => formatDecimal(minorStringToDecimal(minor, day.currency as Currency), day.currency as Currency, language);
  const title = t('hosted.invoices.daily.title', { date: formatDay(day.date, language) });
  const count = pick.ids.length < day.ids.length ? t('hosted.invoices.daily.partOf', { n: pick.ids.length, count: day.ids.length }) : tp('hosted.invoices.daily.count', pick.ids.length);
  const sub = [count, day.rate === null ? null : t('hosted.invoices.daily.rate', { rate: day.rate / 100 })].filter(Boolean).join(' · ');
  return (
    <>
      <li className="hp-review-row" data-testid="review-day">
        <input type="checkbox" checked={selected && !bad} disabled={bad} onChange={(e) => onSelect(e.target.checked)} aria-label={t('hosted.review.select', { name: title })} className="hp-review-select" />
        <div className="hp-review-main">
          <button type="button" className="hp-review-title hp-review-title-btn" aria-expanded={expanded} onClick={onToggle}>
            {title}
          </button>
          <span className="hp-review-sub">{sub}</span>
        </div>
        <div className="hp-review-amount">
          <bdi>{money(pick.totalMinor)}</bdi>
        </div>
        <div className="hp-review-state">{pick.short && <span className="hp-review-chip">{t('hosted.invoices.daily.incomplete')}</span>}</div>
        <div className="hp-review-act">
          <Button size="sm" onClick={onConfirm} disabled={busy || bad}>
            {t('hosted.review.action.confirm')}
          </Button>
        </div>
      </li>
      {expanded &&
        day.papers.map((item) => {
          const out = leftOut.has(item.opens.id);
          return (
            <li key={item.id} className="hp-review-row hp-review-paper" data-out={out ? 'true' : undefined}>
              <span className="hp-review-select" aria-hidden="true" />
              <div className="hp-review-main">
                <button type="button" className="hp-review-title hp-review-title-btn" onClick={() => onOpenPaper(item)}>
                  {item.paper ? paperName(t, item.paper) : t(`hosted.review.kind.${item.kind}`)}
                </button>
              </div>
              <div className="hp-review-amount">{item.read.amountMinor ? <bdi>{money(item.read.amountMinor)}</bdi> : null}</div>
              <div className="hp-review-state">{!item.read.amountMinor && <span className="hp-review-chip">{t('hosted.review.chip.AMOUNT')}</span>}</div>
              <div className="hp-review-act">
                <Button size="sm" variant="secondary" aria-pressed={out} onClick={() => onLeaveOut(item.opens.id)}>
                  {t('hosted.invoices.action.leaveOut')}
                </Button>
              </div>
            </li>
          );
        })}
    </>
  );
}
