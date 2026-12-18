import { useLanguage } from '../../lib/i18n/core';
import { QUOTE_STATES, type DocState, type QuoteState } from '../data/filters';

/**
 * MUT-1594 (epic MUT-1585): the documents list's chips. One state chip at a time (All, Unpaid, Overdue, Paid,
 * Cancelled), each with its count, and a Not sent toggle after a divider that combines with any of them. A chip with
 * count 0 stays; while the counts are unknown there is no number (never "0").
 */
export interface IssuedCounts {
  all: number;
  unpaid: number;
  overdue: number;
  paid: number;
  cancelled: number;
  notSent: number | null;
}

const STATES: ReadonlyArray<DocState | 'all'> = ['all', 'unpaid', 'overdue', 'paid', 'cancelled'];

/** MUT-1975 (wireframe A, step 2): the Quotes chip, one more in the state group, and, while it is on, the quote states with their counts. */
export interface QuotesChip {
  on: boolean;
  state: QuoteState | undefined;
  counts: Record<QuoteState, number> | undefined;
  /** MUT-2214: the Accepted filter (QUOTE_ACCEPT); undefined while the flag is off. */
  accepted?: boolean | undefined;
  onAccepted?: (on: boolean) => void;
  onToggle: (on: boolean) => void;
  onState: (next: QuoteState | undefined) => void;
}

/** MUT-2171: the Delivery notes chip; passed only once the business has issued a note (also when the switch is now off: old notes stay findable). */
export interface NotesChip {
  on: boolean;
  onToggle: (on: boolean) => void;
}

export function IssuedDocumentChips({ counts, state, notSent, showNotSent, disabled, onState, onNotSent, quotes, notes }: { counts: IssuedCounts | undefined; state: DocState | undefined; notSent: boolean; showNotSent: boolean; disabled?: boolean; onState: (next: DocState | undefined) => void; onNotSent: (next: boolean) => void; quotes?: QuotesChip | undefined; notes?: NotesChip | undefined }) {
  const { t } = useLanguage();
  const current = notes?.on ? 'notes' : quotes?.on ? 'quotes' : (state ?? 'all');
  const quoteTotal = quotes?.counts ? QUOTE_STATES.reduce((sum, key) => sum + quotes.counts![key], 0) : null;
  return (
    <div className="hp-doc-chips" role="group" aria-label={t('hosted.issue.list.chip.group')} data-testid="issued-chips">
      {STATES.map((key) => (
        <button key={key} type="button" className="hp-doc-chip" aria-pressed={current === key} disabled={disabled} onClick={() => onState(key === 'all' ? undefined : key)} data-testid={`issued-chip-${key}`}>
          {t(`hosted.issue.list.chip.${key}`)}
          {counts && <bdi className="hp-doc-chip-count"> {counts[key]}</bdi>}
        </button>
      ))}
      {quotes && (
        <button type="button" className="hp-doc-chip" aria-pressed={current === 'quotes'} disabled={disabled} onClick={() => quotes.onToggle(!quotes.on)} data-testid="issued-chip-quotes">
          {t('hosted.issue.list.chip.quotes')}
          {quoteTotal !== null && <bdi className="hp-doc-chip-count"> {quoteTotal}</bdi>}
        </button>
      )}
      {notes && (
        <button type="button" className="hp-doc-chip" aria-pressed={current === 'notes'} disabled={disabled} onClick={() => notes.onToggle(!notes.on)} data-testid="issued-chip-notes">
          {t('hosted.deliveryNote.typePlural')}
        </button>
      )}
      {quotes?.on && (
        <div className="hp-doc-chips hp-doc-chips-sub" role="group" aria-label={t('hosted.issue.list.quoteChip.group')} data-testid="issued-quote-chips">
          {QUOTE_STATES.map((key) => (
            <button key={key} type="button" className="hp-doc-chip" aria-pressed={quotes.state === key} disabled={disabled} onClick={() => quotes.onState(quotes.state === key ? undefined : key)} data-testid={`issued-quote-chip-${key}`}>
              {t(`hosted.issue.list.quoteChip.${key}`)}
              {quotes.counts && <bdi className="hp-doc-chip-count"> {quotes.counts[key]}</bdi>}
            </button>
          ))}
          {quotes.accepted !== undefined && quotes.onAccepted && (
            <button type="button" className="hp-doc-chip" aria-pressed={quotes.accepted} disabled={disabled} onClick={() => quotes.onAccepted?.(!quotes.accepted)} data-testid="issued-quote-chip-accepted">
              {t('hosted.issue.list.quoteChip.accepted')}
            </button>
          )}
        </div>
      )}
      {showNotSent && (
        <>
          <span className="hp-doc-chips-divider" aria-hidden="true" />
          <button type="button" className="hp-doc-chip" aria-pressed={notSent} disabled={disabled} onClick={() => onNotSent(!notSent)} data-testid="issued-chip-not-sent">
            {t('hosted.issue.list.chip.notSent')}
            {counts && counts.notSent !== null && <bdi className="hp-doc-chip-count"> {counts.notSent}</bdi>}
          </button>
        </>
      )}
    </div>
  );
}
