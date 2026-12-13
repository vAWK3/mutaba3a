import { useEffect, useRef } from 'react';
import { Button } from '../../../../components/ui/Button';
import { Input } from '../../../../components/ui/Input';
import { FileIcon } from '../../../../components/icons/generated';
import type { Language } from '../../../../lib/i18n/types';
import { declarationText } from '../../../../../server/src/payroll/form101/declaration-text';
import { DECLARATION_AID, fieldLabel, optionLabel } from '../form101Labels';
import { clock, formDay, longDay } from '../form101Format';
import { FORM_101_FIELDS, STEP_LETTER, STEP_PARTS, isDrawn, pathValue, toInt, type Form101Data, type RuleContext, type StepId } from '../form101Rules';
import { stepName } from '../form101Flow';

type T = (key: string, vars?: Record<string, string | number>) => string;

/**
 * MUT-1904 (ux.md §4 E3): part י. The produced-at line, the whole form inline with "Edit" per part (the rule says the
 * form is shown before the employee confirms, and a link can be skipped), the declaration in Hebrew exactly as the Tax
 * Authority words it in every UI language with the Arabic or English aid beneath, marked as an aid; the tick, the
 * password again, Send. Pressing Send with the tick or the password missing shows the error inline; the button is live.
 */
export function DeclarationStep({ employerName, data, ctx, steps, language, t, now, tick, password, tickError, passwordError, busy, problemLine, onTick, onPassword, onEdit, onSend, onRetry }: {
  employerName: string;
  data: Form101Data;
  ctx: RuleContext;
  steps: readonly StepId[];
  language: Language;
  t: T;
  now: Date;
  tick: boolean;
  password: string;
  tickError: boolean;
  passwordError: string | null;
  busy: boolean;
  problemLine: string | null;
  onTick: (on: boolean) => void;
  onPassword: (value: string) => void;
  onEdit: (step: StepId) => void;
  onSend: () => void;
  onRetry: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const stamp = now.toISOString();
  const aid = language === 'he' ? null : DECLARATION_AID[language].replace('{employer}', employerName);
  return (
    <section className="f101-step" aria-labelledby="f101-step-title">
      <h2 id="f101-step-title" ref={heading} tabIndex={-1} className="f101-step-title">
        {stepName('J', t)}
        <span className="f101-step-ref" lang="he">{STEP_LETTER.J}</span>
      </h2>
      <p className="f101-produced">{t('hosted.form101.producedAt', { date: longDay(stamp, language), time: clock(stamp, language) })}</p>
      <div className="f101-render" role="region" aria-label={t('hosted.form101.wholeForm')}>
        <FileIcon size={16} />
        {steps.filter((s) => s !== 'J').map((step) => (
          <article key={step} className="f101-render-part">
            <header>
              <h3>{stepName(step, t)} <span className="f101-step-ref" lang="he">{STEP_LETTER[step]}</span></h3>
              <button type="button" className="hp-link-button" onClick={() => onEdit(step)}>{t('hosted.form101.edit')}</button>
            </header>
            <RenderedPart step={step} data={data} ctx={ctx} language={language} />
          </article>
        ))}
      </div>
      <div className="f101-declaration">
        <p className="f101-declaration-he" lang="he" dir="rtl" data-testid="declaration-he">{declarationText(employerName)}</p>
        {aid && (
          <div className="f101-aid">
            <p className="f101-aid-label">{t('hosted.form101.aidLabel')}</p>
            <p dir="auto">{aid}</p>
          </div>
        )}
      </div>
      <label className="f101-check" htmlFor="f101-tick">
        <input id="f101-tick" type="checkbox" checked={tick} aria-invalid={tickError || undefined} aria-describedby={tickError ? 'f101-tick-error' : undefined} onChange={(e) => onTick(e.target.checked)} />
        <span>{t('hosted.form101.declarationTick')}</span>
      </label>
      {tickError && <p id="f101-tick-error" className="hp-field-error" role="alert">{t('hosted.form101.tickMissing')}</p>}
      <Input id="f101-password-again" type="password" label={t('hosted.form101.passwordAgain')} autoComplete="current-password" dir="ltr" value={password} error={passwordError ?? undefined} onChange={(e) => onPassword(e.target.value)} />
      {problemLine && (
        <p className="hp-field-error" role="alert">
          {problemLine}
          {' '}
          <button type="button" className="hp-link-button" onClick={onRetry}>{t('hosted.form101.retry')}</button>
        </p>
      )}
      <Button variant="primary" size="lg" isLoading={busy} keepLabelWhileLoading onClick={onSend}>{t('hosted.form101.send')}</Button>
    </section>
  );
}

/** The part's answers as the form would print them: label and value, only what was filled. */
function RenderedPart({ step, data, ctx, language }: { step: StepId; data: Form101Data; ctx: RuleContext; language: Language }) {
  const rows: Array<{ label: string; value: string }> = [];
  for (const part of STEP_PARTS[step]) {
    for (const spec of FORM_101_FIELDS.filter((f) => f.part === part && !f.derivedFrom)) {
      if (spec.type === 'rows') continue;
      const keys = spec.key.includes('[]') ? rowKeys(spec.key, data) : [spec.key];
      for (const path of keys) {
        const { index } = rowOf(path);
        if (!isDrawn(spec, data, ctx, index)) continue;
        const raw = pathValue(data, path);
        if (raw === undefined || raw === null || raw === '' || raw === false) continue;
        rows.push({ label: fieldLabel(spec.key, language) + (index > 0 || spec.key.includes('[]') ? ` ${index + 1}` : ''), value: show(spec.key, spec.type, raw, language) });
      }
    }
  }
  if (rows.length === 0) return <p className="f101-render-empty">—</p>;
  return (
    <dl className="f101-render-list">
      {rows.map((r, i) => (
        <div key={`${r.label}-${i}`}>
          <dt>{r.label}</dt>
          <dd dir="auto">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function rowKeys(key: string, data: Form101Data): string[] {
  const at = key.indexOf('[].');
  const list = pathValue(data, key.slice(0, at));
  return Array.isArray(list) ? list.map((_, i) => `${key.slice(0, at)}[${i}].${key.slice(at + 3)}`) : [];
}

function rowOf(path: string): { index: number } {
  const m = /\[(\d+)\]/.exec(path);
  return { index: m ? toInt(m[1]!) : 0 };
}

function show(key: string, type: string, raw: unknown, language: Language): string {
  if (raw === true) return '✓';
  if (type === 'date' && typeof raw === 'string') return formDay(raw, language);
  if (Array.isArray(raw)) return raw.map((v) => optionLabel(key, String(v), language)).join(', ');
  if (type === 'enum' && typeof raw === 'string') return optionLabel(key, raw, language);
  return String(raw);
}
