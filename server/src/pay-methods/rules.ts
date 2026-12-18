import { ApiError } from '../errors.js';

/**
 * MUT-2274 (epic MUT-2005): the rules of a business's ways to pay. Each open product question Basel has not answered yet
 * is one constant here (the planner's recommendation until he does), so his answer is a one-line change:
 *  - PAY_DETAILS_WINDOW_DAYS (inbox mut-2274-1218164111-2): bank details and the payment link show this long after the
 *    link's last send; phone, office, cheque and cash stay.
 *  - PAY_LINK_ALLOWED (mut-2274-1218164111): the business may list its own https payment link.
 *  - OLD_LINKS_SHOW_NONE (mut-2274-1218165119-2): a link sent before MUT-2274 shows no ways to pay until it is sent
 *    again; false makes it follow the customer's or the business's ways at once (still without bank or link details,
 *    since it has no window).
 *  - One bank account (mut-2274-1218164111-3): BANK_TRANSFER is always the one account printed on invoices
 *    (`printedBankAccountOf`); there is no other bank account with full details to choose (ADR-488 d2).
 */
export const PAY_DETAILS_WINDOW_DAYS = 60;
export const PAY_LINK_ALLOWED = true;
export const OLD_LINKS_SHOW_NONE = true;

export const PAY_LINK_MAX = 300;
export const CHEQUE_PAYEE_MAX = 80;
export const OFFICE_HOURS_MAX = 80;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The end of a send's window for bank details and the payment link. */
export function payDetailsUntilFrom(sentAt: Date): Date {
  return new Date(sentAt.getTime() + PAY_DETAILS_WINDOW_DAYS * DAY_MS);
}

/** Whether bank details and the payment link may show on a link at `now`. Never on a link with no window. */
export function payDetailsOpen(payDetailsUntil: Date | null | undefined, now: Date): boolean {
  return payDetailsUntil != null && now.getTime() < payDetailsUntil.getTime();
}

/** A control character anywhere (a line break, a tab, NUL, DEL). */
function hasControl(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

const invalid = (reason: string, field: string, message: string) => new ApiError('VALIDATION_FAILED', message, { reason, field });

/**
 * The business's own payment link: `https:` only, a host, no user name or password in it, at most PAY_LINK_MAX
 * characters. Anything else is 422 PAY_LINK_INVALID (javascript:, data:, http:, credentials, too long).
 */
export function checkedPayLink(raw: string | null | undefined): string {
  const value = (raw ?? '').trim();
  const refuse = () => invalid('PAY_LINK_INVALID', 'url', 'Use the full https:// address of your payment page');
  if (value.length === 0 || value.length > PAY_LINK_MAX || /\s/.test(value) || hasControl(value)) throw refuse();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw refuse();
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.hostname === '') throw refuse();
  return value;
}

/** A short line of the person's own (cheque payee, office hours): trimmed, empty = null, no control characters. */
export function checkedLine(raw: string | null | undefined, field: string, max: number): string | null {
  const value = (raw ?? '').trim();
  if (value.length === 0) return null;
  if (value.length > max || hasControl(value)) throw invalid('INVALID_TEXT', field, `At most ${max} characters on one line`);
  return value;
}

/** An account number or IBAN as an accountant reads it: the last 4 characters only. */
export function maskedNumber(value: string | null): string | null {
  if (value === null) return null;
  const compact = value.replace(/\s+/g, '');
  return `••${compact.slice(-4)}`;
}
