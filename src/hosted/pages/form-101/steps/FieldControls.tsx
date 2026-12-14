import { Fragment, type ChangeEvent } from 'react';
import { Input } from '../../../../components/ui/Input';
import { Button } from '../../../../components/ui/Button';
import type { Language } from '../../../../lib/i18n/types';
import { fieldLabel, optionLabel } from '../form101Labels';
import { fieldId } from '../form101Flow';
import { isDrawn, rowFieldsOf, toNumber, type FieldSpec, type Form101Data, type RuleContext } from '../form101Rules';

/**
 * MUT-1904: one control per field of the rules table, picked by the field's type. Fields the table forbids are not
 * drawn at all (never drawn and then disabled); a mandatory yes/no is two choices (an unset boolean is a state a
 * checkbox cannot show), an optional one is a tick. Errors sit under their field (`aria-describedby`).
 */
type T = (key: string, vars?: Record<string, string | number>) => string;

export interface Problems {
  /** Concrete paths (`children[0].name`) with a problem, by kind. */
  missing: ReadonlySet<string>;
  invalid: ReadonlySet<string>;
}

interface ControlProps {
  spec: FieldSpec;
  /** The concrete path (`employee.firstName`, `children[1].name`). */
  path: string;
  value: unknown;
  data: Form101Data;
  ctx: RuleContext;
  row: number;
  problems: Problems;
  language: Language;
  t: T;
  onChange: (path: string, value: unknown) => void;
  onBlur: () => void;
}


const INPUT_MODE: Partial<Record<FieldSpec['type'], 'numeric' | 'tel' | 'email' | 'decimal'>> = { 'il-id': 'numeric', phone: 'tel', email: 'email', count: 'numeric', amount: 'decimal' };
const LTR_TYPES: ReadonlySet<FieldSpec['type']> = new Set(['il-id', 'passport', 'phone', 'email', 'count', 'amount']);

function errorOf(path: string, problems: Problems, t: T): string | undefined {
  if (problems.missing.has(path)) return t('hosted.form101.required');
  if (problems.invalid.has(path)) return t('hosted.form101.invalid');
  return undefined;
}

export function Control(props: ControlProps) {
  const { spec, path, value, data, ctx, row, problems, language, t, onChange, onBlur } = props;
  const label = fieldLabel(spec.key, language);
  const error = errorOf(path, problems, t);
  const id = fieldId(path);

  if (spec.type === 'boolean') {
    const asked = spec.presence !== 'optional';
    if (!asked) {
      return (
        <label className="f101-check" htmlFor={id}>
          <input id={id} type="checkbox" checked={value === true} onChange={(e) => { onChange(path, e.target.checked ? true : undefined); onBlur(); }} />
          <span>{label}</span>
        </label>
      );
    }
    return (
      <fieldset className="f101-choice" aria-describedby={error ? `${id}-error` : undefined}>
        <legend>{label}</legend>
        <div className="f101-choice-row">
          {[true, false].map((answer) => (
            <label key={String(answer)} className={`f101-radio${value === answer ? ' f101-radio-on' : ''}`}>
              <input type="radio" name={id} id={answer ? id : undefined} checked={value === answer} aria-invalid={Boolean(error) || undefined} onChange={() => { onChange(path, answer); onBlur(); }} />
              <span>{t(answer ? 'hosted.form101.yes' : 'hosted.form101.no')}</span>
            </label>
          ))}
        </div>
        {error && <p id={`${id}-error`} className="hp-field-error" role="alert">{error}</p>}
      </fieldset>
    );
  }

  if (spec.type === 'enum' || spec.type === 'enum[]') {
    const multi = spec.type === 'enum[]';
    const forced = spec.only?.when(data, ctx, row) ? String(spec.only.value) : null;
    const options = (spec.values ?? []).filter((v) => forced === null || v === forced);
    const chosen = multi ? ((value as string[] | undefined) ?? []) : [];
    return (
      <fieldset className="f101-choice" aria-describedby={error ? `${id}-error` : undefined}>
        <legend>{label}</legend>
        <div className="f101-choice-list">
          {options.map((option, i) => {
            const on = multi ? chosen.includes(option) : value === option;
            return (
              <label key={option} className={`f101-radio${on ? ' f101-radio-on' : ''}`}>
                <input
                  type={multi ? 'checkbox' : 'radio'}
                  name={id}
                  id={i === 0 ? id : undefined}
                  checked={on}
                  aria-invalid={Boolean(error) || undefined}
                  onChange={() => {
                    if (multi) onChange(path, on ? chosen.filter((c) => c !== option) : [...chosen, option]);
                    else onChange(path, option);
                    onBlur();
                  }}
                />
                <span>{optionLabel(spec.key, option, language)}</span>
              </label>
            );
          })}
        </div>
        {!multi && value !== undefined && spec.presence !== 'mandatory' && forced === null && (
          <button type="button" className="hp-link-button" onClick={() => { onChange(path, undefined); onBlur(); }}>{t('hosted.form101.clear')}</button>
        )}
        {error && <p id={`${id}-error`} className="hp-field-error" role="alert">{error}</p>}
      </fieldset>
    );
  }

  const text = value === undefined || value === null ? '' : String(value);
  const numeric = spec.type === 'count' || spec.type === 'amount';
  const inputProps = {
    id,
    label,
    type: (spec.type === 'date' ? 'date' : spec.type === 'email' ? 'email' : 'text') as 'date' | 'email' | 'text',
    inputMode: INPUT_MODE[spec.type],
    autoComplete: 'off',
    value: text,
    error,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      if (numeric) onChange(path, raw === '' || Number.isNaN(toNumber(raw)) ? undefined : toNumber(raw));
      else onChange(path, spec.type === 'passport' ? raw.toUpperCase() : raw);
    },
    onBlur,
  };
  return LTR_TYPES.has(spec.type) ? <Input {...inputProps} dir="ltr" /> : <Input {...inputProps} />;
}

/** The fields of one repeated part (children, the other incomes of part ט): a block per row, add and remove. */
export function RowsEditor({ parent, rows, data, ctx, problems, language, t, addLabel, onChange, onRows, onBlur }: {
  parent: string;
  rows: ReadonlyArray<Record<string, unknown>>;
  data: Form101Data;
  ctx: RuleContext;
  problems: Problems;
  language: Language;
  t: T;
  addLabel: string;
  onChange: (path: string, value: unknown) => void;
  onRows: (rows: Array<Record<string, unknown>>) => void;
  onBlur: () => void;
}) {
  const fields = rowFieldsOf(parent);
  return (
    <div className="f101-rows">
      {rows.map((current, i) => (
        <section key={i} className="f101-row" aria-label={`${fieldLabel(parent, language)} ${i + 1}`}>
          {fields.map((spec) => {
            if (!isDrawn(spec, data, ctx, i)) return <Fragment key={spec.key} />;
            const path = `${parent}[${i}].${spec.key.slice(parent.length + 3)}`;
            return <Control key={spec.key} spec={spec} path={path} value={current[spec.key.slice(parent.length + 3)]} data={data} ctx={ctx} row={i} problems={problems} language={language} t={t} onChange={onChange} onBlur={onBlur} />;
          })}
          <button type="button" className="hp-link-button" onClick={() => { onRows(rows.filter((_, at) => at !== i)); onBlur(); }}>{t('hosted.form101.remove')}</button>
        </section>
      ))}
      <Button variant="secondary" onClick={() => onRows([...rows, {}])}>{addLabel}</Button>
    </div>
  );
}
