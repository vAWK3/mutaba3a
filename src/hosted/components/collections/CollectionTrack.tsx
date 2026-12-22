import { useLanguage } from '../../../lib/i18n/core';
import { CheckIcon } from '../../../components/icons/generated';
import type { CollectionStage } from '../../api/client';
import { currentStage, stageLabelKey, stageNumber, trackNodes } from '../../data/collectionRules';
import './collections.css';

/**
 * MUT-2324 (epic MUT-2321, wireframes-refined.html): the steps as nodes, two on Reminders only and four on Escalate. Small in a
 * row (dots), full on the chase card (a number or a tick, the step's name and its date). One spoken name: "Step n of N · stage".
 */
export interface CollectionTrackProps {
  stages: readonly CollectionStage[];
  sent: readonly CollectionStage[];
  next: CollectionStage | null;
  /** The full track's line under each node (a date, Today, Paused until …); absent, the small dots. */
  caption?: ((stage: CollectionStage) => string) | undefined;
}

export function CollectionTrack({ stages, sent, next, caption }: CollectionTrackProps) {
  const { t } = useLanguage();
  const at = currentStage(stages, sent, next);
  const place = at ? stageNumber(stages, at) : null;
  const name = at && place ? `${t('hosted.collections.stageOfN', { n: place.n, total: place.total })} · ${t(stageLabelKey(at))}` : undefined;
  return (
    <span className={caption ? 'hp-coll-track' : 'hp-coll-track hp-coll-track-mini'} role="img" aria-label={name}>
      {trackNodes(stages, sent, next).map((node, i) => (
        <span key={node.stage} className="hp-coll-node" data-state={node.state} style={{ '--i': i } as React.CSSProperties} aria-hidden="true">
          {caption ? (
            <>
              <span className="hp-coll-dot">{node.state === 'done' ? <CheckIcon size={14} /> : i + 1}</span>
              <span className="hp-coll-node-name">{t(stageLabelKey(node.stage))}</span>
              <span className="hp-coll-node-date">{caption(node.stage)}</span>
            </>
          ) : (
            <span className="hp-coll-dot" />
          )}
        </span>
      ))}
    </span>
  );
}
