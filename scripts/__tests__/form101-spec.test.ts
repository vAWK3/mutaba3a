import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FORM_101_ATTACHMENTS, FORM_101_FIELDS } from '../../server/src/payroll/form101/fields';
import { regenerate, renderSpecSection, SPEC_FILE, tableVersion } from '../form101-spec';

/** MUT-1906: the spec document's generated section follows the field table (fails when the table moves and the section is not regenerated). */
describe('form 101 system spec', () => {
  it('the committed section equals what the field table renders now (run npm run form101:spec)', () => {
    expect(readFileSync(SPEC_FILE, 'utf8')).toBe(regenerate(SPEC_FILE));
  });
  it('lists every field key and every attachment kind', () => {
    const section = renderSpecSection();
    for (const f of FORM_101_FIELDS) expect(section).toContain(`\`${f.key}\``);
    for (const a of FORM_101_ATTACHMENTS) expect(section).toContain(`\`${a.kind}\``);
  });
  it('names the table version in the document', () => {
    expect(readFileSync(SPEC_FILE, 'utf8')).toContain(`גרסת הטבלה: ${tableVersion()}`);
  });
});
