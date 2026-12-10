import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import { ApiError, apiErrorReason, type BusinessLookup, type Customer } from '../api/client';
import { completeNumber, useBusinessLookup } from '../data/customerQueries';
import { useIsLocalMode } from '../session/mode';

/**
 * MUT-1582 (server MUT-1621): the one customer form, in the Add customer drawer and the customer page's Details card.
 * Person | Business at the top; the labels follow the kind and switching keeps what was typed. A business adds a contact
 * name. A complete 9-digit number asks the registry (MUT-642) and fills an empty address, and an empty or unchanged name.
 */
export type CustomerKind = Customer['kind'];

export interface CustomerFormValues {
  kind: CustomerKind;
  name: string;
  contactName: string;
  taxId: string;
  email: string;
  phone: string;
  address: string;
}

export const emptyCustomerForm = (): CustomerFormValues => ({ kind: 'PERSON', name: '', contactName: '', taxId: '', email: '', phone: '', address: '' });

export const customerFormOf = (c: Customer): CustomerFormValues => ({
  kind: c.kind ?? 'PERSON',
  name: c.name,
  contactName: c.contactName ?? '',
  taxId: c.taxId ?? '',
  email: c.email ?? '',
  phone: c.phone ?? '',
  address: c.address ?? '',
});

/** What the form saves: kind, the cleaned fields (empty = cleared), and the contact only on a business. */
export function customerBodyOf(values: CustomerFormValues, number: string | null) {
  return {
    kind: values.kind,
    name: values.name.trim(),
    taxId: number ?? (values.taxId.trim() || null),
    address: values.address.trim() || null,
    email: values.email.trim() || null,
    phone: values.phone.trim() || null,
    contactName: values.kind === 'BUSINESS' ? values.contactName.trim() || null : null,
  };
}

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
}

export function CustomerForm({ profileId, initial, formId, onSubmit, error, pending, inlineActions, existingName }: CustomerFormProps) {
  const { t } = useLanguage();
  const local = useIsLocalMode();
  const [values, setValues] = useState(initial);
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  const [useRegisteredName, setUseRegisteredName] = useState(true);
  const [missingName, setMissingName] = useState(false);
  const set = <K extends keyof CustomerFormValues>(key: K, value: CustomerFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const number = completeNumber(values.taxId);
  const lookup = useBusinessLookup(profileId, local ? null : number);
  const found: BusinessLookup | undefined = lookup.data && lookup.data.taxId === number ? lookup.data : undefined;
  // The registry fills what is empty, once per number; what the person typed stays.
  if (found && filledFrom !== found.taxId) {
    setFilledFrom(found.taxId);
    setValues((v) => ({ ...v, address: v.address.trim() || found.address || '', name: !existingName && !v.name.trim() ? found.name : v.name }));
  }

  const invalid = (lookup.error instanceof ApiError && apiErrorReason(lookup.error) === 'TAX_ID_INVALID') || (error instanceof ApiError && apiErrorReason(error) === 'TAX_ID_INVALID');
  const notInRegistry = lookup.error instanceof ApiError && apiErrorReason(lookup.error) === 'NOT_IN_REGISTRY';
  const registryDown = lookup.error instanceof ApiError && lookup.error.code === 'REGISTRY_UNAVAILABLE';
  const changedElsewhere = error instanceof ApiError && error.status === 409;
  const rename = existingName !== undefined && found && found.name && found.name !== existingName ? found.name : null;
  const business = values.kind === 'BUSINESS';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!values.name.trim()) {
      setMissingName(true);
      return;
    }
    void onSubmit(values, number, rename && useRegisteredName ? rename : null);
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
        label={business ? t('hosted.client.business.taxId') : t('hosted.client.business.idOrVat')}
        id={`${formId}-tax-id`}
        value={values.taxId}
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        maxLength={20}
        onChange={(e) => set('taxId', e.target.value)}
        error={invalid ? t('hosted.client.business.invalid') : undefined}
        hint={t('hosted.client.business.taxIdHint')}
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
      {changedElsewhere && <p className="input-error-message" role="alert">{t('hosted.client.business.changedElsewhere')}</p>}
      {Boolean(error) && !invalid && !changedElsewhere && <p className="input-error-message" role="alert">{t('hosted.client.business.saveFailed')}</p>}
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
