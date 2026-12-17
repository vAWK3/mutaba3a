import { ApiError } from '../errors.js';
import { readerFor } from '../general-ledger/reader.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { CARD_CODE_MAX, MOVEMENT_KINDS, cardMapView, missingCards, type ExportFormat, type MovementKind, type MovementTypes, type Template } from './card-map.js';
import type { CardMapRecord } from './records.js';

/** MUT-1164: the card map's reads and its write, over the store and the profile's journal reader. */
export async function readCardMap(store: LedgerStore, organization: Organization, record?: CardMapRecord) {
  const [accounts, current, identity] = await Promise.all([readerFor(store, organization.id).accounts(organization.id), record ?? store.accountingExport.getCardMap(organization.id), store.taxIdentities.get(organization.id)]);
  return { version: current.version, ...cardMapView(accounts, current.cards, { override: current.templateOverride, movementTypes: current.movementTypes, businessType: identity?.businessType ?? null }) };
}

/** A code as the accountant typed it: trimmed, empty = unmapped; over the card width is 422. */
function codeOf(raw: string | null | undefined, field: string): string | null {
  const code = raw?.trim() ?? '';
  if (code.length > CARD_CODE_MAX) throw new ApiError('VALIDATION_FAILED', `A card code is at most ${CARD_CODE_MAX} characters`, { reason: 'CARD_CODE_TOO_LONG', field });
  return code === '' ? null : code;
}

export interface CardMapPatch {
  cards?: Record<string, string | null> | undefined;
  templateOverride?: Template | null | undefined;
  movementTypes?: Partial<Record<MovementKind, string | null | undefined>> | undefined;
}

export async function writeCardMap(store: LedgerStore, organization: Organization, userId: string, patch: CardMapPatch, expectedVersion: number | null, now: Date) {
  const before = await store.accountingExport.getCardMap(organization.id);
  const cards: Record<string, string | null> = {};
  const requested = Object.entries(patch.cards ?? {});
  if (requested.length > 0) {
    const known = new Set((await readerFor(store, organization.id).accounts(organization.id)).map((a) => a.key));
    for (const [key, raw] of requested) {
      const code = codeOf(raw, `cards.${key}`);
      // A card kept for an account that is gone (a deleted customer) may still be removed.
      if (!known.has(key) && !(code === null && before.cards.has(key))) throw new ApiError('VALIDATION_FAILED', 'Unknown account key', { reason: 'UNKNOWN_ACCOUNT_KEY', field: `cards.${key}` });
      cards[key] = code;
    }
  }
  const movementTypes: Partial<MovementTypes> = {};
  for (const kind of MOVEMENT_KINDS) if (patch.movementTypes && kind in patch.movementTypes) movementTypes[kind] = codeOf(patch.movementTypes[kind], `movementTypes.${kind}`);
  const result = await store.accountingExport.putCardMap(organization.id, { cards, ...(patch.templateOverride !== undefined ? { templateOverride: patch.templateOverride } : {}), movementTypes, expectedVersion, updatedBy: userId, now });
  if (!result.ok) return result;
  // The settings that moved, by name: the audit never carries a code.
  const settings: string[] = [];
  if (result.record.templateOverride !== before.templateOverride) settings.push('templateOverride');
  for (const kind of MOVEMENT_KINDS) if (result.record.movementTypes[kind] !== before.movementTypes[kind]) settings.push(`movementTypes.${kind}`);
  return { ...result, settings };
}

export async function missingFor(store: LedgerStore, organization: Organization, range: { from: string; to: string }, format: ExportFormat) {
  const reader = readerFor(store, organization.id);
  const [{ entries }, accounts, record] = await Promise.all([reader.entries(organization.id, range.from, range.to), reader.accounts(organization.id), store.accountingExport.getCardMap(organization.id)]);
  return missingCards({ entries, accounts, cards: record.cards, movementTypes: record.movementTypes, format });
}
