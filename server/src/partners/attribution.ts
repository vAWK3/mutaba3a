import { onSameBusinessDomain } from '../email/domains/shared-domain.js';
import type { ReferralStatus, ReferralVoidReason } from '../repositories/ports.js';

/** MUT-579 (Basel, 2026-11-07): a referral that hasn't paid 90 days after it began no longer counts. */
export const PARTNER_POLICY = { windowDays: 90 } as const;
const DAY_MS = 86_400_000;

export interface Attribution {
  status: Extract<ReferralStatus, 'SIGNED_UP' | 'VOID'>;
  voidReason: ReferralVoidReason | null;
  expiresAt: Date;
}

/** The mailbox behind an address: its `+tag` dropped, so `rana+test@studio.ps` is Rana herself. */
function mailboxOf(email: string): string {
  const at = email.lastIndexOf('@');
  return `${email.slice(0, at).replace(/\+.*$/, '')}${email.slice(at)}`;
}

/**
 * MUT-580 (ADR-374, AC4): how a new person's referral starts. The partner's own mailbox → VOID SELF; an address on the
 * partner's own business domain (MUT-559 D4: never webmail, disposable or relay) → VOID COLLEAGUE; otherwise SIGNED_UP.
 * Either way the window runs from `at`. Both addresses normalised. Pure: the routes and stores decide whether to write it.
 */
export function attributeAtCreation(input: { partnerEmail: string; newEmail: string; at: Date }): Attribution {
  const expiresAt = new Date(input.at.getTime() + PARTNER_POLICY.windowDays * DAY_MS);
  if (mailboxOf(input.newEmail) === mailboxOf(input.partnerEmail)) return { status: 'VOID', voidReason: 'SELF', expiresAt };
  if (onSameBusinessDomain(input.newEmail, input.partnerEmail)) return { status: 'VOID', voidReason: 'COLLEAGUE', expiresAt };
  return { status: 'SIGNED_UP', voidReason: null, expiresAt };
}
