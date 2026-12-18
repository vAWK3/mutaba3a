import { useId, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import type { Currency } from '../../api/client';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal, type Candidate, type Group, type Kind, type Row, type Side } from '../../data/booksCheckRules';
import { ChevronIcon } from '../../../components/icons/generated';
import { useCauseText } from './useCauseText';
import { useR17Text } from './useR17Text';
import { sideAmountText } from './booksCheckFormat';
import { Scene } from '../../components/Scene';
import { prefersReducedMotion } from './reducedMotion';

/** The report's pieces (MUT-1062, layout A). Each takes what the server named; none computes a match. */

export function Amount({ side }: { side: Pick<Side, 'amountMinor' | 'currency'> }) {
  if (side.amountMinor === null || side.currency === null) return <span className="hp-bc-dash">—</span>;
  return <DecimalAmount value={minorStringToDecimal(side.amountMinor, side.currency)} currency={side.currency as Currency} />;
}

export function Chip({ exact, changed = false, checking = false }: { exact: boolean; changed?: boolean; checking?: boolean }) {
  const { t } = useLanguage();
  // MUT-2091: the row re-checks itself after its record changed in a drawer.
  if (checking)
    return (
      <span className="hp-bc-chip hp-bc-chip-checking" role="status">
        <Spinner /> {t('hosted.booksCheck.running')}
      </span>
    );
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

/**
 * MUT-2091 (pick B): a record the row names. When it can be opened it is one button (press shows on pointer-down) that
 * opens its drawer over the page; a record deleted since the check says so and opens nothing. R2's receipts also carry
 * Remove, which takes them out of the group (the receipt stays).
 */
export function RecordLine({ side, deleted = false, opened = false, onOpen, onRemove }: { side: Side; deleted?: boolean; opened?: boolean; onOpen?: () => void; onRemove?: () => void }) {
  const { t, language } = useLanguage();
  const vendor = side.vendor ?? t('hosted.booksCheck.noVendor');
  const kind = t(`hosted.booksCheck.sides.${side.role}`);
  const parts = (
    <>
      <span className="hp-bc-side-role">{kind}</span>
      <bdi className="hp-bc-side-vendor" dir="auto">
        {vendor}
      </bdi>
      <Amount side={side} />
      <span className="hp-bc-side-day">{deleted ? t('hosted.booksCheck.deleted') : formatDay(side.date, language)}</span>
    </>
  );
  const label = t('hosted.booksCheck.openRecord', { kind, vendor, amount: sideAmountText(side, language), date: formatDay(side.date, language) });
  return (
    <div className="hp-bc-record" data-side={side.role} data-of={side.of} data-deleted={deleted ? 'true' : undefined}>
      {onOpen && !deleted ? (
        <button type="button" className="hp-bc-side hp-bc-record-open" data-open={opened ? 'true' : undefined} aria-label={label} aria-expanded={opened} onClick={onOpen}>
          {parts}
          <ChevronIcon size={16} className="hp-bc-record-chevron" />
        </button>
      ) : (
        <div className="hp-bc-side">{parts}</div>
      )}
      {onRemove && (
        <button type="button" className="hp-link-button hp-bc-record-remove" aria-label={t('hosted.booksCheck.removeLabel', { vendor })} onClick={onRemove}>
          {t('hosted.booksCheck.remove')}
        </button>
      )}
    </div>
  );
}

/** MUT-2091: the groups whose header also says what they ask of the person (ux §3). */
const ASKS: ReadonlySet<Kind> = new Set<Kind>(['copy', 'match', 'unfiled', 'noreceipt', 'profiles', 'paywith', 'detail']);

/** A group's name, its count and, where the deck has one, its ask. */
export function GroupTitle({ id, kind, count }: { id: string; kind: Kind; count: number }) {
  const { t } = useLanguage();
  return (
    <h3 id={id} className="hp-bc-group-title">
      {t(`hosted.booksCheck.g.${kind}`)}
      <span className="hp-bc-group-count"> · {count}</span>
      {ASKS.has(kind) && <span className="hp-bc-group-ask">{t(`hosted.booksCheck.ask.${kind}`)}</span>}
    </h3>
  );
}

/** One row of the list. A press shows on pointer-down (the row takes `:active`); the selected row is lavender. */
export function ReportRow({ row, selected, changed, checking, onSelect }: { row: Row; selected: boolean; changed: boolean; checking: boolean; onSelect: () => void }) {
  const { t, language } = useLanguage();
  const cause = useCauseText();
  const r17 = useR17Text(row);
  const headline = row.headline;
  const vendor = r17?.headline ?? headline?.vendor ?? t('hosted.booksCheck.noVendor');
  const label = t('hosted.booksCheck.row', {
    vendor,
    amount: headline ? sideAmountText(headline, language) : '',
    date: headline ? formatDay(headline.date, language) : '',
    state: t(row.exact ? 'hosted.booksCheck.exact' : 'hosted.booksCheck.possible'),
    cause: r17?.meta ?? cause(row.cause),
  });
  return (
    <li>
      <button type="button" className={selected ? 'hp-bc-row hp-bc-row-on' : 'hp-bc-row'} aria-pressed={selected} aria-label={label} data-finding-id={row.id} data-rule={row.finding.rule} data-confidence={row.finding.confidence} onClick={onSelect}>
        <bdi className="hp-bc-row-vendor" dir="auto">
          {vendor}
        </bdi>
        {headline && <Amount side={headline} />}
        <span className="hp-bc-row-day">{formatDay(headline?.date ?? null, language)}</span>
        <Chip exact={row.exact} changed={changed} checking={checking} />
        <span className="hp-bc-row-cause">{r17?.meta ?? cause(row.cause)}</span>
      </button>
    </li>
  );
}

/** A group: its name and count, the needs-you rows first, the exact ones after (folded after three). */
export function ReportGroup({
  group,
  selectedId,
  changedIds,
  checkingIds = new Set(),
  onSelect,
  onExpand,
}: {
  group: Group;
  selectedId: string | null;
  changedIds: ReadonlySet<string>;
  checkingIds?: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onExpand: () => void;
}) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <section className="hp-bc-group" aria-labelledby={id} data-kind={group.kind}>
      <GroupTitle id={id} kind={group.kind} count={group.rows.length} />
      <ul className="hp-bc-rows">
        {group.shown.map((row) => (
          <ReportRow key={row.id} row={row} selected={row.id === selectedId} changed={changedIds.has(row.id)} checking={checkingIds.has(row.id)} onSelect={() => onSelect(row.id)} />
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
export function CandidateList({ candidates, chosen, onChoose, disabled, onOpen }: { candidates: Candidate[]; chosen: string; onChoose: (expenseId: string) => void; disabled: boolean; onOpen?: (side: Side) => void }) {
  const { t, language } = useLanguage();
  const name = useId();
  return (
    <fieldset className="hp-bc-candidates" disabled={disabled}>
      <legend className="sr-only">{t('hosted.booksCheck.sides.expense')}</legend>
      {candidates.map((candidate, index) => (
        <div key={candidate.expenseId} className="hp-bc-candidate-line">
        <label className="hp-bc-candidate">
          <input type="radio" name={name} checked={candidate.expenseId === chosen} onChange={() => onChoose(candidate.expenseId)} />
          <SideCard side={candidate.side} />
          <span className="hp-bc-candidate-meta">
            {t(`hosted.booksCheck.cause.${candidate.amountMatch === 'exact' ? 'same' : candidate.amountMatch === 'slip' ? 'close' : candidate.amountMatch === 'fx' ? 'R5s' : 'R5x'}`)}
            {candidates.length > 1 && <span className="hp-bc-candidate-count"> · {t('hosted.booksCheck.progress', { i: index + 1, n: candidates.length })}</span>}
          </span>
        </label>
        {/* MUT-2091: each candidate opens its expense too. */}
        {onOpen && candidate.side.found && (
          <button
            type="button"
            className="hp-bc-candidate-open"
            aria-label={t('hosted.booksCheck.openRecord', { kind: t('hosted.booksCheck.sides.expense'), vendor: candidate.side.vendor ?? t('hosted.booksCheck.noVendor'), amount: sideAmountText(candidate.side, language), date: formatDay(candidate.side.date, language) })}
            onClick={() => onOpen(candidate.side)}
          >
            <ChevronIcon size={16} className="hp-bc-record-chevron" />
          </button>
        )}
        </div>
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
