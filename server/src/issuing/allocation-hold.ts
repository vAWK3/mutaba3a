import type { AllocationHoldRecord, AllocationHoldStatus } from '../repositories/ports.js';

/**
 * MUT-1952 (ADR-560): a held issue and what may be done with it. The owner only cancels; the profile's accountant chooses
 * (issue without a number, cancel, ask the Tax Authority for a review). Pure: the routes and the tests share these rules.
 */
export type HoldChoice = 'CONTINUE' | 'CANCEL' | 'FURTHER_OBJECTION';

/** The statuses a choice may start from. CONTINUE is an approval: the Tax Authority hears it when the owner's issue goes through. */
export const HOLD_CHOICE_FROM: Readonly<Record<HoldChoice, readonly AllocationHoldStatus[]>> = {
  CONTINUE: ['HELD', 'REVIEW_REQUESTED'],
  CANCEL: ['HELD', 'REVIEW_REQUESTED', 'CONTINUE_APPROVED'],
  FURTHER_OBJECTION: ['HELD'],
};

/** The status a choice leaves the hold in. */
export const HOLD_CHOICE_TO: Readonly<Record<HoldChoice, AllocationHoldStatus>> = {
  CONTINUE: 'CONTINUE_APPROVED',
  CANCEL: 'CANCELLED',
  FURTHER_OBJECTION: 'REVIEW_REQUESTED',
};

/** The Tax Authority's own messages, one line each ("code: text"), or null when it sent none. Never logged: it may name a client. */
export function authorityMessageOf(message: string | null, errors: readonly { code: number | null; message: string | null }[] = []): string | null {
  const lines = [message, ...errors.map((e) => (e.message ? (e.code === null ? e.message : `${e.code}: ${e.message}`) : null))].filter((m): m is string => !!m);
  return lines.length > 0 ? [...new Set(lines)].join('\n').slice(0, 2000) : null;
}

/** A hold as the owner's and the accountant's clients read it. */
export function allocationHoldView(h: AllocationHoldRecord) {
  return {
    heldKey: h.requestKey,
    docType: h.docType,
    documentDate: h.documentDate,
    currency: h.currency,
    grossMinor: h.grossMinor.toString(),
    customerName: h.customerName,
    authorityMessage: h.message,
    status: h.status,
    decidedVia: h.decidedVia,
    decidedAt: h.decidedAt?.toISOString() ?? null,
    createdAt: h.createdAt.toISOString(),
    entry: h.entry ? { kind: h.entry.kind, id: h.entry.id, shareOf: h.entry.shareOf } : null,
  };
}

/** MUT-2004: whether a hold is this entry's (same kind and id; a share only its own share). Holds with no entry are no entry's. */
export function holdIsFor(h: AllocationHoldRecord, entry: { kind: 'owed' | 'received'; id: string; shareOf?: string | null }): boolean {
  return h.entry !== null && h.entry.kind === entry.kind && h.entry.id === entry.id && (h.entry.shareOf ?? null) === (entry.shareOf ?? null);
}
