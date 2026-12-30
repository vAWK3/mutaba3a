import type { ChangeEvent } from 'react';
import { Input, Select } from '../../components/ui/Input';
import { useLanguage, useT } from '../../lib/i18n/core';
import type { Me } from '../api/client';
import { BILLING_ADDRESS_MAX, type BillingAddressDraft, type BillingAddressField } from '../data/billingAddressForm';
import { countryName, countryOptions } from '../data/countries';
import { rulesOfCountry } from '../data/jurisdiction';
import './billingAddress.css';

/**
 * MUT-2420 (ADR-785, wireframe 1A): a business's billing address. The country comes first and has no default; what it
 * brings is listed under it before anything is saved. Shared by New profile, signup and the Billing address drawer.
 */
export interface BillingAddressFieldsProps {
  id: string;
  me: Pick<Me, 'user' | 'countryLayers'>;
  draft: BillingAddressDraft;
  onChange: (patch: Partial<BillingAddressDraft>) => void;
  /** The fields to mark as missing. */
  missing: ReadonlySet<BillingAddressField>;
  disabled?: boolean;
  /** Set once the first document is issued. */
  countryLocked?: boolean;
  countryInvalid?: boolean;
}

/** `code`: digits and codes, left to right in every language; the rest follows what is typed. */
const TEXT_FIELDS: ReadonlyArray<{ field: Exclude<BillingAddressField, 'country'>; autoComplete: string; code?: true; required: boolean }> = [
  { field: 'legalName', autoComplete: 'organization', required: true },
  { field: 'line1', autoComplete: 'address-line1', required: true },
  { field: 'city', autoComplete: 'address-level2', required: true },
  { field: 'postalCode', autoComplete: 'postal-code', code: true, required: false },
  { field: 'taxNumber', autoComplete: 'off', code: true, required: false },
];

export function BillingAddressFields({ id, me, draft, onChange, missing, disabled = false, countryLocked = false, countryInvalid = false }: BillingAddressFieldsProps) {
  const t = useT();
  const { language } = useLanguage();
  const rules = rulesOfCountry(me, draft.country);
  const countryError = countryInvalid || missing.has('country') ? t('hosted.billingAddress.errors.country') : undefined;
  return (
    <>
      <div className="form-group">
        <Select
          id={`${id}-country`}
          label={t('hosted.billingAddress.country')}
          name="country"
          autoComplete="country"
          value={draft.country}
          disabled={disabled || countryLocked}
          error={countryError}
          hint={countryLocked ? t('hosted.billingAddress.locked') : undefined}
          onChange={(event) => onChange({ country: event.target.value })}
        >
          <option value="" disabled>
            {t('hosted.billingAddress.choose')}
          </option>
          {countryOptions(language).map((option) => (
            <option key={option.code} value={option.code}>
              {option.name}
            </option>
          ))}
        </Select>
      </div>
      {rules && (
        <section className="hp-country-brings" aria-label={countryName(draft.country, language)} aria-live="polite" data-testid="country-brings">
          <ul>
            {rules.offers('STATUTORY_VAT') ? (
              <>
                <li>{t('hosted.billingAddress.brings.taxInvoices')}</li>
                <li>{t('hosted.billingAddress.brings.vatReports')}</li>
              </>
            ) : (
              <>
                <li>{t('hosted.billingAddress.brings.documents')}</li>
                <li>{t('hosted.billingAddress.brings.ownRate')}</li>
              </>
            )}
          </ul>
          {!countryLocked && <p>{t('hosted.billingAddress.fixedLater')}</p>}
        </section>
      )}
      {TEXT_FIELDS.map(({ field, autoComplete, code, required }) => {
        const input = {
          id: `${id}-${field}`,
          label: t(`hosted.billingAddress.${field}`),
          name: `billing-${field}`,
          autoComplete,
          value: draft[field],
          disabled,
          required,
          maxLength: BILLING_ADDRESS_MAX[field],
          error: missing.has(field) ? t(`hosted.billingAddress.errors.${field}`) : undefined,
          onChange: (event: ChangeEvent<HTMLInputElement>) => onChange({ [field]: event.target.value }),
        };
        return (
          <div className="form-group" key={field}>
            {code ? <Input {...input} dir="ltr" /> : <Input {...input} dir="auto" />}
          </div>
        );
      })}
    </>
  );
}

/** Who pays: the signed-in person's own account. */
export function BillingAccountRow({ me }: { me: Pick<Me, 'user'> }) {
  const t = useT();
  return (
    <dl className="hp-billing-account">
      <dt>{t('hosted.billingAddress.account')}</dt>
      <dd dir="auto">{me.user.displayName || me.user.email}</dd>
    </dl>
  );
}
