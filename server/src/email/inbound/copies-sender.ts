import { authenticateMessage, cloudflareVerdict, dmarc, fromAddress, type CloudflareVerdict, type DkimResult, type DmarcResult, type FromAddress, type ResolveTxt } from './auth.js';
import type { Message } from './mime.js';

/**
 * MUT-1297 (ADR-458 decision 7): who may send to a copies address. An invoicing system is not a person who can verify
 * a sender address, and copies arrive by BCC, so there is no sender list and no To/Cc rule (attribute.ts's rules are
 * about a person forwarding). The mail must have come through Cloudflare (its first Authentication-Results) with one
 * From, and authenticate in a way its own domain accepts:
 *
 *   - DMARC passes, ours and Cloudflare's: accepted;
 *   - the From domain's DMARC policy is `quarantine` or `reject` and it did not pass: refused (`dmarc_policy`);
 *   - otherwise (no DMARC record, or `p=none`): accepted when Cloudflare's SPF or one DKIM signature passes, else
 *     refused (`unauthenticated`). POS systems often send "as" the shop through their own servers.
 *
 * The address being secret (and Replace) is the main guard; this keeps out mail the sender's own domain disowns.
 */

export type CopiesSenderRefusal = 'no_cloudflare_verdict' | 'from-count' | 'from-addresses' | 'dmarc_policy' | 'unauthenticated';
export type CopiesSenderVerdict = { kind: 'accept' } | { kind: 'refuse'; reason: CopiesSenderRefusal };

export interface CopiesSenderFacts {
  cloudflare: CloudflareVerdict | null;
  from: FromAddress;
  dkim: readonly DkimResult[];
  /** Our DMARC evaluation (null when it could not run: no Cloudflare verdict or no single From). */
  dmarc: DmarcResult | null;
}

const STRICT_POLICIES = new Set(['quarantine', 'reject']);

/** The rule itself, over facts already gathered (no DNS). */
export function decideCopiesSender(facts: CopiesSenderFacts): CopiesSenderVerdict {
  if (!facts.cloudflare) return { kind: 'refuse', reason: 'no_cloudflare_verdict' };
  if (facts.from.error !== undefined) return { kind: 'refuse', reason: facts.from.error };
  const d = facts.dmarc;
  if (d?.result === 'pass' && facts.cloudflare.dmarc === 'pass') return { kind: 'accept' };
  if (d && d.result !== 'none' && STRICT_POLICIES.has(d.policy.toLowerCase())) return { kind: 'refuse', reason: 'dmarc_policy' };
  const spfPass = facts.cloudflare.spf?.result === 'pass';
  const dkimPass = facts.dkim.some((r) => r.result === 'pass');
  return spfPass || dkimPass ? { kind: 'accept' } : { kind: 'refuse', reason: 'unauthenticated' };
}

/** Gathers the facts (DKIM through mailauth, DMARC over the resolver) and decides. */
export async function checkCopiesSender(msg: Message, resolveTxt: ResolveTxt): Promise<CopiesSenderVerdict> {
  const cloudflare = cloudflareVerdict(msg);
  const from = fromAddress(msg);
  if (!cloudflare || from.error !== undefined) return decideCopiesSender({ cloudflare, from, dkim: [], dmarc: null });
  const { dkim } = await authenticateMessage(msg, resolveTxt);
  return decideCopiesSender({ cloudflare, from, dkim, dmarc: await dmarc(msg, dkim, cloudflare.spf, resolveTxt) });
}
