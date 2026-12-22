import { describe, expect, it } from 'vitest';
import { backfillCounts, reportLines } from '../marketing-consent-backfill-check.js';

/** MUT-2318 (ADR-724): the read-only count behind `npm run consent:marketing-check`, the same rule as the migration. */
describe('marketing consent backfill check', () => {
  it('counts IN and OUT for accounts without an answer, and the answers there by choice and source', () => {
    const counts = backfillCounts([
      { offerMail: null, mailPrefs: null, marketing: null },
      { offerMail: null, mailPrefs: { dailyCheckin: 'OFF' }, marketing: null },
      { offerMail: 'OFF', mailPrefs: null, marketing: null },
      { offerMail: null, mailPrefs: { productNews: 'OFF' }, marketing: null },
      { offerMail: 'OFF', mailPrefs: null, marketing: { choice: 'YES', source: 'signup' } },
      { offerMail: null, mailPrefs: null, marketing: { choice: 'NO', source: 'existing_account' } },
    ]);
    expect(counts).toEqual({ accounts: 6, wouldBeIn: 2, wouldBeOut: 2, answered: { 'YES signup': 1, 'NO existing_account': 1 } });
    expect(reportLines(counts)).toEqual([
      'accounts: 6',
      'no marketing_email answer: 4 (the backfill gives 2 IN, 2 OUT; after the migration these are accounts made since, with no marketing mail)',
      'answered NO existing_account: 1',
      'answered YES signup: 1',
    ]);
  });
});
