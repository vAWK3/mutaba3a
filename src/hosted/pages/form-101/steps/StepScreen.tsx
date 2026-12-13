import { useEffect, useRef } from 'react';
import { CarriedOverIcon, CarriedOverRtlIcon } from '../../../../components/icons/generated';
import type { Language } from '../../../../lib/i18n/types';
import { useOptionalDirection } from '../../../../lib/i18n/core';
import { fieldLabel } from '../form101Labels';
import { stepName } from '../form101Flow';
import { FORM_101_FIELDS, STEP_LETTER, STEP_PARTS, isDrawn, type FieldSpec, type Form101Data, type RuleContext, type StepId } from '../form101Rules';
import { AttachmentRows, type Slot, type SlotState } from './AttachmentRows';
import { Control, RowsEditor, type Problems } from './FieldControls';

type T = (key: string, vars?: Record<string, string | number>) => string;

/**
 * MUT-1904: one part of the form on one screen (stepper B). The heading is the part's name with its Hebrew letter muted
 * beside it; a carried part (ב, ג, ו) has the carried-over icon with its label as the accessible name. The fields come
 * from the rules table; what the table forbids is not drawn.
 */

export function StepScreen({ step, data, ctx, problems, groupProblems, language, t, carried, carriedYear, slots, attached, reusable, slotStates, missingSlots, onChange, onRows, onBlur, onPick, onReuse }: {
  step: StepId;
  data: Form101Data;
  ctx: RuleContext;
  problems: Problems;
  groupProblems: readonly string[];
  language: Language;
  t: T;
  carried: boolean;
  carriedYear: number;
  slots: readonly Slot[];
  attached: ReadonlySet<string>;
  reusable: ReadonlySet<string>;
  slotStates: Readonly<Record<string, SlotState>>;
  missingSlots: ReadonlySet<string>;
  onChange: (path: string, value: unknown) => void;
  onRows: (parent: string, rows: Array<Record<string, unknown>>) => void;
  onBlur: () => void;
  onPick: (slot: Slot, file: File | undefined) => void;
  onReuse: (kind: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const rtl = useOptionalDirection() === 'rtl';
  // The new part's heading takes focus so a screen reader announces it (ux.md E2).
  useEffect(() => heading.current?.focus(), [step]);

  const parts = STEP_PARTS[step];
  const Carried = rtl ? CarriedOverRtlIcon : CarriedOverIcon;
  return (
    <section className="f101-step" aria-labelledby="f101-step-title">
      <h2 id="f101-step-title" ref={heading} tabIndex={-1} className="f101-step-title">
        {stepName(step, t)}
        <span className="f101-step-ref" lang="he">{STEP_LETTER[step]}</span>
        {carried && <span className="f101-carried" role="img" aria-label={t('hosted.form101.carriedFrom', { year: carriedYear })} title={t('hosted.form101.carriedFrom', { year: carriedYear })}><Carried size={18} /></span>}
      </h2>
      {parts.map((part) => (
        <div key={part} className="f101-part">
          {step === 'DE' && part === 'E' && <h3 className="f101-subtitle">{t('hosted.form101.steps.otherIncome')}</h3>}
          {FORM_101_FIELDS.filter((spec) => spec.part === part && !spec.derivedFrom && !spec.key.includes('[]')).map((spec) => (
            <FieldOrRows key={spec.key} spec={spec} data={data} ctx={ctx} problems={problems} language={language} t={t} onChange={onChange} onRows={onRows} onBlur={onBlur} />
          ))}
        </div>
      ))}
      {groupProblems.length > 0 && (
        <p className="hp-field-error" role="alert">
          {groupProblems.map((g) => fieldLabel(g, language)).join(' · ')}: {t('hosted.form101.required')}
        </p>
      )}
      <AttachmentRows slots={slots} attached={attached} reusable={reusable} states={slotStates} missing={missingSlots} language={language} t={t} onPick={onPick} onReuse={onReuse} />
    </section>
  );
}

function FieldOrRows({ spec, data, ctx, problems, language, t, onChange, onRows, onBlur }: {
  spec: FieldSpec;
  data: Form101Data;
  ctx: RuleContext;
  problems: Problems;
  language: Language;
  t: T;
  onChange: (path: string, value: unknown) => void;
  onRows: (parent: string, rows: Array<Record<string, unknown>>) => void;
  onBlur: () => void;
}) {
  if (!isDrawn(spec, data, ctx)) return null;
  const value = spec.key.split('.').reduce<unknown>((at, part) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[part] : undefined), data);
  if (spec.type === 'rows') {
    const rows = Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];
    const add = spec.key === 'children' ? t('hosted.form101.addChild') : t('hosted.form101.addIncome');
    return <RowsEditor parent={spec.key} rows={rows} data={data} ctx={ctx} problems={problems} language={language} t={t} addLabel={add} onChange={onChange} onRows={(next) => onRows(spec.key, next)} onBlur={onBlur} />;
  }
  return <Control spec={spec} path={spec.key} value={value} data={data} ctx={ctx} row={0} problems={problems} language={language} t={t} onChange={onChange} onBlur={onBlur} />;
}
