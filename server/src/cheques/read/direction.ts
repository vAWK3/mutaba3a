import { foldForMatch, normalizeText } from '../../receipts/extract/normalize.js';
import type { ChequeFields } from './extract.js';

/**
 * MUT-1478 AC 9/11 (cheques.md C10, Basel 2026-12-08): which way a cheque goes, from the cheque itself. "If it's any
 * cheque it should be income, but if it's [the user's own] cheque (bears his information) then it's an out … if unclear,
 * a triage inbox." The drawer's bank, branch and account are matched against the profile's own bank accounts (bank code
 * plus the last four, ADR-482) and the drawer's name against the profile's legal and trade names.
 *
 * Pure. The thresholds are data (DIRECTION_THRESHOLDS), to be set from the bench run on the accountant's samples.
 */

export type ReadDirection = 'RECEIVED' | 'ISSUED' | 'UNSORTED';

export const DIRECTION_THRESHOLDS = {
  /** A match at or above this is the profile's own cheque. */
  issued: 0.8,
  /** Under this it is somebody else's, and received. Between the two is unsorted. */
  received: 0.4,
} as const;
export type DirectionThresholds = { issued: number; received: number };

/** What the profile's side of the match needs: its bank accounts and its names. */
export interface OwnIdentity {
  /** BANK accounts (live ones): the Israeli bank code and the last four digits of the account number. */
  bankAccounts: ReadonlyArray<{ id: string; bankCode: string | null; tail: string }>;
  /** The legal name, the trade name and the profile's name. */
  names: readonly string[];
}

export interface DirectionVerdict {
  direction: ReadDirection;
  /** 0..1: how sure the cheque is the profile's own. */
  score: number;
  /** The matched payment account, for ISSUED by account. */
  paymentAccountId: string | null;
}

const NAME_STOP = new Set(['בעמ', 'בע"מ', 'בע', 'ltd', 'llc', 'inc', 'co', 'شركة', 'ش', 'م', 'ع', 'מ', 'חברת', 'the']);

const tokens = (name: string): string[] =>
  foldForMatch(normalizeText(name))
    .replace(/["'`.,\-_/()]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !NAME_STOP.has(t));

/** 0..1: the words the names share, over the longer name's ("Haddad" is not "Haddad Studio"). */
export function nameSimilarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = new Set(tokens(b));
  if (ta.length === 0 || tb.size === 0) return 0;
  const shared = ta.filter((t) => tb.has(t)).length;
  return shared / Math.max(ta.length, tb.size);
}

export function classifyDirection(fields: ChequeFields, own: OwnIdentity, thresholds: DirectionThresholds = DIRECTION_THRESHOLDS): DirectionVerdict {
  const bank = fields.bankCode?.value;
  const account = fields.account?.value;
  const drawer = fields.drawerName?.value;

  let accountScore = 0;
  let paymentAccountId: string | null = null;
  if (bank && account) {
    const same = own.bankAccounts.find((a) => a.bankCode === bank && account.endsWith(a.tail));
    if (same) {
      accountScore = Math.min(1, 0.7 + 0.3 * (fields.account?.confidence ?? 0));
      paymentAccountId = same.id;
    } else if (own.bankAccounts.some((a) => a.bankCode === bank)) {
      // The profile's own bank, but another account: usually a customer at the same bank.
      accountScore = 0.15;
    }
  }
  const nameScore = drawer ? Math.max(0, ...own.names.map((n) => nameSimilarity(drawer, n))) : 0;
  const nameFromName = nameScore >= 0.99 ? 0.85 : nameScore >= 0.6 ? 0.55 : 0;
  const score = Math.max(accountScore, nameFromName);

  // Nothing readable to match on: the person sorts it.
  if (!bank && !account && !drawer) return { direction: 'UNSORTED', score: 0, paymentAccountId: null };
  if (score >= thresholds.issued) return { direction: 'ISSUED', score, paymentAccountId };
  if (score < thresholds.received) return { direction: 'RECEIVED', score, paymentAccountId: null };
  return { direction: 'UNSORTED', score, paymentAccountId };
}
