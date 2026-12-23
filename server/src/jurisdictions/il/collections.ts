import type { CollectionsRules } from '../../collections/rules.js';

/**
 * MUT-2322 (epic MUT-2321): Israel's collection defaults, reviewed and approved for this country by the owner
 * (MUT-2326, `reviewed`); production refuses COLLECTIONS=true for a country without that record. Offsets from research.md §3 (Basel's inbox
 * mut-2321-1222022621-5, recommended): friendly +3, firm +10, final +21 (pay within 7 days), pre-legal +35 (30 days,
 * the specified-sum route's waiting time, research.md §4.3). Quiet hours: no prompt 21:00 to 08:00, from Friday 16:00
 * and all Saturday (research.md §4.4; holidays are a later data addition).
 */
export const IL_COLLECTIONS: CollectionsRules = {
  stages: [
    { key: 'friendly', offsetDays: 3, deadlineDays: null },
    { key: 'firm', offsetDays: 10, deadlineDays: null },
    { key: 'final', offsetDays: 21, deadlineDays: 7 },
    { key: 'prelegal', offsetDays: 35, deadlineDays: 30 },
  ],
  minDaysBetweenSteps: 7,
  // MUT-2338: Basel, 2026-12-22 (inbox mut-2338-1222105218): "reminders only, i'll escalate myself".
  defaultLevel: 'REMINDERS',
  homeDailyCap: 5,
  quietHours: {
    nightFromMinutes: 21 * 60,
    nightToMinutes: 8 * 60,
    restDays: [
      { weekday: 'fri', fromMinutes: 16 * 60, toMinutes: 24 * 60 },
      { weekday: 'sat', fromMinutes: 0, toMinutes: 24 * 60 },
    ],
  },
  // MUT-2326: the owner's approval of the rules and the wording (comment on the ticket).
  reviewed: { by: 'Basel Sader (owner)', on: '2026-12-22' },
  // MUT-2323: the collection file. The thresholds ship as approved (MUT-2326); the small-claims ceiling is 39,900 ILS
  // from 2026-01-01 (research.md §4.1, gov.il). The pre-legal notice wants registered mail (research.md §4.3).
  case: {
    minDaysOverdue: 60,
    minAmount: { ILS: 50_000n },
    minAttempts: 3,
    prelegalNeedsPostalReceipt: true,
    smallClaimsCeiling: [{ from: '2026-01-01', currency: 'ILS', minor: 3_990_000n }],
    evidenceKinds: ['AGREEMENT', 'SERVICE_PROOF', 'CORRESPONDENCE', 'POSTAL_RECEIPT', 'OTHER'],
    agreementSources: { feeAgreement: true, acceptedQuote: true },
    serviceProofDocTypes: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'DELIVERY_NOTE'],
  },
};
