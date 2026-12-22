import { useId } from 'react';
import { Switch } from '../../../components/ui/Switch';
import { useT } from '../../../lib/i18n/core';

/**
 * MUT-2337 (ADR-728, wireframe A): "Client agreed to marketing emails", the last row of Add client and a row of the
 * unclaimed customer's drawer.
 */
export function ClientMarketingRow({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const t = useT();
  const id = useId();
  return (
    <div className="hp-desk-marketing">
      <label id={`${id}-label`} className="form-label" htmlFor={id}>
        {t('hosted.desk.marketingAgreed')}
      </label>
      <Switch id={id} checked={checked} labelledBy={`${id}-label`} onChange={onChange} />
    </div>
  );
}
