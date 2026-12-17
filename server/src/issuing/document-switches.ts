import type { IssuedDocType } from './types.js';

/**
 * MUT-2143 (ADR-639, Basel's pick C, 2026-12-17): which document types a business has turned on or off. A switchable type
 * is on when the person turned it on, off when they turned it off, and otherwise follows what MTB3A learned from the
 * business's own records ("learned"): the person's switch always wins. A type that is not switchable is always on (the
 * jurisdiction pack and the dealer type still decide whether it may be issued at all).
 *
 * Only the delivery note is switchable today; Basel: "and maybe other documents in the future as needed". A new one is
 * an entry here plus its learned rule; the stored map (`issuer_details.documentTypeSwitches`) needs no migration.
 */
export const SWITCHABLE_DOC_TYPES = ['DELIVERY_NOTE'] as const satisfies readonly IssuedDocType[];
export type SwitchableDocType = (typeof SWITCHABLE_DOC_TYPES)[number];

export const isSwitchableDocType = (type: IssuedDocType): type is SwitchableDocType => (SWITCHABLE_DOC_TYPES as readonly IssuedDocType[]).includes(type);

/** The person's own choices; a type absent from the map has none. */
export type DocumentTypeSwitches = Partial<Record<SwitchableDocType, boolean>>;

/** What MTB3A reads from the business's own records to learn whether a type fits it. */
export interface LearnedSignals {
  /** The business issued a line of kind GOODS (on any document, a delivery note included). */
  goodsLines: boolean;
}

export type SwitchSource = 'SWITCH' | 'LEARNED';

export interface DocumentTypeSwitchState {
  type: SwitchableDocType;
  on: boolean;
  /** SWITCH: the person chose; LEARNED: MTB3A's reading of the records. */
  source: SwitchSource;
  /** What the records say, whatever the person chose (so a client can show "back to automatic"). */
  learned: boolean;
}

/** A delivery note fits a business that sells goods: it has issued goods lines (Addendum 12 farmers, any stock seller). */
const LEARNED: Readonly<Record<SwitchableDocType, (signals: LearnedSignals) => boolean>> = {
  DELIVERY_NOTE: (signals) => signals.goodsLines,
};

/** The stored JSON, read defensively: only switchable types with a boolean survive. */
export function parseSwitches(value: unknown): DocumentTypeSwitches {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: DocumentTypeSwitches = {};
  for (const type of SWITCHABLE_DOC_TYPES) {
    const on = (value as Record<string, unknown>)[type];
    if (typeof on === 'boolean') out[type] = on;
  }
  return out;
}

/** Every switchable type's state, in `SWITCHABLE_DOC_TYPES` order. */
export function switchStates(switches: DocumentTypeSwitches, signals: LearnedSignals): DocumentTypeSwitchState[] {
  return SWITCHABLE_DOC_TYPES.map((type) => {
    const learned = LEARNED[type](signals);
    const chosen = switches[type];
    return chosen === undefined ? { type, on: learned, source: 'LEARNED', learned } : { type, on: chosen, source: 'SWITCH', learned };
  });
}

/** Whether a type is on for this business: always for a type that is not switchable. */
export function isTypeOn(type: IssuedDocType, states: readonly DocumentTypeSwitchState[]): boolean {
  if (!isSwitchableDocType(type)) return true;
  return states.find((s) => s.type === type)?.on ?? false;
}

/** The person's map after one change: true or false sets their choice; null returns the type to what was learned. */
export function withSwitch(switches: DocumentTypeSwitches, type: SwitchableDocType, on: boolean | null): DocumentTypeSwitches {
  const next: DocumentTypeSwitches = { ...switches };
  if (on === null) delete next[type];
  else next[type] = on;
  return next;
}
