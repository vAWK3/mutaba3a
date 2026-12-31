import { describe, expect, it } from 'vitest';
import type { WaitingSection } from '../../../data/waitingQueries';
import { MARK_MAX, SECTION_ORDER, dueRefOf, keysOf, neighbourOf, openSection, sectionsOf, withKeys, withoutKeys } from '../sectionRules';
import { SOURCE_TITLE } from '../waitingWords';
import { group, item, waiting } from './waitingFixture';

const expense = (id: string) => item('needs_receipt', id, { opens: { kind: 'EXPENSE', id } });
const due = (id: string, params: Record<string, string>) => item('to_issue', `${id}${params.shareOf ?? ''}`, { opens: { kind: 'DUE_ENTRY', id, params } });

describe('sections', () => {
  it('places every source', () => expect([...SECTION_ORDER].sort()).toEqual(Object.keys(SOURCE_TITLE).sort()));

  it('puts what has a day or a person waiting first and Books check last, and joins what one part draws', () => {
    const data = waiting([group('books_check', 'CHECK', [item('books_check', 'c')]), group('needs_receipt', 'DOCUMENTS', [expense('a')]), group('review', 'CHECK', [item('review', 'r')]), group('invoice_copy', 'CHECK', [item('invoice_copy', 'i')], 4), group('bill', 'PAY', [item('bill', 'b')])]);
    expect(sectionsOf(data, undefined).map((s) => [s.source, s.count])).toEqual([['bill', 1], ['review', 5], ['needs_receipt', 1], ['books_check', 1]]);
    expect(sectionsOf(data, 'pay').map((s) => s.source)).toEqual(['bill']);
    expect(data.groups[2]!.items).toHaveLength(1);
  });

  it('opens the one asked for, its other name, the open item’s, else the first', () => {
    const sections = [group('bill', 'PAY', [item('bill', 'b')]), group('to_attach', 'DOCUMENTS', [item('to_attach', 'a')]), group('review', 'CHECK', [])];
    const open = (wanted?: string, key?: string) => openSection(sections, wanted, key)?.source;
    expect([open(), open('review'), open('to_issue'), open('gone'), open(undefined, 'to_attach:a'), open(undefined, 'review:receipt:9'), open('invoice_copy')]).toEqual(['bill', 'review', 'to_attach', 'bill', 'to_attach', 'review', 'review']);
    expect(openSection([], 'review', undefined)).toBeUndefined();
  });
});

describe('marking', () => {
  it('takes the entry once for its shares, and never a repeat date or statement income', () => {
    expect(keysOf([due('1', { entry: 'received', shareOf: 'x' }), due('1', { entry: 'received', shareOf: 'y' }), due('2', { entry: 'repeat' }), item('needs_receipt', '3', { opens: { kind: 'INCOME', id: '3' } }), expense('4')])).toEqual(['received:1', '4']);
    expect(dueRefOf('owed:7')).toEqual({ kind: 'owed', id: '7' });
  });

  it('stops at the most one mark takes', () => {
    const keys = Array.from({ length: 620 }, (_, i) => String(i));
    expect(withKeys(new Set(['x']), keys).size).toBe(MARK_MAX);
  });

  it('takes the marked rows off both lists and their numbers', () => {
    const section = { source: 'needs_receipt', count: 63, items: [expense('a'), expense('b')], older: { before: '2025-12-24', count: 3, items: [expense('c')] }, notForInvoiceAllowed: null } as WaitingSection;
    expect(withoutKeys(section, new Set(['a', 'c']))).toMatchObject({ count: 61, items: [{ opens: { id: 'b' } }], older: { count: 2, items: [] } });
  });

  it('goes on from the next row, else the one above', () => {
    const rows = [expense('a'), expense('b')];
    expect([neighbourOf(rows, 'a'), neighbourOf(rows, 'b'), neighbourOf([rows[0]!], 'a')]).toEqual(['b', 'a', null]);
  });
});
