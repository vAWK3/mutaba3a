import { foldNumber, foldText, numberQueryOf, phoneDigits } from '../../../lib/text/searchFold';

/**
 * MUT-1408 (epic MUT-1400): one search over a client's every identifier, on the desk and in the send flow's Who step. Pure.
 * It runs on the device over the loaded rows, after the shared fold (`lib/text/searchFold.ts`, whose vectors the phone also
 * runs), and answers which field matched so the desk can light that cell. A full ID number is the server's to look up
 * (`useClientIdLookup`): the list carries only an ID's last 4.
 */

export type MatchField = 'name' | 'ownerName' | 'legalName' | 'tradeName' | 'clientNumber' | 'companyNumber' | 'idNumber' | 'withholdingFile' | 'phone' | 'email' | 'idLookup';

/** The fields the list holds for a client (the desk row's client, or anything shaped like it). */
export interface SearchableClient {
  name: string;
  names?: { ar?: string; he?: string; en?: string };
  ownerName?: string | null;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
  contactPhone?: string | null;
  clientNumber?: number | null;
  identity?: { legalName: string | null; tradeName: string | null; companyNumber: string | null; idLast4: string | null; withholdingFileNumber: string | null } | null;
}

/** Digits needed before a number is compared: shorter ones match half the book. */
export const MIN_NUMBER_DIGITS = 3;
/** A full ID is 9 digits (8 when its leading zero is left off): the length the server looks up. */
const FULL_ID_DIGITS = [8, 9] as const;

const TEXT_FIELDS: ReadonlyArray<{ field: MatchField; of: (client: SearchableClient) => string | null | undefined }> = [
  { field: 'name', of: (c) => c.name },
  // MUT-2861: a business is found by any of its names.
  { field: 'name', of: (c) => c.names?.ar },
  { field: 'name', of: (c) => c.names?.he },
  { field: 'name', of: (c) => c.names?.en },
  { field: 'ownerName', of: (c) => c.ownerName },
  { field: 'legalName', of: (c) => c.identity?.legalName },
  { field: 'tradeName', of: (c) => c.identity?.tradeName },
  { field: 'email', of: (c) => c.ownerEmail },
];

/** Which field of the client the query matches (the first, by the order above), or null. An empty query matches everything as `name`. */
export function matchClient(client: SearchableClient, query: string): MatchField | null {
  if (query.trim() === '') return 'name';
  const typed = numberQueryOf(query);
  if (typed !== null && typed.replace(/^0+/, '').length >= MIN_NUMBER_DIGITS) {
    const byNumber = matchNumber(client, typed);
    if (byNumber) return byNumber;
  }
  const folded = foldText(query);
  if (folded === '') return null;
  // The field the query says most: equal to it, then starting with it, then holding it; ties keep the order above.
  let best: { field: MatchField; rank: number } | null = null;
  for (const { field, of } of TEXT_FIELDS) {
    const value = of(client);
    if (!value) continue;
    const text = foldText(value);
    const rank = text === folded ? 3 : text.startsWith(folded) ? 2 : text.includes(folded) ? 1 : 0;
    if (rank > (best?.rank ?? 0)) best = { field, rank };
  }
  return best?.field ?? null;
}

function matchNumber(client: SearchableClient, typed: string): MatchField | null {
  const digits = foldNumber(typed);
  if (client.clientNumber != null && String(client.clientNumber).startsWith(digits)) return 'clientNumber';
  const identity = client.identity;
  if (identity?.companyNumber && foldNumber(identity.companyNumber).includes(digits)) return 'companyNumber';
  // The list holds an ID's last 4 only: three or four typed digits match its end.
  if (identity?.idLast4 && typed.length <= 4 && identity.idLast4.endsWith(typed)) return 'idNumber';
  if (identity?.withholdingFileNumber && foldNumber(identity.withholdingFileNumber).includes(digits)) return 'withholdingFile';
  const phone = phoneDigits(typed);
  if ([client.ownerPhone, client.contactPhone].some((p) => p && phoneDigits(p).includes(phone))) return 'phone';
  return null;
}

/** The digits of a full ID the person typed (8 or 9), for the server's lookup; null for anything else. */
export function fullIdQuery(query: string): string | null {
  const typed = numberQueryOf(query);
  if (typed === null || query.trim().startsWith('+')) return null;
  return (FULL_ID_DIGITS as readonly number[]).includes(typed.length) ? typed : null;
}

/** `client_search_used.matched_field`: the contract's enum, snake_case. */
export const matchedFieldEvent = (field: MatchField): string => field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** What shows for a matched field that has no column on the desk table (the value under the client's name). */
export function matchedValue(client: SearchableClient, field: MatchField): string | null {
  switch (field) {
    case 'legalName':
      return client.identity?.legalName ?? null;
    case 'tradeName':
      return client.identity?.tradeName ?? null;
    case 'email':
      return client.ownerEmail ?? null;
    case 'clientNumber':
      return client.clientNumber == null ? null : String(client.clientNumber);
    case 'companyNumber':
      return client.identity?.companyNumber ?? null;
    case 'idNumber':
      return client.identity?.idLast4 ? `•••••${client.identity.idLast4}` : null;
    case 'withholdingFile':
      return client.identity?.withholdingFileNumber ?? null;
    case 'phone':
      return client.ownerPhone ?? client.contactPhone ?? null;
    default:
      return null;
  }
}
