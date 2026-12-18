import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { blankForm, endOf, formError, type RepeatForm } from '../../data/repeatRules';
import { RepeatGlyph } from '../DirectionalIcons';
import { RepeatFields } from './RepeatFields';
import { RepeatSummary } from './RepeatSummary';

/**
 * MUT-2219 (W2 A, "the Repeat row inside the issue drawer"): one row, «Repeat · Doesn't repeat ›». Opening it shows the
 * repeat's fields in place; Save repeat keeps them for the issue, which makes the schedule from the new document once it
 * is issued (the drawer does that; a refusal to issue makes none). Nothing is saved until then.
 */
export function IssueRepeatRow({ value, today, onChange }: { value: RepeatForm | null; today: string; onChange: (next: RepeatForm | null) => void }) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState<RepeatForm | null>(null);
  const [tried, setTried] = useState(false);
  const error = draft ? formError(draft, today) : null;
  const open = () => {
    setTried(false);
    setDraft(value ?? blankForm(today));
  };
  const save = () => {
    setTried(true);
    if (!draft || error || !endOf(draft)) return;
    onChange(draft);
    setDraft(null);
  };
  return (
    <section className="hp-issue-repeat" aria-label={t('hosted.repeat.title')} data-testid="issue-repeat">
      <button type="button" className="hp-issue-repeat-row" aria-expanded={draft !== null} onClick={() => (draft ? setDraft(null) : open())} data-testid="issue-repeat-row">
        <RepeatGlyph size={18} />
        <span>{t('hosted.repeat.title')}</span>
        <span className="hp-muted">{value ? <RepeatSummary form={value} /> : t('hosted.repeat.noRepeat')} ›</span>
      </button>
      {draft && (
        <div className="hp-repeat-form" data-testid="issue-repeat-form">
          <RepeatFields form={draft} today={today} fixedFirst={false} tried={tried} error={error} onChange={(patch) => setDraft({ ...draft, ...patch })} />
          <RepeatSummary form={draft} />
          <div className="hp-issued-actions">
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(null)} data-testid="issue-repeat-cancel">
              {t('hosted.repeat.cancel')}
            </Button>
            {value && (
              <Button type="button" variant="ghost" size="sm" onClick={() => { onChange(null); setDraft(null); }} data-testid="issue-repeat-clear">
                {t('hosted.repeat.noRepeat')}
              </Button>
            )}
            <Button type="button" variant="secondary" size="sm" onClick={save} data-testid="issue-repeat-save">
              {t('hosted.repeat.save')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
