import type { IssuedDocType } from './types.js';

/**
 * MUT-2143 (ADR-639, Basel's pick C with a Document types switch, 2026-12-17; `.claude/designs/mut-2133/delivery-note/ux-refined.md` §0):
 * which document types a business can issue, and where the issue form offers each. The switch means "this business can
 * issue this type"; where it sits (a chip, or behind More types) is learned. MTB3A's reading of the business's own
 * records gives the switch its starting value; once the person touches it, their choice wins for good.
 *
 * | # | source   | enabled | what the records say                                          | offer  |
 * | S1 | INFERRED | on      | a goods signal (a GOODS line issued, a delivery note issued)  | CHIP   |
 * | S2 | INFERRED | on      | nothing either way                                            | MORE   |
 * | S3 | INFERRED | off     | proven services: 5+ documents, every line SERVICE, no goods   | HIDDEN |
 * | S4 | PERSON   | on      | anything                                                      | CHIP   |
 * | S5 | PERSON   | off     | anything                                                      | HIDDEN |
 *
 * Only the delivery note is switchable today (Basel: "and maybe other documents in the future as needed"). A new one is an
 * entry here plus its reading; the stored map (`issuer_details.documentTypeSwitches`) needs no migration. The clients hold
 * no guessing logic: they render `offer` as the server sends it.
 */
export const SWITCHABLE_DOC_TYPES = ['DELIVERY_NOTE'] as const satisfies readonly IssuedDocType[];
export type SwitchableDocType = (typeof SWITCHABLE_DOC_TYPES)[number];

export const isSwitchableDocType = (type: IssuedDocType): type is SwitchableDocType => (SWITCHABLE_DOC_TYPES as readonly IssuedDocType[]).includes(type);

/** The person's own choices; a type absent from the map has none (it follows the records). */
export type DocumentTypeSwitches = Partial<Record<SwitchableDocType, boolean>>;

/** "Proven services" needs at least this many issued documents, every line a service (ux-refined §0 S3). */
export const PROVEN_SERVICES_MIN_DOCUMENTS = 5;

/** What MTB3A reads from the business's own issued documents (one cheap read; quotes and cancelled ones count too). */
export interface LearnedSignals {
  /** Documents the business issued (any type). */
  documents: number;
  /** It issued a line of kind GOODS on any document. */
  goodsLines: boolean;
  /** It issued a delivery note (from More types, S2 → S1). */
  deliveryNotes: boolean;
}

export const NO_SIGNALS: LearnedSignals = { documents: 0, goodsLines: false, deliveryNotes: false };

export type SwitchSource = 'INFERRED' | 'PERSON';
export type TypeOffer = 'CHIP' | 'MORE' | 'HIDDEN';

export interface DocumentTypeSetting {
  type: SwitchableDocType;
  /** The switch's value: the type can be issued (S1, S2, S4). */
  enabled: boolean;
  source: SwitchSource;
  /** Where the issue form puts the type. */
  offer: TypeOffer;
}

type Reading = 'GOODS' | 'UNKNOWN' | 'SERVICES';

const READ: Readonly<Record<SwitchableDocType, (signals: LearnedSignals) => Reading>> = {
  DELIVERY_NOTE: (s) => (s.goodsLines || s.deliveryNotes ? 'GOODS' : s.documents >= PROVEN_SERVICES_MIN_DOCUMENTS ? 'SERVICES' : 'UNKNOWN'),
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

/** Every switchable type's setting, in `SWITCHABLE_DOC_TYPES` order. */
export function documentTypeSettings(switches: DocumentTypeSwitches, signals: LearnedSignals): DocumentTypeSetting[] {
  return SWITCHABLE_DOC_TYPES.map((type): DocumentTypeSetting => {
    const chosen = switches[type];
    if (chosen !== undefined) return { type, enabled: chosen, source: 'PERSON', offer: chosen ? 'CHIP' : 'HIDDEN' };
    const reading = READ[type](signals);
    return reading === 'GOODS' ? { type, enabled: true, source: 'INFERRED', offer: 'CHIP' } : reading === 'UNKNOWN' ? { type, enabled: true, source: 'INFERRED', offer: 'MORE' } : { type, enabled: false, source: 'INFERRED', offer: 'HIDDEN' };
  });
}

/** Whether a type can be issued by this business: always for a type that is not switchable. */
export function isTypeOn(type: IssuedDocType, settings: readonly DocumentTypeSetting[]): boolean {
  if (!isSwitchableDocType(type)) return true;
  return settings.find((s) => s.type === type)?.enabled ?? false;
}

/** The person's map after their changes: true or false sets their choice; null returns the type to what is learned. */
export function withSwitches(switches: DocumentTypeSwitches, changes: Partial<Record<SwitchableDocType, boolean | null>>): DocumentTypeSwitches {
  const next: DocumentTypeSwitches = { ...switches };
  for (const type of SWITCHABLE_DOC_TYPES) {
    if (!(type in changes)) continue;
    const on = changes[type];
    if (on === null || on === undefined) delete next[type];
    else next[type] = on;
  }
  return next;
}
