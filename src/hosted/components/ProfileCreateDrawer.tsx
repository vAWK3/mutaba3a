import { asksCurrencies } from '../data/currencyChoice';
import { AlsoUseCurrencies } from './AlsoUseCurrencies';
import { useMemo, useRef, useState } from 'react';
import { trackPortal } from '../analytics/portalAnalytics';
import { api, type BusinessType } from '../api/client';
import { asksTrack, clientIdentityOn, setupAnswerOf, setupComplete, trackAfterTypeChange, type TrackChoice } from '../data/taxIdentityRules';
import { BusinessTypeChoice, IncomeTaxTrackChoice } from './BusinessTypeChoice';
import { useMalafatPortalMoments } from '../session/malafatMoments';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { useT } from '../../lib/i18n/core';
import type { CreateProfileRequest, HostedProfile, Me } from '../api/client';
import { canCreateProfile, paysPerBusiness } from '../data/profileRules';
import { billNavigation, buyPlanUrl, trackBillOpened } from '../pages/profile/billPage';
import { useAnotherBusinessPrice } from '../data/anotherBusinessPrice';
import { AnotherBusinessPrice } from './AnotherBusinessPrice';
import { useCreateProfile, useProfileCreateAttempt } from '../data/profileQueries';
import { DEFAULT_HOSTED_CURRENCY, HOSTED_CURRENCIES, type HostedCurrency } from '../format/currencies';
import { browserTimezone } from '../format/timezones';
import { ME_KEY, useMe } from '../session/me';
import { Drawer } from './Drawer';
import { ProfileBanner } from './ProfileBanner';
import { PlanLimitNotice } from './PlanLimitNotice';
import { nextPlanOf, type PlanLimit } from '../data/planUsage';
import { useStarterUsage } from '../data/useStarterUsage';
import { ProfileTypeCards } from './ProfileTypeCards';
import { mapProfileError, type ProfileBanner as Banner } from './profileApiErrors';
import { createProfileSchema, type CreateProfileFormValues } from './profileFormSchema';
import { TimezoneChoice } from './TimezoneChoice';
import { useToast } from './Toast';
import { ElsewhereSwitchRow } from './ElsewhereSwitchRow';
import { TransferQuestion } from './TransferQuestion';
import { businessDetailsOn } from '../data/transferRules';
import { useTransferDraft } from '../data/useTransferDraft';
import { ProfileFieldError } from './ProfileFieldError';
import { BillingAccountRow, BillingAddressFields } from './BillingAddressFields';
import { EMPTY_BILLING_ADDRESS, missingBillingFields, newBusinessAddress, type BillingAddressDraft, type BillingAddressField } from '../data/billingAddressForm';
import { coreInvoicingOn, rulesOfCountry } from '../data/jurisdiction';
import { RowGroup } from './YouRows';
import { useShownName } from '../data/businessName';

/**
 * New profile (MUT-183 plan §2.3): name, type, currency and time zone, in a
 * drawer, never a page. The zone is a fact row from the browser until the user
 * asks to change it (design review Issue 10). On success the new profile is
 * written into `me` and opened at once (eng review R2).
 * MUT-1296: a Business profile also asks «I issue my invoices in another program», as signup does; sent only when on.
 * MUT-2420 (ADR-785, wireframe 1A): with `core_invoicing` a Business takes two steps, its billing address first; the
 * country decides what the second one asks (a business type and a transfer account are Israel's) and its currency.
 */

const FORM_ID = 'hosted-profile-create-form';

export interface ProfileCreateDrawerProps {
  /** The profile the user is in, for the default currency; null on the empty state. */
  active: HostedProfile | null;
  onClose: () => void;
}

export function ProfileCreateDrawer({ active, onClose }: ProfileCreateDrawerProps) {
  const bizName = useShownName();
  const t = useT();
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const create = useCreateProfile();
  const attempt = useProfileCreateAttempt();
  const [banner, setBanner] = useState<Banner | null>(null);
  const [capReached, setCapReached] = useState(false);
  // MUT-731 (ADR-284): on Starter the cap is its one business (/v1/me publishes personal + 1); the plan's notice says so.
  const [serverLimit, setServerLimit] = useState<PlanLimit | null>(null);
  const starter = useStarterUsage();
  const [zoneOpen, setZoneOpen] = useState(false);
  const [issuesElsewhere, setIssuesElsewhere] = useState(false);
  // MUT-1409: a business profile's type (and, for a dealer, its income tax track), or Later; asked only where the server holds the routes.
  const asksAddress = coreInvoicingOn(me);
  const [step, setStep] = useState<'address' | 'business'>('address');
  const [address, setAddress] = useState<BillingAddressDraft>(EMPTY_BILLING_ADDRESS);
  const [addressGaps, setAddressGaps] = useState<ReadonlySet<BillingAddressField>>(new Set());
  const [countryRefused, setCountryRefused] = useState(false);
  const rules = asksAddress ? rulesOfCountry(me, address.country) : null;
  const asksType = clientIdentityOn(me) && (rules?.offers('REGISTRATION_NUMBERS') ?? true);
  const [businessType, setBusinessType] = useState<BusinessType | ''>('');
  const [track, setTrack] = useState<TrackChoice | ''>('');
  // MUT-1578: «Do customers pay you by transfer?» on a new business profile, while BUSINESS_DETAILS is on and it issues here.
  const detailsOn = businessDetailsOn(me) && (rules?.offers('BANK_LIST') ?? true);
  const draft = useTransferDraft();
  const zoneRef = useRef<HTMLSelectElement | null>(null);
  // Synchronous: two quick clicks both pass validation before the mutation reports pending (CR9).
  const submitting = useRef(false);
  const [alsoUse, setAlsoUse] = useState<HostedCurrency[]>([]);

  const zone = useMemo(browserTimezone, []);
  // MUT-2630: past the free business, another is made to be bought on its own bill page. Only a business is sold.
  const perBusiness = paysPerBusiness(me);
  const [interval, setBillInterval] = useState<'month' | 'year'>('month');
  const capBanner: Banner = { tone: 'info', key: 'hosted.profiles.errors.limit', count: me.limits.maxOwnedProfiles };
  const planLimit: PlanLimit | null = serverLimit ?? businessLimitOf(me, !perBusiness && starter.canUpgrade);

  const form = useForm<CreateProfileFormValues>({
    resolver: zodResolver(createProfileSchema) as never,
    defaultValues: {
      name: '',
      type: perBusiness ? 'BUSINESS' : '',
      defaultCurrency: active && (HOSTED_CURRENCIES as readonly string[]).includes(active.defaultCurrency) ? active.defaultCurrency : DEFAULT_HOSTED_CURRENCY,
      timezone: zone,
    },
  });
  const { control, handleSubmit, setError, formState, register } = form;
  const type = useWatch({ control, name: 'type' });
  const business = type === 'BUSINESS';
  const chosenDefault = useWatch({ control, name: 'defaultCurrency' });
  const chooses = business && asksAddress && asksCurrencies(me, address.country);
  const onAddress = business && asksAddress && step === 'address';
  const atCap = capReached || !canCreateProfile(me) || (perBusiness && !business && type !== '');
  const paid = perBusiness && business && !atCap;
  const price = useAnotherBusinessPrice(paid, interval);
  const askingType = business && asksType && !onAddress;
  const typeReady = !askingType || setupComplete(businessType, track, false);

  const revealZone = () => {
    setZoneOpen(true);
    // The select mounts on this render; focus it once it exists.
    queueMicrotask(() => zoneRef.current?.focus());
  };

  const changeAddress = (patch: Partial<BillingAddressDraft>) => {
    setAddress((current) => ({ ...current, ...patch }));
    setAddressGaps((current) => new Set([...current].filter((field) => !(field in patch))));
    if (patch.country !== undefined && patch.country !== address.country) {
      setCountryRefused(false);
      // The currency is the country's where it has one; anywhere else the person picks it.
      form.setValue('defaultCurrency', (rulesOfCountry(me, patch.country)?.currency ?? '') as CreateProfileFormValues['defaultCurrency']);
      setBusinessType('');
      setTrack('');
    }
  };

  const toBusiness = () => {
    const gaps = missingBillingFields(address);
    setAddressGaps(new Set(gaps));
    if (gaps.length > 0) return;
    if (!form.getValues('name').trim()) form.setValue('name', address.legalName.trim());
    setStep('business');
    queueMicrotask(() => form.setFocus('name'));
  };

  /** The one success path, so MUT-191 (a note after a Business profile) can extend it. */
  const onCreated = (profile: HostedProfile) => {
    showToast(t('hosted.profiles.created', { name: bizName(profile) }), { tone: 'info' });
    // A business profile: its page shows the Malafat note once, on arrival (MUT-191)
    if (profile.type === 'BUSINESS') useMalafatPortalMoments.getState().markBusinessCreated(profile.id);
    void navigate({ to: `/p/${profile.id}` });
  };

  const onSubmit = async (values: CreateProfileFormValues, later = false) => {
    if (submitting.current || atCap) return;
    const withAddress = values.type === 'BUSINESS' && asksAddress;
    if (withAddress && missingBillingFields(address).length > 0) return setStep('address');
    if (values.type === 'BUSINESS' && asksType && !setupComplete(businessType, track, later)) return;
    const asksTransfer = values.type === 'BUSINESS' && detailsOn && !issuesElsewhere;
    const transfer = asksTransfer ? draft.extra() : {};
    if (transfer === null) return;
    submitting.current = true;
    const answer = values.type === 'BUSINESS' && asksType && !later ? setupAnswerOf(businessType, track) : null;
    const body = { ...values, name: values.name.trim(), ...(values.type === 'BUSINESS' && issuesElsewhere ? { issuesInvoicesElsewhere: true } : {}), ...(answer ? { taxIdentity: answer } : {}), ...transfer, ...(withAddress ? newBusinessAddress(address) : {}), ...(chooses && values.defaultCurrency ? { currencies: [values.defaultCurrency, ...alsoUse.filter((c) => c !== values.defaultCurrency)] } : {}), ...(paid ? { billedSeparately: true } : {}) } as CreateProfileRequest;
    setBanner(null);
    try {
      const profile = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      if (asksTransfer && draft.answer) void trackPortal('business_details_answered', { pays_by_transfer: draft.answer, source: 'profile_create' });
      if (withAddress) void trackPortal('billing_details_confirmed', { at: 'create', own_rules: rules?.offers('STATUTORY_VAT') === true });
      if (values.type === 'BUSINESS' && asksType) await recordSetupAnswer(profile.id, answer?.businessType ?? null);
      onCreated(profile);
      if (paid) {
        trackBillOpened();
        billNavigation.assign(buyPlanUrl(profile.id, interval));
      }
    } catch (error) {
      if (asksTransfer && draft.refused(error)) return;
      const mapped = mapProfileError(error);
      if (mapped.refetchMe) void queryClient.invalidateQueries({ queryKey: ME_KEY });
      if (mapped.capReached) setCapReached(true);
      if (mapped.planLimit) setServerLimit(mapped.planLimit);
      if (mapped.countryInvalid) {
        setCountryRefused(true);
        setStep('address');
      }
      if (mapped.field) {
        if (mapped.field.field === 'timezone') setZoneOpen(true);
        setError(mapped.field.field, { type: 'server', message: mapped.field.key });
      }
      if (mapped.banner && !mapped.capReached) setBanner(mapped.banner);
    } finally {
      submitting.current = false;
    }
  };

  /** Later is its own call after the profile exists; a failure there leaves the profile MISSING, which the Home prompt asks again. */
  const recordSetupAnswer = async (profileId: string, answered: BusinessType | null) => {
    if (answered) {
      void trackPortal('tax_identity_answered', { business_type: answered.toLowerCase(), at: 'setup' });
      return;
    }
    await api.taxIdentityLater(profileId).then(
      () => void trackPortal('tax_identity_later', { at: 'setup' }),
      () => undefined,
    );
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
  };

  const fieldError = (field: keyof CreateProfileFormValues) => (
    <ProfileFieldError message={formState.errors[field]?.message} id={`${FORM_ID}-${field}-error`} />
  );

  const nameField = (
    <div className="form-group">
      <label className="form-label" htmlFor={`${FORM_ID}-name`}>
        {t('hosted.profiles.name')}
      </label>
      <input
        id={`${FORM_ID}-name`}
        className="input"
        dir="auto"
        autoComplete="off"
        aria-invalid={Boolean(formState.errors.name)}
        aria-describedby={formState.errors.name ? `${FORM_ID}-name-error` : undefined}
        {...register('name')}
      />
      {fieldError('name')}
    </div>
  );

  return (
    <Drawer
      title={t(business && asksAddress ? 'hosted.billingAddress.addBusiness' : 'hosted.profiles.newTitle')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          {business && asksAddress && step === 'business' && (
            <Button type="button" variant="ghost" disabled={create.isPending} onClick={() => setStep('address')}>
              {t('common.back')}
            </Button>
          )}
          {askingType ? (
            <Button type="button" variant="secondary" aria-disabled={create.isPending || atCap || undefined} onClick={() => void handleSubmit((values) => onSubmit(values, true))()}>
              {t('hosted.taxIdentity.later')}
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
          )}
          {onAddress ? (
            <Button type="submit" form={FORM_ID} disabled={atCap || !address.country}>
              {t('hosted.billingAddress.continue')}
            </Button>
          ) : (
            <Button type="submit" form={FORM_ID} aria-disabled={create.isPending || atCap || !typeReady || undefined}>
              {create.isPending ? t('hosted.profiles.creating') : paid && price ? t('hosted.profiles.createAndPay', { price }) : t(business && asksAddress ? 'hosted.billingAddress.add' : 'hosted.profiles.create')}
            </Button>
          )}
        </div>
      }
    >
      <form
        id={FORM_ID}
        onSubmit={(event) => {
          if (!onAddress) return void handleSubmit((values) => onSubmit(values))(event);
          event.preventDefault();
          toBusiness();
        }}
        noValidate
      >
        {atCap && planLimit ? <PlanLimitNotice limit={planLimit} /> : atCap && <ProfileBanner banner={capBanner} />}
        {banner && <ProfileBanner banner={banner} />}
        {paid && <AnotherBusinessPrice interval={interval} onInterval={setBillInterval} />}

        {/* The address is its own step, so the type is asked before it; without one the name comes first, as before. */}
        {!asksAddress && nameField}
        {!(business && asksAddress && step === 'business') && (
          <div className="form-group">
            <span className="form-label" id={`${FORM_ID}-type-label`}>
              {t('hosted.profiles.type')}
            </span>
            <Controller
              name="type"
              control={control}
              render={({ field }) => (
                <ProfileTypeCards
                  name={`${FORM_ID}-type`}
                  value={field.value}
                  onChange={field.onChange}
                  labelledBy={`${FORM_ID}-type-label`}
                  invalid={Boolean(formState.errors.type)}
                />
              )}
            />
            {fieldError('type')}
          </div>
        )}

        {onAddress ? (
          <>
            <BillingAddressFields id={`${FORM_ID}-billing`} me={me} draft={address} onChange={changeAddress} missing={addressGaps} countryInvalid={countryRefused} />
            <BillingAccountRow me={me} />
          </>
        ) : (
          <>
            {asksAddress && nameField}
            {askingType && (
              <>
                <BusinessTypeChoice
                  name={`${FORM_ID}-business-type`}
                  value={businessType}
                  onChange={(next) => {
                    setBusinessType(next);
                    setTrack((current) => trackAfterTypeChange(next, current));
                  }}
                  disabled={create.isPending}
                />
                {asksTrack(businessType) && <IncomeTaxTrackChoice name={`${FORM_ID}-track`} value={track} onChange={setTrack} disabled={create.isPending} />}
              </>
            )}

            {business && (
              <RowGroup>
                <ElsewhereSwitchRow source="profile_create" on={issuesElsewhere} inert={create.isPending} onToggle={() => setIssuesElsewhere((on) => !on)} />
              </RowGroup>
            )}

            {business && detailsOn && !issuesElsewhere && (
              <div className="form-group">
                <TransferQuestion answer={draft.answer} onAnswer={(next) => draft.choose(next, form.getValues('name').trim())} form={draft.form} onForm={draft.patch} disabled={create.isPending} showErrors={draft.showErrors} serverField={draft.serverField} />
              </div>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor={`${FORM_ID}-currency`}>
                {t(chooses ? 'hosted.profiles.defaultCurrency' : 'hosted.profiles.currency')}
              </label>
              <Select id={`${FORM_ID}-currency`} {...register('defaultCurrency')}>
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
              {fieldError('defaultCurrency')}
            </div>

            {chooses && <AlsoUseCurrencies defaultCurrency={chosenDefault} value={alsoUse} onChange={setAlsoUse} disabled={create.isPending} />}

            <div className="form-group">
              <Controller
                name="timezone"
                control={control}
                render={({ field }) => (
                  <TimezoneChoice
                    id={`${FORM_ID}-timezone`}
                    browserZone={zone}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    open={zoneOpen}
                    onOpen={revealZone}
                    invalid={Boolean(formState.errors.timezone)}
                    selectRef={(element) => {
                      field.ref(element);
                      zoneRef.current = element;
                    }}
                  />
                )}
              />
              {fieldError('timezone')}
            </div>
          </>
        )}
      </form>
    </Drawer>
  );
}

/**
 * MUT-731 / MUT-705: the business count's notice before the person types: Starter's one business, or a paid plan's
 * count (/v1/me publishes the personal profile + the plan's businesses) with the next plan up. Null off the ladder.
 */
function businessLimitOf(me: Me, starterCanUpgrade: boolean): PlanLimit | null {
  const current = me.plan?.current;
  if (current === 'starter') return { limit: 'businesses', cap: 1, nextPlan: 'solo', canUpgrade: starterCanUpgrade };
  if (current !== 'solo' && current !== 'business' && current !== 'firm') return null;
  const next = nextPlanOf(current);
  return { limit: 'businesses', cap: Math.max(0, me.limits.maxOwnedProfiles - 1), nextPlan: next, canUpgrade: next !== null };
}
