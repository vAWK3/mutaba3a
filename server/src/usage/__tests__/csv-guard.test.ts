import { describe, expect, it } from 'vitest';
import { REFERRAL_CSV_COLUMNS } from '../../partners/report.js';
import { toCsv } from '../reports.js';

/** MUT-2244: operator CSV exports carry the period pack's formula guard on text cells. */
describe('operator CSV formula guard', () => {
  it('a name a spreadsheet would run as a formula gets an apostrophe; numbers and plain text stay as they are', () => {
    const csv = toCsv(['name', 'documents'], [['=HYPERLINK("http://evil")', 3], ['+1-555', -2], ['@SUM(A1)', 0], ['Dana', 1]]);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")",3`);
    expect(csv).toContain("'+1-555,-2");
    expect(csv).toContain("'@SUM(A1),0");
    expect(csv).toContain('Dana,1');
    expect(REFERRAL_CSV_COLUMNS.length).toBeGreaterThan(0);
  });
});
