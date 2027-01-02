import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { useT } from '../../lib/i18n/core';
import type { BusinessType, ProfileActivity, TaxIdentity, UpdateTaxIdentityRequest } from '../api/client';
import {
  ACTIVITY_CHOICES,
  BUSINESS_TYPES,
  asksTrack,
  draftOf,
  maskedId,
  numberErrorKey,
  patchOf,
  patchTakenBy,
  takesCompanyNumber,
  takesIdNumber,
  trackAfterTypeChange,
  withholdingUnusual,
  type IdentityDraft,
  type NumberField,
  type SaveProblem,
  type TrackChoice,
} from '../data/taxIdentityRules';
import { IDENTITY_GROUPS, addressFilled, groupOfGap, openGroupsOf, type AddressDraft, type IdentityGap, type IdentityGroup } from '../data/identityGroups';
import { IncomeTaxTrackChoice } from './BusinessTypeChoice';
import { IdentityFacts } from './IdentityFacts';
import { factRowsOf } from '../data/identityFactRows';

/**
 * MUT-1409 (epic MUT-1400): the registration fields of a business profile, one form for the owner's Business details and
 * the accountant's Full details (MUT-1412). Numbers and ids are shown LTR inside any direction. A field the other side
 * changed carries its label until the person opens the page (`changed`). The full ID number stays masked until Show,
 * an audited read (`reveal`); a masked number is never sent back. Validation is inline as the person types.
 *
 * MUT-1948 (Basel picked option B, 2026-12-14): read first, edit one group at a time. Four groups (name, business
 * type, numbers, address); each reads as fact rows with its own Edit; a group with a gap, or still empty, opens by
 * itself. One draft spans the groups, so a value typed under another type is kept when the type changes. One summary
 * line names what issuing still lacks. `editAll` (the accountant's Full details, which has its own Edit) opens every
 * group. The address (MUT-1964) is the profile's and is saved by the caller (`onSubmit`'s second argument).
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
  onSubmit: (patch: UpdateTaxIdentityRequest, address?: AddressDraft) => void;
  /** Something changed that Save would send (so Save can stay disabled until then). `prefill`: only the offered legal name, nothing typed. */
  onDirty?: (dirty: boolean, source?: 'prefill') => void;
  /** MUT-1948: whether a group is open (the footer shows Cancel and Save only then). */
  onEditingChange?: (editing: boolean) => void;
  /** MUT-1856: what issuing still needs (the setup's `taxIdentityFields` plus the address), for the summary and the groups that open by themselves. */
  gaps?: readonly IdentityGap[];
  /** MUT-1964: the profile's address, `null` while it has none; left out where the form has no address group. */
  address?: AddressDraft | null;
  /** MUT-1964 (D5): the profile's name, offered as the legal name while that is empty; unsaved until Save. */
  prefillName?: string;
  /** Every group open and no per-group Edit (the accountant's Full details). */
  editAll?: boolean;
}

const NUMBER_FIELDS: NumberField[] = ['companyNumber', 'idNumber', 'withholdingFileNumber', 'vatFileNumber'];

export function TaxIdentityForm({ formId, identity, changed, changedLabelKey, reveal, problem, busy, offline, onSubmit, onDirty, onEditingChange, gaps = [], address, prefillName, editAll = false }: TaxIdentityFormProps) {
  const t = useT();
  const ids = useId();
  const withAddress = address !== undefined;
  // MUT-2913: what the server says this person can't change here.
  const locked: ReadonlySet<string> = new Set(identity.setInMalafat ?? []);
  const read = draftOf(identity, null);
  const prefilled = prefillName !== undefined && prefillName.trim() !== '' && read.legalName === '' && !locked.has('legalName') ? prefillName.trim() : null;
  const [draft, setDraft] = useState<IdentityDraft>(() => (prefilled !== null ? { ...read, legalName: prefilled } : read));
  const savedAddress: AddressDraft = { line1: address?.line1 ?? '', city: address?.city ?? '' };
  const [addr, setAddr] = useState<AddressDraft>(savedAddress);
  const [tried, setTried] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [showVat, setShowVat] = useState(read.vatFileNumber !== '');
  const [open, setOpen] = useState<ReadonlySet<IdentityGroup>>(() => (editAll ? new Set(IDENTITY_GROUPS.filter((g) => g !== 'address' || withAddress)) : openGroupsOf(identity, { gaps, withAddress, address })));
  // The setup answers after the form is drawn: a gap it names opens its group too (adjusted while rendering, never closing one).
  const gapKey = gaps.join(',');
  const [seenGaps, setSeenGaps] = useState(gapKey);
  if (gapKey !== seenGaps) {
    setSeenGaps(gapKey);
    const wanted = gaps.map(groupOfGap).filter((g) => g !== 'address' || withAddress);
    if (!editAll && wanted.some((g) => !open.has(g))) setOpen(new Set([...open, ...wanted]));
  }
  const focusGroup = useRef<IdentityGroup | null>(null);
  const hasId = identity.idNumber !== null;
  const idMasked = hasId && revealed === null;
  const baseline: IdentityDraft = { ...read, idNumber: revealed ?? '' };
  const idRevealed = revealed !== null || !hasId;
  const patchFor = (next: IdentityDraft) => patchTakenBy(patchOf(baseline, next, { idRevealed }), next.businessType);
  const addressChanged = (next: AddressDraft) => withAddress && (next.line1.trim() !== savedAddress.line1.trim() || next.city.trim() !== savedAddress.city.trim());
  const dirtyOf = (next: IdentityDraft, nextAddr: AddressDraft) => Object.keys(patchFor(next)).length > 0 || addressChanged(nextAddr);
  const patch = patchFor(draft);

  // A pre-filled name is a change Save would send: the footer must know from the first render.
  const toldPrefill = useRef(false);
  useEffect(() => {
    if (toldPrefill.current || prefilled === null) return;
    toldPrefill.current = true;
    onDirty?.(true, 'prefill');
  }, [prefilled, onDirty]);

  const editing = open.size > 0;
  useEffect(() => {
    onEditingChange?.(editing);
  }, [editing, onEditingChange]);

  // Edit opens the group and puts the cursor in its first field.
  useEffect(() => {
    const group = focusGroup.current;
    if (!group) return;
    focusGroup.current = null;
    document.getElementById(`${ids}-group-${group}`)?.querySelector<HTMLElement>('input:not([type=radio]), select')?.focus();
  }, [open, ids]);

  const replace = (next: IdentityDraft) => {
    setDraft(next);
    onDirty?.(dirtyOf(next, addr));
  };
  const set = <K extends keyof IdentityDraft>(key: K, value: IdentityDraft[K]) => replace({ ...draft, [key]: value });
  const setAddress = (key: keyof AddressDraft, value: string) => {
    const next = { ...addr, [key]: value };
    setAddr(next);
    onDirty?.(dirtyOf(draft, next));
  };

  const addressBlocked = addressChanged(addr) && !addressFilled(addr);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || offline) return;
    setTried(true);
    if (Object.keys(patch).length === 0 && !addressChanged(addr)) return;
    if (NUMBER_FIELDS.some((f) => numberErrorKey(f, draft[f]) !== null)) return;
    if (addressBlocked) return;
    onSubmit(patch, addressChanged(addr) ? { line1: addr.line1.trim(), city: addr.city.trim() } : undefined);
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

  const text = (key: 'legalName' | 'tradeName', label: string, extra?: ReactNode) => (
    <div className="form-group">
      <label className="form-label" htmlFor={`${ids}-${key}`}>
        {label}
      </label>
      <input id={`${ids}-${key}`} className="input" dir="auto" autoComplete="off" value={draft[key]} readOnly={locked.has(key)} onChange={(e) => set(key, e.target.value)} aria-invalid={serverKey(key) !== null || undefined} />
      {serverKey(key) && <p className="form-error">{t(serverKey(key)!)}</p>}
      {extra}
    </div>
  );

  const number = (field: NumberField, label: string, opts: { readOnlyMask?: ReactNode } = {}) => {
    const value = draft[field];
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
            readOnly={locked.has(field)}
            onChange={(e) => set(field, e.target.value)}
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

  const showButton = (
    <Button type="button" variant="ghost" size="sm" onClick={() => void show()} aria-disabled={revealing || offline || undefined}>
      {t('hosted.taxIdentity.show')}
    </Button>
  );

  const fields = (group: IdentityGroup): ReactNode => {
    if (group === 'name') {
      return (
        <>
          {text('legalName', t('hosted.taxIdentity.legalName'), markFor('legalName'))}
          {text('tradeName', t('hosted.taxIdentity.tradeName'), markFor('tradeName'))}
        </>
      );
    }
    if (group === 'type') {
      return (
        <>
          <div className="form-group">
            <label className="form-label" htmlFor={`${ids}-type`}>
              {t('hosted.taxIdentity.type')}
            </label>
            <Select
              id={`${ids}-type`}
              value={draft.businessType}
              disabled={busy || locked.has('businessType')}
              onChange={(e) => {
                const type = e.target.value as BusinessType | '';
                replace({ ...draft, businessType: type, incomeTaxTrack: trackAfterTypeChange(type, draft.incomeTaxTrack) });
              }}
            >
              {draft.businessType === '' && <option value="">{t('hosted.taxIdentity.prompt.choose')}</option>}
              {BUSINESS_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`hosted.taxIdentity.types.${type}`)}
                </option>
              ))}
            </Select>
            {markFor('businessType')}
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
        </>
      );
    }
    if (group === 'numbers') {
      return (
        <>
          {takesCompanyNumber(draft.businessType) && (
            <>
              {number('companyNumber', t('hosted.taxIdentity.companyNumber'))}
              {markFor('companyNumber')}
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
                        {showButton}
                      </div>
                    ),
                  })
                : number('idNumber', t('hosted.taxIdentity.idNumber'))}
              {markFor('idNumber')}
            </>
          )}
          {number('withholdingFileNumber', t('hosted.taxIdentity.withholdingFile'))}
          {markFor('withholdingFileNumber')}
          {showVat ? (
            <>
              {number('vatFileNumber', t('hosted.taxIdentity.vatFile'))}
              {markFor('vatFileNumber')}
            </>
          ) : locked.has('vatFileNumber') ? null : (
            <div className="form-group">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowVat(true)}>
                {t('hosted.taxIdentity.diffVat')}
              </Button>
            </div>
          )}
        </>
      );
    }
    const required = t('hosted.invoicing.details.required');
    return (
      <>
        <div className="form-group">
          <label className="form-label" htmlFor={`${ids}-line1`}>
            {t('hosted.taxIdentity.street')}
          </label>
          <input id={`${ids}-line1`} className="input hp-street-input" dir="auto" autoComplete="off" maxLength={300} value={addr.line1} onChange={(e) => setAddress('line1', e.target.value)} aria-invalid={(tried && addressBlocked && addr.line1.trim() === '') || undefined} />
          {tried && addressBlocked && addr.line1.trim() === '' && <p className="form-error">{required}</p>}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${ids}-city`}>
            {t('hosted.taxIdentity.city')}
          </label>
          <input id={`${ids}-city`} className="input hp-city-input" dir="auto" autoComplete="off" maxLength={100} value={addr.city} onChange={(e) => setAddress('city', e.target.value)} aria-invalid={(tried && addressBlocked && addr.city.trim() === '') || undefined} />
          {tried && addressBlocked && addr.city.trim() === '' && <p className="form-error">{required}</p>}
        </div>
      </>
    );
  };

  // The one summary: what issuing still lacks, minus what the person has filled in since. Per-field errors stay on the field.
  const stillLacking = gaps.filter((gap) => {
    if (locked.has(gap)) return false;
    if (gap === 'legalName') return draft.legalName.trim() === '';
    if (gap === 'businessType') return draft.businessType === '';
    if (gap === 'companyNumber') return takesCompanyNumber(draft.businessType) && draft.companyNumber.trim() === '';
    if (gap === 'idNumber') return takesIdNumber(draft.businessType) && !hasId && draft.idNumber.trim() === '';
    return !addressFilled(addr);
  });
  const gapLabel = (gap: IdentityGap) => t(gap === 'businessType' ? 'hosted.taxIdentity.type' : gap === 'address' ? 'hosted.taxIdentity.groups.address' : `hosted.taxIdentity.${gap}`);

  const factContext = {
    t,
    identity,
    address: withAddress ? savedAddress : undefined,
    idShown: revealed,
    idExtra: showButton,
    changed,
    changedLabel: t(changedLabelKey),
  };
  const groups = IDENTITY_GROUPS.filter((g) => g !== 'address' || withAddress);
  const groupLabel = (g: IdentityGroup) => t(g === 'type' ? 'hosted.taxIdentity.type' : `hosted.taxIdentity.groups.${g}`);

  return (
    <form id={formId} onSubmit={submit} noValidate className="hp-tax-identity-form">
      {problem?.kind === 'banner' && (
        <p className="form-error" role="alert">
          {t('hosted.taxIdentity.notSaved')}
        </p>
      )}
      {locked.size > 0 && <p className="hp-muted">{`${[t('hosted.taxIdentity.legalName'), t('hosted.taxIdentity.type'), t('hosted.taxIdentity.groups.numbers')].join(' · ')}: ${t('hosted.malafat.managed')}`}</p>}
      {stillLacking.length > 0 && (
        <p className="hp-identity-summary" role="status" data-testid="identity-summary">
          {t('hosted.taxIdentity.missingSummary', { items: stillLacking.map(gapLabel).join(' · ') })}
        </p>
      )}
      {groups.map((group) => {
        const isOpen = open.has(group);
        return (
          <section key={group} className="hp-identity-group" id={`${ids}-group-${group}`} aria-labelledby={`${ids}-group-${group}-title`} data-testid={`identity-group-${group}`}>
            <div className="hp-identity-group-head">
              <h3 className="hp-identity-group-title" id={`${ids}-group-${group}-title`}>
                {groupLabel(group)}
              </h3>
              {!isOpen && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`${t('hosted.client.business.edit')} ${groupLabel(group)}`}
                  onClick={() => {
                    focusGroup.current = group;
                    setOpen(new Set([...open, group]));
                  }}
                >
                  {t('hosted.client.business.edit')}
                </Button>
              )}
            </div>
            {isOpen ? <div className="hp-identity-fields">{fields(group)}</div> : <IdentityFacts rows={factRowsOf(group, factContext)} />}
          </section>
        );
      })}
    </form>
  );
}
