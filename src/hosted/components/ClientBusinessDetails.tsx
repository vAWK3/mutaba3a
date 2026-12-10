import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useLanguage } from '../../lib/i18n/core';
import { ApiError, apiErrorReason, type BusinessLookup, type Customer } from '../api/client';
import { completeNumber, useBusinessLookup, useUpdateCustomer } from '../data/customerQueries';
import { useIsLocalMode } from '../session/mode';
import { useInvoicingWorthAsking, useIssuer } from '../data/issuingQueries';
import { useOptionalProfile } from '../session/me';
import { DocumentsPreferenceField } from './DocumentsPreferenceField';

/**
 * MUT-642: a client's VAT or company number and address, the two lines a tax
 * invoice prints under the client's name. Typing a complete 9-digit number
 * asks the registry (hosted only): a company or nonprofit fills an empty
 * address and shows its registered name; a dissolved one shows a warning; a
 * sole dealer is in no registry, so the person types the details.
 */

export function ClientBusinessDetails({ profileId, client, writable }: { profileId: string; client: Customer; writable: boolean }) {
  const { t } = useLanguage();
  const [editing, setEditing] = useState(false);
  const issuer = useIssuer(profileId, useInvoicingWorthAsking(useOptionalProfile()));

  return (
    <section className="hp-card hp-business" aria-label={t('hosted.client.business.title')}>
      <div className="hp-business-head">
        <h2 className="hp-business-title">{t('hosted.client.business.title')}</h2>
        {writable && !editing && (
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
            {client.taxId || client.address || client.email || client.phone ? t('hosted.client.business.edit') : t('hosted.client.business.add')}
          </Button>
        )}
      </div>
      {editing ? (
        <BusinessForm profileId={profileId} client={client} onDone={() => setEditing(false)} />
      ) : (
        <dl className="hp-business-list">
          <dt>{t('hosted.client.business.taxId')}</dt>
          <dd dir="ltr">{client.taxId ?? '—'}</dd>
          <dt>{t('hosted.client.business.email')}</dt>
          <dd dir="ltr" data-testid="client-email">{client.email ?? t('hosted.client.business.noEmail')}</dd>
          <dt>{t('hosted.client.business.phone')}</dt>
          <dd dir="ltr">{client.phone ?? '—'}</dd>
          <dt>{t('hosted.client.business.address')}</dt>
          <dd dir="auto">{client.address ?? '—'}</dd>
        </dl>
      )}
      {/* MUT-660: invoicing profiles only. */}
      <DocumentsPreferenceField profileId={profileId} client={client} writable={writable} profileDefault={issuer.data?.defaultDocumentsPreference ?? 'ON_PAYMENT'} />
    </section>
  );
}

function BusinessForm({ profileId, client, onDone }: { profileId: string; client: Customer; onDone: () => void }) {
  const { t } = useLanguage();
  const local = useIsLocalMode();
  const [taxId, setTaxId] = useState(client.taxId ?? '');
  const [address, setAddress] = useState(client.address ?? '');
  const [name, setName] = useState(client.name);
  const [email, setEmail] = useState(client.email ?? '');
  const [phone, setPhone] = useState(client.phone ?? '');
  const number = completeNumber(taxId);
  const lookup = useBusinessLookup(profileId, local ? null : number);
  const update = useUpdateCustomer(profileId, client.id);
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  const [useRegisteredName, setUseRegisteredName] = useState(true);

  const found: BusinessLookup | undefined = lookup.data && lookup.data.taxId === number ? lookup.data : undefined;
  // The registry's address fills an empty field once per number (adjusted while rendering); what the person typed stays.
  if (found && filledFrom !== found.taxId) {
    setFilledFrom(found.taxId);
    if (found.address && !address.trim()) setAddress(found.address);
  }

  const invalid = (lookup.error instanceof ApiError && apiErrorReason(lookup.error) === 'TAX_ID_INVALID') || (update.error instanceof ApiError && apiErrorReason(update.error) === 'TAX_ID_INVALID');
  const notInRegistry = lookup.error instanceof ApiError && apiErrorReason(lookup.error) === 'NOT_IN_REGISTRY';
  const registryDown = lookup.error instanceof ApiError && lookup.error.code === 'REGISTRY_UNAVAILABLE';
  // Changed in another tab: the client refetches (a fresh version), so Save works again.
  const changedElsewhere = update.error instanceof ApiError && update.error.status === 409;
  const rename = found && found.name && found.name !== client.name ? found.name : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await update.mutateAsync({ version: client.version, body: { taxId: number ?? (taxId.trim() || null), address: address.trim() || null, email: email.trim() || null, phone: phone.trim() || null, ...(rename && useRegisteredName ? { name: rename } : name.trim() && name.trim() !== client.name ? { name: name.trim() } : {}) } }).then(onDone, () => undefined);
  };

  return (
    <form className="hp-business-form" onSubmit={submit} noValidate>
      <Input label={t('hosted.client.business.name')} id="client-name" value={name} dir="auto" maxLength={200} onChange={(e) => setName(e.target.value)} />
      <Input
        label={t('hosted.client.business.taxId')}
        id="client-tax-id"
        value={taxId}
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        maxLength={20}
        onChange={(e) => setTaxId(e.target.value)}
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
      <Input label={t('hosted.client.business.email')} id="client-email" type="email" value={email} dir="ltr" inputMode="email" autoComplete="off" maxLength={254} onChange={(e) => setEmail(e.target.value)} />
      <Input label={t('hosted.client.business.phone')} id="client-phone" type="tel" value={phone} dir="ltr" inputMode="tel" autoComplete="off" maxLength={40} onChange={(e) => setPhone(e.target.value)} />
      <Input
        label={t('hosted.client.business.address')}
        id="client-address"
        value={address}
        dir="auto"
        maxLength={300}
        onChange={(e) => setAddress(e.target.value)}
      />
      {changedElsewhere && <p className="input-error-message" role="alert">{t('hosted.client.business.changedElsewhere')}</p>}
      {update.isError && !invalid && !changedElsewhere && <p className="input-error-message" role="alert">{t('hosted.client.business.saveFailed')}</p>}
      <div className="hp-business-actions">
        <Button type="submit" variant="primary" size="sm" disabled={update.isPending}>
          {update.isPending ? t('common.saving') : t('common.save')}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={onDone} disabled={update.isPending}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
