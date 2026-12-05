import { useId, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import type { Currency } from '../../api/client';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal, type Candidate, type Cause, type Group, type Row, type Side } from '../../data/booksCheckRules';
import { sideAmountText } from './booksCheckFormat';
import { Scene } from '../../components/Scene';
import { prefersReducedMotion } from './reducedMotion';

/** The report's pieces (MUT-1062, layout A). Each takes what the server named; none computes a match. */

export function useCauseText() {
  const { t } = useLanguage();
  return (cause: Cause | null): string => (cause ? t(`hosted.booksCheck.cause.${cause.key}`, cause.vars ?? {}) : '');
}

export function Amount({ side }: { side: Pick<Side, 'amountMinor' | 'currency'> }) {
  if (side.amountMinor === null || side.currency === null) return <span className="hp-bc-dash">—</span>;
  return <DecimalAmount value={minorStringToDecimal(side.amountMinor, side.currency)} currency={side.currency as Currency} />;
}

export function Chip({ exact, changed = false }: { exact: boolean; changed?: boolean }) {
  const { t } = useLanguage();
  if (changed) return <span className="hp-bc-chip hp-bc-chip-changed">{t('hosted.booksCheck.changed')}</span>;
  return <span className={`hp-bc-chip ${exact ? 'hp-bc-chip-exact' : 'hp-bc-chip-possible'}`}>{t(exact ? 'hosted.booksCheck.exact' : 'hosted.booksCheck.possible')}</span>;
}

export function Spinner() {
  return <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />;
}

/** One side of a pair: its role, vendor, amount in its own currency, day. */
export function SideCard({ side }: { side: Side }) {
  const { t, language } = useLanguage();
  return (
    <div className="hp-bc-side" data-side={side.role}>
      <span className="hp-bc-side-role">{t(`hosted.booksCheck.sides.${side.role}`)}</span>
      <bdi className="hp-bc-side-vendor" dir="auto">
        {side.vendor ?? t('hosted.booksCheck.noVendor')}
      </bdi>
      <Amount side={side} />
      <span className="hp-bc-side-day">{formatDay(side.date, language)}</span>
    </div>
  );
}

/** One row of the list. A press shows on pointer-down (the row takes `:active`); the selected row is lavender. */
export function ReportRow({ row, selected, changed, onSelect }: { row: Row; selected: boolean; changed: boolean; onSelect: () => void }) {
  const { t, language } = useLanguage();
  const cause = useCauseText();
  const headline = row.headline;
  const vendor = headline?.vendor ?? t('hosted.booksCheck.noVendor');
  const label = t('hosted.booksCheck.row', {
    vendor,
    amount: headline ? sideAmountText(headline, language) : '',
    date: headline ? formatDay(headline.date, language) : '',
    state: t(row.exact ? 'hosted.booksCheck.exact' : 'hosted.booksCheck.possible'),
    cause: cause(row.cause),
  });
  return (
    <li>
      <button type="button" className={selected ? 'hp-bc-row hp-bc-row-on' : 'hp-bc-row'} aria-pressed={selected} aria-label={label} data-finding-id={row.id} data-rule={row.finding.rule} data-confidence={row.finding.confidence} onClick={onSelect}>
        <bdi className="hp-bc-row-vendor" dir="auto">
          {vendor}
        </bdi>
        {headline && <Amount side={headline} />}
        <span className="hp-bc-row-day">{formatDay(headline?.date ?? null, language)}</span>
        <Chip exact={row.exact} changed={changed} />
        <span className="hp-bc-row-cause">{cause(row.cause)}</span>
      </button>
    </li>
  );
}

/** A group: its name and count, the needs-you rows first, the exact ones after (folded after three). */
export function ReportGroup({
  group,
  selectedId,
  changedIds,
  onSelect,
  onExpand,
}: {
  group: Group;
  selectedId: string | null;
  changedIds: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onExpand: () => void;
}) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <section className="hp-bc-group" aria-labelledby={id} data-kind={group.kind}>
      <h3 id={id} className="hp-bc-group-title">
        {t(`hosted.booksCheck.g.${group.kind}`)}
        <span className="hp-bc-group-count"> · {group.rows.length}</span>
      </h3>
      <ul className="hp-bc-rows">
        {group.shown.map((row) => (
          <ReportRow key={row.id} row={row} selected={row.id === selectedId} changed={changedIds.has(row.id)} onSelect={() => onSelect(row.id)} />
        ))}
      </ul>
      {group.hidden > 0 && (
        <button type="button" className="hp-link-button hp-bc-more" onClick={onExpand}>
          {t('hosted.booksCheck.more', { n: group.hidden })}
        </button>
      )}
    </section>
  );
}

/** The candidates of a possible match, best first; the chosen one is what Apply files onto. */
export function CandidateList({ candidates, chosen, onChoose, disabled }: { candidates: Candidate[]; chosen: string; onChoose: (expenseId: string) => void; disabled: boolean }) {
  const { t } = useLanguage();
  const name = useId();
  return (
    <fieldset className="hp-bc-candidates" disabled={disabled}>
      <legend className="sr-only">{t('hosted.booksCheck.sides.expense')}</legend>
      {candidates.map((candidate, index) => (
        <label key={candidate.expenseId} className="hp-bc-candidate">
          <input type="radio" name={name} checked={candidate.expenseId === chosen} onChange={() => onChoose(candidate.expenseId)} />
          <SideCard side={candidate.side} />
          <span className="hp-bc-candidate-meta">
            {t(`hosted.booksCheck.cause.${candidate.amountMatch === 'exact' ? 'same' : candidate.amountMatch === 'slip' ? 'close' : candidate.amountMatch === 'fx' ? 'R5s' : 'R5x'}`)}
            {candidates.length > 1 && <span className="hp-bc-candidate-count"> · {t('hosted.booksCheck.progress', { i: index + 1, n: candidates.length })}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** The scene for a state: D3 first run, D2 empty, D5 the run (its loop is CSS; reduced motion shows the settled still). */
export function StateScene({ kind }: { kind: 'first' | 'empty' | 'run' }): ReactNode {
  if (kind === 'first') return <Scene name="books-check-first" size={160} />;
  if (kind === 'empty') return <Scene name="books-check-empty" size={160} motion="drop-in" />;
  return prefersReducedMotion() ? <Scene name="books-check-run-still" size={220} className="hp-bc-run-still" /> : <Scene name="books-check-run" size={220} className="hp-bc-run" />;
}

export function BusyButton({ busy, children, ...props }: { busy: boolean } & React.ComponentProps<typeof Button>) {
  return (
    <Button {...props} isLoading={busy} keepLabelWhileLoading>
      {children}
    </Button>
  );
}
