import { useEffect, useId, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Button } from '../../../components/ui/Button';
import { Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import type { Schemas } from '../../api/client';
import { mapDeskError, type DeskBanner } from '../../components/accountantErrors';
import { CodeReveal } from '../../components/CodeReveal';
import { Drawer } from '../../components/Drawer';
import { ProfileBanner } from '../../components/ProfileBanner';
import { ACCOUNTANT_CUSTOMERS_KEY, useAccountantCustomers, useCreateCustomer, useReissueLink } from '../../data/accountantCustomersQueries';
import { trackPortal } from '../../analytics/portalAnalytics';
import { formatDay } from '../../format/dates';
import { ClientMarketingRow } from './ClientMarketingRow';
import { TrialFields } from './DeskTrial';
import { checkTrial, initialTrial, trialRequestOf, type TrialFieldError, type TrialValue } from './trialForm';
import { useAttemptKey } from '../../data/attemptKey';
import { countryName } from '../../data/countries';
import { isPortalLanguage, LANGUAGE_NAMES, portalLanguages } from '../../../lib/i18n/languages';
import { DEFAULT_DESK_COUNTRY, DESK_COUNTRIES, deskCountryOf } from './deskCountries';
import { TakeCardPane } from './TakeCardPane';
import { useTakesCard } from './useTakesCard';

/**
 * MUT-768 (accountant channel, DR-4): Add customer. Five things on the first pane: the customer, their business, the
 * email, the language of the mail and the country (which sets the account's currency and time zone). The second pane
 * is the code the accountant says out loud, and where the link went, with Take card straight after (Basel,
 * 2026-11-30): the accountant may finish everything but the password in one sitting, while the customer is unclaimed
 * (ADR-295). The plan, customer type and billing address are asked there (B13), the country preset from the first pane. Refusals are banners at the top of the drawer body; an existing address is one of them.
 *
 * MUT-1353 (ADR-469, wireframe A): while trials are on (`trialPolicy`), the form ends with the trial section, on by
 * default at the cap (Q3). With a trial the code pane ends at the code: Done only, no Take card (Q2).
 */
const FORM_ID = 'hosted-desk-add-customer-form';

const schema = z.object({
  displayName: z.string().trim().min(1, 'hosted.desk.required'),
  profileName: z.string().trim().min(1, 'hosted.desk.required'),
  email: z.string().trim().min(1, 'hosted.desk.required').email('hosted.desk.invalidEmail'),
  locale: z.enum(['ar', 'en', 'he']),
  country: z.enum(['PS', 'IL', 'JO']),
});
type Values = z.infer<typeof schema>;

export function AddCustomerDrawer({ onClose }: { onClose: () => void }) {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const create = useCreateCustomer();
  const reissue = useReissueLink();
  const attempt = useAttemptKey();
  const resendAttempt = useAttemptKey();
  const [banner, setBanner] = useState<DeskBanner | null>(null);
  const [added, setAdded] = useState<Schemas['ProvisionedCustomer'] | null>(null);
  const [addedCountry, setAddedCountry] = useState<string>(DEFAULT_DESK_COUNTRY);
  const [takingCard, setTakingCard] = useState(false);
  const takesCard = useTakesCard();
  // MUT-1353: the trial section's state, seeded from the desk list's policy once it has arrived.
  const desk = useAccountantCustomers();
  const policy = desk.data?.trialPolicy ?? null;
  const [trial, setTrial] = useState<TrialValue | null>(null);
  const [trialError, setTrialError] = useState<TrialFieldError>(null);
  const trialValue = policy ? (trial ?? initialTrial(policy)) : null;
  // MUT-2337 (ADR-728): off until the accountant records that the customer agreed.
  const [marketing, setMarketing] = useState(false);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const codeLabelId = useId();
  // Synchronous: two quick clicks both pass validation before the mutation reports pending.
  const submitting = useRef(false);

  const form = useForm<Values>({ resolver: zodResolver(schema) as never, defaultValues: { displayName: '', profileName: '', email: '', locale: isPortalLanguage(language) ? language : 'ar', country: DEFAULT_DESK_COUNTRY } });
  const { register, handleSubmit, formState, control } = form;
  const formCountry = useWatch({ control, name: 'country' });

  // The second pane takes focus, so a screen reader announces it.
  useEffect(() => {
    if (added) headingRef.current?.focus();
  }, [added]);

  const fail = (error: unknown) => {
    const mapped = mapDeskError(error);
    if (mapped.refetchDesk) void queryClient.invalidateQueries({ queryKey: ACCOUNTANT_CUSTOMERS_KEY });
    setBanner(mapped.banner);
  };

  const onSubmit = async (values: Values, withTrial: TrialValue | null = trialValue) => {
    if (submitting.current) return;
    // T18: the policy has not arrived yet, so the trial's default isn't known: wait for it.
    if (desk.isPending) return;
    const trialCheck = policy && withTrial ? checkTrial(policy, withTrial) : null;
    setTrialError(trialCheck);
    if (trialCheck) return;
    submitting.current = true;
    setBanner(null);
    const place = deskCountryOf(values.country);
    const body: Schemas['ProvisionCustomerRequest'] = {
      email: values.email.trim().toLowerCase(),
      displayName: values.displayName.trim(),
      profileName: values.profileName.trim(),
      defaultCurrency: place.currency,
      timezone: place.timezone,
      locale: values.locale,
      ...(policy && withTrial && withTrial.on ? { trial: trialRequestOf(policy, withTrial) } : {}),
      ...(marketing ? { marketingEmail: true } : {}),
    };
    try {
      const answer = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      if (answer.status === 'exists') {
        setBanner({ tone: 'error', key: 'hosted.desk.errors.exists' });
        return;
      }
      // MUT-2001 (Basel 2026-12-15, option A): the address has an account; it got a connection request instead.
      if (answer.status === 'requested') {
        attempt.succeeded();
        setBanner({ tone: 'info', key: 'hosted.desk.addDrawer.requestSent' });
        return;
      }
      attempt.succeeded();
      if (answer.trial) void trackPortal('desk_trial_given', { phase: answer.trial.phase, days: answer.trial.days, plan: answer.trial.tier.toLowerCase() });
      setAddedCountry(values.country);
      setAdded(answer);
    } catch (error) {
      fail(error);
    } finally {
      submitting.current = false;
    }
  };

  /** The link did not go out: send it again (which also makes a new code). */
  const resend = async () => {
    if (!added) return;
    setBanner(null);
    try {
      const link = await reissue.mutateAsync({ userId: added.customer.userId, idempotencyKey: resendAttempt.keyFor({ userId: added.customer.userId }) });
      resendAttempt.succeeded();
      setAdded({ ...added, ...(link.claimCode ? { claimCode: link.claimCode } : {}), linkExpiresAt: link.linkExpiresAt, mailSent: link.mailSent });
    } catch (error) {
      fail(error);
    }
  };

  /** T19: trials were switched off meanwhile: the same client without a trial (a new body, so a new key). */
  const addWithoutTrial = () => {
    const off = trialValue ? { ...trialValue, on: false } : null;
    setTrial(off);
    void handleSubmit((values) => onSubmit(values, off))();
  };

  const fieldError = (field: keyof Values) => {
    const message = formState.errors[field]?.message;
    return message ? (
      <p className="form-error" id={`${FORM_ID}-${field}-error`}>
        {t(message)}
      </p>
    ) : null;
  };
  const describedBy = (field: keyof Values) => (formState.errors[field] ? `${FORM_ID}-${field}-error` : undefined);

  if (added) {
    return (
      <Drawer
        title={t('hosted.desk.addDrawer.title')}
        onClose={onClose}
        closeLabel={t('common.close')}
        footer={
          takingCard ? undefined : added.trial || !takesCard ? (
            <div className="drawer-footer-right">
              <Button type="button" onClick={onClose}>
                {t('hosted.desk.addDrawer.done')}
              </Button>
            </div>
          ) : (
            <div className="drawer-footer-right">
              <Button type="button" variant="secondary" onClick={onClose}>
                {t('hosted.desk.addDrawer.done')}
              </Button>
              <Button type="button" onClick={() => setTakingCard(true)}>
                {t('hosted.desk.next.takeCard')}
              </Button>
            </div>
          )
        }
      >
        {banner && <ProfileBanner banner={banner} />}
        <h3 ref={headingRef} tabIndex={-1}>
          {t('hosted.desk.addDrawer.added')}
        </h3>
        {added.mailSent ? (
          <p className="hp-muted" dir="auto">
            {t('hosted.desk.addDrawer.sent', { email: added.customer.email })}
          </p>
        ) : (
          <ProfileBanner banner={{ tone: 'info', key: 'hosted.desk.addDrawer.notSent' }}>
            <Button type="button" variant="ghost" size="sm" onClick={() => void resend()} isLoading={reissue.isPending}>
              {t('hosted.desk.next.resend')}
            </Button>
          </ProfileBanner>
        )}
        {added.trial && (
          <p className="hp-muted" data-testid="desk-trial-given">
            {t('hosted.desk.trial.given', { plan: t(`hosted.plan.name.${added.trial.tier.toLowerCase()}`), date: formatDay(added.trial.lastDay, language) })}
          </p>
        )}
        {added.claimCode && (
          <>
            <p id={codeLabelId} className="hp-muted">
              {t('hosted.desk.addDrawer.code')}
            </p>
            <CodeReveal code={added.claimCode} labelledBy={codeLabelId} />
          </>
        )}
        {takingCard && <TakeCardPane userId={added.customer.userId} defaultCountry={addedCountry} onBack={() => setTakingCard(false)} />}
      </Drawer>
    );
  }

  return (
    <Drawer
      title={t('hosted.desk.addDrawer.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} aria-disabled={create.isPending || undefined}>
            {create.isPending ? t('hosted.desk.addDrawer.submitting') : t('hosted.desk.addDrawer.submit')}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit((values) => onSubmit(values))} noValidate>
        {banner && (
          <ProfileBanner banner={banner}>
            {banner.key === 'hosted.desk.trial.errors.off' && (
              <Button type="button" variant="ghost" size="sm" onClick={addWithoutTrial}>
                {t('hosted.desk.trial.addWithout')}
              </Button>
            )}
          </ProfileBanner>
        )}
        <div className="form-group">
          <label className="form-label" htmlFor={`${FORM_ID}-name`}>
            {t('hosted.desk.addDrawer.name')}
          </label>
          <input id={`${FORM_ID}-name`} className="input" dir="auto" autoComplete="off" aria-invalid={Boolean(formState.errors.displayName)} aria-describedby={describedBy('displayName')} {...register('displayName')} />
          {fieldError('displayName')}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${FORM_ID}-business`}>
            {t('hosted.desk.addDrawer.business')}
          </label>
          <input id={`${FORM_ID}-business`} className="input" dir="auto" autoComplete="off" aria-invalid={Boolean(formState.errors.profileName)} aria-describedby={describedBy('profileName')} {...register('profileName')} />
          {fieldError('profileName')}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${FORM_ID}-email`}>
            {t('hosted.desk.addDrawer.email')}
          </label>
          <input id={`${FORM_ID}-email`} className="input" dir="ltr" inputMode="email" autoComplete="off" aria-invalid={Boolean(formState.errors.email)} aria-describedby={describedBy('email')} {...register('email')} />
          {fieldError('email')}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${FORM_ID}-language`}>
            {t('hosted.desk.addDrawer.language')}
          </label>
          <Select id={`${FORM_ID}-language`} {...register('locale')}>
            {portalLanguages().map((option) => (
              <option key={option} value={option}>
                {LANGUAGE_NAMES[option]}
              </option>
            ))}
          </Select>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${FORM_ID}-country`}>
            {t('hosted.desk.addDrawer.country')}
          </label>
          <Select id={`${FORM_ID}-country`} {...register('country')}>
            {DESK_COUNTRIES.map((country) => (
              <option key={country.code} value={country.code}>
                {countryName(country.code, language)}
              </option>
            ))}
          </Select>
        </div>
        {policy && trialValue && (
          <TrialFields
            idPrefix={FORM_ID}
            policy={policy}
            value={trialValue}
            error={trialError}
            country={formCountry}
            onChange={(next) => {
              setTrial(next);
              setTrialError(null);
            }}
          />
        )}
        {desk.isPending && <div className="hp-skeleton hp-desk-trial-skeleton" aria-hidden="true" />}
        <ClientMarketingRow checked={marketing} onChange={setMarketing} />
      </form>
    </Drawer>
  );
}
