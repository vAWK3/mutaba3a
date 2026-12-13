import { createHmac, timingSafeEqual } from 'node:crypto';
import { FORM_101_INVITE_POLICY } from './invitations.js';

/**
 * MUT-1902: the employee's session, not an app session and not a Barmajiyat Identity user (ADR-546 d5). A signed,
 * short-lived bearer the page keeps in memory (never in browser storage) and sends as `X-Form101-Session`. `SETUP`
 * may only set the passcode (first visit, after the code); `FULL` reaches the form. Tied to the passcode's setting
 * time, so a new passcode (a new invitation) ends every older session. Each answer carries a renewed one (30 minutes
 * idle).
 */
export type Form101SessionStage = 'SETUP' | 'FULL';

export interface Form101Session {
  invitationId: string;
  stage: Form101SessionStage;
  /** passcodeSetAt in ms (0 before it is set). */
  passcodeAt: number;
  expiresAt: number;
}

export const FORM_101_SESSION_HEADER = 'X-Form101-Session';

const mac = (pepper: string, body: string) => createHmac('sha256', pepper).update(`form101-session\u0000${body}`).digest('base64url');

export function signSession(pepper: string, session: Omit<Form101Session, 'expiresAt'>, now: Date): string {
  const full: Form101Session = { ...session, expiresAt: now.getTime() + FORM_101_INVITE_POLICY.sessionIdleMinutes * 60_000 };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  return `${body}.${mac(pepper, body)}`;
}

export function readSession(pepper: string, token: string | undefined, now: Date): Form101Session | null {
  if (!token || token.length > 2048) return null;
  const [body, tag, extra] = token.split('.');
  if (!body || !tag || extra !== undefined) return null;
  const expected = Buffer.from(mac(pepper, body));
  const given = Buffer.from(tag);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Form101Session;
    if (typeof parsed.invitationId !== 'string' || (parsed.stage !== 'SETUP' && parsed.stage !== 'FULL') || typeof parsed.expiresAt !== 'number' || typeof parsed.passcodeAt !== 'number') return null;
    return parsed.expiresAt > now.getTime() ? parsed : null;
  } catch {
    return null;
  }
}
