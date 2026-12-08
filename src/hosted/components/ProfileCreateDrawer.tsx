import { useMemo, useRef, useState } from 'react';
import { useMalafatPortalMoments } from '../session/malafatMoments';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { useT } from '../../lib/i18n/core';
import type { CreateProfileRequest, HostedProfile, Me } from '../api/client';
import { canCreateProfile } from '../data/profileRules';
import { useCreateProfile, useProfileCreateAttempt } from '../data/profileQueries';
import { DEFAULT_HOSTED_CURRENCY, HOSTED_CURRENCIES } from '../format/currencies';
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
import { RowGroup, RowSwitch } from './YouRows';

/**
 * New profile (MUT-183 plan §2.3): name, type, currency and time zone, in a
 * drawer, never a page. The zone is a fact row from the browser until the user
 * asks to change it (design review Issue 10). On success the new profile is
 * written into `me` and opened at once (eng review R2).
 * MUT-1296: a Business profile also asks «We issue invoices in another system», as signup does; sent only when on.
 */

const FORM_ID = 'hosted-profile-create-form';

export interface ProfileCreateDrawerProps {
  /** The profile the user is in, for the default currency; null on the empty state. */
  active: HostedProfile | null;
  onClose: () => void;
}

export function ProfileCreateDrawer({ active, onClose }: ProfileCreateDrawerProps) {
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
  const zoneRef = useRef<HTMLSelectElement | null>(null);
  // Synchronous: two quick clicks both pass validation before the mutation reports pending (CR9).
  const submitting = useRef(false);

  const zone = useMemo(browserTimezone, []);
  const atCap = capReached || !canCreateProfile(me);
  const capBanner: Banner = { tone: 'info', key: 'hosted.profiles.errors.limit', count: me.limits.maxOwnedProfiles };
  const planLimit: PlanLimit | null = serverLimit ?? businessLimitOf(me, starter.canUpgrade);

  const form = useForm<CreateProfileFormValues>({
    resolver: zodResolver(createProfileSchema) as never,
    defaultValues: {
      name: '',
      type: '',
      defaultCurrency: active && (HOSTED_CURRENCIES as readonly string[]).includes(active.defaultCurrency) ? active.defaultCurrency : DEFAULT_HOSTED_CURRENCY,
      timezone: zone,
    },
  });
  const { control, handleSubmit, setError, formState, register } = form;
  const business = useWatch({ control, name: 'type' }) === 'BUSINESS';

  const revealZone = () => {
    setZoneOpen(true);
    // The select mounts on this render; focus it once it exists.
    queueMicrotask(() => zoneRef.current?.focus());
  };

  /** The one success path, so MUT-191 (a note after a Business profile) can extend it. */
  const onCreated = (profile: HostedProfile) => {
    showToast(t('hosted.profiles.created', { name: profile.name }), { tone: 'info' });
    // A business profile: its page shows the Malafat note once, on arrival (MUT-191)
    if (profile.type === 'BUSINESS') useMalafatPortalMoments.getState().markBusinessCreated(profile.id);
    void navigate({ to: `/p/${profile.id}` });
  };

  const onSubmit = async (values: CreateProfileFormValues) => {
    if (submitting.current || atCap) return;
    submitting.current = true;
    const body = { ...values, name: values.name.trim(), ...(values.type === 'BUSINESS' && issuesElsewhere ? { issuesInvoicesElsewhere: true } : {}) } as CreateProfileRequest;
    setBanner(null);
    try {
      const profile = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      onCreated(profile);
    } catch (error) {
      const mapped = mapProfileError(error);
      if (mapped.refetchMe) void queryClient.invalidateQueries({ queryKey: ME_KEY });
      if (mapped.capReached) setCapReached(true);
      if (mapped.planLimit) setServerLimit(mapped.planLimit);
      if (mapped.field) {
        if (mapped.field.field === 'timezone') setZoneOpen(true);
        setError(mapped.field.field, { type: 'server', message: mapped.field.key });
      }
      if (mapped.banner && !mapped.capReached) setBanner(mapped.banner);
    } finally {
      submitting.current = false;
    }
  };

  const fieldError = (field: keyof CreateProfileFormValues) => {
    const message = formState.errors[field]?.message;
    return message ? (
      <p className="form-error" id={`${FORM_ID}-${field}-error`}>
        {t(message)}
      </p>
    ) : null;
  };

  return (
    <Drawer
      title={t('hosted.profiles.newTitle')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} aria-disabled={create.isPending || atCap || undefined}>
            {create.isPending ? t('hosted.profiles.creating') : t('hosted.profiles.create')}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit(onSubmit)} noValidate>
        {atCap && planLimit ? <PlanLimitNotice limit={planLimit} /> : atCap && <ProfileBanner banner={capBanner} />}
        {banner && <ProfileBanner banner={banner} />}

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

        {business && (
          <RowGroup>
            <RowSwitch label={t('hosted.invoicing.elsewhere.toggle')} on={issuesElsewhere} inert={create.isPending} onToggle={() => setIssuesElsewhere((on) => !on)} />
          </RowGroup>
        )}

        <div className="form-group">
          <label className="form-label" htmlFor={`${FORM_ID}-currency`}>
            {t('hosted.profiles.currency')}
          </label>
          <Select id={`${FORM_ID}-currency`} {...register('defaultCurrency')}>
            {HOSTED_CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </Select>
          {fieldError('defaultCurrency')}
        </div>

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
