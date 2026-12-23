import type { LedgerFacts } from '../../general-ledger/audit.js';
import { refKey } from '../../general-ledger/journal.js';
import type { IsoDate } from '../../dates.js';
import type { DraftFinding } from './draft.js';

/**
 * MUT-1284 (epic MUT-1277): R22–R26, the gaps between the records and the books (general-ledger/audit.ts), on profiles with
 * open books. Ids and counts only, never an amount or a name. R22 a control account differs from the open balances; R23 a
 * record is not what the books hold (its fix posts it again); R24 an entry whose record is gone; R25 partner events held
 * (silent until MUT-1290); R26 a record posted at an old exchange rate, or left out for lack of one.
 */
const NONE = { receiptIds: [], expenseIds: [], candidates: [] };

export function ledgerFindings(facts: LedgerFacts | null | undefined, today: IsoDate): DraftFinding[] {
  if (!facts) return [];
  return [
    ...facts.controls.map((c): DraftFinding => ({
      rule: 'R22', confidence: 'SUGGESTED', subjectKey: `R22:c:${c.account}:${c.currency}`, subjectOn: today, refs: NONE,
      action: 'OPEN_LEDGER', actionArgs: { account: c.account, currency: c.currency },
      // Hashed, never stored: a dismissal holds only while the difference is the same.
      fingerprintParts: [c.account, c.currency, c.differenceMinor.toString()],
    })),
    ...facts.outOfSync.map((o): DraftFinding => ({
      rule: 'R23', confidence: 'EXACT', subjectKey: `R23:s:${refKey(o.ref)}`, subjectOn: o.date as IsoDate, refs: NONE,
      action: 'RESYNC_SOURCE', actionArgs: { sourceType: o.ref.type, sourceId: o.ref.id },
      fingerprintParts: [refKey(o.ref), o.liveEntryId ?? '', o.fingerprint ?? ''],
    })),
    ...facts.orphans.map((o): DraftFinding => ({
      rule: 'R24', confidence: 'EXACT', subjectKey: `R24:e:${o.entryId}`, subjectOn: o.date as IsoDate, refs: NONE,
      action: 'OPEN_LEDGER', actionArgs: { entryId: o.entryId, sourceType: o.sourceType }, fingerprintParts: [o.entryId],
    })),
    ...(facts.partnerEventsHeld > 0
      ? [{ rule: 'R25', confidence: 'EXACT', subjectKey: 'R25:partner', subjectOn: today, refs: NONE, action: 'OPEN_LEDGER', actionArgs: { count: facts.partnerEventsHeld }, fingerprintParts: [String(facts.partnerEventsHeld)] } satisfies DraftFinding]
      : []),
    ...facts.rates.map((r): DraftFinding => ({
      rule: 'R26', confidence: 'SUGGESTED', subjectKey: `R26:s:${refKey(r.ref)}`, subjectOn: r.date as IsoDate, refs: NONE,
      action: 'OPEN_LEDGER', actionArgs: { sourceType: r.ref.type, sourceId: r.ref.id, reason: r.reason }, fingerprintParts: [refKey(r.ref), r.entryId ?? '', r.reason],
    })),
  ];
}
