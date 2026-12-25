import type { CSSProperties } from 'react';
import { SCENE_ART } from '../../../components/illustrations/generated';
import { useT } from '../../../lib/i18n/core';
import { kindKey, type GoalKind } from '../../data/goalRules';
import './goals.css';

/**
 * A goal's picture (MUT-2461): a line drawing whose colours fill from the bottom up to `percent`, by Claude Design, the
 * same as the phone's. It stands still; MUT-2529 makes it move. `name` is read out with the percent; without it the words
 * are beside the picture. `expected` draws where the plan should be by now.
 */
export function GoalPicture({ kind, percent, name, expected = null, reached = false }: { kind: GoalKind; percent: number; name?: string; expected?: number | null; reached?: boolean }) {
  const t = useT();
  const Line = SCENE_ART[`goal-${kindKey(kind)}-line`];
  const Colour = SCENE_ART[`goal-${kindKey(kind)}-colour`];
  const Seal = SCENE_ART['goal-reached-still'];
  const style = { '--goal-level': `${percent}%`, ...(expected === null ? {} : { '--goal-expected': `${expected}%` }) } as CSSProperties;
  return (
    <span className={reached ? 'hp-goal-pic hp-goal-pic-reached' : 'hp-goal-pic'} style={style} {...(name === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': t('hosted.goals.picture', { name, percent: String(percent) }) })}>
      <span className="hp-goal-art">
        <Line />
        <span className="hp-goal-colour">
          <Colour />
        </span>
        {expected !== null && (
          <span className={expected > 66 ? 'hp-goal-expected hp-goal-expected-under' : 'hp-goal-expected'} aria-hidden="true">
            <span>{t('hosted.goals.expected')}</span>
          </span>
        )}
      </span>
      {reached && (
        <span className="hp-goal-seal" aria-hidden="true">
          <Seal />
        </span>
      )}
    </span>
  );
}
