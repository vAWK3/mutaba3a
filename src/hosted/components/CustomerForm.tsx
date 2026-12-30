import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import { ApiError, apiErrorReason, type BusinessLookup } from '../api/client';
import { Select } from '../../components/ui/Input';
import { countryOptions } from '../data/countries';
import { completeNumber, useBusinessLookup } from '../data/customerQueries';
import { foreignCurrenciesOf, freeTaxNumber, homeCountryOf, useIssuingRules } from '../data/issuingRules';
import { withHomeCountry, type CustomerFormValues } from './customerFormValues';

/**
 * MUT-1582 (server MUT-1621): the one customer form, in the Add customer drawer and the customer page's Details card.
 * Person | Business at the top; the labels follow the kind and switching keeps what was typed. A business adds a contact
 * name. A complete 9-digit number asks the registry (MUT-642) and fills an empty address, and an empty or unchanged name.
 */
export interface CustomerFormProps {
  profileId: string;
  initial: CustomerFormValues;
  /** The form's id (a drawer footer's submit button points at it). */
  formId: string;
  /** The save, with the cleaned values and the registry's name when it differs from the typed one and the person agreed. */
  onSubmit: (values: CustomerFormValues, number: string | null, registeredName: string | null) => void | Promise<void>;
  /** The save's error, for the number and conflict lines. */
  error: unknown;
  pending: boolean;
  /** Inline Save and Cancel (the Details card); a drawer brings its own footer. */
  inlineActions?: { onCancel: () => void };
  /** The existing client's name: a registry name only offers to rename a client that already has a different one. */
  existingName?: string;
  /** MUT-1967 (MUT-1853 rule, `tax_details_required`): a business at home must carry its number; Save says so on the field. */
  requireTaxId?: boolean;
  /** MUT-1967: the field that takes focus when the form opens (the issue flow's fix and Add number open on the number). */
  focusField?: 'taxId';
}

export function CustomerForm({ profileId, initial, formId, onSubmit, error, pending, inlineActions, existingName, requireTaxId = false, focusField }: CustomerFormProps) {
  const { t, language } = useLanguage();
  // MUT-1868 (ADR-544): the country shows where foreign-currency documents are on; a client abroad has a free-text tax number.
  const rules = useIssuingRules(profileId);
  const countryShown = foreignCurrenciesOf(rules.data).length > 0;
  const home = homeCountryOf(rules.data);
  const [values, setValues] = useState(initial);
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  const [useRegisteredName, setUseRegisteredName] = useState(true);
  const [missingName, setMissingName] = useState(false);
  const [missingNumber, setMissingNumber] = useState(false);
  const taxIdRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusField === 'taxId') taxIdRef.current?.focus();
  }, [focusField]);
  const set = <K extends keyof CustomerFormValues>(key: K, value: CustomerFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  // MUT-2743: a business outside Israel keeps every client's number as typed, so no digits are read out of it.
  const freeText = freeTaxNumber(rules.data);
  const number = freeText ? null : completeNumber(values.taxId);
  const abroad = freeText || (countryShown && values.country !== '' && values.country !== home);
  const lookup = useBusinessLookup(profileId, abroad ? null : number);
  const found: BusinessLookup | undefined = lookup.data && lookup.data.taxId === number ? lookup.data : undefined;
  // The registry fills what is empty, once per number; what the person typed stays.
  if (found && filledFrom !== found.taxId) {
    setFilledFrom(found.taxId);
    setValues((v) => ({ ...v, address: v.address.trim() || found.address || '', name: !existingName && !v.name.trim() ? found.name : v.name }));
  }

  const invalid = !abroad && ((lookup.error instanceof ApiError && apiErrorReason(lookup.error) === 'TAX_ID_INVALID') || (error instanceof ApiError && apiErrorReason(error) === 'TAX_ID_INVALID'));
  const notInRegistry = lookup.error instanceof ApiError && apiErrorReason(lookup.error) === 'NOT_IN_REGISTRY';
  const registryDown = lookup.error instanceof ApiError && lookup.error.code === 'REGISTRY_UNAVAILABLE';
  const changedElsewhere = error instanceof ApiError && error.status === 409;
  const rename = existingName !== undefined && found && found.name && found.name !== existingName ? found.name : null;
  const business = values.kind === 'BUSINESS';
  // MUT-1967: the server's 422 TAX_ID_REQUIRED (MUT-1853) reads as the same field line as the form's own check.
  const numberRequired = missingNumber || (error instanceof ApiError && apiErrorReason(error) === 'TAX_ID_REQUIRED');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const needsNumber = requireTaxId && business && !abroad && !values.taxId.trim();
    if (needsNumber) setMissingNumber(true);
    if (!values.name.trim()) setMissingName(true);
    if (needsNumber || !values.name.trim()) {
      if (needsNumber) taxIdRef.current?.focus();
      return;
    }
    void onSubmit(countryShown ? withHomeCountry(values, home) : values, number, rename && useRegisteredName ? rename : null);
  };

  return (
    <form id={formId} className="hp-business-form" onSubmit={submit} noValidate>
      <span id={`${formId}-kind`} className="hp-setup-label">
        {t('hosted.client.business.kind')}
      </span>
      <SegmentedControl
        labelledBy={`${formId}-kind`}
        value={values.kind}
        options={[
          { value: 'PERSON' as const, label: t('hosted.client.business.person') },
          { value: 'BUSINESS' as const, label: t('hosted.client.business.business') },
        ]}
        onChange={(kind) => set('kind', kind)}
      />
      <Input
        label={business ? t('hosted.client.business.businessName') : t('hosted.client.business.name')}
        id={`${formId}-name`}
        value={values.name}
        dir="auto"
        maxLength={200}
        onChange={(e) => {
          set('name', e.target.value);
          setMissingName(false);
        }}
        error={missingName ? t('hosted.client.business.nameRequired') : undefined}
      />
      {business && <Input label={t('hosted.client.business.contactName')} id={`${formId}-contact`} value={values.contactName} dir="auto" maxLength={120} onChange={(e) => set('contactName', e.target.value)} />}
      <Input
        label={abroad ? t('hosted.client.business.taxIdForeign') : business ? t('hosted.client.business.taxId') : t('hosted.client.business.idOrVat')}
        id={`${formId}-tax-id`}
        value={values.taxId}
        dir="ltr"
        inputMode={abroad ? 'text' : 'numeric'}
        autoComplete="off"
        maxLength={abroad ? 32 : 20}
        ref={taxIdRef}
        onChange={(e) => {
          set('taxId', e.target.value);
          setMissingNumber(false);
        }}
        error={invalid ? t('hosted.client.business.invalid') : numberRequired && business && !abroad ? t('hosted.client.business.taxIdRequired') : undefined}
        {...(abroad ? {} : { hint: t('hosted.client.business.taxIdHint') })}
      />
      {lookup.isFetching && <p className="hp-muted" role="status">{t('hosted.client.business.looking')}</p>}
      {found && (
        <p className="hp-business-found" role="status">
          {t(found.kind === 'company' ? 'hosted.client.business.foundCompany' : 'hosted.client.business.foundNonprofit', { name: found.name })}
        </p>
      )}
      {rename && (
        <label className="hp-business-rename">
          <input type="checkbox" checked={useRegisteredName} onChange={(e) => setUseRegisteredName(e.target.checked)} />
          <span>{t('hosted.client.business.useName', { name: rename })}</span>
        </label>
      )}
      {found && !found.active && (
        <p className="hp-business-warning" role="alert">
          {t('hosted.client.business.inactive', { status: found.status })}
        </p>
      )}
      {notInRegistry && <p className="hp-muted" role="status">{t('hosted.client.business.notInRegistry')}</p>}
      {registryDown && <p className="hp-muted" role="status">{t('hosted.client.business.registryDown')}</p>}
      <Input label={t('hosted.client.business.email')} id={`${formId}-email`} type="email" value={values.email} dir="ltr" inputMode="email" autoComplete="off" maxLength={254} onChange={(e) => set('email', e.target.value)} />
      <Input label={t('hosted.client.business.phone')} id={`${formId}-phone`} type="tel" value={values.phone} dir="ltr" inputMode="tel" autoComplete="off" maxLength={40} onChange={(e) => set('phone', e.target.value)} />
      <Input label={t('hosted.client.business.address')} id={`${formId}-address`} value={values.address} dir="auto" maxLength={300} onChange={(e) => set('address', e.target.value)} />
      {countryShown && (
        <Select label={t('hosted.client.business.country')} id={`${formId}-country`} value={values.country} onChange={(e) => set('country', e.target.value)}>
          <option value="">{countryOptions(language).find((o) => o.code === home)?.name ?? home}</option>
          {countryOptions(language)
            .filter((o) => o.code !== home)
            .map((o) => (
              <option key={o.code} value={o.code}>
                {o.name}
              </option>
            ))}
        </Select>
      )}
      {changedElsewhere && <p className="input-error-message" role="alert">{t('hosted.client.business.changedElsewhere')}</p>}
      {Boolean(error) && !invalid && !changedElsewhere && !numberRequired && <p className="input-error-message" role="alert">{t('hosted.client.business.saveFailed')}</p>}
      {inlineActions && (
        <div className="hp-business-actions">
          <Button type="submit" variant="primary" size="sm" disabled={pending || invalid}>
            {pending ? t('common.saving') : t('common.save')}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={inlineActions.onCancel} disabled={pending}>
            {t('common.cancel')}
          </Button>
        </div>
      )}
    </form>
  );
}
