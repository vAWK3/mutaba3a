import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, DueItem } from '../../api/client';
import { RepeatGlyph } from '../DirectionalIcons';
import { isLate } from '../../data/repeatRules';
import { formatDay } from '../../format/dates';
import { formatDecimal } from '../../format/DecimalAmount';

/**
 * MUT-2219 (W2 A + C): a repeat schedule's date as a To issue row: the document type, "Repeating", the date (Late once it
 * has passed; each missed date stays its own row), the amount as typed, then Issue and Skip. Issue opens the normal
 * drawer from the schedule's issue-start; Skip removes the date with an Undo. Never selected, never in Issue all.
 */
export function RepeatDueRow({ item, today, writable, busy, onIssue, onSkip }: { item: DueItem; today: string; writable: boolean; busy: boolean; onIssue: () => void; onSkip: () => void }) {
  const { t, language } = useLanguage();
  return (
    <li className="hp-due-row hp-due-repeat" data-testid={`due-repeat-${item.repeat?.scheduleId}-${item.date}`}>
      <div className="hp-due-what">
        {item.kind && <Badge variant={item.kind === 'PAYMENT_REQUEST' ? 'warning' : 'accent'}>{t(`hosted.documentsDue.kinds.${item.kind}`)}</Badge>}
        <span className="hp-due-meta">
          <RepeatGlyph size={16} /> {t('hosted.repeat.repeating')} · {formatDay(item.date, language)}
          {isLate(item.date, today) && (
            <Badge variant="warning">
              {t('hosted.repeat.late')}
            </Badge>
          )}
        </span>
      </div>
      <bdi className="hp-due-amount hp-num">{formatDecimal(item.amount, item.currency as Currency, language)}</bdi>
      {writable && (
        <div className="hp-due-actions">
          <Button size="sm" variant="secondary" isLoading={busy} onClick={onIssue} data-testid="due-repeat-issue">
            {t('hosted.documentsDue.issue')}
          </Button>
          <button type="button" className="hp-link-button press" onClick={onSkip} data-testid="due-repeat-skip">
            {t('hosted.repeat.skip')}
          </button>
        </div>
      )}
    </li>
  );
}
