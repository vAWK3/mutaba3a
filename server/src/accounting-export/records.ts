import type { MovementTypes, Template } from './card-map.js';

/** MUT-1164: a profile's card map as stored: the settings row (version 0 until the first write) and its cards, account key → code. */
export interface CardMapRecord {
  templateOverride: Template | null;
  movementTypes: MovementTypes;
  version: number;
  cards: Map<string, string>;
}

export const EMPTY_MOVEMENT_TYPES: MovementTypes = { expense: null, document: null, creditNote: null };

export interface CardMapWrite {
  /** Account key → code; null removes the card. Keys not named keep theirs. */
  cards: Readonly<Record<string, string | null>>;
  /** Undefined keeps it; null clears it. */
  templateOverride?: Template | null;
  /** A kind not named keeps its code; null clears it. */
  movementTypes?: Partial<MovementTypes>;
  /** The version read; null = nothing saved yet. */
  expectedVersion: number | null;
  updatedBy: string;
  now: Date;
}

export type CardMapWriteResult =
  | { ok: true; record: CardMapRecord; changedKeys: string[]; settingsChanged: boolean }
  | { ok: false; currentVersion: number };

export interface AccountingExportRepository {
  /** Never null: a profile with nothing saved reads as version 0 with no cards. */
  getCardMap(organizationId: string): Promise<CardMapRecord>;
  /** One transaction; a write that changes nothing leaves the version alone. */
  putCardMap(organizationId: string, write: CardMapWrite): Promise<CardMapWriteResult>;
}

/** The movement types as stored (JSON): any kind missing or blank reads as null. */
export function movementTypesOf(json: unknown): MovementTypes {
  const raw = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const pick = (k: keyof MovementTypes) => (typeof raw[k] === 'string' && (raw[k] as string).trim() ? (raw[k] as string) : null);
  return { expense: pick('expense'), document: pick('document'), creditNote: pick('creditNote') };
}
