import { describe, expect, it } from 'vitest';
import { DECLARATION_HE_TEMPLATE, declarationText } from '../../../../../server/src/payroll/form101/declaration-text';
import { declarationHash } from '../../../../../server/src/payroll/form101/declaration';
import { ATTACHMENT_KINDS, LABEL_KEYS, OPTION_KEYS, fieldLabel, optionLabel } from '../form101Labels';
import { FORM_101_ATTACHMENTS, FORM_101_FIELDS, FORM_101_GROUPS, attachmentSlots, contextFor, isDrawn, problemsOf, prune, setAt, specKey, stepsFor, validate } from '../form101Rules';

/** MUT-1904: the portal's adapter over the shared rules table: which steps, which fields, which words. */
const ctx = contextFor(2027, new Set());

describe('the steps a person sees', () => {
  it('shows ב, ד·ה, ט and י to a single passport holder (4 steps)', () => {
    expect(stepsFor({ employee: { hasIlId: false, maritalStatus: 'SINGLE' } })).toEqual(['B', 'DE', 'I', 'J']);
  });
  it('shows all 7 to a married holder of an Israeli ID, ג and ח only with an ID, ו only when married', () => {
    expect(stepsFor({ employee: { hasIlId: true, maritalStatus: 'MARRIED' } })).toEqual(['B', 'C', 'F', 'DE', 'H', 'I', 'J']);
    expect(stepsFor({ employee: { hasIlId: true, maritalStatus: 'SINGLE' } })).toEqual(['B', 'C', 'DE', 'H', 'I', 'J']);
    expect(stepsFor({ employee: { hasIlId: false, maritalStatus: 'MARRIED' } })).toEqual(['B', 'F', 'DE', 'I', 'J']);
  });
  it('starts with ב alone until the person says whether they hold an ID', () => {
    expect(stepsFor({})).toEqual(['B', 'DE', 'I', 'J']);
  });
});

describe('fields the table forbids are not drawn', () => {
  const field = (key: string) => FORM_101_FIELDS.find((f) => f.key === key)!;
  it('draws the passport number and not the ID number for a passport holder, and the reverse', () => {
    const passport = { employee: { hasIlId: false } };
    expect(isDrawn(field('employee.passportNumber'), passport, ctx)).toBe(true);
    expect(isDrawn(field('employee.idNumber'), passport, ctx)).toBe(false);
    const holder = { employee: { hasIlId: true } };
    expect(isDrawn(field('employee.idNumber'), holder, ctx)).toBe(true);
    expect(isDrawn(field('employee.passportNumber'), holder, ctx)).toBe(false);
  });
  it('never draws part א (the profile fills it) or a derived field', () => {
    expect(isDrawn(field('employer.name'), {}, ctx)).toBe(false);
    expect(isDrawn(field('reliefs.r1Resident'), { employee: { hasIlId: true, ilResident: true } }, ctx)).toBe(false);
  });
  it('draws the spouse only for the married', () => {
    expect(isDrawn(field('spouse.firstName'), { employee: { maritalStatus: 'SINGLE' } }, ctx)).toBe(false);
    expect(isDrawn(field('spouse.firstName'), { employee: { maritalStatus: 'MARRIED' } }, ctx)).toBe(true);
  });
  it('prune drops what a changed answer now forbids, row by row', () => {
    const next = prune({ employee: { hasIlId: false, idNumber: '123456782', passportNumber: 'AB12345' }, children: [{ name: 'Lina' }] }, ctx);
    expect(next.employee?.idNumber).toBeUndefined();
    expect(next.employee?.passportNumber).toBe('AB12345');
    expect(next.children).toBeUndefined();
  });
});

describe('attachments a step asks for', () => {
  it('forces the passport and the stay permit on the passport path, and the ID photo on the ID path', () => {
    const passport = attachmentSlots(['B'], { employee: { hasIlId: false } }, ctx).map((s) => s.kind);
    expect(passport).toEqual(['PASSPORT', 'STAY_PERMIT']);
    expect(attachmentSlots(['B'], { employee: { hasIlId: true } }, ctx).map((s) => s.kind)).toEqual(['ID_CARD']);
  });
  it('asks for one payslip per other-income row in part ט', () => {
    const data = { taxCoordination: { kind: 'OTHER_SALARY' as const, lines: [{}, {}] } };
    expect(attachmentSlots(['I'], data, ctx).map((s) => s.key)).toEqual(['PAYSLIP:0', 'PAYSLIP:1']);
  });
});

describe('problems per step', () => {
  it('names a step\'s own gaps and none of the others', () => {
    const result = validate({ employee: { hasIlId: true } }, ctx);
    const own = problemsOf(result, ['B']);
    expect(own.missing).toContain('employee.idNumber');
    expect(own.missing.some((p) => p.startsWith('income'))).toBe(false);
    expect(problemsOf(result, ['D']).missing).toContain('income.startDate');
  });
  it('turns a row path into its table key and row', () => {
    expect(specKey('children[2].name')).toEqual({ key: 'children[].name', row: 2 });
    expect(specKey('employee.firstName')).toEqual({ key: 'employee.firstName', row: null });
  });
  it('sets and removes values at a path', () => {
    expect(setAt({}, 'employee.firstName', 'Samer').employee?.firstName).toBe('Samer');
    expect(setAt({ employee: { firstName: 'Samer' } }, 'employee.firstName', '').employee?.firstName).toBeUndefined();
  });
});

describe('the words', () => {
  const drawnKeys = FORM_101_FIELDS.filter((f) => f.part !== 'A' && !f.derivedFrom || f.key === 'reliefs.r1Resident').map((f) => f.key);
  it('has Arabic and English for every field and group the table knows (Hebrew is the table\'s own name)', () => {
    for (const key of [...drawnKeys, ...FORM_101_GROUPS.map((g) => g.key)]) {
      if (key === 'declaration.accepted') continue;
      expect(LABEL_KEYS, key).toContain(key);
      expect(fieldLabel(key, 'ar'), key).not.toBe(key);
      expect(fieldLabel(key, 'en'), key).not.toBe(key);
      expect(fieldLabel(key, 'he'), key).not.toBe(key);
    }
  });
  it('has words for every choice of every enum field, in all three languages', () => {
    for (const spec of FORM_101_FIELDS.filter((f) => f.values && f.part !== 'A')) {
      for (const value of spec.values ?? []) {
        expect(OPTION_KEYS, `${spec.key}.${value}`).toContain(`${spec.key}.${value}`);
        for (const language of ['ar', 'en', 'he'] as const) expect(optionLabel(spec.key, value, language)).not.toBe(value);
      }
    }
  });
  it('has words for every document kind the table asks for', () => {
    for (const spec of FORM_101_ATTACHMENTS) expect(ATTACHMENT_KINDS).toContain(spec.kind);
  });
});

describe('the declaration', () => {
  it('is the Tax Authority\'s Hebrew with the employer in place of «שם המעסיק», and its hash is the server\'s', () => {
    const text = declarationText('  Acme Ltd ');
    expect(text).toContain('אני מצהיר/ה בזאת');
    expect(text).toContain('ל‑Acme Ltd על כל שינוי');
    expect(text).not.toContain('{employer}');
    expect(declarationHash(text)).toMatch(/^[0-9a-f]{64}$/);
    expect(DECLARATION_HE_TEMPLATE).toContain('{employer}');
  });
});
