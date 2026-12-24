import { describe, expect, it } from 'vitest';
import ar from '../../../i18n/ar.json';
import en from '../../../i18n/en.json';
import he from '../../../i18n/he.json';
import { CREATE_IDS, SUPPLIER_FORM_BUILT, createGroupsFor, createLabel, type CreateFacts } from '../createEntries';

/** MUT-2541: what + offers, to whom, in the design's order. */
const ALL: CreateFacts = { kind: 'business', issues: true, quotes: true, deliveryNotes: true, invoiceInbox: true, recordsIncome: true, recordsReceived: true, writesExpenses: true, writesBills: true, cheques: true, statements: true, receipts: true, addsCustomers: true, addsEmployees: true, projects: true, writable: true };
const ids = (over: Partial<CreateFacts> = {}) => createGroupsFor({ ...ALL, ...over }).flatMap((group) => group.ids);
const supplier = SUPPLIER_FORM_BUILT ? ['supplier'] : [];

describe('createGroupsFor', () => {
  it('gives an owner with everything on the whole list, grouped; a supplier only once its form exists', () => {
    expect(createGroupsFor(ALL)).toEqual([
      { group: 'documents', ids: ['issue_document', 'quote', 'delivery_note', 'invoice'] },
      { group: 'money', ids: ['income', 'expense', 'bill', 'cheque_in', 'cheque_out', 'conversion', 'statement', 'receipt'] },
      { group: 'people', ids: ['customer', ...supplier, 'employee'] },
      { group: 'plan', ids: ['project', 'event'] },
      { group: 'check', ids: ['allocation_check'] },
    ]);
  });

  it('gives a submitter their own expenses only', () => {
    expect(ids({ kind: 'submitter' })).toEqual(['expense', 'cheque_out', 'receipt']);
    expect(ids({ kind: 'submitter', cheques: false, receipts: false })).toEqual(['expense']);
  });

  it('gives Personal nothing of a business', () => {
    expect(ids({ kind: 'personal', issues: false, invoiceInbox: false, writesBills: false, addsEmployees: false })).toEqual(['income', 'expense', 'cheque_out', 'conversion', 'statement', 'receipt', 'customer', 'project', 'event']);
  });

  it('leaves out every document while issuing is not set up, and nothing at all on a read-only profile', () => {
    for (const id of ['issue_document', 'quote', 'delivery_note']) expect(ids({ issues: false })).not.toContain(id);
    expect(createGroupsFor({ ...ALL, writable: false })).toEqual([]);
  });

  it.each([
    ['quotes', 'quote'], ['deliveryNotes', 'delivery_note'], ['invoiceInbox', 'invoice'], ['recordsIncome', 'income'], ['writesBills', 'bill'],
    ['statements', 'statement'], ['receipts', 'receipt'], ['addsCustomers', 'customer'], ['addsEmployees', 'employee'], ['projects', 'project'],
  ] as const)('leaves out what needs %s when it is off', (fact, id) => {
    expect(ids({ [fact]: false })).not.toContain(id);
  });
});

describe('the words', () => {
  it('exist for every entry in three languages', () => {
    const read = (dictionary: unknown, key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], dictionary);
    for (const id of CREATE_IDS) for (const kind of ['business', 'personal'] as const) for (const dictionary of [ar, en, he]) expect(read(dictionary, createLabel(id, kind)), id).toEqual(expect.any(String));
  });
});
