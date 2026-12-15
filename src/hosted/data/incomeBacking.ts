import type { DueItem, Payment, Receivable } from '../api/client';

/**
 * MUT-2077 (epic MUT-2025, layout C): the two facts of an Owed or a Received on one line, «Tax invoice 141 · To collect»:
 * what bills or proves it (its document, or what it waits for), then where its money stands. Pure: the server's `backing`
 * (MUT-2027) decides both and nothing is worked out here. Wording and order match the phone's `backingLine`. Null when
 * the backing says nothing to show. The state words are the business profile's (the overlay gives To collect / Partly
 * collected / Collected); a state with no word of its own (credited, written off, reversed) leaves the second fact out.
 */
type Backing = NonNullable<Receivable['backing']>;
type Translate = (key: string) => string;

const STATE_WORD: Partial<Record<Backing['state'], string>> = {
  TO_COLLECT: 'UNPAID',
  PARTLY_COLLECTED: 'PARTLY_PAID',
  COLLECTED: 'PAID',
};

export function backingLine(backing: Receivable['backing'] | Payment['backing'], t: Translate): string | null {
  if (!backing) return null;
  const doc = backing.documents.find((d) => d.roles.includes('BILLS')) ?? backing.documents.find((d) => d.roles.includes('PROVES_PAYMENT'));
  const first = doc
    ? `${t(`hosted.issue.types.${doc.docType}`)} ${doc.number}`
    : backing.awaiting === 'TO_ISSUE'
      ? t('hosted.ledger.due.TAX_INVOICE')
      : backing.awaiting === 'WITHOUT_DOCUMENT'
        ? t('hosted.documentFirst.withoutDocument')
        : backing.awaiting === 'ISSUED_ELSEWHERE'
          ? t('hosted.external.badge')
          : null;
  const word = STATE_WORD[backing.state];
  const second = word ? t(`hosted.issue.state.${word}`) : null;
  const facts = [first, second].filter((fact): fact is string => fact !== null);
  return facts.length ? facts.join(' · ') : null;
}

/**
 * MUT-2077: the second fact of a To issue row, from the item's own `backing` (the server's documents-due read): the
 * state word, and on a partly collected Owed «Partly collected · {amount} left · of {gross}» (the approved pattern).
 * An older server sends no backing: the old wording (an Owed To collect, a Received Collected) stays. Null when the
 * state has no word of its own.
 */
type DueBacking = NonNullable<DueItem['backing']>;
const ISOLATE = (text: string) => `\u2066${text}\u2069`;

export function dueStateLine(
  item: Pick<DueItem, 'entry' | 'backing' | 'currency'>,
  t: (key: string, vars?: Record<string, string>) => string,
  money: (value: string) => string,
): string | null {
  const backing: Pick<DueBacking, 'state'> & Partial<DueBacking> = item.backing ?? { state: item.entry.kind === 'owed' ? 'TO_COLLECT' : 'COLLECTED' };
  const word = STATE_WORD[backing.state];
  if (!word) return null;
  const state = t(`hosted.issue.state.${word}`);
  if (backing.state !== 'PARTLY_COLLECTED' || !backing.remaining || !backing.gross) return state;
  return `${state} · ${t('hosted.incomeDocuments.left', { amount: ISOLATE(money(backing.remaining)), gross: ISOLATE(money(backing.gross)) })}`;
}
