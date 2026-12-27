import { useT } from '../../../lib/i18n/core';
import { earlierOf, figureOf, formatFigure, type FigureKey, type HoursItem } from './hoursRules';

/** A figure left to right in any language; "Not known" for a figure the app couldn't tell, never 0. */
export function FigureValue({ figure, value }: { figure: FigureKey; value: number | null }) {
  const t = useT();
  if (value === null) return <span className="hp-muted">{t('hosted.employees.hours.notKnown')}</span>;
  return (
    <span className={value === 0 ? 'hp-hours-num hp-muted' : 'hp-hours-num'} dir="ltr">
      {formatFigure(figure, value)}
    </span>
  );
}

/** A value with what it was before this version, where it changed. The "was" line is read, but not copied with the value. */
export function HoursFigure({ item, figure }: { item: HoursItem; figure: FigureKey }) {
  const earlier = earlierOf(item, figure);
  return (
    <>
      <FigureValue figure={figure} value={figureOf(item, figure)} />
      {earlier !== undefined && <Was figure={figure} value={earlier} />}
    </>
  );
}

export function Was({ figure, value }: { figure: FigureKey; value: number | null }) {
  const t = useT();
  const shown = value === null ? t('hosted.employees.hours.notKnown') : `\u2066${formatFigure(figure, value)}\u2069`;
  return <small className="hp-hours-was">{t('hosted.employees.hours.was', { value: shown })}</small>;
}
