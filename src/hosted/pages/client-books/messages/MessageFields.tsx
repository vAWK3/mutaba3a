import { useId, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../../../../lib/i18n/core';
import { hebrewUiEnabled } from '../../../../lib/i18n/languages';
import type { MessageLocale, MessageVariable } from '../../../api/client';
import { BODY_MAX, fromDisplay, insertAt, localesOffered, toDisplay } from './messageRules';
import { LangTextarea } from './LangTextarea';
import { VariableChips } from './VariableChips';

/**
 * MUT-983: Step 1's "Write a message": language tabs, a textarea that shows variables as `[اسم العميل]` and chips that
 * insert at the caret. The parent holds the token form per language; the display map lives here.
 */
export function MessageFields({ texts, onChange }: { texts: Record<MessageLocale, string>; onChange: (locale: MessageLocale, text: string) => void }) {
  const { t, language } = useLanguage();
  const labelOf = (variable: MessageVariable) => t(`hosted.msg.var.${variable}`);
  const area = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const [active, setActive] = useState<MessageLocale>(language === 'he' && hebrewUiEnabled() ? 'he' : language === 'en' ? 'en' : 'ar');
  const locales = useMemo(() => localesOffered(hebrewUiEnabled()), []);
  const shown = toDisplay(texts[active], labelOf);

  const insert = (variable: MessageVariable) => {
    const field = area.current;
    const start = field?.selectionStart ?? shown.length;
    const next = insertAt(shown, start, field?.selectionEnd ?? start, `[${labelOf(variable)}]`);
    onChange(active, fromDisplay(next.text, labelOf));
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  return (
    <div className="hp-msg-fields">
      <div className="hp-tabs" role="tablist" aria-label={t('hosted.msg.send.write')}>
        {locales.map((locale) => (
          <button key={locale} type="button" role="tab" className="hp-tab press" aria-selected={active === locale} onClick={() => setActive(locale)}>
            {t(`hosted.msg.lang.${locale}`)}
          </button>
        ))}
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor={id}>
          {t('hosted.msg.ed.body')}
        </label>
        <LangTextarea id={id} ref={area} className="input hp-msg-body" rows={6} lang={active} maxLength={BODY_MAX} value={shown} onChange={(event) => onChange(active, fromDisplay(event.target.value, labelOf))} />
        <VariableChips onInsert={insert} />
      </div>
    </div>
  );
}
