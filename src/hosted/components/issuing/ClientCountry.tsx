import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import type { Customer } from '../../api/client';
import { countryOptions, countryName } from '../../data/countries';
import { useUpdateCustomer } from '../../data/customerQueries';
import { MoreActionsMenu } from '../MoreActionsMenu';

/**
 * MUT-1868 (ux E4/E5, AC 4-5): a client's country, on the issue drawer. A client with no country is asked once, inline,
 * when a foreign-currency document meets them: Israel, or Abroad with a country list; the answer is saved on the
 * client (never asked again). Abroad is a pick, then Save (MUT-1958: one tap on a list must not set the VAT treatment). A client abroad shows the chip "Germany · 0% VAT · export of services ▾" whose two-item
 * menu switches the treatment on this document only. A client in Israel never sees the chip.
 */
export function ClientCountryAsk({ profileId, customer, home }: { profileId: string; customer: Pick<Customer, 'id' | 'name' | 'version'>; home: string }) {
  const { t, language } = useLanguage();
  const save = useUpdateCustomer(profileId, customer.id);
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState('');
  const answer = (country: string) => save.mutate({ version: customer.version, body: { country } });
  const abroad = countryOptions(language).filter((option) => option.code !== home);
  return (
    <div className="hp-issue-field hp-country-ask" data-testid="country-ask">
      <span className="hp-issue-label">{t('hosted.issue.fx.whereBased', { client: customer.name })}</span>
      <div className="hp-rate-actions">
        <Button type="button" size="sm" variant="secondary" disabled={save.isPending} onClick={() => answer(home)} data-testid="country-israel">
          {t('hosted.issue.fx.israel')}
        </Button>
        <Button type="button" size="sm" variant="secondary" aria-expanded={choosing} disabled={save.isPending} onClick={() => setChoosing(true)} data-testid="country-abroad">
          {t('hosted.issue.fx.abroad')} ▾
        </Button>
      </div>
      {choosing && (
        <div className="hp-rate-actions">
          <Select label={t('hosted.issue.fx.countryAbroad')} id="issue-country-abroad" value={picked} disabled={save.isPending} onChange={(event) => setPicked(event.target.value)} data-testid="country-select">
            <option value="">{t('hosted.client.business.countrySearch')}</option>
            {abroad.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </Select>
          <Button type="button" size="sm" variant="primary" disabled={!picked || save.isPending} onClick={() => answer(picked)} data-testid="country-save">
            {t('common.save')}
          </Button>
        </div>
      )}
      {save.isError && <p className="input-error-message" role="alert">{t('hosted.client.business.saveFailed')}</p>}
    </div>
  );
}

export type Treatment = 'STANDARD' | 'ZERO_RATED_EXPORT';

export function VatTreatmentChip({ country, treatment, standardRate, onChange }: { country: string; treatment: Treatment; standardRate: string | null; onChange: (next: Treatment) => void }) {
  const { t, language } = useLanguage();
  const label = (value: Treatment) => (value === 'ZERO_RATED_EXPORT' ? t('hosted.issue.fx.vatExport') : standardRate ? t('hosted.issue.fx.vatStandard', { rate: standardRate }) : t('hosted.issue.fx.treatment'));
  return (
    <div className="hp-issue-field hp-chip-field" data-testid="vat-treatment">
      <span className="hp-issue-label">{t('hosted.issue.fx.treatment')}</span>
      <MoreActionsMenu
        label={`${countryName(country, language)} · ${label(treatment)}`}
        buttonClassName="hp-issue-chip"
        actions={(['ZERO_RATED_EXPORT', 'STANDARD'] as const).map((value) => ({ label: label(value), onSelect: () => onChange(value) }))}
      >
        {`${countryName(country, language)} · ${label(treatment)} ▾`}
      </MoreActionsMenu>
    </div>
  );
}
