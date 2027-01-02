import { Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { countryOptions } from '../../data/countries';
import { offers } from '../../data/jurisdiction';

/** MUT-2890: asked where a VAT return is filed. Nothing else reads a supplier's country. */
export const asksSupplierCountry = (profile: HostedProfile): boolean => profile.business && offers(profile, 'VAT_PERIODS');

/** MUT-2890: a supplier's country. Nothing picked = not said; it is never filled in for anyone. */
export function SupplierCountry({ id, value, disabled, onChange }: { id: string; value: string; disabled?: boolean; onChange: (country: string) => void }) {
  const { t, language } = useLanguage();
  return (
    <Select label={t('hosted.client.business.country')} id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      {countryOptions(language).map((o) => (
        <option key={o.code} value={o.code}>
          {o.name}
        </option>
      ))}
    </Select>
  );
}
