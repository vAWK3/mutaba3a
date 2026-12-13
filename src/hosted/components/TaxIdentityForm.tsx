import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { useT } from '../../lib/i18n/core';
import type { BusinessType, ProfileActivity, TaxIdentity, UpdateTaxIdentityRequest } from '../api/client';
import {
  ACTIVITY_CHOICES,
  asksTrack,
  draftOf,
  maskedId,
  numberErrorKey,
  patchOf,
  takesCompanyNumber,
  takesIdNumber,
  trackAfterTypeChange,
  withholdingUnusual,
  type IdentityDraft,
  type NumberField,
  type SaveProblem,
  type TrackChoice,
} from '../data/taxIdentityRules';
import { BusinessTypeChoice, IncomeTaxTrackChoice } from './BusinessTypeChoice';

/**
 * MUT-1409 (epic MUT-1400): the registration fields of a business profile, one form for the owner's Business details and
 * the accountant's Full details (MUT-1412). Numbers and ids are shown LTR inside any direction. A field the other side
 * changed carries its label until the person opens the page (`changed`). The full ID number stays masked until Show,
 * an audited read (`reveal`); a masked number is never sent back. Validation is inline as the person types.
 */

export interface TaxIdentityFormProps {
  formId: string;
  identity: TaxIdentity;
  /** The registration fields the other party changed, and the label that says so. */
  changed: ReadonlySet<string>;
  changedLabelKey: string;
  reveal: () => Promise<string | null>;
  /** A refusal from the last save: an inline message under its field, or a conflict. */
  problem: SaveProblem | null;
  busy: boolean;
  offline: boolean;
  onSubmit: (patch: UpdateTaxIdentityRequest) => void;
  /** The patch has something to save (so Save can stay disabled until then). */
  onDirty?: (dirty: boolean) => void;
  /** MUT-1856: the fields issuing still needs (the setup's `taxIdentityFields`); each one still empty carries «needed to issue». */
  needed?: ReadonlySet<string>;
}

export function TaxIdentityForm({ formId, identity, changed, changedLabelKey, reveal, problem, busy, offline, onSubmit, onDirty, needed }: TaxIdentityFormProps) {
  const t = useT();
  const ids = useId();
  const read = draftOf(identity, null);
  const [draft, setDraft] = useState<IdentityDraft>(read);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [showVat, setShowVat] = useState(read.vatFileNumber !== '');
  const hasId = identity.idNumber !== null;
  const idMasked = hasId && revealed === null;
  const baseline: IdentityDraft = { ...read, idNumber: revealed ?? '' };
  const patch = patchOf(baseline, draft, { idRevealed: revealed !== null || !hasId });

  const replace = (next: IdentityDraft) => {
    setDraft(next);
    onDirty?.(Object.keys(patchOf(baseline, next, { idRevealed: revealed !== null || !hasId })).length > 0);
  };
  const set = <K extends keyof IdentityDraft>(key: K, value: IdentityDraft[K]) => replace({ ...draft, [key]: value });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || offline) return;
    if (Object.keys(patch).length === 0) return;
    if ((['companyNumber', 'idNumber', 'withholdingFileNumber', 'vatFileNumber'] as NumberField[]).some((f) => numberErrorKey(f, draft[f]) !== null)) return;
    onSubmit(patch);
  };

  const show = async () => {
    if (revealing || offline) return;
    setRevealing(true);
    try {
      const full = await reveal();
      setRevealed(full ?? '');
      setDraft((d) => ({ ...d, idNumber: full ?? '' }));
    } finally {
      setRevealing(false);
    }
  };

  const serverKey = (field: string) => (problem?.kind === 'field' && problem.field === field ? problem.key : null);
  const markFor = (...fields: string[]) =>
    fields.some((f) => changed.has(f)) ? (
      <span className="hp-changed-mark" data-testid={`changed-${fields[0]}`}>
        {t(changedLabelKey)}
      </span>
    ) : null;

  const neededMark = (field: string, empty: boolean) =>
    needed?.has(field) && empty ? (
      <span className="hp-changed-mark" data-testid={`needed-${field}`}>
        {t('hosted.taxIdentity.neededToIssue')}
      </span>
    ) : null;

  const text = (key: 'legalName' | 'tradeName', label: string, extra?: ReactNode) => (
    <div className="form-group">
      <label className="form-label" htmlFor={`${ids}-${key}`}>
        {label}
      </label>
      <input id={`${ids}-${key}`} className="input" dir="auto" autoComplete="off" value={draft[key]} onChange={(e) => set(key, e.target.value)} aria-invalid={serverKey(key) !== null || undefined} />
      {serverKey(key) && <p className="form-error">{t(serverKey(key)!)}</p>}
      {extra}
    </div>
  );

  const number = (field: NumberField, label: string, opts: { value?: string; onChange?: (v: string) => void; readOnlyMask?: ReactNode } = {}) => {
    const value = opts.value ?? draft[field];
    const inline = numberErrorKey(field, value);
    const key = inline ?? serverKey(field);
    return (
      <div className="form-group">
        <label className="form-label" htmlFor={`${ids}-${field}`}>
          {label}
        </label>
        {opts.readOnlyMask ?? (
          <input
            id={`${ids}-${field}`}
            className="input hp-number-input"
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            value={value}
            onChange={(e) => (opts.onChange ?? ((v: string) => set(field, v)))(e.target.value)}
            aria-invalid={key !== null || undefined}
            aria-describedby={key ? `${ids}-${field}-error` : undefined}
          />
        )}
        {key && (
          <p className="form-error" id={`${ids}-${field}-error`}>
            {t(key)}
          </p>
        )}
        {field === 'withholdingFileNumber' && inline === null && key === null && withholdingUnusual(value) && <p className="hp-muted">{t('hosted.taxIdentity.errors.unusual')}</p>}
      </div>
    );
  };

  return (
    <form id={formId} onSubmit={submit} noValidate className="hp-tax-identity-form">
      {problem?.kind === 'banner' && (
        <p className="form-error" role="alert">
          {t('hosted.taxIdentity.notSaved')}
        </p>
      )}
      {text('legalName', t('hosted.taxIdentity.legalName'), <>{markFor('legalName')}{neededMark('legalName', draft.legalName.trim() === '')}</>)}
      {text('tradeName', t('hosted.taxIdentity.tradeName'))}
      <div>
        <BusinessTypeChoice
          name={`${ids}-type`}
          value={draft.businessType}
          onChange={(type: BusinessType) => replace({ ...draft, businessType: type, incomeTaxTrack: trackAfterTypeChange(type, draft.incomeTaxTrack) })}
          disabled={busy}
        />
        {markFor('businessType')}
        {neededMark('businessType', draft.businessType === '')}
        {serverKey('businessType') && <p className="form-error">{t(serverKey('businessType')!)}</p>}
      </div>
      {asksTrack(draft.businessType || null) && (
        <div>
          <IncomeTaxTrackChoice name={`${ids}-track`} value={draft.incomeTaxTrack} onChange={(track: TrackChoice) => set('incomeTaxTrack', track)} disabled={busy} />
          {markFor('incomeTaxTrack')}
          {serverKey('incomeTaxTrack') && <p className="form-error">{t(serverKey('incomeTaxTrack')!)}</p>}
        </div>
      )}
      <div className="form-group">
        <label className="form-label" htmlFor={`${ids}-activity`}>
          {t('hosted.taxIdentity.activity.label')}
        </label>
        <Select id={`${ids}-activity`} value={draft.activity} disabled={busy} onChange={(e) => set('activity', e.target.value as ProfileActivity)}>
          {ACTIVITY_CHOICES.map((choice) => (
            <option key={choice} value={choice}>
              {t(`hosted.taxIdentity.activity.${choice}`)}
            </option>
          ))}
        </Select>
        {markFor('activity')}
      </div>
      {takesCompanyNumber(draft.businessType) && (
        <>
          {number('companyNumber', t('hosted.taxIdentity.companyNumber'))}
          {markFor('companyNumber')}
          {neededMark('companyNumber', draft.companyNumber.trim() === '')}
        </>
      )}
      {takesIdNumber(draft.businessType) && (
        <>
          {idMasked
            ? number('idNumber', t('hosted.taxIdentity.idNumber'), {
                readOnlyMask: (
                  <div className="hp-id-mask">
                    <bdi dir="ltr" className="hp-number">
                      {maskedId(identity.idNumber?.last4 ?? null)}
                    </bdi>
                    <Button type="button" variant="ghost" size="sm" onClick={() => void show()} aria-disabled={revealing || offline || undefined}>
                      {t('hosted.taxIdentity.show')}
                    </Button>
                  </div>
                ),
              })
            : number('idNumber', t('hosted.taxIdentity.idNumber'))}
          {markFor('idNumber')}
          {neededMark('idNumber', !hasId && draft.idNumber.trim() === '')}
        </>
      )}
      {number('withholdingFileNumber', t('hosted.taxIdentity.withholdingFile'))}
      {markFor('withholdingFileNumber')}
      {showVat ? (
        <>
          {number('vatFileNumber', t('hosted.taxIdentity.vatFile'))}
          {markFor('vatFileNumber')}
        </>
      ) : (
        <div className="form-group">
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowVat(true)}>
            {t('hosted.taxIdentity.diffVat')}
          </Button>
        </div>
      )}
    </form>
  );
}
