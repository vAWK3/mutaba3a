import { useLanguage } from '../../../../lib/i18n/core';
import { Button } from '../../../../components/ui/Button';
import { FileIcon } from '../../../../components/icons/generated';
import { formatDay } from '../../../format/dates';

/** MUT-1850: the paper there now beside the new one, each with its date, before one replaces the other. */
export interface ReplaceSide {
  /** An ISO moment; null: unknown. */
  at: string | null;
  onView: () => void;
}

export function ReplacePaper({ current, next }: { current: ReplaceSide; next: ReplaceSide }) {
  const { t, language } = useLanguage();
  const side = (key: 'current' | 'next', paper: ReplaceSide) => (
    <figure className={`hp-req-paper${key === 'next' ? ' hp-req-paper-new' : ''}`} data-testid={`replace-${key}`}>
      <span className="hp-req-sheet" aria-hidden="true">
        <FileIcon />
      </span>
      <figcaption>
        <strong>{t(`hosted.docRequests.replace.${key}`)}</strong>
        {paper.at && <span>{formatDay(paper.at.slice(0, 10), language)}</span>}
      </figcaption>
      <Button type="button" variant="ghost" size="sm" onClick={paper.onView} aria-label={t(`hosted.docRequests.replace.view_${key}`)}>
        {t('hosted.docRequests.view')}
      </Button>
    </figure>
  );
  return (
    <div className="hp-req-papers">
      {side('current', current)}
      {side('next', next)}
    </div>
  );
}
