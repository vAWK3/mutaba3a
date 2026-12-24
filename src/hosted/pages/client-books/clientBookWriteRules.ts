import type { Schemas } from '../../api/client';
import type { VatState } from './vatPeriodRules';

/**
 * MUT-1728 (ADR-512 d5, design Part II §16, §19; ux.md §11, §15.3): the pure rules of working in a client's book. The
 * office writes through the client's own profile routes when the grant carries `canWrite`; the band steps through the
 * desk's list with ‹ ›; a row the office wrote carries its mark on the client's side.
 */

/** `canWrite` is published only while ACCOUNTANT_WRITE is on, so absent = off = read-only exactly as before. */
export function canWriteClient(client: { canWrite?: boolean } | null | undefined): boolean {
  return client?.canWrite === true;
}

export interface ClientStep {
  /** 0-based place in the desk's list. */
  index: number;
  count: number;
  previous: string | null;
  next: string | null;
}

/** Where a book sits in the desk's list; null for a single client or one the list doesn't hold (a deep link). Ends stop, never wrap. */
export function stepOf(order: readonly string[], profileId: string): ClientStep | null {
  const index = order.indexOf(profileId);
  if (index < 0 || order.length < 2) return null;
  return { index, count: order.length, previous: order[index - 1] ?? null, next: order[index + 1] ?? null };
}

const ORDER_KEY = 'mutaba3a-client-book-order';
/** MUT-2543: each person's own, so a second person in this browser tab never steps through the first one's clients. */
const orderKey = (owner: string) => (owner ? `${ORDER_KEY}:${owner}` : ORDER_KEY);
/** Only where sessionStorage throws (private mode); otherwise the tab's storage is the one copy. */
let fallback: string[] = [];

/** The desk's visible order, kept when the person opens a book so the arrows follow the rows as they were on screen. */
export function rememberClientBookOrder(order: readonly string[], owner = ''): void {
  try {
    sessionStorage.setItem(orderKey(owner), JSON.stringify(order));
  } catch {
    fallback = [...order];
  }
}

export function readClientBookOrder(owner = ''): string[] {
  try {
    const raw = sessionStorage.getItem(orderKey(owner));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return fallback;
  }
}

/** Sign-out drops it. */
export function forgetClientBookOrder(): void {
  fallback = [];
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(ORDER_KEY)) sessionStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

/**
 * MUT-2543: who comes after this client is confirmed: the next one down the desk's list whose documents are all in, from
 * the top again after the last. Someone confirming a client who hasn't said so works through the rest: then the next one
 * not confirmed yet.
 */
export function nextToConfirm(order: readonly string[], profileId: string, stateOf: (id: string) => VatState | undefined): string | null {
  const at = order.indexOf(profileId);
  const after = [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0))];
  const ready = after.find((id) => stateOf(id) === 'CLIENT_DONE');
  if (ready) return ready;
  if (stateOf(profileId) === 'CLIENT_DONE' || stateOf(profileId) === 'CONFIRMED') return null;
  return after.find((id) => stateOf(id) === 'OPEN') ?? null;
}

export const clientBookOrder = { current: readClientBookOrder };

/** The screen side (-1 left, +1 right) of the arrow pressed; the new book comes in from it (D2 §15.3). Never "next / previous". */
export function travelSide(arrow: 'previous' | 'next', direction: 'ltr' | 'rtl'): -1 | 1 {
  const leftIsPrevious = direction === 'ltr';
  return (arrow === 'previous') === leftIsPrevious ? -1 : 1;
}

export interface OfficeWriterOf {
  kind: 'added' | 'edited';
  office: string | null;
}

/**
 * The client's side: "Added by ‹office›" when the office made the row, "Edited by ‹office›" when the owner made it and
 * the office amended it (the row's person is the owner). The server names only the office, never the staff member (B12).
 */
export function writerOf(row: { createdBy?: Schemas['OfficeWriter'] | undefined; createdByUserId?: string | null | undefined }, meUserId: string | null | undefined): OfficeWriterOf | null {
  if (!row.createdBy) return null;
  const ownerMade = meUserId != null && row.createdByUserId === meUserId;
  return { kind: ownerMade ? 'edited' : 'added', office: row.createdBy.name };
}
