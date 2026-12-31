import { useState, type ChangeEvent, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Input, Textarea } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useT } from '../../../lib/i18n/core';
import { trackBrandSaved, type BrandTabSaved } from '../../analytics/portalAnalytics';
import type { BusinessBrand, BusinessBrandUpdate, HostedProfile, IssuerDefaultsRequest, IssuerDetails, IssuerDetailsRequest, IssuingSetup } from '../../api/client';
import { useToast } from '../../components/Toast';
import { brandSaveErrorKey, refusedField, useBrandRefresh, useSaveBusinessBrand } from '../../data/businessBrandQueries';
import { useIssuerLogoUrl, useSaveIssuer, useSaveIssuerDefaults, useSaveIssuerLogo } from '../../data/issuingQueries';
import { maskedId, oneBusinessIdentityOn } from '../../data/taxIdentityRules';
import { offers } from '../../data/jurisdiction';
import { useMeOrNull } from '../../session/me';
import { LogoPicker } from '../invoicing/InvoicingSteps';
import { LetterheadDesign } from '../invoicing/LetterheadDesign';
import { LetterheadPreview } from '../invoicing/LetterheadPreview';
import { ACCENT_HEX, ACCENT_KEYS, documentLookOn, isAccentKey, type LetterheadChoice } from '../invoicing/letterheadAccents';
import { DEFAULT_INK, INKS, type PaperModel } from '../invoicing/setupSteps';
import { EMAIL_SHAPE } from '../invoicing/stepParts';
import { PageLayoutRow } from './PageLayoutDrawer';
import { pageLayoutOn } from './pageLayout';
import { BRAND_LANGUAGES, changedFields, normalizeHex, normalizeHttps, orNull, type BrandLanguage } from './brandRules';
import '../invoicing/letterheadDesign.css';

/**
 * MUT-1883 (layout B): the Branding page's editable tabs. Each tab is one form with one Save; what lives in the issuer
 * details (contacts, letterhead, footer) goes through their routes, the brand's own fields through PUT
 * /v1/business-brand, and only what changed is sent. Images save at once, as in the setup. `locked` (a Bookkeeper, or
 * Malafat's last brand pack still being imported) disables every control through the panel's fieldset.
 */
export interface BrandPanelProps {
  profile: HostedProfile;
  brand: BusinessBrand;
  issuer: IssuerDetails | null;
  setup: IssuingSetup | undefined;
  locked: boolean;
}

const LINK_MAX = 500;

/** A required item still missing, as the Malafat page marks it. */
function MissingBadge() {
  const t = useT();
  return (
    <Badge variant="warning" size="sm">
      {t('hosted.malafat.missing')}
    </Badge>
  );
}
const STYLES = ['PROFESSIONAL', 'MODERN', 'MINIMAL'] as const;
const IDENTITY_ESSENTIALS = new Set(['legalName', 'businessType', 'number', 'address']);
type Contacts = { phone: string; email: string; website: string };
type LocaleForm = { firmName: string; address: string; tagline: string };

/**
 * One tab's Save: every write runs, in order, a refused one not stopping the rest (MUT-2791), and the record is read
 * again. All through: the save is counted (`brand_saved`, how many fields), confirmed, and true. A refusal stays on the
 * form, named (the import, a stale version, not a partner); `incomplete` is a save with a field held back by the form.
 */
function useTabSave(profileId: string, tab: BrandTabSaved) {
  const t = useT();
  const showToast = useToast();
  const refresh = useBrandRefresh(profileId);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async (fields: number, writes: Array<() => Promise<unknown>>, incomplete = false): Promise<boolean> => {
    if (fields === 0 || writes.length === 0) return false;
    setPending(true);
    setError(null);
    const refusals: unknown[] = [];
    let saved = 0;
    for (const write of writes) {
      try {
        await write();
        saved += 1;
      } catch (refusal) {
        refusals.push(refusal);
      }
    }
    const done = refusals.length === 0 && !incomplete;
    if (done) {
      trackBrandSaved(tab, fields);
      showToast(t('hosted.branding.saved'), { tone: 'info' });
    }
    setError(refusals[0] ?? null);
    if (saved > 0) refresh();
    setPending(false);
    return done;
  };
  return { pending, error, run };
}

function SaveRow({ pending, error, blocked = false }: { pending: boolean; error: unknown; blocked?: boolean }) {
  const t = useT();
  const key = brandSaveErrorKey(error);
  return (
    <>
      {key && (
        <p className="input-error-message" role="alert" data-testid="brand-save-error">
          {t(key)}
        </p>
      )}
      <div className="hp-setup-actions">
        <Button type="submit" variant="primary" disabled={pending || blocked} data-testid="brand-save">
          {pending ? t('common.saving') : t('hosted.branding.save')}
        </Button>
      </div>
    </>
  );
}

/** The panel's form: one fieldset, so `locked` disables every control in it (images and the language switches too). */
function PanelForm({ locked, onSubmit, children }: { locked: boolean; onSubmit: (event: FormEvent) => void; children: ReactNode }) {
  return (
    <form className="hp-setup-form hp-brand-form" onSubmit={onSubmit} noValidate>
      <fieldset className="hp-brand-fieldset" disabled={locked}>
        {children}
      </fieldset>
    </form>
  );
}

const localesOf = (brand: BusinessBrand): Record<BrandLanguage, LocaleForm> => {
  const of = (language: BrandLanguage): LocaleForm => {
    const row = brand.locales.find((l) => l.locale === language);
    return { firmName: row?.firmName ?? '', address: row?.address ?? '', tagline: row?.tagline ?? '' };
  };
  return { ar: of('ar'), he: of('he'), en: of('en') };
};

/** PUT /v1/issuer with new contacts. With one business identity the identity is Business details' (left out); otherwise it goes back as it stands. */
function contactsBody(contacts: Contacts, issuer: IssuerDetails | null, oneIdentity: boolean): IssuerDetailsRequest {
  const typed = { phone: orNull(contacts.phone), email: orNull(contacts.email), website: orNull(contacts.website) };
  if (!issuer) return typed;
  if (oneIdentity) return { country: issuer.country, ...typed };
  return { legalName: issuer.legalName, vatId: issuer.vatId, dealerType: issuer.dealerType as IssuerDetailsRequest['dealerType'], country: issuer.country, address: issuer.address, city: issuer.city, ...typed };
}

/**
 * The brand colour as swatches, no hex: the letterhead's six colours and a native colour well for any other. Pressing the
 * chosen one again clears it. A colour saved earlier that is none of the six shows in the well.
 */
function ColourPicker({ value, onChange, labelledBy }: { value: string | null; onChange: (next: string | null) => void; labelledBy: string }) {
  const t = useT();
  const custom = value !== null && !ACCENT_KEYS.some((key) => ACCENT_HEX[key] === value);
  return (
    <div className="hp-swatches" role="group" aria-labelledby={labelledBy}>
      {ACCENT_KEYS.map((key) => (
        <button key={key} type="button" className="hp-swatch" data-accent={key} aria-pressed={value === ACCENT_HEX[key]} aria-label={t(`hosted.invoicing.design.colours.${key}`)} data-testid={`brand-colour-${key}`} onClick={() => onChange(value === ACCENT_HEX[key] ? null : ACCENT_HEX[key])} />
      ))}
      <label className="hp-swatch hp-swatch-well" data-custom={custom} style={custom ? ({ '--swatch': value } as CSSProperties) : undefined} data-testid="brand-colour-other">
        <input type="color" value={value ?? ACCENT_HEX.blue} aria-label={t('hosted.branding.colourOther')} onChange={(event) => onChange(normalizeHex(event.target.value))} />
      </label>
    </div>
  );
}

/** Identity: Business details' row, the contacts (a phone or an email), the logo, the brand colour, the document languages. */
export function IdentityPanel({ profile, brand, issuer, locked, businessPath, onHoldForm }: BrandPanelProps & { businessPath: string; /** Keep what is typed while a save is under way or partly refused (else a new version starts the form again). */ onHoldForm: (hold: boolean) => void }) {
  const t = useT();
  const me = useMeOrNull();
  const saveIssuer = useSaveIssuer(profile.id);
  const saveBrand = useSaveBusinessBrand(profile.id);
  const logo = useSaveIssuerLogo(profile.id);
  const logoUrl = useIssuerLogoUrl(profile.id, brand.images.logo);
  const refresh = useBrandRefresh(profile.id);
  const save = useTabSave(profile.id, 'identity');
  const savedContacts: Contacts = { phone: brand.contacts.phone ?? '', email: brand.contacts.email ?? '', website: brand.contacts.website ?? '' };
  const [contacts, setContacts] = useState(savedContacts);
  const [colour, setColour] = useState(brand.brandColor ?? '');
  const [languages, setLanguages] = useState<BrandLanguage[]>(brand.documentLanguages);
  const savedLocales = localesOf(brand);
  const [locales, setLocales] = useState(savedLocales);
  const [tried, setTried] = useState(false);

  const { identity, tiers } = brand;
  const identityMissing = tiers.essential.some((item) => IDENTITY_ESSENTIALS.has(item));
  const contactsChanged = changedFields(savedContacts, contacts);
  const noContact = !contacts.phone.trim() && !contacts.email.trim();
  const emailError = tried && contacts.email.trim() && !EMAIL_SHAPE.test(contacts.email.trim()) ? t('hosted.invoicing.details.emailInvalid') : undefined;
  const hex = colour.trim() ? normalizeHex(colour) : null;

  const brandBody = (): { body: BusinessBrandUpdate; fields: number } => {
    const body: BusinessBrandUpdate = {};
    let fields = 0;
    if (hex !== (brand.brandColor ?? null)) {
      body.brandColor = hex;
      fields += 1;
    }
    if ([...languages].sort().join() !== [...brand.documentLanguages].sort().join()) {
      body.documentLanguages = languages;
      fields += 1;
    }
    const perLanguage: NonNullable<BusinessBrandUpdate['locales']> = {};
    for (const language of languages) {
      const changed = changedFields(savedLocales[language], locales[language]);
      if (changed.length === 0) continue;
      perLanguage[language] = Object.fromEntries(changed.map((field) => [field, orNull(locales[language][field])]));
      fields += changed.length;
    }
    if (Object.keys(perLanguage).length > 0) body.locales = perLanguage;
    return { body, fields };
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    // MUT-2791: contacts the form can't send hold back nothing else.
    const unsendable = contactsChanged.length > 0 && (noContact || (!!contacts.email.trim() && !EMAIL_SHAPE.test(contacts.email.trim())));
    const sending = unsendable ? 0 : contactsChanged.length;
    const { body, fields } = brandBody();
    const writes: Array<() => Promise<unknown>> = [];
    if (sending > 0) writes.push(() => saveIssuer.mutateAsync({ version: issuer?.version ?? null, body: contactsBody(contacts, issuer, me !== null && oneBusinessIdentityOn(me)), contactsSuffice: true }));
    if (fields > 0) writes.push(() => saveBrand.mutateAsync({ version: brand.version, body }));
    if (writes.length === 0) return;
    onHoldForm(true);
    void save.run(sending + fields, writes, unsendable).then((done) => {
      if (done) onHoldForm(false);
    });
  };

  const setContact = (key: keyof Contacts) => (event: ChangeEvent<HTMLInputElement>) => setContacts({ ...contacts, [key]: event.target.value });
  const setLocale = (language: BrandLanguage, key: keyof LocaleForm) => (event: ChangeEvent<HTMLInputElement>) => setLocales({ ...locales, [language]: { ...locales[language], [key]: event.target.value } });
  const toggleLanguage = (language: BrandLanguage) => setLanguages(languages.includes(language) ? languages.filter((l) => l !== language) : BRAND_LANGUAGES.filter((l) => l === language || languages.includes(l)));
  const languageName = (language: BrandLanguage) => t(`hosted.invoicing.defaults.languages.${language}`);
  const summary = [identity.legalName, identity.businessType && offers(profile, 'REGISTRATION_NUMBERS') ? t(`hosted.taxIdentity.types.${identity.businessType}`) : null, identity.number ? maskedId(identity.number.last4) : null].filter(Boolean).join(' · ');
  const place = identity.address ? [identity.address.line1, identity.address.city].filter(Boolean).join(', ') : '';

  return (
    <PanelForm locked={locked} onSubmit={submit}>
      <div className="hp-brand-row" data-testid="brand-identity-row">
        <div className="hp-brand-row-main">
          <span className="hp-setup-label">{t('hosted.branding.identityFromBusiness')}</span>
          <bdi className="hp-brand-row-value">{summary || t('hosted.malafat.notSet')}</bdi>
          {place && <bdi className="hp-brand-row-value hp-muted">{place}</bdi>}
          {identityMissing && <MissingBadge />}
        </div>
        <Link className="hp-link-button" to={businessPath} data-testid="brand-identity-edit">
          {t('hosted.branding.edit')}
        </Link>
      </div>

      <div className="hp-brand-grid">
        <fieldset className="hp-brand-fieldset hp-brand-group" data-testid="brand-contacts">
          <legend className="hp-setup-label">
            {t('hosted.branding.contact')} {tiers.essential.includes('contact') && <MissingBadge />}
          </legend>
          <div className="hp-setup-pair">
            <Input id="brand-phone" label={t('hosted.invoicing.details.phone')} value={contacts.phone} dir="ltr" type="tel" maxLength={40} onChange={setContact('phone')} />
            <Input id="brand-email" label={t('hosted.invoicing.details.email')} value={contacts.email} dir="ltr" type="email" maxLength={200} onChange={setContact('email')} error={emailError} />
          </div>
          <p className={tried && noContact ? 'input-error-message' : 'hp-muted'} role={tried && noContact ? 'alert' : undefined} data-testid="brand-contact-hint">
            {t('hosted.branding.contactHint')}
          </p>
          <Input id="brand-website" label={t('hosted.invoicing.details.website')} value={contacts.website} dir="ltr" type="url" maxLength={200} onChange={setContact('website')} />
        </fieldset>

        <div className="hp-brand-group hp-brand-look">
          <div className="hp-brand-group" data-testid="brand-logo">
            <span className="hp-setup-label">{t('hosted.malafat.item.logo')}</span>
            {logoUrl && (
              <span className="hp-mf-logo">
                <img src={logoUrl} alt="" />
              </span>
            )}
            <LogoPicker save={logo} hasLogo={brand.images.logo} onSaved={refresh} />
          </div>
          <div className="hp-brand-group" data-testid="brand-colour">
            <span className="hp-setup-label" id="brand-colour-label">
              {t('hosted.branding.brandColor')}
            </span>
            <ColourPicker value={hex} onChange={(next) => setColour(next ?? '')} labelledBy="brand-colour-label" />
          </div>
        </div>
      </div>

      <fieldset className="hp-brand-fieldset hp-brand-group" data-testid="brand-languages">
        <legend className="hp-setup-label">{t('hosted.branding.languages')}</legend>
        <div className="hp-brand-languages">
          {BRAND_LANGUAGES.map((language) => (
            <label key={language} className="hp-brand-check">
              <input type="checkbox" checked={languages.includes(language)} disabled={languages.length === 1 && languages.includes(language)} onChange={() => toggleLanguage(language)} />
              {languageName(language)}
            </label>
          ))}
        </div>
        {languages.map((language) => (
          <div key={language} className="hp-brand-locale" data-testid={`brand-locale-${language}`}>
            <Input id={`brand-${language}-name`} label={t('hosted.branding.locale.name', { language: languageName(language) })} value={locales[language].firmName} dir="auto" maxLength={200} onChange={setLocale(language, 'firmName')} />
            <Input id={`brand-${language}-address`} label={t('hosted.branding.locale.address', { language: languageName(language) })} value={locales[language].address} dir="auto" maxLength={300} onChange={setLocale(language, 'address')} />
            <Input id={`brand-${language}-tagline`} label={`${t('hosted.branding.locale.tagline')} · ${languageName(language)}`} value={locales[language].tagline} dir="auto" maxLength={200} onChange={setLocale(language, 'tagline')} />
          </div>
        ))}
      </fieldset>
      <SaveRow pending={save.pending} error={save.error} />
    </PanelForm>
  );
}

/** PUT /v1/issuer/defaults with the letterhead and footer; the invoicing defaults go back as they stand (MUT-1883: Malafat's on a managed firm). */
function defaultsBody(issuer: IssuerDetails, look: LetterheadChoice & { ink: PaperModel['ink']; footer: string }): IssuerDefaultsRequest {
  return {
    documentStyle: look.style,
    ink: look.ink,
    accent: look.accent,
    signLine: look.signLine,
    signerName: look.signerName.trim() || null,
    footerNote: look.footer.trim() || null,
    defaultLanguage: issuer.defaultLanguage as IssuerDefaultsRequest['defaultLanguage'],
    pricesIncludeVat: issuer.pricesIncludeVat,
    paymentTermsDays: issuer.paymentTermsDays ?? null,
    bankDetails: issuer.bankDetails ?? null,
    offerAfterSave: issuer.offerAfterSave,
    defaultDocumentsPreference: issuer.defaultDocumentsPreference,
  };
}

/** Documents: the letterhead (style, colour, signature, signer, stamp, sign line) beside its live preview, the footer, the disclaimer. */
export function DocumentsPanel({ profile, brand, issuer, locked }: BrandPanelProps) {
  const t = useT();
  const me = useMeOrNull();
  const lookOn = documentLookOn(me);
  const layoutOn = lookOn && pageLayoutOn(me);
  const saveDefaults = useSaveIssuerDefaults(profile.id);
  const saveBrand = useSaveBusinessBrand(profile.id);
  const refresh = useBrandRefresh(profile.id);
  const save = useTabSave(profile.id, 'documents');
  const saved = {
    style: (issuer?.documentStyle ?? 'PROFESSIONAL') as LetterheadChoice['style'],
    accent: isAccentKey(issuer?.accent) ? issuer.accent : null,
    language: (issuer?.defaultLanguage ?? 'he') as LetterheadChoice['language'],
    signLine: issuer?.signLine ?? false,
    signerName: issuer?.signerName ?? '',
    ink: (issuer?.ink ?? DEFAULT_INK) as PaperModel['ink'],
    footer: issuer?.footerNote ?? '',
  };
  const [look, setLook] = useState(saved);
  const [disclaimer, setDisclaimer] = useState(brand.disclaimer ?? '');
  const [imagesRev, setImagesRev] = useState(0);
  // The preview draws the saved details too (phone, footer): a save (a new issuer version) or an image draws it again.
  const imagesKey = `${brand.images.logo}-${brand.images.signature}-${brand.images.stamp}-${issuer?.version ?? 0}-${imagesRev}`;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const lookFields = (['style', 'accent', 'signLine', 'signerName', 'ink', 'footer'] as const).filter((key) => (typeof look[key] === 'string' ? String(look[key]).trim() !== String(saved[key]).trim() : look[key] !== saved[key]));
    const disclaimerChanged = disclaimer.trim() !== (brand.disclaimer ?? '').trim();
    const writes: Array<() => Promise<unknown>> = [];
    if (issuer && lookFields.length > 0) writes.push(() => saveDefaults.mutateAsync({ version: issuer.version, body: defaultsBody(issuer, look) }));
    if (disclaimerChanged) writes.push(() => saveBrand.mutateAsync({ version: brand.version, body: { disclaimer: orNull(disclaimer) } }));
    void save.run((issuer ? lookFields.length : 0) + (disclaimerChanged ? 1 : 0), writes);
  };

  const form = (
    <PanelForm locked={locked} onSubmit={submit}>
      {!issuer ? (
        <p className="hp-muted">{t('hosted.invoicing.defaults.needsDetails')}</p>
      ) : lookOn ? (
        <LetterheadDesign
          profileId={profile.id}
          choice={look}
          onChange={(patch) => setLook({ ...look, ...patch })}
          hasSignature={brand.images.signature}
          hasStamp={brand.images.stamp}
          imagesKey={imagesKey}
          onImagesChanged={() => {
            setImagesRev((n) => n + 1);
            refresh();
          }}
        />
      ) : (
        <>
          <span id="brand-style-label" className="hp-setup-label">
            {t('hosted.invoicing.defaults.style')}
          </span>
          <SegmentedControl labelledBy="brand-style-label" value={look.style} options={STYLES.map((value) => ({ value, label: t(`hosted.invoicing.defaults.styles.${value}`) }))} onChange={(style) => setLook({ ...look, style })} />
          <span id="brand-ink-label" className="hp-setup-label">
            {t('hosted.invoicing.defaults.ink')}
          </span>
          <SegmentedControl labelledBy="brand-ink-label" value={look.ink} options={INKS.map((value) => ({ value, label: t(`hosted.invoicing.defaults.inks.${value}`) }))} onChange={(ink) => setLook({ ...look, ink })} />
        </>
      )}
      {issuer && <Textarea id="brand-footer" label={t('hosted.invoicing.defaults.footerNote')} value={look.footer} dir="auto" maxLength={300} rows={2} onChange={(event) => setLook({ ...look, footer: event.target.value })} />}
      <Textarea id="brand-disclaimer" label={t('hosted.branding.disclaimer')} value={disclaimer} dir="auto" maxLength={5000} rows={4} onChange={(event) => setDisclaimer(event.target.value)} />
      <SaveRow pending={save.pending} error={save.error} />
    </PanelForm>
  );

  if (!issuer || !lookOn) return form;
  const layoutRow = layoutOn ? <PageLayoutRow brand={brand} /> : null;
  return (
    <div className="hp-setup-columns hp-setup-columns--look">
      <LetterheadPreview profileId={profile.id} choice={look} imagesKey={imagesKey} />
      <section className="hp-setup-panel">
        {form}
        {layoutRow}
      </section>
    </div>
  );
}

const SOCIALS = ['linkedin', 'instagram', 'facebook', 'x'] as const;
type Social = (typeof SOCIALS)[number];

/** Mail: where replies to the business's mail go, and its social links (https). */
export function MailPanel({ profile, brand, locked }: BrandPanelProps) {
  const t = useT();
  const saveBrand = useSaveBusinessBrand(profile.id);
  const save = useTabSave(profile.id, 'mail');
  const [replyTo, setReplyTo] = useState(brand.replyToEmail ?? '');
  const savedLinks = Object.fromEntries(SOCIALS.map((key) => [key, brand.socialLinks[key] ?? ''])) as Record<Social, string>;
  const [links, setLinks] = useState(savedLinks);
  const [tried, setTried] = useState(false);
  const refused = refusedField(save.error);

  const replyInvalid = replyTo.trim() !== '' && !EMAIL_SHAPE.test(replyTo.trim());
  const linkInvalid = (key: Social) => links[key].trim() !== '' && normalizeHttps(links[key]) === null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (replyInvalid || SOCIALS.some(linkInvalid)) return;
    const body: BusinessBrandUpdate = {};
    let fields = 0;
    if (replyTo.trim() !== (brand.replyToEmail ?? '')) {
      body.replyToEmail = orNull(replyTo);
      fields += 1;
    }
    const changed = SOCIALS.filter((key) => (normalizeHttps(links[key]) ?? '') !== savedLinks[key]);
    if (changed.length > 0) {
      body.socialLinks = Object.fromEntries(changed.map((key) => [key, normalizeHttps(links[key])]));
      fields += changed.length;
    }
    void save.run(fields, fields > 0 ? [() => saveBrand.mutateAsync({ version: brand.version, body })] : []);
  };

  return (
    <PanelForm locked={locked} onSubmit={submit}>
      <Input id="brand-reply-to" label={t('hosted.branding.replyTo')} value={replyTo} dir="ltr" type="email" maxLength={254} onChange={(event) => setReplyTo(event.target.value)} error={tried && replyInvalid ? t('hosted.invoicing.details.emailInvalid') : undefined} />
      {SOCIALS.map((key) => (
        <Input
          key={key}
          id={`brand-social-${key}`}
          label={t(`hosted.branding.social.${key}`)}
          value={links[key]}
          dir="ltr"
          type="url"
          inputMode="url"
          maxLength={LINK_MAX}
          placeholder="https://"
          onChange={(event) => setLinks({ ...links, [key]: event.target.value })}
          aria-invalid={(tried && linkInvalid(key)) || refused === `socialLinks.${key}`}
        />
      ))}
      <SaveRow pending={save.pending} error={save.error} />
    </PanelForm>
  );
}
