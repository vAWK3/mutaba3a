import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFilingPack } from '../tax-filing-pack-check';

/** MUT-1885: the filing pack's forms read their applicant block from applicant.md. */
function pack(applicantVat: string, formVat: string, formName = 'נאראבנד סטודיו בע"מ'): string {
  const dir = mkdtempSync(join(tmpdir(), 'filing-pack-'));
  mkdirSync(join(dir, 'forms'));
  writeFileSync(join(dir, 'applicant.md'), [
    '| Key | Field | Value | Status | Source |', '|---|---|---|---|---|',
    '| `applicant_name_he` | שם מגיש הבקשה | נאראבנד סטודיו בע"מ | known | MUT-567 |',
    `| \`vat_number\` | מספר העוסק לצורך מע"מ | ${applicantVat} | confirm | x |`,
    '', '| Key | Field | Responsible person | Additional contact | Signatory |', '|---|---|---|---|---|',
    '| name | שם | ⚠[contact1_name] | ⚠[contact2_name] | ⚠[signatory_name] |', '',
  ].join('\n'));
  writeFileSync(join(dir, 'forms', '01.md'), [
    '| שדה | ערך |', '|---|---|', `| שם מגיש הבקשה | ${formName} |`, `| מספר העוסק לצורך מע"מ | ${formVat} |`, '',
    '| | אחראי מטעם בית התוכנה | איש קשר נוסף |', '|---|---|---|', '| שם | ⚠[contact1_name] | ⚠[contact2_name] |', '',
  ].join('\n'));
  return dir;
}

describe('tax filing pack check (MUT-1885)', () => {
  it('passes and lists what is left when the forms follow applicant.md', () => {
    const report = checkFilingPack(pack('⚠[vat_number]', '⚠[vat_number]'));
    expect(report.mismatches).toEqual([]);
    expect([...report.pending.keys()].sort()).toEqual(['contact1_name', 'contact2_name', 'vat_number']);
  });

  it('passes with a value filled in both places', () => {
    const report = checkFilingPack(pack('517108775', '517108775'));
    expect(report.mismatches).toEqual([]);
    expect(report.pending.has('vat_number')).toBe(false);
  });

  it('fails when a form differs from applicant.md', () => {
    expect(checkFilingPack(pack('517108775', '517108776')).mismatches).toEqual([expect.stringContaining('vat_number')]);
    expect(checkFilingPack(pack('517108775', '517108775', 'אחר')).mismatches).toEqual([expect.stringContaining('applicant_name_he')]);
  });

  it('fails when applicant.md has the value and a form still shows the marker, or the form is ahead of applicant.md', () => {
    expect(checkFilingPack(pack('517108775', '⚠[vat_number]')).mismatches).toHaveLength(1);
    expect(checkFilingPack(pack('⚠[vat_number]', '517108775')).mismatches).toHaveLength(1);
  });

  it('the real pack has no mismatch', () => {
    expect(checkFilingPack().mismatches).toEqual([]);
  });
});
