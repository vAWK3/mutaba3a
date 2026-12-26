import { describe, expect, it } from 'vitest';
import { FSI, PDI, fill, variablesUsed } from '../fill.js';
import { tokenNamesOf, unknownTokensOf } from '../variables.js';

const iso = (s: string) => `${FSI}${s}${PDI}`;

describe('fill (MUT-980)', () => {
  it('fills every variable present, each isolated for bidi', () => {
    const r = fill('Hi {{clientName}}, {{businessName}} owes nothing. From {{accountantName}} at {{officeName}}: {{vatPeriod}} by {{vatDueDate}}.', {
      clientName: 'Sami', businessName: 'Sami Design', accountantName: 'Dana', officeName: 'Dana & Co', vatPeriod: 'September - October', vatDueDate: '15 November',
    });
    expect(r.missing).toEqual([]);
    expect(r.text).toBe(`Hi ${iso('Sami')}, ${iso('Sami Design')} owes nothing. From ${iso('Dana')} at ${iso('Dana & Co')}: ${iso('September - October')} by ${iso('15 November')}.`);
    expect(r.text).not.toContain('{{');
  });

  it('drops a missing variable with the one space before it (the words around it stay), and reports it', () => {
    const r = fill('Please send the receipts for {{vatPeriod}} by {{vatDueDate}}.', { vatPeriod: 'October', vatDueDate: null });
    expect(r.text).toBe(`Please send the receipts for ${iso('October')} by.`);
    expect(r.missing).toEqual(['vatDueDate']);
  });

  it('drops an empty or blank value the same way', () => {
    expect(fill('Hello {{clientName}}!', { clientName: '   ' })).toEqual({ text: 'Hello!', missing: ['clientName'] });
    expect(fill('Hello {{clientName}}!', { clientName: '' }).missing).toEqual(['clientName']);
    expect(fill('Hello {{clientName}}!', {}).missing).toEqual(['clientName']);
  });

  it('drops the comma before a missing variable (English and Arabic)', () => {
    expect(fill('Best, {{officeName}}', { officeName: null }).text).toBe('Best');
    expect(fill('مع التحية، {{officeName}}', { officeName: null }).text).toBe('مع التحية');
    expect(fill('مرحبا {{clientName}}، أرسل لي الفواتير.', { clientName: null }).text).toBe('مرحبا، أرسل لي الفواتير.');
  });

  it('drops a leading missing variable with the space after it', () => {
    expect(fill('{{officeName}} is closed on Sunday.', { officeName: null }).text).toBe('is closed on Sunday.');
  });

  it('drops an unknown variable silently (not in missing) and never leaves {{ }}', () => {
    const r = fill('Hi {{clientName}} {{secret}} and {{ }} and {{}} end {{ clientName', { clientName: 'Sami' });
    expect(r.text).not.toMatch(/\{\{|\}\}/);
    expect(r.missing).toEqual([]);
    expect(r.text.startsWith(`Hi ${iso('Sami')}`)).toBe(true);
  });

  it('reports each missing variable once, in order of first use', () => {
    expect(fill('{{vatDueDate}} {{clientName}} {{vatDueDate}}', {}).missing).toEqual(['vatDueDate', 'clientName']);
  });

  it('a body that is only a variable', () => {
    expect(fill('{{clientName}}', { clientName: 'Sami' })).toEqual({ text: iso('Sami'), missing: [] });
    expect(fill('{{clientName}}', {})).toEqual({ text: '', missing: ['clientName'] });
  });

  it('Arabic text with a Latin business name keeps the sentence in order (isolates around the name)', () => {
    const r = fill('مرحبًا {{clientName}}، تنقصني بعض المستندات لـ{{businessName}}. افتح التطبيق وأرسلها لي.', { clientName: 'سامي', businessName: 'Sami Design Studio' });
    expect(r.text).toBe(`مرحبًا ${iso('سامي')}، تنقصني بعض المستندات لـ${iso('Sami Design Studio')}. افتح التطبيق وأرسلها لي.`);
    expect(r.text.split(FSI).length).toBe(r.text.split(PDI).length);
  });

  it('Hebrew keeps its punctuation clean when a value is missing', () => {
    expect(fill('שלום {{clientName}}, נא לשלוח קבלות.', { clientName: null }).text).toBe('שלום, נא לשלוח קבלות.');
    expect(fill('חג שמח מ{{accountantName}}.', { accountantName: 'דנה' }).text).toBe(`חג שמח מ${iso('דנה')}.`);
  });

  it('a value cannot inject a token or a direction mark', () => {
    const r = fill('Hi {{clientName}}', { clientName: `{{vatPeriod}}‮ evil ${FSI}x${PDI}` });
    expect(r.text).not.toContain('‮');
    expect(r.text.match(/\u2068/g)).toHaveLength(1);
    expect(r.text.match(/\u2069/g)).toHaveLength(1);
  });

  it('is deterministic for the same input (the preview and the send share it)', () => {
    const v = { clientName: 'Sami', vatPeriod: 'October' };
    expect(fill('Hi {{clientName}} {{vatPeriod}} {{vatDueDate}}', v)).toEqual(fill('Hi {{clientName}} {{vatPeriod}} {{vatDueDate}}', v));
  });
});

describe('variables in a body', () => {
  it('lists token names and the unknown ones', () => {
    expect(tokenNamesOf('{{clientName}} {{ nope }} {{}}')).toEqual(['clientName', 'nope', '']);
    expect(unknownTokensOf('{{clientName}} {{nope}} {{nope}} {{}}')).toEqual(['nope', '']);
    expect(variablesUsed('{{vatDueDate}} and {{clientName}}')).toEqual(['clientName', 'vatDueDate']);
  });
});
