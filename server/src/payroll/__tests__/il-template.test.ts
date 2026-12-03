import { describe, expect, it } from 'vitest';
import { currentTemplate, itemsToCopy, templateItemOf } from '../templates/index.js';
import { IL_CHECKLIST_V1 } from '../templates/il.js';

describe('IL checklist v1 (MUT-991)', () => {
  it('is the current IL template, version 1', () => {
    expect(currentTemplate('IL')).toBe(IL_CHECKLIST_V1);
    expect(IL_CHECKLIST_V1.version).toBe(1);
  });

  it('gives every item a stable key and a name in ar, en and he', () => {
    const keys = IL_CHECKLIST_V1.items.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const item of IL_CHECKLIST_V1.items) {
      expect(item.key).toMatch(/^il\.[a-z0-9_]+$/);
      for (const lang of ['ar', 'en', 'he'] as const) expect(item.names[lang].trim().length).toBeGreaterThan(0);
    }
  });

  it('names the Hebrew items in Hebrew letters and the Arabic items in Arabic letters', () => {
    for (const item of IL_CHECKLIST_V1.items) {
      expect(item.names.he).toMatch(/[֐-׿]/);
      expect(item.names.ar).toMatch(/[؀-ۿ]/);
    }
  });

  it('signed-off keys by group, with required marks', () => {
    const by = (group: string) => IL_CHECKLIST_V1.items.filter((i) => i.group === group).map((i) => `${i.key}:${i.required ? 'R' : 'O'}`);
    expect(by('START')).toEqual(['il.id_card:R', 'il.form101:R', 'il.bank_letter:R', 'il.contract:R', 'il.pension_form:O', 'il.study_fund:O', 'il.work_permit:O', 'il.tax_credit:O']);
    expect(by('LEAVING')).toEqual(['il.notice:R', 'il.form161:R', 'il.final_payslip:R', 'il.pension_release:O', 'il.severance:O']);
  });

  it('copies one group at a time and resolves names by key and version', () => {
    expect(itemsToCopy(IL_CHECKLIST_V1, 'LEAVING')).toHaveLength(5);
    expect(templateItemOf('IL', 1, 'il.form161')?.names.en).toBe('Form 161');
    expect(templateItemOf('IL', 2, 'il.form161')).toBeNull();
  });
});
