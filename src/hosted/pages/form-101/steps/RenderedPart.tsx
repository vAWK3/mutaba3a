import type { Language } from '../../../../lib/i18n/types';
import { formDay } from '../form101Format';
import { fieldLabel, optionLabel } from '../form101Labels';
import { FORM_101_FIELDS, STEP_PARTS, isDrawn, pathValue, toInt, type Form101Data, type RuleContext, type StepId } from '../form101Rules';

/** The part's answers as the form would print them: label and value, only what was filled. */
export function RenderedPart({ step, data, ctx, language }: { step: StepId; data: Form101Data; ctx: RuleContext; language: Language }) {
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
