import { asksCurrencies } from '../data/currencyChoice';
import { AlsoUseCurrencies } from './AlsoUseCurrencies';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import type { HostedProfile, ProfileType, ProfileTypeChange, UpdateProfileRequest, UpdateProfileResponse } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { termDaysOf } from '../data/billRules';
import { changedFields, isShared, ownsItsRecords, profileEditability } from '../data/profileRules';
import { isBusinessProfile } from '../data/profileKind';
import { fetchTypeChangePreview, useUpdateProfile } from '../data/profileQueries';
import { HOSTED_CURRENCIES } from '../format/currencies';
import { ME_KEY, meQuery, useMe } from '../session/me';
import { billingGateOf } from '../data/trialPrompt';
import { ReadOnlyFields } from './Drawer';
import { MalafatMark } from './MalafatMark';
import { LockIcon } from '../../components/icons/generated';
import { ProfileBanner } from './ProfileBanner';
import { ProfileFieldError } from './ProfileFieldError';
import { ProfileTypeCards } from './ProfileTypeCards';
import { mapProfileError, type ProfileBanner as Banner } from './profileApiErrors';
import { editProfileSchema, type EditProfileValues } from './profileFormSchema';

/**
 * One owned profile's edit pane (MUT-183 plan §2.4, design review Issue 2):
 * name and currency first, the time zone as a fact, and the type last in its
 * own group because changing it replaces the categories.
 *
 * The If-Match version is the one read when the pane opened, never re-read at
 * save time (MUT-196's lost-update class): a change made elsewhere meanwhile
 * comes back as a conflict, and Reload is the user's explicit choice.
 *
 * A type change asks first (plan §2.5): Save fetches the server's preview, the
 * form gives way to an inline confirm with the count, and only then is the one
 * PATCH sent. The buttons sit under the form.
 */

const FORM_ID = 'hosted-profile-edit-form';

type Step = { kind: 'form' } | { kind: 'checking' } | { kind: 'confirm'; to: ProfileType; preview: ProfileTypeChange; patch: UpdateProfileRequest };

export interface ProfileEditFormProps {
  profile: HostedProfile;
  onSaved: (result: UpdateProfileResponse) => void;
  /** Start again from what the server has, optionally with a banner (403, 404). */
  onLeave: (banner: Banner | null) => void;
  /** MUT-2617: on a page with other forms, Save and Cancel show only once something here was changed. */
  quietFooter?: boolean;
  /** MUT-2669: whether something here is unsaved, for the page's other form. */
  onDirtyChange?: (dirty: boolean) => void;
}

const valuesOf = (profile: HostedProfile, chooses: boolean): EditProfileValues => ({
  name: profile.name,
  defaultCurrency: profile.defaultCurrency,
  ...(chooses ? { alsoUse: (profile.currencies ?? []).filter((c) => c !== profile.defaultCurrency) } : {}),
  type: profile.type ?? (isBusinessProfile(profile) ? 'BUSINESS' : 'PERSONAL'),
  ...(profile.type === 'BUSINESS' ? { billTermDays: String(termDaysOf(profile)) } : {}),
  ...(profile.type === 'BUSINESS' && profile.income.owedVatDefault != null ? { owedVatIncluded: profile.income.owedVatDefault } : {}),
});

const typeLabel = (type: ProfileType) => (type === 'BUSINESS' ? 'hosted.profiles.kind.business' : 'hosted.profiles.kind.personal');

export function ProfileEditForm({ profile, onSaved, onLeave, quietFooter = false, onDirtyChange }: ProfileEditFormProps) {
  const t = useT();
  const tp = useTp();
  const queryClient = useQueryClient();
  const update = useUpdateProfile(profile.id);
  // The profile as it was when the pane opened: its version is the If-Match.
  const [opened, setOpened] = useState(profile);
  const [step, setStep] = useState<Step>({ kind: 'form' });
  const [banner, setBanner] = useState<Banner | null>(null);
  const [conflict, setConflict] = useState(false);
  const me = useMe();
  const chooses = profile.type === 'BUSINESS' && asksCurrencies(me, profile.jurisdiction?.country);
  const live = me.profiles.find((p) => p.id === profile.id) ?? opened;
  // MUT-361: a profile the lapse gate holds can't be renamed or changed (the server refuses the PATCH, D4).
  const lapsed = billingGateOf(me, live) !== 'open';
  // A Malafat-synced firm opens here only for its Sharing row: Malafat changes its name and type.
  const malafatManaged = !ownsItsRecords(live);
  const readOnly = lapsed || malafatManaged;
  const shared = isShared(live);
  const confirmHeading = useRef<HTMLHeadingElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  // MUT-899: set synchronously, so a double-click can't send a second PATCH before `isPending` renders.
  const submitting = useRef(false);
  const typeLocked = profileEditability(opened).editable && opened.isPersonalDefault;

  const form = useForm<EditProfileValues>({ resolver: zodResolver(editProfileSchema), defaultValues: valuesOf(profile, chooses) });
  const { control, handleSubmit, setError, formState, register, reset } = form;
  const values = useWatch({ control }) as EditProfileValues;
  const dirty = Object.keys(changedFields(opened, values)).length > 0;
  const busy = update.isPending || step.kind === 'checking';

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (step.kind === 'confirm') confirmHeading.current?.focus();
  }, [step.kind]);

  const fail = (error: unknown) => {
    const mapped = mapProfileError(error, shared);
    if (mapped.refetchMe) void queryClient.invalidateQueries({ queryKey: ME_KEY });
    if (mapped.backToList) {
      onLeave(mapped.banner ?? null);
      return;
    }
    setStep({ kind: 'form' });
    if (mapped.field && mapped.field.field !== 'timezone') setError(mapped.field.field, { type: 'server', message: mapped.field.key });
    setConflict(Boolean(mapped.conflict));
    setBanner(mapped.banner ?? null);
  };

  const save = async (patch: UpdateProfileRequest) => {
    if (submitting.current) return;
    submitting.current = true;
    try {
      onSaved(await update.mutateAsync({ body: patch, version: opened.version }));
      if (patch.billTermDays !== undefined) void trackPortal('bill_term_days_changed', { days: patch.billTermDays });
    } catch (error) {
      fail(error);
    } finally {
      submitting.current = false;
    }
  };

  const onSubmit = async (submitted: EditProfileValues) => {
    if (busy || submitting.current) return;
    const patch = changedFields(opened, submitted);
    if (Object.keys(patch).length === 0) return;
    setBanner(null);
    setConflict(false);
    if (!patch.type) {
      await save(patch);
      return;
    }
    submitting.current = true;
    setStep({ kind: 'checking' });
    try {
      const preview = await fetchTypeChangePreview(queryClient, profile.id, patch.type);
      setStep({ kind: 'confirm', to: patch.type, preview, patch });
    } catch (error) {
      fail(error);
    } finally {
      submitting.current = false;
    }
  };

  const reload = async () => {
    const me = await queryClient.fetchQuery({ ...meQuery, staleTime: 0 });
    const fresh = me.profiles.find((candidate) => candidate.id === profile.id);
    if (!fresh || !profileEditability(fresh).editable) {
      onLeave({ tone: 'error', key: 'hosted.profiles.errors.gone' });
      return;
    }
    setOpened(fresh);
    reset(valuesOf(fresh, chooses));
    setBanner(null);
    setConflict(false);
  };

  const backFromConfirm = () => {
    setStep({ kind: 'form' });
    queueMicrotask(() => saveButton.current?.focus());
  };

  const fieldError = (field: keyof EditProfileValues) => <ProfileFieldError message={formState.errors[field]?.message} />;

  const footer = readOnly || (quietFooter && !dirty && step.kind === 'form') ? null : step.kind === 'confirm' ? (
      <>
        <Button type="button" variant="secondary" onClick={backFromConfirm}>
          {t('hosted.profiles.confirm.back')}
        </Button>
        <Button type="button" variant="danger" aria-disabled={update.isPending || undefined} onClick={() => !update.isPending && void save(step.patch)}>
          {update.isPending ? t('common.saving') : t('hosted.profiles.confirm.action', { type: t(typeLabel(step.to)) })}
        </Button>
      </>
    ) : (
      <>
        <Button type="button" variant="secondary" onClick={() => onLeave(null)}>
          {t('common.cancel')}
        </Button>
        <Button ref={saveButton} type="submit" form={FORM_ID} aria-disabled={busy || !dirty || undefined}>
          {step.kind === 'checking' ? t('hosted.profiles.checking') : update.isPending ? t('common.saving') : t('common.save')}
        </Button>
      </>
    );

  return (
    <>
      {banner && (
        <ProfileBanner banner={banner}>
          {conflict && (
            <>
              {' '}
              <button type="button" className="hp-link-button" onClick={() => void reload()}>
                {t('hosted.profiles.reload')}
              </button>
            </>
          )}
        </ProfileBanner>
      )}

      {step.kind === 'confirm' ? (
        <section className="hp-confirm" aria-labelledby={`${FORM_ID}-confirm-title`}>
          <h3 id={`${FORM_ID}-confirm-title`} ref={confirmHeading} tabIndex={-1}>
            {t('hosted.profiles.confirm.title', { type: t(typeLabel(step.to)) })}
          </h3>
          <p>{t('hosted.profiles.confirm.body', { type: t(typeLabel(step.to)) })}</p>
          <p className="hp-confirm-count">
            {step.preview.uncategorizedExpenses > 0 ? tp('hosted.profiles.confirm.count', step.preview.uncategorizedExpenses) : t('hosted.profiles.confirm.none')}
          </p>
        </section>
      ) : (
        <ReadOnlyFields readOnly={readOnly}>
        {readOnly && (
          <p className="hp-readonly" role="note">
            {malafatManaged ? <MalafatMark size={16} /> : <LockIcon className="hp-banner-icon" />}
            <span>{t(malafatManaged ? 'hosted.profilePage.nameManagedInMalafat' : 'hosted.billing.gate.drawerNote')}</span>
          </p>
        )}
        <form id={FORM_ID} onSubmit={handleSubmit(onSubmit)} noValidate>
          <div className="form-group">
            <label className="form-label" htmlFor={`${FORM_ID}-name`}>
              {t('hosted.profiles.name')}
            </label>
            <input id={`${FORM_ID}-name`} className="input" dir="auto" autoComplete="off" aria-invalid={Boolean(formState.errors.name)} {...register('name')} />
            {fieldError('name')}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor={`${FORM_ID}-currency`}>
              {t(chooses ? 'hosted.profiles.defaultCurrency' : 'hosted.profiles.currency')}
            </label>
            <Select id={`${FORM_ID}-currency`} hint={t('hosted.profiles.currencyHintEdit')} {...register('defaultCurrency')}>
              {HOSTED_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </Select>
            {fieldError('defaultCurrency')}
          </div>

          {chooses && (
            <Controller
              name="alsoUse"
              control={control}
              render={({ field }) => <AlsoUseCurrencies defaultCurrency={values.defaultCurrency} value={field.value ?? []} onChange={field.onChange} />}
            />
          )}

          {opened.type === 'BUSINESS' && values.billTermDays !== undefined && (
            <div className="form-group">
              <label className="form-label" htmlFor={`${FORM_ID}-term-days`}>
                {t('hosted.profiles.billTermDays')}
              </label>
              <input id={`${FORM_ID}-term-days`} className="input" inputMode="numeric" dir="ltr" autoComplete="off" aria-invalid={Boolean(formState.errors.billTermDays)} {...register('billTermDays')} />
              {fieldError('billTermDays')}
            </div>
          )}

          {opened.type === 'BUSINESS' && values.owedVatIncluded !== undefined && (
            <div className="form-group">
              <label className="form-label" htmlFor={`${FORM_ID}-owed-vat`}>
                {t('hosted.profiles.owedVat')}
              </label>
              <Controller
                name="owedVatIncluded"
                control={control}
                render={({ field }) => (
                  <Select id={`${FORM_ID}-owed-vat`} value={field.value ? 'included' : 'before'} onChange={(e) => field.onChange(e.target.value === 'included')}>
                    <option value="before">{t('hosted.profiles.owedVatBefore')}</option>
                    <option value="included">{t('hosted.profiles.owedVatIncluded')}</option>
                  </Select>
                )}
              />
            </div>
          )}

          <dl className="hp-facts">
            <dt>{t('hosted.profiles.timezone')}</dt>
            <dd>
              <bdi dir="ltr">{opened.timezone}</bdi>
            </dd>
          </dl>

          <div className="form-group hp-type-group">
            <span className="form-label" id={`${FORM_ID}-type-label`}>
              {t('hosted.profiles.typeGroup')}
            </span>
            {typeLocked ? null : (
              <>
                <Controller
                  name="type"
                  control={control}
                  render={({ field }) => (
                    <ProfileTypeCards
                      name={`${FORM_ID}-type`}
                      value={field.value}
                      onChange={field.onChange}
                      labelledBy={`${FORM_ID}-type-label`}
                      // MUT-373: read live, not from the opened copy, so a co-owner added meanwhile locks it at once.
                      disabled={shared ? { value: 'PERSONAL' } : undefined}
                    />
                  )}
                />
              </>
            )}
          </div>
        </form>
        </ReadOnlyFields>
      )}
      {footer && <div className="hp-page-actions">{footer}</div>}
      {/* MUT-300: outside the form, so asking for firm features never submits or dirties it */}
    </>
  );
}
