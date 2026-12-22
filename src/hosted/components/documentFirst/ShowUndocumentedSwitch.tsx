import { useId } from 'react';
import { Switch } from '../../../components/ui/Switch';
import { useLanguage } from '../../../lib/i18n/core';
import './showUndocumented.css';

/** MUT-2387 (layout A): the switch in the open beside the list's own control; its own line at phone width. */
export function ShowUndocumentedSwitch({ on, onChange }: { on: boolean; onChange: (next: boolean) => void }) {
  const { t } = useLanguage();
  const labelId = useId();
  return (
    <div className="hp-undoc-switch">
      <span id={labelId}>{t('hosted.showUndocumented')}</span>
      <Switch checked={on} onChange={onChange} labelledBy={labelId} />
    </div>
  );
}
