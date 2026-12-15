import { describe, it, expect } from 'vitest';
import { backingLine } from '../incomeBacking';

const words: Record<string, string> = {
  'hosted.issue.types.TAX_INVOICE': 'Tax invoice',
  'hosted.issue.types.RECEIPT': 'Receipt',
  'hosted.issue.state.UNPAID': 'To collect',
  'hosted.issue.state.PARTLY_PAID': 'Partly collected',
  'hosted.issue.state.PAID': 'Collected',
  'hosted.ledger.due.TAX_INVOICE': 'Tax invoice to issue',
  'hosted.documentFirst.withoutDocument': 'Without document',
  'hosted.external.badge': 'Issued elsewhere',
};
const t = (key: string) => words[key] ?? key;
const backing = (o: Record<string, unknown>) => ({ state: 'TO_COLLECT', overdue: false, documents: [], awaiting: null, ...o }) as never;
const bills = (docType: string, number: number) => ({ id: `d${number}`, docType, number, roles: ['BILLS'] });

describe('backingLine (MUT-2077, the phone\'s wording)', () => {
  it('no backing, no line', () => expect(backingLine(undefined, t)).toBeNull());

  it('a billing document and where the money stands', () => {
    expect(backingLine(backing({ documents: [bills('TAX_INVOICE', 141)] }), t)).toBe('Tax invoice 141 · To collect');
    expect(backingLine(backing({ state: 'PARTLY_COLLECTED', documents: [bills('TAX_INVOICE', 141)] }), t)).toBe('Tax invoice 141 · Partly collected');
  });

  it('a Received names the document that proves it', () => {
    const proof = { id: 'r1', docType: 'RECEIPT', number: 93, roles: ['PROVES_PAYMENT'] };
    expect(backingLine(backing({ state: 'COLLECTED', documents: [proof] }), t)).toBe('Receipt 93 · Collected');
  });

  it('with no billing document it says what it waits for', () => {
    expect(backingLine(backing({ awaiting: 'TO_ISSUE' }), t)).toBe('Tax invoice to issue · To collect');
    expect(backingLine(backing({ awaiting: 'WITHOUT_DOCUMENT' }), t)).toBe('Without document · To collect');
    expect(backingLine(backing({ awaiting: 'ISSUED_ELSEWHERE' }), t)).toBe('Issued elsewhere · To collect');
  });

  it('a state with no word of its own leaves the second fact out; nothing at all is no line', () => {
    expect(backingLine(backing({ state: 'WRITTEN_OFF', documents: [bills('TAX_INVOICE', 141)] }), t)).toBe('Tax invoice 141');
    expect(backingLine(backing({ state: 'REVERSED' }), t)).toBeNull();
  });
});
