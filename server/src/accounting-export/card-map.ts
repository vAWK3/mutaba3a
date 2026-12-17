import type { LedgerAccount } from '../general-ledger/reader.js';
import { WALK_IN_KEY } from '../jurisdictions/il/uniform-file/accounts.js';
import type { JournalEntry } from '../jurisdictions/il/uniform-file/journal.js';
import { ilStatutoryCode } from '../jurisdictions/il/documents.js';
import type { BusinessType } from '../tax-identity/business-type.js';

/**
 * MUT-1164: the accountant's card map (כרטיסי חשבון), pure. A card is the accountant's own code for one of the profile's accounts;
 * the account keys are the journal reader's (general-ledger/reader.ts). Card codes are the accountant's data: nothing here logs one.
 */
export const TEMPLATES = ['DOUBLE', 'ONE_SIDED'] as const;
export type Template = (typeof TEMPLATES)[number];

export const MOVEMENT_KINDS = ['expense', 'document', 'creditNote'] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];
export type MovementTypes = Record<MovementKind, string | null>;

/** What each export format needs beyond the cards. MUT-1628 decides the Excel templates' columns; until then they need none. */
export const EXPORT_FORMATS = { movein: { needsMovementTypes: true }, excel: { needsMovementTypes: false } } as const satisfies Record<string, { needsMovementTypes: boolean }>;
export type ExportFormat = keyof typeof EXPORT_FORMATS;

export const CARD_CODE_MAX = 15;
export const MOVEMENT_MISSING_PREFIX = 'MOVEMENT_TYPE:';

/** MUT-1406: a company keeps double-entry books, a licensed or exempt dealer (a partnership reads as licensed) single-entry; others are the accountant's call. */
export function templateFor(businessType: BusinessType | null, override: Template | null): Template | null {
  if (override) return override;
  if (businessType === 'COMPANY') return 'DOUBLE';
  if (businessType === 'LICENSED' || businessType === 'EXEMPT' || businessType === 'PARTNERSHIP') return 'ONE_SIDED';
  return null;
}

export interface CardMapRow extends LedgerAccount {
  cardCode: string | null;
}

export function cardMapView(accounts: readonly LedgerAccount[], cards: ReadonlyMap<string, string>, settings: { override: Template | null; movementTypes: MovementTypes; businessType: BusinessType | null }) {
  const rows: CardMapRow[] = accounts.map((a) => ({ ...a, cardCode: cards.get(a.key) ?? null }));
  return { templateOverride: settings.override, template: templateFor(settings.businessType, settings.override), movementTypes: settings.movementTypes, accounts: rows };
}

const CREDIT_NOTE_CODE = ilStatutoryCode('CREDIT_NOTE');
/** An expense entry has type 0 (journal.ts); a credit note its statutory code; every other document is a document. */
const movementOf = (entry: JournalEntry): MovementKind => (entry.ref.type === 0 ? 'expense' : entry.ref.type === CREDIT_NOTE_CODE ? 'creditNote' : 'document');

/**
 * What the period's lines still need before a file can be made: the account keys with no card (sorted, unique), then
 * `MOVEMENT_TYPE:<kind>` for each kind of movement the period has when the format needs one. A customer's own key falls back to the
 * generic customer's card, so only the generic key (`0`) is reported when neither is mapped; the generic customer is asked for
 * only when a line uses a customer at all.
 */
export function missingCards(input: { entries: readonly JournalEntry[]; accounts: readonly LedgerAccount[]; cards: ReadonlyMap<string, string>; movementTypes: MovementTypes; format: ExportFormat }): string[] {
  const customerKeys = new Set(input.accounts.filter((a) => a.group === 'customers').map((a) => a.key));
  const missing = new Set<string>();
  const kinds = new Set<MovementKind>();
  for (const entry of input.entries) {
    kinds.add(movementOf(entry));
    for (const line of entry.lines) {
      if (input.cards.has(line.account)) continue;
      if (customerKeys.has(line.account)) {
        if (!input.cards.has(WALK_IN_KEY)) missing.add(WALK_IN_KEY);
      } else missing.add(line.account);
    }
  }
  if (EXPORT_FORMATS[input.format].needsMovementTypes) for (const kind of kinds) if (!input.movementTypes[kind]?.trim()) missing.add(`${MOVEMENT_MISSING_PREFIX}${kind}`);
  return [...missing].sort();
}
