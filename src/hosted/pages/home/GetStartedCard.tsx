import { useId } from 'react';
import { GetStartedIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { GetStartedRows } from '../../components/GetStartedRows';
import { cardVisible, progressOf } from '../../data/getStarted';
import { useDismissGetStarted, useGetStarted } from '../../data/getStartedQueries';
import { useIsLocalMode } from '../../session/mode';

/**
 * MUT-676 (ADR-345): the Get started card, above Home's lanes. "2 / 4", a bar, one row per step that applies; each row
 * opens its guide or the feature. It stays until every step is done or the person hides it, with no cap and no
 * notification, and says nothing about money. Hide is one tap, for good, on every device (the server keeps it);
 * You › Get started still lists everything. `onHidden` returns focus to the page heading, which the card's own
 * button would otherwise leave behind.
 */
export function GetStartedCard({ onHidden }: { onHidden?: () => void }) {
  const { t } = useLanguage();
  const id = useId();
  const local = useIsLocalMode();
  const state = useGetStarted();
  const dismiss = useDismissGetStarted();
  const steps = state.data?.steps;
  if (!steps || !cardVisible({ steps, dismissed: state.data?.dismissed, local })) return null;
  const { done, total } = progressOf(steps);
  return (
    <section className="hp-getstarted" aria-labelledby={id}>
      <header className="hp-getstarted-head">
        <GetStartedIcon size={20} className="hp-getstarted-icon" />
        <h2 id={id} className="hp-getstarted-title">
          {t('hosted.getStarted.title')}
        </h2>
        <bdi className="hp-getstarted-count">
          {done} / {total}
        </bdi>
        <button
          type="button"
          className="hp-link-button press"
          onClick={() => {
            dismiss.mutate();
            onHidden?.();
          }}
        >
          {t('hosted.getStarted.hide')}
        </button>
      </header>
      <div className="hp-getstarted-bar" role="progressbar" aria-labelledby={id} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={t('hosted.getStarted.progress', { done, total })}>
        <i style={{ inlineSize: `${(done / total) * 100}%` }} />
      </div>
      <div className="hp-getstarted-rows">
        <GetStartedRows steps={steps} />
      </div>
    </section>
  );
}
