import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import type { Customer } from '../api/client';
import { trackCustomerSaved } from '../analytics/customerSaved';
import { useUpdateCustomer } from '../data/customerQueries';
import { useInvoicingWorthAsking, useIssuer } from '../data/issuingQueries';
import { useOptionalProfile } from '../session/me';
import { CustomerForm } from './CustomerForm';
import { customerBodyOf, customerFormOf, type CustomerFormValues } from './customerFormValues';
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
          {client.kind === 'BUSINESS' && (
            <>
              <dt>{t('hosted.client.business.businessName')}</dt>
              <dd dir="auto" data-testid="client-business-name">{client.name}</dd>
              {client.contactName && (
                <>
                  <dt>{t('hosted.client.business.contactName')}</dt>
                  <dd dir="auto" data-testid="client-contact">{client.contactName}</dd>
                </>
              )}
            </>
          )}
          <dt>{t('hosted.client.business.taxId')}</dt>
          <dd dir="ltr" data-testid="client-tax-id">
            {client.noTaxId ? (
              // MUT-1899: an optional gap is flagged here, in the client's own details, never in the middle of a flow.
              <span className="hp-business-gap" data-testid="client-no-tax-id">
                {t('hosted.client.business.noTaxId')}
                {writable && (
                  <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                    {t('hosted.client.business.addTaxId')}
                  </Button>
                )}
              </span>
            ) : (
              client.taxId
            )}
          </dd>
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
  const update = useUpdateCustomer(profileId, client.id);
  const submit = async (values: CustomerFormValues, number: string | null, registeredName: string | null) => {
    const { name: typed, ...rest } = customerBodyOf(values, number);
    // The registry's name replaces the name only when the person agreed; a name that did not change is not sent.
    const name = registeredName ?? typed;
    await update.mutateAsync({ version: client.version, body: { ...rest, ...(name && name !== client.name ? { name } : {}) } }).then(() => {
      trackCustomerSaved({ kind: rest.kind, created: false, hasContact: rest.contactName !== null, hasEmail: rest.email !== null });
      onDone();
    }, () => undefined);
  };
  return <CustomerForm profileId={profileId} formId="client-details-form" initial={customerFormOf(client)} existingName={client.name} onSubmit={submit} error={update.error} pending={update.isPending} inlineActions={{ onCancel: onDone }} />;
}
