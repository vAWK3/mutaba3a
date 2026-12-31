import { useId, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { useT } from '../../lib/i18n/core';
import { ApiError, type HostedProfile } from '../api/client';
import { asksCurrencies } from '../data/currencyChoice';
import { useUpdateProfile } from '../data/profileQueries';
import { isBusinessProfile } from '../data/profileKind';
import { useOnline } from '../data/useOnline';
import { HOSTED_CURRENCIES, type HostedCurrency } from '../format/currencies';
import { useMe, useOptionalProfile, useWriteGate } from '../session/me';
import { AlsoUseCurrencies } from './AlsoUseCurrencies';

const laterKey = (profileId: string) => `hosted-currencies-later:${profileId}`;
const putOffBefore = (profileId: string): boolean => {
  try {
    return window.localStorage.getItem(laterKey(profileId)) !== null;
  } catch {
    return false;
  }
};

/**
 * MUT-2773: the Home card for a business that was never asked which currencies it works with. Its own data ends it
 * (`currencies` filled, here or on the phone); Later is remembered on this device only.
 */
export function CurrencyChoicePrompt() {
  const me = useMe();
  const profile = useOptionalProfile();
  const { writable } = useWriteGate();
  const due = profile && writable && profile.owned && isBusinessProfile(profile) && profile.currencies?.length === 0 && asksCurrencies(me, profile.jurisdiction?.country);
  return due ? <Card key={profile.id} profile={profile} /> : null;
}

function Card({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const id = useId();
  const online = useOnline();
  const update = useUpdateProfile(profile.id);
  const [defaultCurrency, setDefaultCurrency] = useState<HostedCurrency | ''>('');
  const [alsoUse, setAlsoUse] = useState<HostedCurrency[]>([]);
  const [failure, setFailure] = useState<'locked' | 'other' | null>(null);
  const [putOff, setPutOff] = useState(() => putOffBefore(profile.id));
  if (putOff) return null;

  const save = () => {
    if (!defaultCurrency || update.isPending || !online) return;
    setFailure(null);
    update.mutate(
      { body: { defaultCurrency, currencies: [defaultCurrency, ...alsoUse.filter((c) => c !== defaultCurrency)] }, version: profile.version },
      {
        onError: (error) => {
          // The books keep the currency they opened in: back to it, and the person saves again.
          if (error instanceof ApiError && error.code === 'LEDGER_CURRENCY_LOCKED') {
            setDefaultCurrency(profile.defaultCurrency);
            setFailure('locked');
          } else setFailure('other');
        },
      },
    );
  };

  const later = () => {
    try {
      window.localStorage.setItem(laterKey(profile.id), '1');
    } catch {
      // Private mode: it asks again next visit.
    }
    setPutOff(true);
  };

  return (
    <section className="hp-banner hp-banner-info hp-type-prompt" aria-label={t('hosted.profiles.chooseCurrencies')}>
      <div className="hp-type-prompt-body">
        <p className="hp-type-prompt-name">{t('hosted.profiles.chooseCurrencies')}</p>
        <div className="form-group">
          <label className="form-label" htmlFor={id}>
            {t('hosted.profiles.defaultCurrency')}
          </label>
          <Select id={id} value={defaultCurrency} onChange={(e) => setDefaultCurrency(e.target.value as HostedCurrency)}>
            <option value="" disabled>
              {t('hosted.billingAddress.choose')}
            </option>
            {HOSTED_CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </Select>
        </div>
        <AlsoUseCurrencies defaultCurrency={defaultCurrency} value={alsoUse} onChange={setAlsoUse} disabled={update.isPending} />
        {failure && (
          <p className="form-error" role="alert">
            {t(failure === 'locked' ? 'hosted.profiles.currencyLocked' : 'hosted.profiles.currenciesNotSaved')}
          </p>
        )}
        <div className="hp-type-prompt-actions">
          <Button size="sm" onClick={save} disabled={!defaultCurrency || !online || update.isPending}>
            {update.isPending ? t('common.saving') : t('common.save')}
          </Button>
          <button type="button" className="hp-link-button" onClick={later} disabled={update.isPending}>
            {t('hosted.taxIdentity.later')}
          </button>
        </div>
      </div>
    </section>
  );
}
