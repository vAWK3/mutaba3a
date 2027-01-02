import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useT } from '../../lib/i18n/core';
import { useAnotherBusinessPrice } from '../data/anotherBusinessPrice';
import { ownsItsRecords } from '../data/profileRules';
import { useMe } from '../session/me';
import { useShownName } from '../data/businessName';

export function AnotherBusinessPrice({ interval, onInterval }: { interval: 'month' | 'year'; onInterval: (next: 'month' | 'year') => void }) {
  const bizName = useShownName();
  const t = useT();
  const me = useMe();
  const price = useAnotherBusinessPrice(true, interval);
  const own = me.profiles.filter((p) => p.type === 'BUSINESS' && !p.isPersonalDefault && ownsItsRecords(p));
  return (
    <div className="hp-banner hp-banner-info hp-lapse-banner" data-testid="another-business-price">
      <div className="hp-lapse-banner-body">
        {own.length === 1 && <p className="hp-lapse-banner-title">{t('hosted.profiles.freeBusiness', { name: bizName(own[0]!) })}</p>}
        {price && <p>{t(interval === 'year' ? 'hosted.profiles.anotherPriceYear' : 'hosted.profiles.anotherPriceMonth', { price })}</p>}
        <SegmentedControl
          ariaLabel={t('hosted.billing.plans.label')}
          value={interval}
          onChange={onInterval}
          options={[
            { value: 'month', label: t('hosted.billing.business.monthly') },
            { value: 'year', label: t('hosted.billing.business.yearly') },
          ]}
        />
      </div>
    </div>
  );
}
