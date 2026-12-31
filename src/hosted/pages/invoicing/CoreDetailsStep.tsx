import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Input } from '../../../components/ui/Input';
import { useT } from '../../../lib/i18n/core';
import type { BillingDetails, IssuerDetails, IssuingSetup } from '../../api/client';
import { OwnTaxFields } from '../../components/OwnTaxFields';
import { QueryView } from '../../components/QueryView';
import { useBillingDetails } from '../../data/billingDetailsQueries';
import { BILLING_ADDRESS_MAX } from '../../data/billingAddressForm';
import { useSaveIssuer } from '../../data/issuingQueries';
import { ownTaxDraftOf, ownTaxOf, ownTaxProblems, type OwnTaxDraft, type OwnTaxField } from '../../data/ownTax';
import { EMAIL_SHAPE, SaveError, StepActions, type StepProps } from './stepParts';
import type { PaperModel } from './setupSteps';
import { emptyOnly, useHeldContacts } from './useHeldContacts';

/**
 * MUT-2420 (ADR-785, wireframe 2): step 1 for a business whose country has no rules of its own: what its documents print,
 * started from the confirmed billing address, and its tax. No country (the billing address says it), no business type, no
 * registry and no check on the number.
 */
type Props = StepProps & { issuer: IssuerDetails | null; setup: Partial<Pick<IssuingSetup, 'fields'>> };

export function CoreDetailsStep(props: Props) {
  // Read once, before the first save: after it the saved details are the documents' own.
  const billing = useBillingDetails(props.profileId, props.issuer === null);
  if (props.issuer) return <Form {...props} billing={null} />;
  return (
    <QueryView queries={[billing]} data={billing.data}>
      {(data) => <Form {...props} billing={data} />}
    </QueryView>
  );
}

function Form({ profileId, issuer, setup, billing, onPreview, onDone }: Props & { billing: BillingDetails | null }) {
  const t = useT();
  const save = useSaveIssuer(profileId);
  const [form, setForm] = useState({
    legalName: issuer?.legalName ?? billing?.legalName ?? '',
    vatId: issuer?.vatId ?? billing?.taxNumber ?? '',
    address: issuer?.address ?? billing?.line1 ?? '',
    city: issuer?.city ?? billing?.city ?? '',
    phone: issuer?.phone ?? '',
    email: issuer?.email ?? '',
    website: issuer?.website ?? '',
  });
  const [tax, setTax] = useState<OwnTaxDraft>(() => ownTaxDraftOf(issuer));
  const [included, setIncluded] = useState(issuer?.pricesIncludeVat ?? false);
  const [tried, setTried] = useState(issuer !== null && (setup.fields?.length ?? 0) > 0);
  useHeldContacts(profileId, issuer, onPreview, (held) => setForm((typed) => ({ ...typed, ...emptyOnly(typed, held) })));

  const set = (key: keyof typeof form) => (event: ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target;
    setForm({ ...form, [key]: value });
    if (key !== 'website') onPreview({ [key]: value } as Partial<PaperModel>);
  };
  const lacks = (key: keyof typeof form) => !form[key].trim();
  const noContact = lacks('phone') && lacks('email');
  const badEmail = !lacks('email') && !EMAIL_SHAPE.test(form.email.trim());
  const taxProblems = ownTaxProblems(tax);
  const required = (key: 'address' | 'city') => (tried && lacks(key) ? t(`hosted.billingAddress.errors.${key === 'address' ? 'line1' : 'city'}`) : undefined);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (lacks('legalName') || lacks('address') || lacks('city') || noContact || badEmail || taxProblems.length > 0 || save.isPending) return;
    const body = {
      legalName: form.legalName.trim(),
      vatId: form.vatId.trim(),
      address: form.address.trim(),
      city: form.city.trim(),
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      website: form.website.trim() || null,
      tax: ownTaxOf(tax),
      pricesIncludeVat: tax.charges === true && included,
    };
    save.mutate({ version: issuer?.version ?? null, body }, { onSuccess: onDone });
  };

  return (
    <form className="hp-setup-form" onSubmit={submit} noValidate>
      <Input id="issuer-legal-name" label={t('hosted.billingAddress.legalName')} value={form.legalName} dir="auto" maxLength={BILLING_ADDRESS_MAX.legalName} required onChange={set('legalName')} error={tried && lacks('legalName') ? t('hosted.billingAddress.errors.legalName') : undefined} />
      <Input id="issuer-address" label={t('hosted.billingAddress.line1')} value={form.address} dir="auto" maxLength={300} required onChange={set('address')} error={required('address')} />
      <Input id="issuer-city" label={t('hosted.billingAddress.city')} value={form.city} dir="auto" maxLength={BILLING_ADDRESS_MAX.city} required onChange={set('city')} error={required('city')} />
      <Input id="issuer-vat-id" label={t('hosted.billingAddress.taxNumber')} value={form.vatId} dir="ltr" autoComplete="off" maxLength={BILLING_ADDRESS_MAX.taxNumber} onChange={set('vatId')} />
      <p className={tried && noContact ? 'input-error-message' : 'hp-muted'} role={tried && noContact ? 'alert' : undefined} data-testid="details-contact-required">
        {t('hosted.invoicing.details.phoneOrEmail')} · {t('hosted.invoicing.details.required')}
      </p>
      <div className="hp-setup-pair">
        <Input id="issuer-phone" label={t('hosted.invoicing.details.phone')} value={form.phone} dir="ltr" type="tel" maxLength={40} onChange={set('phone')} />
        <Input id="issuer-email" label={t('hosted.invoicing.details.email')} value={form.email} dir="ltr" type="email" maxLength={200} onChange={set('email')} error={tried && badEmail ? t('hosted.invoicing.details.emailInvalid') : undefined} />
      </div>
      <Input id="issuer-website" label={t('hosted.invoicing.details.website')} value={form.website} dir="ltr" type="url" maxLength={200} onChange={set('website')} />
      <OwnTaxFields id="issuer" draft={tax} onChange={(patch) => setTax((current) => ({ ...current, ...patch }))} pricesIncludeTax={included} onPricesIncludeTax={setIncluded} problems={new Set<OwnTaxField>(tried ? taxProblems : [])} />
      <SaveError error={save.error} />
      <StepActions pending={save.isPending} />
    </form>
  );
}
