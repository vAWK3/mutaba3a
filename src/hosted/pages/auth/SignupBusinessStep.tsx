import { useId, useState, type FormEvent } from 'react';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { Select } from '../../../components/ui/Input';
import type { CreateProfileRequest, HostedProfile } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { useCreateProfile } from '../../data/profileQueries';
import { countryOptions } from '../../data/countries';
import { DEFAULT_HOSTED_CURRENCY, HOSTED_CURRENCIES, type HostedCurrency } from '../../format/currencies';
import { browserTimezone } from '../../format/timezones';
import { ErrorIcon } from '../../../components/icons/generated';
import { RowGroup, RowSwitch } from '../../components/YouRows';
import { businessFieldErrors, type BusinessFieldError, type BusinessForm, EMPTY_BUSINESS_FORM } from './signupBusiness';

/**
 * MUT-788, screen 4: "Your business". One screen: the name, the currency (ILS by default) and the full business address
 * (line, city, optional postal code, country). Continue creates the business profile beside the personal one the signup
 * made, and hands it to the page, which opens its Home with the Get started card.
 * MUT-1296: one switch under the country, «We issue invoices in another system»; sent only when on.
 */
export function SignupBusinessStep({ onCreated }: { onCreated: (profile: HostedProfile) => void }) {
  const t = useT();
  const { language } = useLanguage();
  const ids = useId();
  const createProfile = useCreateProfile();
  const attempt = useAttemptKey();
  const [form, setForm] = useState<BusinessForm>({ ...EMPTY_BUSINESS_FORM, currency: DEFAULT_HOSTED_CURRENCY });
  const [zone] = useState(browserTimezone);
  const [errors, setErrors] = useState<Partial<Record<BusinessFieldError, true>>>({});
  const [failed, setFailed] = useState(false);
  const pending = createProfile.isPending;

  const set = <K extends keyof BusinessForm>(key: K, value: BusinessForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const problems = businessFieldErrors(form);
    if (problems.length > 0) {
      setErrors(Object.fromEntries(problems.map((key) => [key, true])));
      return;
    }
    setFailed(false);
    const body: CreateProfileRequest = {
      name: form.name.trim(),
      type: 'BUSINESS',
      defaultCurrency: form.currency,
      timezone: zone,
      address: { line1: form.line1.trim(), city: form.city.trim(), country: form.country, ...(form.postalCode.trim() ? { postalCode: form.postalCode.trim() } : {}) },
      ...(form.issuesElsewhere ? { issuesInvoicesElsewhere: true } : {}),
    };
    try {
      const profile = await createProfile.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      onCreated(profile);
    } catch {
      setFailed(true);
    }
  }

  const err = (key: BusinessFieldError) => (errors[key] ? <p className="hp-field-error">{t(`hosted.signup.business.errors.${key}`)}</p> : null);

  return (
    <form className="hp-card hp-signin-card hp-signup-business" noValidate onSubmit={onSubmit}>
      <h1>{t('hosted.signup.business.title')}</h1>
      {failed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.auth.unreachable')}</span>
        </div>
      )}
      <div className="hp-field">
        <label htmlFor={`${ids}-name`}>{t('hosted.signup.business.name')}</label>
        <input id={`${ids}-name`} className={`input ${errors.name ? 'input-error' : ''}`} type="text" name="business-name" dir="auto" readOnly={pending} value={form.name} aria-invalid={Boolean(errors.name)} onChange={(e) => set('name', e.target.value)} />
        {err('name')}
      </div>
      <div className="hp-field">
        <label htmlFor={`${ids}-currency`}>{t('hosted.setup.currency')}</label>
        <Select id={`${ids}-currency`} name="currency" disabled={pending} value={form.currency} onChange={(e) => set('currency', e.target.value as HostedCurrency)}>
          {HOSTED_CURRENCIES.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </Select>
      </div>
      <div className="hp-field">
        <label htmlFor={`${ids}-line1`}>{t('hosted.signup.business.line1')}</label>
        <input id={`${ids}-line1`} className={`input ${errors.line1 ? 'input-error' : ''}`} type="text" name="address-line1" autoComplete="address-line1" dir="auto" readOnly={pending} value={form.line1} aria-invalid={Boolean(errors.line1)} onChange={(e) => set('line1', e.target.value)} />
        {err('line1')}
      </div>
      <div className="hp-field">
        <label htmlFor={`${ids}-city`}>{t('hosted.signup.business.city')}</label>
        <input id={`${ids}-city`} className={`input ${errors.city ? 'input-error' : ''}`} type="text" name="address-city" autoComplete="address-level2" dir="auto" readOnly={pending} value={form.city} aria-invalid={Boolean(errors.city)} onChange={(e) => set('city', e.target.value)} />
        {err('city')}
      </div>
      <div className="hp-field">
        <label htmlFor={`${ids}-postal`}>{t('hosted.signup.business.postalCode')}</label>
        <input id={`${ids}-postal`} className="input" type="text" name="address-postal" autoComplete="postal-code" dir="ltr" readOnly={pending} value={form.postalCode} onChange={(e) => set('postalCode', e.target.value)} />
      </div>
      <div className="hp-field">
        <label htmlFor={`${ids}-country`}>{t('hosted.signup.business.country')}</label>
        <Select id={`${ids}-country`} name="country" disabled={pending} value={form.country} invalid={Boolean(errors.country)} onChange={(e) => set('country', e.target.value)}>
          <option value="" />
          {countryOptions(language).map((option) => (
            <option key={option.code} value={option.code}>
              {option.name}
            </option>
          ))}
        </Select>
        {err('country')}
      </div>
      <RowGroup>
        <RowSwitch label={t('hosted.invoicing.elsewhere.toggle')} on={form.issuesElsewhere} inert={pending} onToggle={() => setForm((current) => ({ ...current, issuesElsewhere: !current.issuesElsewhere }))} />
      </RowGroup>
      <Button type="submit" variant="primary" disabled={pending} className="hp-block">
        {t('hosted.signup.business.continue')}
      </Button>
    </form>
  );
}
