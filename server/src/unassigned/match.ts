import { suggestProfileForVendor, type VendorFilingFact } from '../expenses/profile-suggestion.js';
import { registrationKey, scoreVendorName, vendorNameKey } from '../vendors/keys.js';

/**
 * MUT-2547 (ADR-762): whose file is it? One pure rule for a customer, a supplier or another business of the person's.
 *
 *   exact tax number  >  exact phone  >  assigned before  >  exact name  >  another business (ADR-503)
 *
 * The strongest evidence that finds anyone decides, alone. When it fits two equally there is no suggestion, and it says
 * so: a weaker clue never breaks a tie between two people who share a phone. The one thing that may is what the file is:
 * a customer and a supplier that fit equally are told apart by the money's direction, when it is known. Near-names only
 * order the picker, never suggest. Nothing here applies anything.
 */
export type PartyKind = 'CUSTOMER' | 'SUPPLIER';
export const MATCH_REASONS = ['TAX_NUMBER', 'PHONE', 'ASSIGNED_BEFORE', 'NAME', 'FILED_THERE'] as const;
export type MatchReason = (typeof MATCH_REASONS)[number];
export const NO_MATCH_REASONS = ['NOTHING_READ', 'NO_MATCH', 'TIE'] as const;
export type NoMatchReason = (typeof NO_MATCH_REASONS)[number];

/** What a file says about the other side. */
export interface FileFacts {
  name: string | null;
  taxNumber: string | null;
  phone: string | null;
  /** Known only when the document itself says it (never the default of a receipt). */
  direction: 'IN' | 'OUT' | null;
}

export interface MatchParty {
  kind: PartyKind;
  id: string;
  name: string;
  taxNumber: string | null;
  phone: string | null;
  /** Its names' keys (`vendorNameKey`); a supplier's aliases are among them. */
  nameKeys: readonly string[];
}

/** A file somebody already put on a customer: what it said, and whose it was. */
export interface LearnedFile {
  customerId: string;
  name: string | null;
  taxNumber: string | null;
}

export interface PartyMatch {
  kind: PartyKind;
  id: string;
  name: string;
  /** Null for a near-name: it is offered in the picker, never suggested. */
  reason: Exclude<MatchReason, 'FILED_THERE'> | null;
}

export type Suggestion = { kind: PartyKind; id: string; name: string; reason: Exclude<MatchReason, 'FILED_THERE'>; count: number | null } | { kind: 'BUSINESS'; id: string; name: string; reason: 'FILED_THERE'; count: null };

export interface MatchResult {
  suggestion: Suggestion | null;
  /** Why there is none; null when there is one. */
  none: NoMatchReason | null;
  /** The picker's first rows, best first. */
  matches: PartyMatch[];
}

export interface MatchIndex {
  parties: readonly MatchParty[];
  learned: readonly LearnedFile[];
  /** The person's own filings of the name, in any of their businesses. */
  filings: readonly VendorFilingFact[];
  /** The person's other businesses this file could move to; a filing in any other profile is ignored, except here. */
  businesses: ReadonlyArray<{ id: string; name: string }>;
  hereId: string;
}

export const MAX_MATCHES = 5;

/** A tax number as compared: digits only, with the leading zeros a form often drops taken off. */
export function taxKey(raw: string | null | undefined): string | null {
  const digits = registrationKey(raw);
  const key = digits?.replace(/^0+/, '') ?? '';
  return key.length >= 5 ? key : null;
}

/** The country codes a local number is written with here; +972 52… and 052… are one phone. */
const DIAL_CODES = ['972', '970'];

/** A phone as compared: its national digits, whatever way it is written; null when it is too short to be anyone's. */
export function phoneKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.normalize('NFKC').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/\D/g, '');
  digits = digits.replace(/^00/, '');
  const code = DIAL_CODES.find((c) => digits.startsWith(c) && digits.length >= c.length + 8);
  if (code) digits = digits.slice(code.length);
  digits = digits.replace(/^0/, '');
  return digits.length >= 7 ? digits : null;
}

const refOf = (p: MatchParty): string => `${p.kind}:${p.id}`;

/** The learned customers this file looks like, with how many earlier files say so. */
function learnedHits(facts: FileFacts, learned: readonly LearnedFile[]): Map<string, number> {
  const tax = taxKey(facts.taxNumber);
  const name = facts.name ? vendorNameKey(facts.name) : '';
  const hits = new Map<string, number>();
  for (const f of learned) {
    const same = (tax !== null && taxKey(f.taxNumber) === tax) || (name !== '' && f.name !== null && vendorNameKey(f.name) === name);
    if (same) hits.set(f.customerId, (hits.get(f.customerId) ?? 0) + 1);
  }
  return hits;
}

export function matchFile(facts: FileFacts, index: MatchIndex): MatchResult {
  const tax = taxKey(facts.taxNumber);
  const phone = phoneKey(facts.phone);
  const name = facts.name ? vendorNameKey(facts.name) : '';
  if (!tax && !phone && !name) return { suggestion: null, none: 'NOTHING_READ', matches: [] };

  const learned = learnedHits(facts, index.learned);
  const levels: Array<{ reason: Exclude<MatchReason, 'FILED_THERE'>; hits: MatchParty[] }> = [
    { reason: 'TAX_NUMBER', hits: tax ? index.parties.filter((p) => taxKey(p.taxNumber) === tax) : [] },
    { reason: 'PHONE', hits: phone ? index.parties.filter((p) => phoneKey(p.phone) === phone) : [] },
    { reason: 'ASSIGNED_BEFORE', hits: index.parties.filter((p) => p.kind === 'CUSTOMER' && learned.has(p.id)) },
    { reason: 'NAME', hits: name ? index.parties.filter((p) => p.nameKeys.includes(name)) : [] },
  ];

  const matches: PartyMatch[] = [];
  const seen = new Set<string>();
  const offer = (p: MatchParty, reason: PartyMatch['reason']) => {
    if (seen.has(refOf(p)) || matches.length >= MAX_MATCHES) return;
    seen.add(refOf(p));
    matches.push({ kind: p.kind, id: p.id, name: p.name, reason });
  };
  for (const level of levels) for (const p of level.hits) offer(p, level.reason);
  if (name && matches.length < MAX_MATCHES) {
    const near = index.parties
      .map((p) => ({ p, score: Math.max(0, ...p.nameKeys.map((k) => scoreVendorName(name, k))) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name) || a.p.id.localeCompare(b.p.id));
    for (const { p } of near) offer(p, null);
  }

  const strongest = levels.find((l) => l.hits.length > 0);
  if (strongest) {
    const only = decide(strongest.hits, facts.direction);
    if (!only) return { suggestion: null, none: 'TIE', matches };
    return { suggestion: { kind: only.kind, id: only.id, name: only.name, reason: strongest.reason, count: strongest.reason === 'ASSIGNED_BEFORE' ? learned.get(only.id)! : null }, none: null, matches };
  }

  // Nobody here: a vendor the person files in exactly one other business (ADR-503's own rule).
  const profileId = suggestProfileForVendor(index.filings, name);
  const business = profileId && profileId !== index.hereId ? index.businesses.find((b) => b.id === profileId) : undefined;
  if (business) return { suggestion: { kind: 'BUSINESS', id: business.id, name: business.name, reason: 'FILED_THERE', count: null }, none: null, matches };
  const filedIn = new Set(index.filings.filter((f) => f.vendorKey === name).map((f) => f.profileId));
  return { suggestion: null, none: filedIn.size > 1 ? 'TIE' : 'NO_MATCH', matches };
}

/** The one that fits, or null when several do and the file's direction doesn't leave exactly one. */
function decide(hits: readonly MatchParty[], direction: FileFacts['direction']): MatchParty | null {
  if (hits.length === 1) return hits[0]!;
  if (!direction) return null;
  const side = hits.filter((p) => p.kind === (direction === 'IN' ? 'CUSTOMER' : 'SUPPLIER'));
  return side.length === 1 ? side[0]! : null;
}

