import { useLanguage } from '../../lib/i18n/core';
import type { DocState } from '../data/filters';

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

export function IssuedDocumentChips({ counts, state, notSent, showNotSent, disabled, onState, onNotSent }: { counts: IssuedCounts | undefined; state: DocState | undefined; notSent: boolean; showNotSent: boolean; disabled?: boolean; onState: (next: DocState | undefined) => void; onNotSent: (next: boolean) => void }) {
  const { t } = useLanguage();
  const current = state ?? 'all';
  return (
    <div className="hp-doc-chips" role="group" aria-label={t('hosted.issue.list.chip.group')} data-testid="issued-chips">
      {STATES.map((key) => (
        <button key={key} type="button" className="hp-doc-chip" aria-pressed={current === key} disabled={disabled} onClick={() => onState(key === 'all' ? undefined : key)} data-testid={`issued-chip-${key}`}>
          {t(`hosted.issue.list.chip.${key}`)}
          {counts && <bdi className="hp-doc-chip-count"> {counts[key]}</bdi>}
        </button>
      ))}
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
