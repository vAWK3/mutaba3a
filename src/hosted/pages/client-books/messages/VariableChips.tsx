import { useLanguage } from '../../../../lib/i18n/core';
import { MESSAGE_VARIABLES } from './messageRules';
import type { MessageVariable } from '../../../api/client';

/** MUT-982: one chip per variable; a chip inserts its token where the caret is, so nobody types braces. Tab reaches each; Enter inserts. */
export function VariableChips({ onInsert }: { onInsert: (variable: MessageVariable) => void }) {
  const { t } = useLanguage();
  return (
    <div className="hp-msg-chips" role="group" aria-label={t('hosted.msg.ed.insert')}>
      {MESSAGE_VARIABLES.map((variable) => (
        <button key={variable} type="button" className="hp-chip" onClick={() => onInsert(variable)} data-testid={`msg-chip-${variable}`}>
          {t(`hosted.msg.var.${variable}`)}
        </button>
      ))}
    </div>
  );
}
