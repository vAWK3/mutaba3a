import { useId } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { ChevronIcon, ExpenseIcon, ReceiptIcon } from '../../../components/icons/generated';
import { sideAmountText } from './booksCheckFormat';
import { formatDay } from '../../format/dates';
import type { Row } from '../../data/booksCheckRules';
import { Amount, Chip } from './BooksCheckParts';
import { useCauseText } from './useCauseText';

/**
 * MUT-1365 (epic MUT-1362, layout A): one R8 pair as a card. Two panels side by side: this profile's copy in full, the
 * other profile's by name and kind only (never its amount, vendor or date). A Keep in {profile} button under each panel
 * where the server's `keepIn` lists that side, and Both are right under the card. Nothing here decides who may delete:
 * the buttons are exactly the sides the server named.
 */

export type PairState = 'open' | 'changed' | 'stale';

interface PairCardProps {
  row: Row;
  /** This profile's name, when the person's profile list has it. */
  thisName: string | null;
  state: PairState;
  /** Online, not running, and the person may write. */
  canAct: boolean;
  leaving: boolean;
  /** Read-only: no buttons at all. */
  readOnly: boolean;
  onKeep: (side: 'here' | 'other') => void;
  onBoth: () => void;
  onRefresh: () => void;
  /** MUT-2091: this profile's record opens in its drawer (the other profile's never opens, ADR-502). */
  onOpenHere?: () => void;
}

function KindMark({ of }: { of: 'receipt' | 'expense' }) {
  const { t } = useLanguage();
  const Icon = of === 'receipt' ? ReceiptIcon : ExpenseIcon;
  return (
    <span className="hp-bc-pair-kind">
      <Icon className="hp-bc-pair-icon" aria-hidden="true" />
      {t(`hosted.booksCheck.sides.${of}`)}
    </span>
  );
}

export function PairCard({ row, thisName, state, canAct, leaving, readOnly, onKeep, onBoth, onRefresh, onOpenHere }: PairCardProps) {
  const { t, language } = useLanguage();
  const cause = useCauseText();
  const headId = useId();
  const pair = row.pair;
  const here = row.headline;
  if (!pair || !here) return null;
  const otherName = pair.other?.name ?? null;
  const live = state === 'open' && !readOnly;
  const hereRecord = (
    <>
      <KindMark of={pair.of} />
      <bdi className="hp-bc-side-vendor" dir="auto">
        {here.vendor ?? t('hosted.booksCheck.noVendor')}
      </bdi>
      <Amount side={here} />
      <span className="hp-bc-side-day">{formatDay(here.date, language)}</span>
    </>
  );
  const keepLabel = (name: string | null, fallbackKey: 'another' | 'keepHere') => (name ? t('hosted.booksCheck.r8.keepIn', { p: name }) : fallbackKey === 'another' ? t('hosted.booksCheck.r8.keepIn', { p: t('hosted.booksCheck.r8.another') }) : t('hosted.booksCheck.r8.keepHere'));
  return (
    <li className="hp-bc-pair" data-leaving={leaving ? 'true' : undefined} data-state={state} data-finding-id={row.id} data-confidence={row.finding.confidence} data-rule="R8">
      <article className="hp-bc-pair-in" aria-labelledby={headId}>
        <header id={headId} className="hp-bc-pair-head">
          {state === 'open' ? <Chip exact={row.exact} /> : <span className="hp-bc-chip hp-bc-chip-changed">{t(state === 'stale' ? 'hosted.booksCheck.r8.stale' : 'hosted.booksCheck.changed')}</span>}
          <span className="hp-bc-cause">{cause(row.cause)}</span>
        </header>
        <div className="hp-bc-pair-panels">
          <section className="hp-bc-pair-panel" data-side="here">
            <span className="hp-bc-side-role">{t('hosted.booksCheck.r8.here')}</span>
            {thisName && <bdi className="hp-bc-pair-profile" dir="auto">{thisName}</bdi>}
            {onOpenHere ? (
              <button
                type="button"
                className="hp-bc-pair-open"
                aria-label={t('hosted.booksCheck.openRecord', { kind: t(`hosted.booksCheck.sides.${pair.of}`), vendor: here.vendor ?? t('hosted.booksCheck.noVendor'), amount: sideAmountText(here, language), date: formatDay(here.date, language) })}
                onClick={onOpenHere}
              >
                {hereRecord}
                <ChevronIcon size={16} className="hp-bc-record-chevron" />
              </button>
            ) : (
              hereRecord
            )}
            {live && pair.keepIn.includes('here') && (
              <Button variant="primary" className="hp-bc-pair-keep" onClick={() => onKeep('here')} disabled={!canAct || leaving}>
                {keepLabel(thisName, 'keepHere')}
              </Button>
            )}
          </section>
          <section className="hp-bc-pair-panel" data-side="other">
            <span className="hp-bc-side-role">{t('hosted.booksCheck.r8.other')}</span>
            <bdi className="hp-bc-pair-profile" dir="auto">
              {otherName ?? t('hosted.booksCheck.r8.another')}
            </bdi>
            <KindMark of={pair.of} />
            {live && pair.keepIn.includes('other') && (
              <Button variant="primary" className="hp-bc-pair-keep" onClick={() => onKeep('other')} disabled={!canAct || leaving}>
                {keepLabel(otherName, 'another')}
              </Button>
            )}
          </section>
        </div>
        {!readOnly && (
          <div className="hp-bc-pair-foot">
            {state === 'open' ? (
              <button type="button" className="hp-link-button hp-bc-pair-both" onClick={onBoth} disabled={!canAct || leaving}>
                {t('hosted.booksCheck.r8.both')}
              </button>
            ) : (
              <Button variant="secondary" size="sm" onClick={onRefresh} disabled={!canAct}>
                {t('hosted.booksCheck.again')}
              </Button>
            )}
          </div>
        )}
      </article>
    </li>
  );
}
