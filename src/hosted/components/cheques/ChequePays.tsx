import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate, isolateAmount } from '../../../lib/utils';
import { useReceivable } from '../../data/incomeQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import './cheques.css';

export interface ChequePaysProps {
  profileId: string;
  /** The Owed the reader suggested (the client's oldest open one); the cheques pay it, oldest first. */
  receivableId: string;
  onRemove: () => void;
}

/**
 * MUT-1825 (wireframe "Pays · Oldest open"): the Owed a cheque photo's reading suggested, shown under the cheques in
 * Record income. Nothing is applied until Save; Remove leaves the cheques unallocated. Shows nothing while the Owed loads
 * or when it is no longer open.
 */
export function ChequePays({ profileId, receivableId, onRemove }: ChequePaysProps) {
  const { t, language } = useLanguage();
  const owed = useReceivable(profileId, receivableId);
  const row = owed.data;
  if (!row || row.status === 'PAID' || row.status === 'VOID') return null;
  return (
    <p className="hp-cheque-notice hp-cheque-notice-info" data-testid="cheque-pays">
      <span>
        {t('hosted.cheques.pays')} <bdi dir="auto">{isolate(row.title ?? row.number)}</bdi> · {isolateAmount(formatDecimal(row.outstanding, row.currency, language))}
        <span className="hp-cheque-mark"> {t('hosted.cheques.oldestOpen')}</span>
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
        {t('hosted.cheques.removeShort')}
      </Button>
    </p>
  );
}
