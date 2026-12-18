import { describe, expect, it } from 'vitest';
import { decisionsOf, fieldOfColumn, mappingReady, notAddedCsv, suggestedMapping, willWrite, withColumnField } from '../importRules';

const columns = [
  { index: 0, header: 'الاسم', sample: [], suggested: 'name' as const },
  { index: 1, header: 'Tel', sample: [], suggested: 'phone' as const },
  { index: 2, header: 'Tel 2', sample: [], suggested: 'phone' as const },
  { index: 3, header: 'Reg', sample: [], suggested: 'registrationNo' as const },
];

describe('importRules', () => {
  it('takes the suggestion once per field and only fields the kind has', () => {
    expect(suggestedMapping(columns, 'customers')).toEqual({ name: 0, phone: 1 });
    expect(suggestedMapping(columns, 'suppliers')).toEqual({ name: 0, phone: 1, registrationNo: 3 });
  });
  it('moves a field to the column chosen and clears a column', () => {
    expect(withColumnField({ name: 0, phone: 1 }, 2, 'phone')).toEqual({ name: 0, phone: 2 });
    expect(withColumnField({ name: 0, phone: 1 }, 1, '')).toEqual({ name: 0 });
    expect(fieldOfColumn({ name: 0 }, 0)).toBe('name');
    expect(fieldOfColumn({ name: 0 }, 5)).toBe('');
  });
  it('needs the name column', () => {
    expect(mappingReady({ phone: 1 })).toBe(false);
    expect(mappingReady({ name: 0 })).toBe(true);
  });
  it('sends decisions for duplicates only and counts what will be written', () => {
    const preview = { rows: [{ rowIndex: 0, outcome: 'create' as const }, { rowIndex: 1, outcome: 'duplicate' as const }, { rowIndex: 2, outcome: 'duplicate' as const }, { rowIndex: 3, outcome: 'invalid' as const }], counts: { create: 1, duplicate: 2, duplicate_in_file: 0, invalid: 1 } };
    const chosen = { 1: 'create' as const, 2: 'skip' as const, 3: 'create' as const };
    expect(decisionsOf(preview, chosen)).toEqual({ '1': 'create', '2': 'skip' });
    expect(willWrite(preview, chosen)).toBe(2);
  });
});

describe('notAddedCsv (MUT-2222)', () => {
  it('writes the file’s own header and cells, then why, with a BOM; formulas and commas are made safe', () => {
    const csv = notAddedCsv({ header: ['Name', 'Phone'], rows: [{ rowIndex: 2, result: 'skipped', reason: 'DUPLICATE', cells: ['Haddad, Co', '=1+1'] }, { rowIndex: 3, result: 'refused', cells: ['Bad', ''] }] }, 'Reason');
    expect(csv).toBe('﻿Name,Phone,Reason\r\n"Haddad, Co",\'=1+1,DUPLICATE\r\nBad,,refused\r\n');
  });
});
