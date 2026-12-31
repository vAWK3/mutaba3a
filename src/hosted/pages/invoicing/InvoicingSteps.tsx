import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { DocumentsPreference } from '../../api/client';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { Input, Select, Textarea } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { formatInstant } from '../../format/dates';
import { ApiError, api, apiErrorReason, type IssuerDetails, type IssuingSettings, type IssuingSetup } from '../../api/client';
import { countryName, countryOptions } from '../../data/countries';
import { ErrorIcon } from '../../../components/icons/generated';
import { profileKey, useMeOrNull } from '../../session/me';
import { clientIdentityOn, dealerTypeOf, maskedId, oneBusinessIdentityOn } from '../../data/taxIdentityRules';
import { gapsOf } from '../../data/identityGroups';
import { trackPortal } from '../../analytics/portalAnalytics';
import { trackTaxConnectStarted, trackTaxDisconnected, useTaxConnectFinished } from '../../analytics/taxAuthorityAnalytics';
import { BusinessDetailsDrawer } from '../../components/BusinessDetailsDrawer';
import { IdentityFacts } from '../../components/IdentityFacts';
import type { FactRow } from '../../data/identityFactRows';
import { setupKey, issuerKey } from '../../data/issuingQueries';
import { useQueryClient } from '@tanstack/react-query';
import { businessDetailsOn } from '../../data/transferRules';
import { usePaymentsClosed } from '../../data/usePaymentsClosed';
import { useTaxIdentity } from '../../data/taxIdentityQueries';
import { completeNumber, useBusinessLookup } from '../../data/customerQueries';
import { useIssuingStyles } from '../../data/issuedQueries';
import { useAnswerNumbering, useSaveIssuer, useSaveIssuerDefaults, useSaveIssuerLogo } from '../../data/issuingQueries';
import { DEFAULT_INK, INKS, endsSoon, wholeNumber, type PaperModel } from './setupSteps';
import { TwoFactorIssuingPrompt } from '../../twoFactor/TwoFactorIssuingPrompt';
import { isTwoFactorRefusal } from '../../twoFactor/twoFactor';
import { useAccountDrawers } from '../../shell/AccountDrawers';
import { GuideButton } from '../../components/GuideButton';
import { Scene, type SceneName } from '../../components/Scene';
import { LetterheadDesign } from './LetterheadDesign';
import { documentLookOn, isAccentKey, type AccentKey } from './letterheadAccents';
import { CoreDetailsStep } from './CoreDetailsStep';
import { EMAIL_SHAPE, SaveError, StepActions, type StepProps } from './stepParts';
import { offers, type Jurisdiction } from '../../data/jurisdiction';
import { emptyOnly, useHeldContacts } from './useHeldContacts';

/** MUT-660: the documents preference choices, in the order the client page offers them. */
const DOCUMENTS_PREFERENCES: readonly DocumentsPreference[] = ['TAX_INVOICE_FIRST', 'PAYMENT_REQUEST_FIRST', 'ON_PAYMENT', 'NO_DOCUMENT'];

/**
 * MUT-646: the five steps' forms. Each saves on its own (AC2) and moves on; each reports what it holds while typed
 * (`onPreview`), so the letterhead follows the form before anything is saved (AC3).
 */
const DEALER_TYPES = ['LICENSED', 'EXEMPT', 'COMPANY', 'NONPROFIT'] as const;
/** MUT-570 (Basel): the styles come from the server, so a new one appears without a portal release; until it answers, these. */
const KNOWN_STYLES = ['PROFESSIONAL', 'MODERN', 'MINIMAL'];
const LANGUAGES = ['he', 'ar', 'en'] as const;
// MUT-662: a payment request has its own series, so it is asked like the others.
const DOC_TYPES = ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'PAYMENT_REQUEST'] as const;
/** MUT-2420: what a business without a country's rules issues, quotes aside. */
const CORE_DOC_TYPES = ['TAX_INVOICE', 'RECEIPT', 'CREDIT_NOTE'] as const;
export const LOGO_MAX_BYTES = 256 * 1024;

type DetailsSetup = Pick<IssuingSetup, 'liveJurisdictions' | 'countryLocked'> & Partial<Pick<IssuingSetup, 'fields' | 'identity'>>;
type DetailsProps = StepProps & { issuer: IssuerDetails | null; setup: DetailsSetup; /** MUT-2420: whose rules the business follows; its country is the billing address's once confirmed. */ jurisdiction?: Jurisdiction };

/**
 * Step 1. Where Business details own the identity (ONE_BUSINESS_IDENTITY: the setup carries `identity`, MUT-1964) it is
 * the contacts, with the identity as done rows; otherwise, and signed out, the details every document prints, as before.
 */
export function DetailsStep(props: DetailsProps) {
  const me = useMeOrNull();
  const identity = props.setup.identity;
  if (!offers(props, 'REGISTRATION_NUMBERS')) return <CoreDetailsStep profileId={props.profileId} issuer={props.issuer} setup={props.setup} onPreview={props.onPreview} onDone={props.onDone} />;
  if (me !== null && oneBusinessIdentityOn(me) && identity) return <ContactsStep {...props} identity={identity} />;
  return <LegacyDetailsStep {...props} />;
}

/** MUT-2420: the confirmed billing address's country; null while the person still picks one here. */
const billingCountryOf = (jurisdiction: Jurisdiction | undefined): string | null => (jurisdiction?.confirmed ? jurisdiction.country : null);

/** Step 1 (before one business identity): the details every document prints. A company or nonprofit number fills the name and address from the registry. */
function LegacyDetailsStep({ profileId, issuer, setup, jurisdiction, onPreview, onDone }: DetailsProps) {
  const t = useT();
  const { language } = useLanguage();
  const save = useSaveIssuer(profileId);
  // MUT-1409 (ADR-474 d2): where the business type is answered, the dealer type is that answer: not asked a second time.
  const me = useMeOrNull();
  const identity = useTaxIdentity(profileId, me !== null && clientIdentityOn(me));
  const answeredType = identity.data?.businessType ?? null;
  // MUT-740 (ADR-287): the country picks the rules; no default (billing's DR11), only a live one saves, and the first document locks it.
  const fromBilling = billingCountryOf(jurisdiction);
  const [picked, setCountry] = useState(issuer?.country ?? '');
  const country = fromBilling ?? picked;
  const countryLive = country !== '' && setup.liveJurisdictions.includes(country);
  const [form, setForm] = useState({
    vatId: issuer?.vatId ?? '',
    legalName: issuer?.legalName ?? '',
    dealerType: issuer?.dealerType ?? ('LICENSED' as PaperModel['dealerType']),
    address: issuer?.address ?? '',
    city: issuer?.city ?? '',
    phone: issuer?.phone ?? '',
    email: issuer?.email ?? '',
    website: issuer?.website ?? '',
  });
  // MUT-1617: a saved row that the server still holds back for its address, city or contact opens with those flagged.
  const [tried, setTried] = useState(issuer !== null && (setup.fields?.length ?? 0) > 0);
  const number = completeNumber(form.vatId);
  const lookup = useBusinessLookup(profileId, number);
  const found = number && lookup.data ? lookup.data : null;
  // The registry fills what is still empty, once per number (adjusted while rendering, not in an effect).
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  const [filledPatch, setFilledPatch] = useState<Partial<PaperModel> | null>(null);
  if (found && number !== filledFrom) {
    setFilledFrom(number);
    const patch = {
      ...(!form.legalName.trim() && found.name ? { legalName: found.name } : {}),
      ...(!form.address.trim() && found.address ? { address: found.address } : {}),
      dealerType: found.kind === 'nonprofit' ? ('NONPROFIT' as const) : ('COMPANY' as const),
    };
    setForm({ ...form, ...patch });
    setFilledPatch(patch);
  }
  useHeldContacts(profileId, issuer, onPreview, (held) => setForm((typed) => ({ ...typed, ...emptyOnly(typed, held) })));
  // The letterhead is the page's state: told after this render, never during it (review fix).
  // Once per fill, whatever the caller passes as onPreview (a new function each render must not re-fire it).
  const previewRef = useRef(onPreview);
  useEffect(() => {
    previewRef.current = onPreview;
  });
  useEffect(() => {
    if (filledPatch) previewRef.current(filledPatch);
  }, [filledPatch]);

  const set = (key: keyof typeof form) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = event.target.value;
    setForm({ ...form, [key]: value });
    if (key !== 'website') onPreview({ [key]: value } as Partial<PaperModel>);
  };
  // MUT-1617: the server's gate, mirrored: address, city, and a phone or an email.
  const noAddress = !form.address.trim();
  const noCity = !form.city.trim();
  const noContact = !form.phone.trim() && !form.email.trim();
  const incomplete = noAddress || noCity || noContact;
  const requiredText = t('hosted.invoicing.details.required');
  const addressError = tried && noAddress ? requiredText : undefined;
  const cityError = tried && noCity ? requiredText : undefined;
  const invalid = lookup.error instanceof ApiError && apiErrorReason(lookup.error) === 'TAX_ID_INVALID';
  const numberError = (tried && !number) || invalid ? t('hosted.invoicing.details.invalid') : undefined;
  const countryError = tried && !country ? t('hosted.invoicing.details.countryRequired') : undefined;
  const nameError = tried && !form.legalName.trim() ? t('hosted.invoicing.details.legalNameRequired') : undefined;
  const emailError = tried && form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) ? t('hosted.invoicing.details.emailInvalid') : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (incomplete || !countryLive || !number || invalid || !form.legalName.trim() || emailError || (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))) return;
    const body = {
      country,
      vatId: number,
      legalName: form.legalName.trim(),
      dealerType: answeredType ? dealerTypeOf(answeredType) : form.dealerType,
      address: form.address.trim() || null,
      city: form.city.trim() || null,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      website: form.website.trim() || null,
    };
    save.mutate({ version: issuer?.version ?? null, body }, { onSuccess: onDone });
  };

  return (
    <form className="hp-setup-form" onSubmit={submit} noValidate>
      {!fromBilling && (
        <Select
        id="issuer-country"
        label={t('hosted.invoicing.details.country')}
        value={country}
        disabled={setup.countryLocked}
        error={countryError}
        hint={setup.countryLocked ? t('hosted.invoicing.details.countryLocked') : undefined}
        onChange={(event) => setCountry(event.target.value)}
      >
        <option value="">{t('hosted.invoicing.details.countryPlaceholder')}</option>
        {countryOptions(language).map((o) => (
          <option key={o.code} value={o.code}>
            {o.name}
          </option>
        ))}
        </Select>
      )}
      {country !== '' && !countryLive && (
        <div className="hp-banner hp-banner-warning" role="status" data-testid="country-not-live">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.invoicing.details.countryNotLive', { country: countryName(country, language) })}</span>
        </div>
      )}
      <Input
        id="issuer-vat-id"
        label={t('hosted.invoicing.details.vatId')}
        value={form.vatId}
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        maxLength={20}
        onChange={set('vatId')}
        hint={t('hosted.invoicing.details.vatIdHint')}
        error={numberError}
      />
      {found && (
        <p className="hp-business-found" role="status">
          {t('hosted.invoicing.details.found', { name: found.name })}
        </p>
      )}
      <Input id="issuer-legal-name" label={t('hosted.invoicing.details.legalName')} value={form.legalName} dir="auto" maxLength={200} onChange={set('legalName')} error={nameError} />
      {!answeredType && (
        <Select id="issuer-dealer-type" label={t('hosted.invoicing.details.dealerType')} value={form.dealerType} onChange={set('dealerType')}>
          {DEALER_TYPES.map((type) => (
            <option key={type} value={type}>
              {t(`hosted.invoicing.details.dealer.${type}`)}
            </option>
          ))}
        </Select>
      )}
      <Input id="issuer-address" label={t('hosted.invoicing.details.address')} value={form.address} dir="auto" maxLength={300} onChange={set('address')} error={addressError} hint={requiredText} required />
      <Input id="issuer-city" label={t('hosted.invoicing.details.city')} value={form.city} dir="auto" maxLength={100} onChange={set('city')} error={cityError} hint={requiredText} required />
      <p className={tried && noContact ? 'input-error-message' : 'hp-muted'} role={tried && noContact ? 'alert' : undefined} data-testid="details-contact-required">
        {t('hosted.invoicing.details.phoneOrEmail')} · {requiredText}
      </p>
      <div className="hp-setup-pair">
        <Input id="issuer-phone" label={t('hosted.invoicing.details.phone')} value={form.phone} dir="ltr" type="tel" maxLength={40} onChange={set('phone')} />
        <Input id="issuer-email" label={t('hosted.invoicing.details.email')} value={form.email} dir="ltr" type="email" maxLength={200} onChange={set('email')} error={emailError} />
      </div>
      <Input id="issuer-website" label={t('hosted.invoicing.details.website')} value={form.website} dir="ltr" type="url" maxLength={200} onChange={set('website')} />
      <SaveError error={save.error} />
      <StepActions pending={save.isPending} blocked={(country !== '' && !countryLive) || incomplete} />
    </form>
  );
}

/**
 * MUT-1964 (ONE_BUSINESS_IDENTITY): Invoicing step 1 asks only what is the letterhead's own (country, phone or email,
 * website). The business's name, type, number and address are Business details' (`setup.identity`): done rows with
 * Change, or one line with Complete, both opening Business details over this page. Saving them there turns the rows
 * done here without leaving. A dealer's ID shows masked; the letterhead keeps the number as it prints.
 */
function ContactsStep({ profileId, issuer, setup, identity, jurisdiction, onPreview, onDone }: DetailsProps & { identity: NonNullable<IssuingSetup['identity']> }) {
  const t = useT();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const save = useSaveIssuer(profileId);
  const [details, setDetails] = useState(false);
  const fromBilling = billingCountryOf(jurisdiction);
  const [picked, setCountry] = useState(issuer?.country ?? '');
  const country = fromBilling ?? picked;
  const countryLive = country !== '' && setup.liveJurisdictions.includes(country);
  const [form, setForm] = useState({ phone: issuer?.phone ?? '', email: issuer?.email ?? '', website: issuer?.website ?? '' });
  const [tried, setTried] = useState(false);
  useHeldContacts(profileId, issuer, onPreview, (held) => setForm((typed) => ({ ...typed, ...emptyOnly(typed, held) })));

  // Counted once per opening of the step, with what it showed first.
  const told = useRef(false);
  useEffect(() => {
    if (told.current) return;
    told.current = true;
    void trackPortal('invoicing_identity_shown', { state: identity.complete ? 'complete' : 'missing' });
  }, [identity.complete]);

  // The letterhead follows Business details (a saved change arrives with the setup); the full number comes from the saved row.
  const previewRef = useRef(onPreview);
  useEffect(() => {
    previewRef.current = onPreview;
  });
  const { legalName, address } = identity;
  const numberValue = identity.number?.value ?? null;
  useEffect(() => {
    previewRef.current({ ...(legalName ? { legalName } : {}), ...(address ? { address: address.line1, city: address.city } : {}), ...(numberValue ? { vatId: numberValue } : {}) });
  }, [legalName, address, numberValue]);

  const noContact = !form.phone.trim() && !form.email.trim();
  const emailError = tried && form.email.trim() && !EMAIL_SHAPE.test(form.email.trim()) ? t('hosted.invoicing.details.emailInvalid') : undefined;
  const countryError = tried && !country ? t('hosted.invoicing.details.countryRequired') : undefined;
  const blocked = !identity.complete || noContact || (country !== '' && !countryLive);

  const set = (key: keyof typeof form) => (event: ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [key]: event.target.value });
    if (key !== 'website') onPreview({ [key]: event.target.value } as Partial<PaperModel>);
  };
  const openDetails = () => {
    void trackPortal('invoicing_identity_change_opened', { from: identity.complete ? 'change' : 'complete' });
    setDetails(true);
  };
  const closeDetails = () => {
    setDetails(false);
    void queryClient.invalidateQueries({ queryKey: setupKey(profileId) });
    void queryClient.invalidateQueries({ queryKey: issuerKey(profileId) });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (blocked || !countryLive || emailError) return;
    const body = { country, phone: form.phone.trim() || null, email: form.email.trim() || null, website: form.website.trim() || null };
    save.mutate({ version: issuer?.version ?? null, body }, { onSuccess: onDone });
  };

  const rows: FactRow[] = [
    { field: 'legalName', label: t('hosted.taxIdentity.legalName'), value: identity.legalName },
    { field: 'businessType', label: t('hosted.taxIdentity.type'), value: identity.businessType ? t(`hosted.taxIdentity.types.${identity.businessType}`) : null },
    { field: 'number', label: t('hosted.taxIdentity.printedNumber'), value: identity.number ? (identity.number.value ?? maskedId(identity.number.last4)) : null, ltr: true },
    { field: 'addressLine1', label: t('hosted.taxIdentity.street'), value: identity.address?.line1 ?? null },
    { field: 'addressCity', label: t('hosted.taxIdentity.city'), value: identity.address?.city ?? null },
  ];
  const shownRows = identity.complete ? rows : rows.filter((row) => row.value);
  const lacking = gapsOf(new Set<string>(identity.gaps), identity.addressMissing)
    .map((gap) => t(gap === 'businessType' ? 'hosted.taxIdentity.type' : gap === 'address' ? 'hosted.taxIdentity.groups.address' : `hosted.taxIdentity.${gap}`))
    .join(' · ');

  return (
    <>
    <form className="hp-setup-form" onSubmit={submit} noValidate>
      <section className="hp-identity-group" aria-labelledby="hp-setup-identity-title" data-testid="setup-identity">
        <div className="hp-identity-group-head">
          <h3 className="hp-identity-group-title" id="hp-setup-identity-title">
            {t('hosted.taxIdentity.title')}
          </h3>
          {identity.complete && (
            <Button type="button" variant="ghost" size="sm" onClick={openDetails} data-testid="identity-change">
              {t('hosted.client.business.edit')}
            </Button>
          )}
        </div>
        {shownRows.length > 0 && <IdentityFacts rows={shownRows} />}
        {!identity.complete && (
          <div className="hp-identity-missing" data-testid="identity-missing">
            <p className="hp-identity-summary" role="status">
              {t('hosted.taxIdentity.missingSummary', { items: lacking })}
            </p>
            <Button type="button" variant="secondary" size="sm" onClick={openDetails} data-testid="identity-complete">
              {t('hosted.taxIdentity.complete')}
            </Button>
          </div>
        )}
      </section>
      {!fromBilling && (
        <Select id="issuer-country" label={t('hosted.invoicing.details.country')} value={country} disabled={setup.countryLocked} error={countryError} hint={setup.countryLocked ? t('hosted.invoicing.details.countryLocked') : undefined} onChange={(event) => setCountry(event.target.value)}>
        <option value="">{t('hosted.invoicing.details.countryPlaceholder')}</option>
        {countryOptions(language).map((o) => (
          <option key={o.code} value={o.code}>
            {o.name}
          </option>
        ))}
        </Select>
      )}
      {country !== '' && !countryLive && (
        <div className="hp-banner hp-banner-warning" role="status" data-testid="country-not-live">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.invoicing.details.countryNotLive', { country: countryName(country, language) })}</span>
        </div>
      )}
      <p className={tried && noContact ? 'input-error-message' : 'hp-muted'} role={tried && noContact ? 'alert' : undefined} data-testid="details-contact-required">
        {t('hosted.invoicing.details.phoneOrEmail')} · {t('hosted.invoicing.details.required')}
      </p>
      <div className="hp-setup-pair">
        <Input id="issuer-phone" label={t('hosted.invoicing.details.phone')} value={form.phone} dir="ltr" type="tel" maxLength={40} onChange={set('phone')} />
        <Input id="issuer-email" label={t('hosted.invoicing.details.email')} value={form.email} dir="ltr" type="email" maxLength={200} onChange={set('email')} error={emailError} />
      </div>
      <Input id="issuer-website" label={t('hosted.invoicing.details.website')} value={form.website} dir="ltr" type="url" maxLength={200} onChange={set('website')} />
      <SaveError error={save.error} />
      <StepActions pending={save.isPending} blocked={blocked} />
    </form>
    {/* Outside the form: a submit inside the drawer must not reach this one. */}
    {details && <BusinessDetailsDrawer profileId={profileId} onClose={closeDetails} />}
    </>
  );
}

/** Step 2: the logo, optional. Checked here for size; the server checks it is an image the PDF can print. */
export function LogoStep({ profileId, hasLogo, onPreview, onDone }: StepProps & { hasLogo: boolean }) {
  const save = useSaveIssuerLogo(profileId);
  return (
    <form
      className="hp-setup-form"
      onSubmit={(event) => {
        event.preventDefault();
        onDone();
      }}
    >
      <LogoPicker save={save} hasLogo={hasLogo} onSaved={() => onPreview({})} />
      <StepActions pending={save.isPending} onLater={hasLogo ? undefined : onDone} />
    </form>
  );
}

/**
 * The logo's hint, Choose (or Replace and Remove) and what refused it; each choice saves at once. The setup's logo step
 * and the Branding page's Identity tab (MUT-1883) share it; the caller holds the save, so its own actions can wait on it.
 */
export function LogoPicker({ save, hasLogo, onSaved }: { save: ReturnType<typeof useSaveIssuerLogo>; hasLogo: boolean; onSaved?: () => void }) {
  const t = useT();
  const picker = useRef<HTMLInputElement>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const notImage = save.error instanceof ApiError && (apiErrorReason(save.error) === 'LOGO_NOT_AN_IMAGE' || save.error.status === 413);

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setTooLarge(file.size > LOGO_MAX_BYTES);
    if (file.size > LOGO_MAX_BYTES) return;
    save.mutate(file, { onSuccess: () => onSaved?.() });
  };

  return (
    <>
      <p className="hp-muted">{t('hosted.invoicing.logo.hint')}</p>
      <input ref={picker} type="file" accept="image/png,image/jpeg" className="sr-only" data-testid="logo-file" onChange={pick} tabIndex={-1} aria-hidden="true" />
      <div className="hp-setup-actions">
        <Button type="button" variant="secondary" onClick={() => picker.current?.click()} disabled={save.isPending}>
          {save.isPending ? t('hosted.invoicing.logo.uploading') : t(hasLogo ? 'hosted.invoicing.logo.replace' : 'hosted.invoicing.logo.choose')}
        </Button>
        {hasLogo && (
          <Button type="button" variant="ghost" onClick={() => save.mutate(null, { onSuccess: () => onSaved?.() })} disabled={save.isPending}>
            {t('hosted.invoicing.logo.remove')}
          </Button>
        )}
      </div>
      {tooLarge && (
        <p className="input-error-message" role="alert">
          {t('hosted.invoicing.logo.tooLarge')}
        </p>
      )}
      {notImage ? (
        <p className="input-error-message" role="alert">
          {t('hosted.invoicing.logo.notImage')}
        </p>
      ) : (
        <SaveError error={save.error} />
      )}
    </>
  );
}

/** Step 3: what new documents start with. Needs the details first: they share one record and its version. */
export function DefaultsStep({ profileId, issuer, jurisdiction, hasSignature = false, hasStamp = false, imagesKey = '', onImagesChanged, onPreview, onDone }: StepProps & { issuer: IssuerDetails | null; jurisdiction?: Jurisdiction; hasSignature?: boolean; hasStamp?: boolean; imagesKey?: string; onImagesChanged?: () => void }) {
  const t = useT();
  const save = useSaveIssuerDefaults(profileId);
  const styles = useIssuingStyles(profileId);
  // MUT-1580: with the business's details on, payment terms and the bank box are not asked here (the due date is per
  // document, the transfer details are the business's own); the stored values go back unchanged, as the server clears an omitted one.
  const detailsOn = businessDetailsOn(useMeOrNull());
  // MUT-1582: "Offer to email after issuing" only while sending is on (DOCUMENT_SEND).
  const sendOn = useMeOrNull()?.user.features.includes('document_send') === true;
  // MUT-1615 (DOCUMENT_LOOK_V2): the picker with a live PDF preview replaces the style and ink controls.
  const lookOn = documentLookOn(useMeOrNull());
  const [form, setForm] = useState({
    documentStyle: (issuer?.documentStyle ?? 'PROFESSIONAL') as PaperModel['style'],
    ink: (issuer?.ink ?? DEFAULT_INK) as PaperModel['ink'],
    accent: (isAccentKey(issuer?.accent) ? issuer?.accent : null) as AccentKey | null,
    signLine: issuer?.signLine ?? false,
    signerName: issuer?.signerName ?? '',
    defaultLanguage: (issuer?.defaultLanguage ?? 'he') as PaperModel['language'],
    pricesIncludeVat: issuer?.pricesIncludeVat ?? false,
    paymentTermsDays: issuer?.paymentTermsDays == null ? '' : String(issuer.paymentTermsDays),
    bankDetails: issuer?.bankDetails ?? '',
    footerNote: issuer?.footerNote ?? '',
    offerAfterSave: issuer?.offerAfterSave ?? true,
    offerSendAfterIssue: issuer?.offerSendAfterIssue ?? false,
    defaultDocumentsPreference: (issuer?.defaultDocumentsPreference ?? 'ON_PAYMENT') as DocumentsPreference,
  });
  if (!issuer) return <p className="hp-muted">{t('hosted.invoicing.defaults.needsDetails')}</p>;

  const change = <K extends keyof typeof form>(key: K, value: (typeof form)[K], paper?: Partial<PaperModel>) => {
    setForm({ ...form, [key]: value });
    if (paper) onPreview(paper);
  };
  const days = form.paymentTermsDays.trim() === '' ? null : wholeNumber(form.paymentTermsDays);
  const daysInvalid = form.paymentTermsDays.trim() !== '' && (days === null || days > 365);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (daysInvalid && !detailsOn) return;
    const terms = detailsOn ? { paymentTermsDays: issuer.paymentTermsDays ?? null, bankDetails: issuer.bankDetails ?? null } : { paymentTermsDays: days, bankDetails: form.bankDetails.trim() || null };
    const look = lookOn ? { accent: form.accent, signLine: form.signLine, signerName: form.signerName.trim() || null } : {};
    const body = { ...look, documentStyle: form.documentStyle, ink: form.ink, defaultLanguage: form.defaultLanguage, pricesIncludeVat: form.pricesIncludeVat, ...terms, footerNote: form.footerNote.trim() || null, offerAfterSave: form.offerAfterSave, ...(sendOn ? { offerSendAfterIssue: form.offerSendAfterIssue } : {}), defaultDocumentsPreference: form.defaultDocumentsPreference };
    save.mutate({ version: issuer.version, body }, { onSuccess: onDone });
  };

  const labelled = (id: string, label: string) => (
    <span id={id} className="hp-setup-label">
      {label}
    </span>
  );
  return (
    <form className="hp-setup-form" onSubmit={submit} noValidate>
      {lookOn ? (
        <LetterheadDesign
          profileId={profileId}
          choice={{ style: form.documentStyle, accent: form.accent, language: form.defaultLanguage, signLine: form.signLine, signerName: form.signerName }}
          onChange={(patch) => {
            const next = { ...(patch.style ? { documentStyle: patch.style } : {}), ...('accent' in patch ? { accent: patch.accent } : {}), ...('signLine' in patch ? { signLine: patch.signLine } : {}), ...('signerName' in patch ? { signerName: patch.signerName } : {}) };
            setForm({ ...form, ...next });
            onPreview(patch);
          }}
          hasSignature={hasSignature}
          hasStamp={hasStamp}
          imagesKey={imagesKey}
          onImagesChanged={onImagesChanged}
        />
      ) : (
        <>
      {labelled('issuer-style-label', t('hosted.invoicing.defaults.style'))}
      <SegmentedControl
        labelledBy="issuer-style-label"
        value={form.documentStyle}
        options={(styles.data?.styles.map((style) => style.key) ?? KNOWN_STYLES).map((value) => ({ value: value as PaperModel['style'], label: t(`hosted.invoicing.defaults.styles.${value}`) }))}
        onChange={(value) => change('documentStyle', value, { style: value })}
      />
      {labelled('issuer-ink-label', t('hosted.invoicing.defaults.ink'))}
      <SegmentedControl labelledBy="issuer-ink-label" value={form.ink} options={INKS.map((value) => ({ value, label: t(`hosted.invoicing.defaults.inks.${value}`) }))} onChange={(value) => change('ink', value, { ink: value })} />
        </>
      )}
      {labelled('issuer-language-label', t('hosted.invoicing.defaults.language'))}
      <SegmentedControl
        labelledBy="issuer-language-label"
        value={form.defaultLanguage}
        options={LANGUAGES.map((value) => ({ value, label: t(`hosted.invoicing.defaults.languages.${value}`) }))}
        onChange={(value) => change('defaultLanguage', value, { language: value })}
      />
      {/* MUT-2420: a business that sets its own tax says it beside the tax, in step 1. */}
      {offers({ jurisdiction }, 'STATUTORY_VAT') && (
        <>
      {labelled('issuer-vat-label', t('hosted.invoicing.defaults.pricesIncludeVat'))}
      <SegmentedControl
        labelledBy="issuer-vat-label"
        value={form.pricesIncludeVat ? 'yes' : 'no'}
        options={[
          { value: 'no', label: t('hosted.invoicing.defaults.no') },
          { value: 'yes', label: t('hosted.invoicing.defaults.yes') },
        ]}
        onChange={(value) => change('pricesIncludeVat', value === 'yes')}
      />
        </>
      )}
      {!detailsOn && (
        <>
      <Input
        id="issuer-payment-terms"
        label={t('hosted.invoicing.defaults.paymentTerms')}
        value={form.paymentTermsDays}
        dir="ltr"
        inputMode="numeric"
        maxLength={3}
        onChange={(e) => change('paymentTermsDays', e.target.value)}
        error={daysInvalid ? t('hosted.invoicing.defaults.paymentTermsInvalid') : undefined}
      />
      <Textarea id="issuer-bank" label={t('hosted.invoicing.defaults.bankDetails')} value={form.bankDetails} dir="auto" maxLength={300} rows={2} onChange={(e) => change('bankDetails', e.target.value, { bankDetails: e.target.value })} />
        </>
      )}
      <Textarea id="issuer-footer" label={t('hosted.invoicing.defaults.footerNote')} value={form.footerNote} dir="auto" maxLength={300} rows={2} onChange={(e) => change('footerNote', e.target.value, { footerNote: e.target.value })} />
      {labelled('issuer-offer-label', t('hosted.invoicing.defaults.offerAfterSave'))}
      <SegmentedControl
        labelledBy="issuer-offer-label"
        value={form.offerAfterSave ? 'yes' : 'no'}
        options={[
          { value: 'yes', label: t('hosted.invoicing.defaults.yes') },
          { value: 'no', label: t('hosted.invoicing.defaults.no') },
        ]}
        onChange={(value) => change('offerAfterSave', value === 'yes')}
      />
      {sendOn && (
        <>
          {labelled('issuer-offer-send-label', t('hosted.invoicing.defaults.offerSendAfterIssue'))}
          <SegmentedControl
            labelledBy="issuer-offer-send-label"
            value={form.offerSendAfterIssue ? 'yes' : 'no'}
            options={[
              { value: 'yes', label: t('hosted.invoicing.defaults.yes') },
              { value: 'no', label: t('hosted.invoicing.defaults.no') },
            ]}
            onChange={(value) => change('offerSendAfterIssue', value === 'yes')}
          />
        </>
      )}
      {/* MUT-660: the documents a client with no preference of its own is due. */}
      <label htmlFor="issuer-documents-preference" className="hp-filter-label">
        {t('hosted.invoicing.defaults.documentsPreference')}
      </label>
      <Select id="issuer-documents-preference" value={form.defaultDocumentsPreference} onChange={(e) => change('defaultDocumentsPreference', e.target.value as DocumentsPreference)}>
        {DOCUMENTS_PREFERENCES.filter((p) => p !== 'PAYMENT_REQUEST_FIRST' || offers({ jurisdiction }, 'STATUTORY_VAT')).map((p) => (
          <option key={p} value={p}>
            {t(`hosted.client.documents.choices.${p}`)}
          </option>
        ))}
      </Select>
      <SaveError error={save.error} />
      <StepActions pending={save.isPending} onLater={onDone} />
    </form>
  );
}

/** Step 4: "already issuing elsewhere?" A type that already has documents here keeps its numbering (D3). */
export function NumberingStep({ profileId, answered, counters, jurisdiction, onPreview, onDone }: StepProps & { answered: boolean; counters: IssuingSettings | undefined; jurisdiction?: Jurisdiction }) {
  const t = useT();
  const save = useAnswerNumbering(profileId);
  const [already, setAlready] = useState<'no' | 'yes'>('no');
  const [starts, setStarts] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const fixed = new Set(counters?.counters.filter((c) => c.hasDocuments).map((c) => c.docType) ?? []);
  // A type already issued here keeps its numbering: whatever was typed before the counters arrived isn't sent.
  const entries = Object.entries(starts).filter(([type, v]) => v.trim() !== '' && !fixed.has(type as never));
  const valid = entries.every(([, v]) => (wholeNumber(v) ?? 0) >= 1);
  const missing = already === 'yes' && entries.length === 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (already === 'yes' && (missing || !valid)) return;
    const body = already === 'yes' ? { alreadyIssuing: true, starts: Object.fromEntries(entries.map(([k, v]) => [k, wholeNumber(v) ?? 1])) } : { alreadyIssuing: false };
    save.mutate(body, { onSuccess: onDone });
  };
  const hasDocs = save.error instanceof ApiError && apiErrorReason(save.error) === 'HAS_DOCUMENTS';

  return (
    <form className="hp-setup-form" onSubmit={submit} noValidate>
      <span id="issuer-numbering-label" className="hp-setup-label">
        {t('hosted.invoicing.numbering.question')}
      </span>
      <SegmentedControl
        labelledBy="issuer-numbering-label"
        value={already}
        options={[
          { value: 'no', label: t('hosted.invoicing.numbering.no') },
          { value: 'yes', label: t('hosted.invoicing.numbering.yes') },
        ]}
        onChange={(value) => {
          setAlready(value);
          onPreview({ nextNumber: value === 'yes' ? wholeNumber(starts.TAX_INVOICE ?? '') || 1 : 1 });
        }}
      />
      {already === 'no' ? null : (
        (offers({ jurisdiction }, 'STATUTORY_VAT') ? DOC_TYPES : CORE_DOC_TYPES).map((type) => (
          <Input
            key={type}
            id={`issuer-start-${type}`}
            label={t('hosted.invoicing.numbering.nextOf', { type: t(`hosted.invoicing.docTypes.${type}`) })}
            value={starts[type] ?? ''}
            dir="ltr"
            inputMode="numeric"
            maxLength={9}
            disabled={fixed.has(type)}
            hint={fixed.has(type) ? t('hosted.invoicing.numbering.fixed') : undefined}
            onChange={(e) => {
              setStarts({ ...starts, [type]: e.target.value });
              if (type === 'TAX_INVOICE') onPreview({ nextNumber: wholeNumber(e.target.value) || 1 });
            }}
          />
        ))
      )}
      {tried && (missing || !valid) && (
        <p className="input-error-message" role="alert">
          {t('hosted.invoicing.numbering.atLeastOne')}
        </p>
      )}
      {hasDocs ? (
        <p className="input-error-message" role="alert">
          {t('hosted.invoicing.numbering.fixed')}
        </p>
      ) : (
        <SaveError error={save.error} />
      )}
      {answered && !save.isPending && <p className="hp-muted">{t('hosted.invoicing.complete')}</p>}
      <StepActions pending={save.isPending} />
    </form>
  );
}

/**
 * Step 5 (MUT-571): connect the profile to the Tax Authority, for allocation numbers. Connect opens the Tax Authority's
 * own sign-in (the business owner signs in there; MTB3A never sees the password) and comes back here. A server without
 * the connection configured answers 404: the step then says it will be available. Ten days before the consent ends the
 * step says so and offers Connect again (the reminder mail links here); after, it reads as ended.
 * MUT-736 (ADR-282): the connection is on Solo and above. On a plan without it (Starter) the step offers the upgrade
 * (Billing) instead of Connect, and a kept connection (`suspended`) can still be disconnected. No explanatory lines
 * (Basel, 2026-11-26): only the actions. A PLAN_LIMIT on Connect (the plan changed meanwhile) reads the status again.
 */
/** MUT-1581: the three steps of connecting, each with its Claude Design scene from the Tax Authority guide. */
const CONNECT_STEPS: readonly { key: 'connect' | 'signIn' | 'back'; scene: SceneName }[] = [
  { key: 'connect', scene: 'guide-tax-1' },
  { key: 'signIn', scene: 'guide-tax-2' },
  { key: 'back', scene: 'guide-tax-4' },
];

/** MUT-1642: the 404 a server without a Tax Authority connection answers (reason TAX_AUTHORITY_OFF). */
const isTaxAuthorityOff = (error: unknown) => error instanceof ApiError && apiErrorReason(error) === 'TAX_AUTHORITY_OFF';

export function TaxAuthorityStep({ profileId, onDone }: { profileId: string; onDone: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const status = useQuery({ queryKey: profileKey(profileId, 'issuing', 'tax-authority'), queryFn: ({ signal }) => api.taxAuthorityStatus(profileId, signal), retry: false });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  /** MUT-710 (D10): connecting needs two-step sign-in; the refusal shows the prompt in the general failure's place. */
  const [refusedForTwoFactor, setRefusedForTwoFactor] = useState<unknown>(null);
  const returned = new URLSearchParams(window.location.search).get('taxAuthority');
  useTaxConnectFinished(profileId, returned);
  const connect = async () => {
    setBusy(true);
    setFailed(false);
    setRefusedForTwoFactor(null);
    try {
      const { authorizeUrl } = await api.taxAuthorityConnect(profileId);
      trackTaxConnectStarted(profileId);
      window.location.assign(authorizeUrl);
    } catch (error) {
      if (isTwoFactorRefusal(error)) setRefusedForTwoFactor(error);
      else if (error instanceof ApiError && error.code === 'PLAN_LIMIT') void status.refetch();
      else setFailed(true);
      setBusy(false);
    }
  };
  const disconnect = async () => {
    setBusy(true);
    try {
      await api.taxAuthorityDisconnect(profileId);
      trackTaxDisconnected();
    } finally {
      setBusy(false);
      void status.refetch();
    }
  };
  const state = status.data?.state;
  const until = formatInstant(status.data?.until, language);
  const ending = state === 'connected' && endsSoon(status.data?.until);
  const plan = status.data?.plan;
  if (plan && !plan.allowed) return <NotOnPlan state={state} nextPlan={plan.nextPlan} returned={returned} busy={busy} onDisconnect={() => void disconnect()} onDone={onDone} />;
  return (
    <div className="hp-setup-form" data-testid="tax-authority-step">
      {status.error ? (
        // MUT-1642: this server has no Tax Authority connection yet (the pilot): nothing to connect, numbers are typed by hand.
        isTaxAuthorityOff(status.error) ? (
          <p role="status" data-testid="tax-authority-soon">
            {t('hosted.issue.allocation.automaticSoon')}
          </p>
        ) : null
      ) : ending ? (
        <p role="status" data-testid="tax-authority-ending">
          {t('hosted.invoicing.taxAuthority.endingSoon', { until })}
        </p>
      ) : state === 'connected' ? (
        <p role="status" data-testid="tax-authority-connected">
          {t('hosted.invoicing.taxAuthority.connected', { until })}
        </p>
      ) : (
        <>
          {state === 'expired' && <p>{t('hosted.invoicing.taxAuthority.expired')}</p>}
          <ol className="hp-ta-steps" data-testid="tax-authority-steps">
            {CONNECT_STEPS.map((step) => (
              <li key={step.key}>
                <Scene name={step.scene} size={72} />
                <span>{t(`hosted.invoicing.taxAuthority.steps.${step.key}`)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      {(returned === 'failed' || returned === 'refused') && state !== 'connected' && (
        <p className="input-error-message" role="alert" data-testid="tax-authority-returned">
          {t(returned === 'refused' ? 'hosted.invoicing.taxAuthority.returnedRefused' : 'hosted.invoicing.taxAuthority.returnedFailed')}
        </p>
      )}
      {failed && (
        <p className="input-error-message" role="alert">
          {t('hosted.invoicing.saveFailed')}
        </p>
      )}
      {state !== 'connected' && <TwoFactorIssuingPrompt error={refusedForTwoFactor} />}
      <div className="hp-setup-actions">
        {status.data && (state !== 'connected' || ending) && (
          <>
            <Button type="button" onClick={() => void connect()} disabled={busy} data-testid="tax-authority-connect">
              {t(ending ? 'hosted.invoicing.taxAuthority.reconnect' : 'hosted.invoicing.taxAuthority.connect')}
            </Button>
            {/* MUT-679: the guide, where Connect is offered (not on a plan without it: that path returned above) */}
            <GuideButton guide="tax-authority" label={t('hosted.invoicing.taxAuthority.guide')} />
          </>
        )}
        {state === 'connected' && (
          <Button type="button" variant="ghost" onClick={() => void disconnect()} disabled={busy}>
            {t('hosted.invoicing.taxAuthority.disconnect')}
          </Button>
        )}
        <Button type="button" variant="secondary" onClick={onDone}>
          {t(state === 'connected' ? 'hosted.invoicing.next' : 'hosted.invoicing.later')}
        </Button>
      </div>
    </div>
  );
}

/** MUT-736: the step on a plan without the connection: the upgrade, Disconnect for a kept one, Later. */
function NotOnPlan(props: { state: string | undefined; nextPlan: string | null; returned: string | null; busy: boolean; onDisconnect: () => void; onDone: () => void }) {
  const t = useT();
  const drawers = useAccountDrawers();
  const plan = t(`hosted.plan.name.${props.nextPlan ?? 'solo'}`);
  const suspended = props.state === 'suspended';
  const closed = usePaymentsClosed();
  return (
    <div className="hp-setup-form" data-testid="tax-authority-step" data-plan-allowed="false" data-state={props.state}>
      {props.returned === 'plan' && (
        <p className="input-error-message" role="alert" data-testid="tax-authority-returned">
          {t('hosted.invoicing.taxAuthority.returnedPlan')}
        </p>
      )}
      {closed && <p>{t('hosted.billing.openSoon')}</p>}
      <div className="hp-setup-actions">
        {!closed && (
          <Button type="button" onClick={() => drawers.openBilling()} data-testid="tax-authority-upgrade">
            {t('hosted.invoicing.taxAuthority.upgrade', { plan })}
          </Button>
        )}
        {suspended && (
          <Button type="button" variant="ghost" onClick={props.onDisconnect} disabled={props.busy}>
            {t('hosted.invoicing.taxAuthority.disconnect')}
          </Button>
        )}
        <Button type="button" variant="secondary" onClick={props.onDone}>
          {t('hosted.invoicing.later')}
        </Button>
      </div>
    </div>
  );
}
