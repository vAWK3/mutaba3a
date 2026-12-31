import { asksCurrencies } from '../../data/currencyChoice';
import { AlsoUseCurrencies } from '../../components/AlsoUseCurrencies';
import { useId, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { Select } from '../../../components/ui/Input';
import { ApiError, apiErrorReason, type CreateProfileRequest, type HostedProfile } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { useCreateProfile } from '../../data/profileQueries';
import { countryOptions } from '../../data/countries';
import { coreInvoicingOn, rulesOfCountry } from '../../data/jurisdiction';
import { EMPTY_BILLING_ADDRESS, missingBillingFields, newBusinessAddress, type BillingAddressDraft, type BillingAddressField } from '../../data/billingAddressForm';
import { BillingAddressFields } from '../../components/BillingAddressFields';
import { DEFAULT_HOSTED_CURRENCY, HOSTED_CURRENCIES, type HostedCurrency } from '../../format/currencies';
import { browserTimezone } from '../../format/timezones';
import { ErrorIcon } from '../../../components/icons/generated';
import { RowGroup } from '../../components/YouRows';
import { ElsewhereSwitchRow } from '../../components/ElsewhereSwitchRow';
import { TransferQuestion } from '../../components/TransferQuestion';
import { trackPortal } from '../../analytics/portalAnalytics';
import { businessDetailsOn } from '../../data/transferRules';
import { useTransferDraft } from '../../data/useTransferDraft';
import { ME_KEY, meQuery, useMeOrNull } from '../../session/me';
import type { Me } from '../../api/client';
import { businessFieldErrors, type BusinessFieldError, type BusinessForm, EMPTY_BUSINESS_FORM } from './signupBusiness';

/**
 * MUT-788, screen 4: "Your business". One screen: the name, the currency (ILS by default) and the full business address
 * (line, city, optional postal code, country). Continue creates the business profile beside the personal one the signup
 * made, and hands it to the page, which opens its Home with the Get started card.
 * MUT-1296: one switch under the country, «I issue my invoices in another program»; sent only when on. MUT-1578: its (i), and,
 * while BUSINESS_DETAILS is on and the switch is off, a second card, «Do customers pay you by transfer?» (Yes opens the
 * account's fields, No, or Later); Continue on Your business only moves to it, and the one create carries the answer.
 * MUT-2420 (ADR-785): with `core_invoicing` the address is the billing address (legal name and tax number too), and the
 * country brings the currency where it has one and the transfer question only where the bank list is its own.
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
  const queryClient = useQueryClient();
  // The account the sign-in answered carries fewer feature flags than GET /v1/me (release QA 2026-12-11), so setup,
  // which sits outside the signed-in routes, reads the full one once; the cached answer stands in until it lands.
  const fresh = useQuery({ ...meQuery, staleTime: 0 });
  const signedIn = useMeOrNull();
  const account = signedIn ?? fresh.data ?? queryClient.getQueryData<Me>(ME_KEY);
  const asksAddress = coreInvoicingOn(account);
  const [address, setAddress] = useState<BillingAddressDraft>(EMPTY_BILLING_ADDRESS);
  const [addressGaps, setAddressGaps] = useState<ReadonlySet<BillingAddressField>>(new Set());
  const [countryRefused, setCountryRefused] = useState(false);
  const [currencyMissing, setCurrencyMissing] = useState(false);
  const [alsoUse, setAlsoUse] = useState<HostedCurrency[]>([]);
  const rules = asksAddress && account ? rulesOfCountry(account, address.country) : null;
  const chooses = asksCurrencies(account, address.country);
  const detailsOn = businessDetailsOn(account) && (rules?.offers('BANK_LIST') ?? true);
  const [stage, setStage] = useState<'business' | 'transfer'>('business');
  const draft = useTransferDraft();

  const set = <K extends keyof BusinessForm>(key: K, value: BusinessForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const changeAddress = (patch: Partial<BillingAddressDraft>) => {
    setAddress((current) => ({ ...current, ...patch }));
    setAddressGaps((current) => new Set([...current].filter((field) => !(field in patch))));
    if (patch.country === undefined || !account) return;
    setCountryRefused(false);
    setCurrencyMissing(false);
    set('currency', (rulesOfCountry(account, patch.country)?.currency ?? '') as HostedCurrency);
  };

  /** Marks what is missing and answers whether anything is. */
  function incomplete(): boolean {
    if (!asksAddress) {
      const problems = businessFieldErrors(form);
      setErrors(Object.fromEntries(problems.map((key) => [key, true])));
      return problems.length > 0;
    }
    const gaps = missingBillingFields(address);
    const noName = !form.name.trim();
    setAddressGaps(new Set(gaps));
    setErrors(noName ? { name: true } : {});
    setCurrencyMissing(!form.currency);
    return noName || gaps.length > 0 || !form.currency;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (incomplete()) return;
    if (detailsOn && !form.issuesElsewhere && stage === 'business') {
      setStage('transfer');
      return;
    }
    await create(draft.extra());
  }

  /** The one create. `extra` null = the Yes has fields that don't pass: nothing is sent. */
  async function create(extra: ReturnType<typeof draft.extra>, later = false) {
    if (extra === null) return;
    setFailed(false);
    const body: CreateProfileRequest = {
      name: form.name.trim(),
      type: 'BUSINESS',
      defaultCurrency: form.currency,
      ...(chooses && form.currency ? { currencies: [form.currency, ...alsoUse.filter((c) => c !== form.currency)] } : {}),
      timezone: zone,
      ...(asksAddress ? newBusinessAddress(address) : { address: { line1: form.line1.trim(), city: form.city.trim(), country: form.country, ...(form.postalCode.trim() ? { postalCode: form.postalCode.trim() } : {}) } }),
      ...(form.issuesElsewhere ? { issuesInvoicesElsewhere: true } : {}),
      ...extra,
    };
    try {
      const profile = await createProfile.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      if (asksAddress) void trackPortal('billing_details_confirmed', { at: 'signup', own_rules: rules?.offers('STATUTORY_VAT') === true });
      if (stage === 'transfer') void trackPortal('business_details_answered', { pays_by_transfer: later ? 'later' : (draft.answer ?? 'later'), source: 'signup' });
      onCreated(profile);
    } catch (error) {
      if (error instanceof ApiError && apiErrorReason(error) === 'COUNTRY_INVALID') {
        setCountryRefused(true);
        setStage('business');
        return;
      }
      if (!draft.refused(error)) setFailed(true);
    }
  }

  const onTransferSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (draft.answer === null) return;
    void create(draft.extra());
  };

  const err = (key: BusinessFieldError) => (errors[key] ? <p className="hp-field-error">{t(`hosted.signup.business.errors.${key}`)}</p> : null);

  if (stage === 'transfer') {
    return (
      <form className="hp-card hp-signin-card hp-signup-business" noValidate onSubmit={onTransferSubmit}>
        {failed && (
          <div className="hp-banner hp-banner-error" role="alert">
            <ErrorIcon className="hp-banner-icon" />
            <span>{t('hosted.businessDetails.saveFailed')}</span>
          </div>
        )}
        <TransferQuestion headingTag="h1" answer={draft.answer} onAnswer={(next) => draft.choose(next, form.name.trim())} form={draft.form} onForm={draft.patch} disabled={pending} showErrors={draft.showErrors} serverField={draft.serverField} />
        <Button type="submit" variant="primary" disabled={pending || draft.answer === null} className="hp-block">
          {t('hosted.signup.business.continue')}
        </Button>
        <button type="button" className="hp-link-button hp-block-link" disabled={pending} onClick={() => void create({}, true)}>
          {t('hosted.businessDetails.later')}
        </button>
      </form>
    );
  }

  const currencyField = (
    <div className="hp-field">
      <label htmlFor={`${ids}-currency`}>{t(chooses ? 'hosted.profiles.defaultCurrency' : 'hosted.setup.currency')}</label>
      <Select id={`${ids}-currency`} name="currency" disabled={pending} value={form.currency} error={currencyMissing ? t('hosted.profiles.errors.currencyInvalid') : undefined} onChange={(e) => { setCurrencyMissing(false); set('currency', e.target.value as HostedCurrency); }}>
        {asksAddress && (
          <option value="" disabled>
            {t('hosted.billingAddress.choose')}
          </option>
        )}
        {HOSTED_CURRENCIES.map((code) => (
          <option key={code} value={code}>
            {code}
          </option>
        ))}
      </Select>
    </div>
  );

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
      {!asksAddress && currencyField}
      {asksAddress && account ? (
        <>
          <BillingAddressFields id={`${ids}-billing`} me={account} draft={address} onChange={changeAddress} missing={addressGaps} disabled={pending} countryInvalid={countryRefused} />
          {currencyField}
          {chooses && <AlsoUseCurrencies defaultCurrency={form.currency} value={alsoUse} onChange={setAlsoUse} disabled={pending} />}
        </>
      ) : (
        <>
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
        </>
      )}
      <RowGroup>
        <ElsewhereSwitchRow source="signup" on={form.issuesElsewhere} inert={pending} onToggle={() => setForm((current) => ({ ...current, issuesElsewhere: !current.issuesElsewhere }))} />
      </RowGroup>
      <Button type="submit" variant="primary" disabled={pending} className="hp-block">
        {t('hosted.signup.business.continue')}
      </Button>
    </form>
  );
}
