import type { ConversationList } from '../conversations/conversationsApi';
import type { HelpKind } from './issueRefusals';
import type { SupportCategory } from '../support/categories';

/**
 * MUT-1952 part 2 (ADR-560, Basel 2026-12-14): Ask for help on a refused issue. Pure rules, so each is a unit test.
 *   - to the accountant when the profile has one, else to MTB3A support;
 *   - on a system fault (the codes the map groups as NOT_ISSUED, SERVER or a granted number that moved) to BOTH;
 *   - the message is the person's own editable text: the draft summary (type, client, total, up to 10 lines), the code and
 *     the reference. No email, phone, address or free-text note. Nothing is sent without a tap.
 */
export type HelpTarget = 'accountant' | 'support';

/** An accountant the person can write to: an open conversation, or an accountant with a grant and no conversation yet. */
export type AccountantOption = { kind: 'thread'; id: string; name: string | null } | { kind: 'start'; grantId: string; name: string | null };

export function accountantOptions(list: ConversationList | undefined): AccountantOption[] {
  if (!list) return [];
  return [
    ...list.threads.filter((t) => t.state === 'open').map((t): AccountantOption => ({ kind: 'thread', id: t.id, name: t.accountantName })),
    ...list.startable.map((s): AccountantOption => ({ kind: 'start', grantId: s.grantId, name: s.accountantName })),
  ];
}

/**
 * Who the message goes to. `askSupportInstead` (the person's own switch, when both are possible) sends it to support
 * only; a system fault goes to both whatever.
 */
export function helpTargets(kind: HelpKind, hasAccountant: boolean, askSupportInstead: boolean, supportOn: boolean): HelpTarget[] {
  if (kind === 'none') return [];
  const accountant = hasAccountant && !(askSupportInstead && kind !== 'system');
  const support = supportOn && (kind === 'system' || !hasAccountant || askSupportInstead);
  return [...(support ? (['support'] as const) : []), ...(accountant ? (['accountant'] as const) : [])];
}

/** The support category: the Tax Authority's codes go to `tax_authority`, the rest to `money`. */
export function supportCategoryOf(code: string): SupportCategory {
  return /^(ALLOCATION_|TAX_AUTHORITY_)/.test(code) || code === 'ACCOUNTANT_APPROVAL_REQUIRED' ? 'tax_authority' : 'money';
}

/** A thread message is 1 to 2,000 characters (the server's CONVERSATION_BODY_MAX); support takes 5,000. */
export const ACCOUNTANT_BODY_MAX = 2000;
export const DRAFT_LINES_MAX = 10;

export interface HelpDraftInput {
  /** The document type's own word (hosted.issue.types.*). */
  docType: string;
  customerName: string | null;
  /** The total, formatted. */
  amount: string | null;
  code: string;
  requestId: string | null;
  lines: readonly { description: string; amount: string }[];
  withDraft: boolean;
}

export interface HelpDraftWords {
  head: (vars: { docType: string; customer: string; amount: string }) => string;
  headNoCustomer: (vars: { docType: string; amount: string }) => string;
  code: (vars: { code: string }) => string;
  reference: (vars: { requestId: string }) => string;
  line: (vars: { line: string; amount: string }) => string;
}

/** The message's text, in the person's language: the head, the code, the reference, then one row per line. Without the draft: the code and the reference. */
export function helpDraftText(input: HelpDraftInput, words: HelpDraftWords): string {
  const rows: string[] = [];
  if (input.withDraft && input.amount !== null) {
    rows.push(input.customerName ? words.head({ docType: input.docType, customer: input.customerName, amount: input.amount }) : words.headNoCustomer({ docType: input.docType, amount: input.amount }));
  }
  rows.push(words.code({ code: input.code }));
  if (input.requestId) rows.push(words.reference({ requestId: input.requestId }));
  if (input.withDraft) for (const line of input.lines.slice(0, DRAFT_LINES_MAX)) rows.push(words.line({ line: line.description, amount: line.amount }));
  return rows.join('\n');
}
