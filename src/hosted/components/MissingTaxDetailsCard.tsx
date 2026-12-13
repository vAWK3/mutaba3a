import { useId, useState, type ChangeEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { getLocale, useLanguage, useT } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import { api, type HostedProfile, type IssuingSetup, type TaxIdentityIssuingField } from '../api/client';
import { CLOCK_24H } from '../format/dates';
import { setupKey } from '../data/issuingQueries';
import { fieldLabelKeyOf, fieldProblemOf, ownerNamesOf, reminderHolds, type TaxDetailsDraft, type TaxDetailsRole } from '../data/taxDetailsGap';
import type { TaxDetailsCardState } from '../data/useTaxDetailsCard';
import { useOnline } from '../data/useOnline';
import { BusinessTypeChoice } from './BusinessTypeChoice';
import { MissingMark } from './MissingMark';

/**
 * MUT-1856 (epic MUT-1401, ADR-541; wireframe A, picked by Basel 2026-12-12): a business profile issues nothing until its tax
 * details are whole. The card holds only the missing fields, at the top of the issue drawer. An owner or co-owner fills them
 * here; Issue writes them (`PUT /v1/profiles/{id}/tax-identity`, the one source of truth) and then issues, so nothing is
 * typed twice. A bookkeeper sees what is missing and who fills it, and may remind the owners (once a day per profile).
 */

/** The owner's or co-owner's card: only the missing fields, in the form's order. */
export function TaxDetailsFields({ state, busy }: { state: TaxDetailsCardState; busy: boolean }) {
  const t = useT();
  const ids = useId();
  const online = useOnline();
  const { fields, draft, flagged, problem } = state;
  const set = <K extends keyof TaxDetailsDraft>(key: K, value: TaxDetailsDraft[K]) => state.setDraft({ ...draft, [key]: value });
  const message = (field: TaxIdentityIssuingField): string | null => {
    const found = fieldProblemOf(field, draft);
    if (found === 'invalid') return t(field === 'idNumber' ? 'hosted.taxIdentity.errors.ID_NUMBER_INVALID' : 'hosted.taxIdentity.errors.TAX_ID_INVALID');
    if (found === 'empty' && flagged) return t('hosted.taxIdentity.neededToIssue');
    if (problem?.kind === 'field' && problem.field === field) return t(problem.key);
    return null;
  };
  const text = (field: 'legalName' | 'companyNumber' | 'idNumber') => {
    const error = message(field);
    const number = field !== 'legalName';
    const inputProps = {
      id: `${ids}-${field}`,
      autoComplete: 'off',
      value: draft[field],
      disabled: busy,
      onChange: (e: ChangeEvent<HTMLInputElement>) => set(field, e.target.value),
      'aria-invalid': error !== null || undefined,
      'aria-describedby': error ? `${ids}-${field}-error` : undefined,
      'data-testid': `tax-details-${field}`,
    };
    return (
      <div className="form-group" key={field}>
        <label className="form-label" htmlFor={`${ids}-${field}`}>
          {t(fieldLabelKeyOf(field))}
        </label>
        {number ? (
          <input
            {...inputProps}
            className="input hp-number-input"
            dir="ltr"
            inputMode="numeric"
          />
        ) : (
          <input {...inputProps} className="input" dir="auto" />
        )}
        {error && (
          <p className="form-error" id={`${ids}-${field}-error`} role="alert">
            {error}
          </p>
        )}
      </div>
    );
  };
  return (
    <>
      {fields.map((field) =>
        field === 'businessType' ? (
          <div key={field}>
            <BusinessTypeChoice name={`${ids}-type`} value={draft.businessType} onChange={(type) => set('businessType', type)} disabled={busy} />
            {message('businessType') && (
              <p className="form-error" role="alert">
                {message('businessType')}
              </p>
            )}
          </div>
        ) : (
          text(field)
        ),
      )}
      {problem?.kind === 'banner' && (
        <p className="form-error" role="alert">
          {t('hosted.taxIdentity.notSaved')}
        </p>
      )}
      {problem?.kind === 'conflict' && (
        <p className="form-error" role="alert">
          {t('hosted.taxIdentity.changedElsewhere')}
        </p>
      )}
      {!online && <p className="hp-muted">{t('hosted.taxIdentity.offline')}</p>}
    </>
  );
}

/** The card at the top of the issue drawer: the fields for an owner, the read-only list and Remind for a bookkeeper. */
export function MissingTaxDetailsCard({ profile, setup, role, state }: { profile: HostedProfile; setup: IssuingSetup; role: TaxDetailsRole; state: TaxDetailsCardState }) {
  const t = useT();
  const bookkeeper = role === 'bookkeeper';
  return (
    <section className="hp-banner hp-banner-warning hp-tax-details-card" aria-label={t('hosted.taxIdentity.title')} data-testid="tax-details-card" data-role={role}>
      <div className="hp-tax-details-body">
        <p className="hp-tax-details-title">
          <MissingMark size={20} />
          <b>{t('hosted.taxIdentity.title')}</b>
        </p>
        {bookkeeper ? <BookkeeperLines profile={profile} setup={setup} /> : <TaxDetailsFields state={state} busy={state.saving} />}
      </div>
    </section>
  );
}

function BookkeeperLines({ profile, setup }: { profile: HostedProfile; setup: IssuingSetup }) {
  const t = useT();
  const queryClient = useQueryClient();
  const online = useOnline();
  const { language } = useLanguage();
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sentAt, setSentAt] = useState<string | null>(null);
  const names = ownerNamesOf(profile);
  const missing = setup.taxIdentityFields ?? [];
  const remindedAt = sentAt ?? setup.ownerRemindedAt ?? null;
  const held = reminderHolds(remindedAt, Date.now());
  const time = remindedAt ? new Intl.DateTimeFormat(getLocale(language), { hour: '2-digit', minute: '2-digit', ...CLOCK_24H }).format(new Date(remindedAt)) : '';

  const remind = async () => {
    if (sending || !online) return;
    setSending(true);
    setFailed(false);
    try {
      const reminder = await api.remindTaxDetailsOwner(profile.id);
      setSentAt(reminder.remindedAt);
      void trackPortal('tax_details_owner_reminded', { missing_count: missing.length });
      void queryClient.invalidateQueries({ queryKey: setupKey(profile.id) });
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <p data-testid="tax-details-missing">{t('hosted.taxIdentity.missing', { items: missing.map((f) => t(fieldLabelKeyOf(f))).join(' · ') })}</p>
      {names.length > 0 && <p className="hp-muted">{t('hosted.taxIdentity.ownerFills', { names: names.join(' · ') })}</p>}
      {held ? (
        <p className="hp-muted" role="status" data-testid="tax-details-reminded">
          {t('hosted.taxIdentity.remindedAt', { time })}
        </p>
      ) : (
        <Button type="button" size="sm" variant="secondary" onClick={() => void remind()} isLoading={sending} keepLabelWhileLoading aria-disabled={!online || undefined} data-testid="tax-details-remind">
          {t('hosted.taxIdentity.remind')}
        </Button>
      )}
      {failed && (
        <p className="form-error" role="alert">
          {t('hosted.issue.failed')}
        </p>
      )}
    </>
  );
}
