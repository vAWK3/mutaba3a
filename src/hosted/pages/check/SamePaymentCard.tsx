import { useId } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { formatDay } from '../../format/dates';
import type { PaymentSide, Row } from '../../data/booksCheckRules';
import { Amount, Chip } from './BooksCheckParts';
import type { PairState } from './PairCard';
import { useCauseText } from './useCauseText';

/**
 * MUT-2560 (R27): two entries that may be one payment, the one that stays first. The server says which stays and whether
 * they can be made one; Keep one shows only then. Ignore says they are two payments.
 */

interface SamePaymentCardProps {
  row: Row;
  state: PairState;
  canAct: boolean;
  busy: boolean;
  readOnly: boolean;
  onKeep: () => void;
  onIgnore: () => void;
  onRefresh: () => void;
}

function Entry({ side, stays }: { side: PaymentSide; stays: boolean }) {
  const { t, language } = useLanguage();
  return (
    <section className="hp-bc-pair-panel" data-side={stays ? 'keep' : 'drop'}>
      {stays && <span className="hp-bc-side-role">{t('hosted.booksCheck.samePay.stays')}</span>}
      <span className="hp-bc-pair-profile">{t(side.from === 'MALAFAT' ? 'hosted.madeIn.malafat' : 'hosted.madeIn.mtb3a')}</span>
      <bdi className="hp-bc-side-vendor" dir="auto">
        {side.customer ?? t('hosted.documentsDue.noClient')}
      </bdi>
      {side.project && (
        <bdi className="hp-bc-side-day" dir="auto">
          {side.project}
        </bdi>
      )}
      <Amount side={side} />
      <span className="hp-bc-side-day">
        <bdi dir="ltr">{side.number}</bdi> · {formatDay(side.date, language)}
      </span>
    </section>
  );
}

export function SamePaymentCard({ row, state, canAct, busy, readOnly, onKeep, onIgnore, onRefresh }: SamePaymentCardProps) {
  const { t } = useLanguage();
  const cause = useCauseText();
  const headId = useId();
  if (!row.payments) return null;
  const { keep, drop, blocked } = row.payments;
  return (
    <li className="hp-bc-pair" data-state={state} data-finding-id={row.id} data-confidence={row.finding.confidence} data-rule="R27">
      <article className="hp-bc-pair-in" aria-labelledby={headId}>
        <header id={headId} className="hp-bc-pair-head">
          {state === 'open' ? <Chip exact={row.exact} /> : <span className="hp-bc-chip hp-bc-chip-changed">{t(state === 'stale' ? 'hosted.booksCheck.r8.stale' : 'hosted.booksCheck.changed')}</span>}
          <span className="hp-bc-cause">{blocked === 'BOTH_DOCUMENTS' ? t('hosted.booksCheck.samePay.bothDocuments') : cause(row.cause)}</span>
        </header>
        <div className="hp-bc-pair-panels">
          <Entry side={keep} stays={blocked === null} />
          <Entry side={drop} stays={false} />
        </div>
        {!readOnly && (
          <div className="hp-bc-actions">
            {state !== 'open' ? (
              <Button variant="secondary" size="sm" onClick={onRefresh} disabled={!canAct}>
                {t('hosted.booksCheck.again')}
              </Button>
            ) : (
              <>
                {blocked === null && (
                  <Button variant="primary" onClick={onKeep} disabled={!canAct || busy}>
                    {t('hosted.booksCheck.ask.copy')}
                  </Button>
                )}
                <Button variant="secondary" onClick={onIgnore} disabled={!canAct || busy}>
                  {t('hosted.booksCheck.dismiss')}
                </Button>
              </>
            )}
          </div>
        )}
      </article>
    </li>
  );
}
