import { describe, expect, it } from 'vitest';
import {
  actionOptionsOf,
  asOf,
  approveItemOf,
  approveSummary,
  buildApproveBatches,
  checkedByDefault,
  dailyTotalOf,
  entryLinkOf,
  filterCounts,
  filtersOf,
  missingFields,
  netFromEdits,
  nextInvoiceId,
  outcomeKeyOf,
  parseDailyKey,
  refusalTarget,
  rowsOf,
  type ApproveUnit,
  type GroupRow,
  type InboxRow,
  type ItemRow,
} from '../invoiceInbox';
import type { ApproveIncomeInvoiceResult } from '../../api/client';
import { dailyGroup, invoiceItem, uxSample, walkIn } from './invoiceInbox.fixtures';

const keysOf = (rows: InboxRow[]) => rows.map((r) => r.key);
const group = (rows: InboxRow[], key: string) => rows.find((r) => r.kind === 'group' && r.key === key) as GroupRow;
const item = (rows: InboxRow[], id: string) => rows.find((r) => r.kind === 'item' && r.item.id === id) as ItemRow;

describe('rowsOf', () => {
  it('keeps server order, one group row per day at its first item, its kids only when expanded', () => {
    const { items, dailyGroups } = uxSample();
    const collapsed = rowsOf(items, dailyGroups, new Set());
    expect(keysOf(collapsed)).toEqual(['a-3381', 'b-3382', 'c-3383', 'daily:2026-12-03:ILS', 'daily:2026-12-02:ILS', 'd-3375', 'e-bill']);
    const open = rowsOf(items, dailyGroups, new Set(['daily:2026-12-03:ILS']));
    expect(keysOf(open)).toEqual(['a-3381', 'b-3382', 'c-3383', 'daily:2026-12-03:ILS', 'w-1', 'w-2', 'w-3', 'daily:2026-12-02:ILS', 'd-3375', 'e-bill']);
    expect(item(open, 'w-2').groupKey).toBe('daily:2026-12-03:ILS');
  });

  it("carries the server's total and count, the day and currency, and flags a Z report and an incomplete group", () => {
    const { items, dailyGroups } = uxSample();
    const rows = rowsOf(items, [...dailyGroups.slice(0, 1), { ...dailyGroups[1]!, complete: false }], new Set());
    const day = group(rows, 'daily:2026-12-03:ILS');
    expect(day).toMatchObject({ day: '2026-12-03', currency: 'ILS', ids: ['w-1', 'w-2', 'w-3'], totalMinor: '44550', zReport: false, mixed: false, complete: true });
    expect(group(rows, 'daily:2026-12-02:ILS')).toMatchObject({ ids: ['z-1'], zReport: true, complete: false });
  });

  it('splits a day that mixes VAT rates into one row per rate, each with its count and no total', () => {
    const items = [walkIn('w-1', '2026-12-03', '100'), walkIn('w-2', '2026-12-03', '200', { fields: { vatRateBasisPoints: 0 } }), walkIn('w-3', '2026-12-03', '300')];
    const rows = rowsOf(items, [dailyGroup('2026-12-03', 3, '600')], new Set());
    expect(rows.map((r) => r.kind)).toEqual(['group', 'group']);
    const [a, b] = rows as GroupRow[];
    expect(a).toMatchObject({ key: 'daily:2026-12-03:ILS:1800', ids: ['w-1', 'w-3'], totalMinor: null, mixed: true, rateBasisPoints: 1800 });
    expect(b).toMatchObject({ key: 'daily:2026-12-03:ILS:0', ids: ['w-2'], totalMinor: null, mixed: true, rateBasisPoints: 0 });
  });

  it('lists an item whose group the page does not total as a plain row', () => {
    const rows = rowsOf([walkIn('w-1', '2026-12-03', '100')], [], new Set());
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe('item');
  });
});

describe('missingFields', () => {
  it('needs number, date, currency and total; VAT only on a tax invoice or an invoice-receipt', () => {
    expect(missingFields(invoiceItem())).toEqual([]);
    expect(missingFields(invoiceItem({ fields: { number: null, vatMinor: null } }))).toEqual(['number', 'vatMinor']);
    expect(missingFields(invoiceItem({ fields: { docType: 'RECEIPT', vatMinor: null } }))).toEqual([]);
    expect(missingFields(invoiceItem({ fields: { grossMinor: null, documentDate: null } }))).toEqual(['documentDate', 'grossMinor']);
  });
});

describe('filtersOf / filterCounts', () => {
  const ctx = { refused: new Map<string, string>() };

  it('puts each row in its filters', () => {
    const { items, dailyGroups } = uxSample();
    const rows = rowsOf(items, dailyGroups, new Set());
    expect(filtersOf(item(rows, 'a-3381'), rows, ctx)).toEqual(['matched']);
    expect(filtersOf(item(rows, 'c-3383'), rows, ctx)).toEqual(['new']);
    expect(filtersOf(group(rows, 'daily:2026-12-03:ILS'), rows, ctx)).toEqual(['new']);
    expect(filtersOf(item(rows, 'd-3375'), rows, ctx)).toEqual(['duplicates']);
    expect(filtersOf(item(rows, 'e-bill'), rows, ctx)).toEqual(['attention']);
  });

  it('sends a failed reading, a missing field, an unusual rate, an unchecked file and a refusal to Needs attention', () => {
    const rows = rowsOf(
      [
        invoiceItem({ id: '1', reading: 'failed', suggestion: null, fields: { number: '1' } }),
        invoiceItem({ id: '2', fields: { number: null, vatMinor: null } }),
        invoiceItem({ id: '3', rateUnusual: true, fields: { number: '3' } }),
        invoiceItem({ id: '4', scanStatus: 'PENDING', fields: { number: '4' } }),
        invoiceItem({ id: '5', fields: { number: '5' } }),
      ],
      [],
      new Set(),
    );
    const refused = { refused: new Map([['5', 'BUSY']]) };
    expect(rows.map((r) => filtersOf(r, rows, refused))).toEqual([['attention'], ['attention', 'new'], ['attention', 'new'], ['attention', 'new'], ['attention', 'new']]);
  });

  it('counts the same number twice in To review as duplicates (only), and a mixed or incomplete group as attention', () => {
    const items = [invoiceItem({ id: '1', fields: { number: '77' } }), invoiceItem({ id: '2', fields: { number: '77' } }), walkIn('w-1', '2026-12-03', '1'), walkIn('w-2', '2026-12-03', '2', { fields: { vatRateBasisPoints: 0 } })];
    const rows = rowsOf(items, [dailyGroup('2026-12-03', 2, '3')], new Set());
    expect(filtersOf(rows[0]!, rows, ctx)).toEqual(['duplicates']);
    expect(filtersOf(rows[2]!, rows, ctx)).toEqual(['attention', 'new']);
  });

  it('counts top-level rows only; a row sits in attention and at most one other filter', () => {
    const { items, dailyGroups } = uxSample();
    const rows = rowsOf(items, dailyGroups, new Set(['daily:2026-12-03:ILS']));
    expect(filterCounts(rows, ctx)).toEqual({ all: 7, attention: 1, matched: 2, new: 3, duplicates: 1 });
  });
});

describe('actionOptionsOf', () => {
  const library = { receiptsLibrary: true };
  const rowOf = (overrides: Parameters<typeof invoiceItem>[0]) => rowsOf([invoiceItem(overrides)], [], new Set())[0]!;

  it('gives each suggestion its options, the default first', () => {
    expect(actionOptionsOf(rowOf({ suggestion: { action: 'attach', candidates: [{ entryKind: 'OWED', entryId: 'r' }] } }), library)).toEqual(['attach', 'addOwed', 'skip']);
    expect(actionOptionsOf(rowOf({ suggestion: { action: 'settle', candidates: [{ entryKind: 'OWED', entryId: 'r' }] } }), library)).toEqual(['settle', 'addReceived', 'skip']);
    expect(actionOptionsOf(rowOf({ suggestion: { action: 'credit', candidates: [{ entryKind: 'OWED', entryId: 'r' }] } }), library)).toEqual(['credit', 'skip']);
    expect(actionOptionsOf(rowOf({ suggestion: { action: 'add', candidates: [] } }), library)).toEqual(['addOwed', 'addReceived', 'skip']);
    expect(actionOptionsOf(rowOf({ suggestion: { action: 'add', candidates: [] }, fields: { docType: 'INVOICE_RECEIPT' } }), library)).toEqual(['addReceived', 'addOwed', 'skip']);
    expect(actionOptionsOf(rowOf({ suggestion: { action: 'duplicate', candidates: [{ entryKind: 'OWED', entryId: 'r' }] } }), library)).toEqual(['skip', 'attachExisting', 'registerAnyway']);
    expect(actionOptionsOf(rowOf({ suggestion: { action: 'duplicate', candidates: [] } }), library)).toEqual(['skip', 'registerAnyway']);
    expect(actionOptionsOf(rowOf({ billToYou: true, suggestion: { action: 'move_to_receipts', candidates: [] } }), library)).toEqual(['move', 'skip']);
    expect(actionOptionsOf(rowOf({ billToYou: true, suggestion: { action: 'move_to_receipts', candidates: [] } }), { receiptsLibrary: false })).toEqual(['skip']);
    expect(actionOptionsOf(rowOf({ reading: 'pending', suggestion: null }), library)).toEqual([]);
  });

  it('gives a group Combine or Skip, and a kid In the total or Leave out', () => {
    const { items, dailyGroups } = uxSample();
    const rows = rowsOf(items, dailyGroups, new Set(['daily:2026-12-03:ILS']));
    expect(actionOptionsOf(group(rows, 'daily:2026-12-03:ILS'), library)).toEqual(['daily', 'skip']);
    expect(actionOptionsOf(item(rows, 'w-1'), library)).toEqual(['include', 'leaveOut']);
  });
});

describe('checkedByDefault', () => {
  const rowOf = (overrides: Parameters<typeof invoiceItem>[0]) => rowsOf([invoiceItem(overrides)], [], new Set())[0]!;

  it('checks confident attach, add and daily rows only', () => {
    const { items, dailyGroups } = uxSample();
    const rows = rowsOf(items, dailyGroups, new Set());
    expect(rows.filter(checkedByDefault).map((r) => r.key)).toEqual(['a-3381', 'b-3382', 'c-3383', 'daily:2026-12-03:ILS', 'daily:2026-12-02:ILS']);
  });

  it('leaves out reading, failed, unchecked files, missing fields, an unusual rate, a duplicate of a file, and a mixed or incomplete group', () => {
    expect(checkedByDefault(rowOf({ reading: 'pending', suggestion: null }))).toBe(false);
    expect(checkedByDefault(rowOf({ reading: 'failed', suggestion: null }))).toBe(false);
    expect(checkedByDefault(rowOf({ scanStatus: 'PENDING' }))).toBe(false);
    expect(checkedByDefault(rowOf({ scanStatus: 'INFECTED' }))).toBe(false);
    expect(checkedByDefault(rowOf({ fields: { vatMinor: null } }))).toBe(false);
    expect(checkedByDefault(rowOf({ rateUnusual: true }))).toBe(false);
    expect(checkedByDefault(rowOf({ duplicateOf: 'other' }))).toBe(false);
    const mixed = rowsOf([walkIn('w-1', '2026-12-03', '1'), walkIn('w-2', '2026-12-03', '2', { fields: { vatRateBasisPoints: 0 } })], [dailyGroup('2026-12-03', 2, '3')], new Set());
    expect(mixed.some(checkedByDefault)).toBe(false);
    const short = rowsOf([walkIn('w-1', '2026-12-03', '1')], [dailyGroup('2026-12-03', 1, '1', false)], new Set());
    expect(checkedByDefault(short[0]!)).toBe(false);
  });
});

describe('approveItemOf', () => {
  const attach = invoiceItem({ suggestion: { action: 'attach', candidates: [{ entryKind: 'OWED', entryId: 'rcv-1' }] } });

  it('maps each choice to the request', () => {
    expect(approveItemOf(attach, 'attach')).toEqual({ id: 'inv-1', action: 'attach', entryKind: 'OWED', entryId: 'rcv-1' });
    const settle = invoiceItem({ suggestion: { action: 'settle', candidates: [{ entryKind: 'OWED', entryId: 'rcv-2' }] }, fields: { docType: 'RECEIPT' } });
    expect(approveItemOf(settle, 'settle')).toEqual({ id: 'inv-1', action: 'settle', receivableId: 'rcv-2' });
    expect(approveItemOf(settle, 'credit')).toEqual({ id: 'inv-1', action: 'credit', receivableId: 'rcv-2' });
    expect(approveItemOf(attach, 'skip')).toEqual({ id: 'inv-1', action: 'skip' });
    expect(approveItemOf(attach, 'addOwed')).toEqual({ id: 'inv-1', action: 'add' });
  });

  it('switches the document type when the person adds it the other way', () => {
    expect(approveItemOf(attach, 'addReceived')).toEqual({ id: 'inv-1', action: 'add', fields: { docType: 'INVOICE_RECEIPT' } });
    const receipt = invoiceItem({ fields: { docType: 'INVOICE_RECEIPT' } });
    expect(approveItemOf(receipt, 'addOwed')).toEqual({ id: 'inv-1', action: 'add', fields: { docType: 'TAX_INVOICE' } });
    expect(approveItemOf(receipt, 'addReceived')).toEqual({ id: 'inv-1', action: 'add' });
  });

  it('registers a duplicate anyway, or attaches it to the entry the server names', () => {
    const dup = invoiceItem({ suggestion: { action: 'duplicate', candidates: [{ entryKind: 'RECEIVED', entryId: 'pay-9' }] } });
    expect(approveItemOf(dup, 'registerAnyway')).toEqual({ id: 'inv-1', action: 'add', allowDuplicate: true });
    expect(approveItemOf(dup, 'attachExisting')).toEqual({ id: 'inv-1', action: 'attach', entryKind: 'RECEIVED', entryId: 'pay-9' });
  });

  it('sends the client only when the person chose one, never for an unchanged read name', () => {
    expect(approveItemOf(attach, 'addOwed', { client: { id: 'c-9' } })).toEqual({ id: 'inv-1', action: 'add', customer: { id: 'c-9' } });
    expect(approveItemOf(attach, 'addOwed', { client: { name: 'Sahar' } })).toEqual({ id: 'inv-1', action: 'add', customer: { name: 'Sahar', taxId: null } });
    expect(approveItemOf(attach, 'addOwed', { client: null })).toEqual({ id: 'inv-1', action: 'add' });
    expect(approveItemOf(attach, 'attach', { client: { id: 'c-9' } })).not.toHaveProperty('customer');
  });

  it("carries the drawer's corrections as fields, merged with a type switch, and a chosen candidate", () => {
    expect(approveItemOf(attach, 'addReceived', { fields: { number: '9' } })).toEqual({ id: 'inv-1', action: 'add', fields: { number: '9', docType: 'INVOICE_RECEIPT' } });
    expect(approveItemOf(attach, 'attach', { candidate: { entryKind: 'RECEIVED', entryId: 'p-2' } })).toEqual({ id: 'inv-1', action: 'attach', entryKind: 'RECEIVED', entryId: 'p-2' });
  });
});

describe('parseDailyKey / dailyTotalOf', () => {
  it('reads the day and currency, with an optional rate', () => {
    expect(parseDailyKey('daily:2026-12-03:ILS')).toEqual({ day: '2026-12-03', currency: 'ILS', rate: null });
    expect(parseDailyKey('daily:2026-12-03:ILS:1800')).toEqual({ day: '2026-12-03', currency: 'ILS', rate: '1800' });
    expect(parseDailyKey('nope')).toBeNull();
  });

  it('builds the daily total from the ids left in', () => {
    const { items, dailyGroups } = uxSample();
    const rows = rowsOf(items, dailyGroups, new Set());
    expect(dailyTotalOf(group(rows, 'daily:2026-12-03:ILS'), new Set(['w-2']))).toEqual({ ids: ['w-1', 'w-3'], day: '2026-12-03', currency: 'ILS' });
  });
});

describe('buildApproveBatches', () => {
  const unitItem = (id: string): ApproveUnit => ({ kind: 'item', item: { id, action: 'add' } });
  const unitDaily = (n: number, prefix: string): ApproveUnit => ({ kind: 'daily', total: { ids: Array.from({ length: n }, (_, i) => `${prefix}${i}`), day: '2026-12-03', currency: 'ILS' } });

  it('packs at most 50 ids a request, items and daily totals together, in order', () => {
    const units = [...Array.from({ length: 30 }, (_, i) => unitItem(`i${i}`)), unitDaily(15, 'g'), ...Array.from({ length: 10 }, (_, i) => unitItem(`j${i}`))];
    const { requests } = buildApproveBatches(units);
    expect(requests).toHaveLength(2);
    expect(requests[0]!.items).toHaveLength(35);
    expect(requests[0]!.dailyTotals).toHaveLength(1);
    expect(requests[0]!.items!.length + requests[0]!.dailyTotals![0]!.ids.length).toBe(50);
    expect(requests[1]!.items!.map((x) => x.id)).toEqual(['j5', 'j6', 'j7', 'j8', 'j9']);
  });

  it('never splits a group; a group of 50 makes its own request', () => {
    const { requests } = buildApproveBatches([unitItem('a'), unitDaily(50, 'g'), unitItem('b')]);
    expect(requests.map((r) => [r.items?.length ?? 0, r.dailyTotals?.length ?? 0])).toEqual([[1, 0], [0, 1], [1, 0]]);
  });

  it('sends moves apart, after, and nothing when nothing is checked', () => {
    const { requests, moves } = buildApproveBatches([unitItem('a'), { kind: 'move', id: 'bill' }]);
    expect(requests).toHaveLength(1);
    expect(moves).toEqual(['bill']);
    expect(buildApproveBatches([])).toEqual({ requests: [], moves: [] });
  });
});

describe('approveSummary', () => {
  const result = (id: string, status: ApproveIncomeInvoiceResult['status'], action?: string, receivableId?: string): ApproveIncomeInvoiceResult => ({
    id,
    status,
    reason: status === 'refused' ? 'BUSY' : null,
    outcome: action ? ({ action, receivableId } as ApproveIncomeInvoiceResult['outcome']) : null,
    entry: null,
    differenceMinor: null,
    outstandingMinor: null,
  });

  it('counts linked, added, one daily total per group, skipped and refused; zero parts omitted', () => {
    const results = [
      result('1', 'approved', 'attach'),
      result('2', 'approved', 'settle'),
      result('3', 'approved', 'add'),
      result('w1', 'approved', 'daily', 'r-day'),
      result('w2', 'approved', 'daily', 'r-day'),
      result('z', 'approved', 'daily', 'r-z'),
      result('4', 'skipped'),
      result('5', 'refused'),
    ];
    expect(approveSummary(results, 0)).toEqual([
      ['linked', 2],
      ['added', 1],
      ['daily', 2],
      ['skipped', 1],
      ['refused', 1],
    ]);
    expect(approveSummary([result('1', 'approved', 'credit')], 2)).toEqual([
      ['linked', 1],
      ['moved', 2],
    ]);
  });
});

describe('refusalTarget', () => {
  it('maps each reason to where it shows', () => {
    expect(refusalTarget('FIELD_MISSING', { field: 'vatMinor' })).toEqual({ place: 'field', field: 'vatMinor' });
    expect(refusalTarget('AMOUNTS_DONT_ADD_UP')).toEqual({ place: 'field', field: 'vatMinor' });
    expect(refusalTarget('RATE_UNCONFIRMED')).toEqual({ place: 'field', field: 'vatRateBasisPoints' });
    expect(refusalTarget('AMOUNT_INVALID')).toEqual({ place: 'field', field: 'grossMinor' });
    expect(refusalTarget('DATE_INVALID')).toEqual({ place: 'field', field: 'documentDate' });
    expect(refusalTarget('WRONG_DOC_TYPE')).toEqual({ place: 'switch' });
    for (const reason of ['CUSTOMER_REQUIRED_FOR_OWED', 'CUSTOMER_NOT_FOUND', 'TAX_ID_INVALID']) expect(refusalTarget(reason)).toEqual({ place: 'client' });
    expect(refusalTarget('DOCUMENT_NUMBER_EXISTS')).toEqual({ place: 'duplicate' });
    for (const reason of ['ENTRY_NOT_FOUND', 'ENTRY_NOT_OPEN', 'RECEIVABLE_NOT_OPEN', 'EXTERNAL_INVOICE_EXISTS', 'ISSUED_HERE', 'HAS_DOCUMENT', 'CURRENCY_MISMATCH', 'EXCEEDS_OUTSTANDING', 'CREDIT_EXCEEDS_OUTSTANDING']) {
      expect(refusalTarget(reason)).toEqual({ place: 'matches' });
    }
    for (const reason of ['NOT_SCANNED', 'STALE', 'BUSY', 'NOT_FOUND', 'NOT_REVIEWABLE', 'BILL_TO_YOU', 'MIXED_DAILY_GROUP', 'MIXED_VAT_RATES']) expect(refusalTarget(reason)).toEqual({ place: 'banner' });
    expect(refusalTarget('SOMETHING_NEW')).toEqual({ place: 'banner' });
    expect(refusalTarget('FIELD_MISSING')).toEqual({ place: 'banner' });
  });
});

describe('nextInvoiceId', () => {
  const queue = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('is the next one, wraps to the first, and is null when it is the only one', () => {
    expect(nextInvoiceId(queue, 'a')).toBe('b');
    expect(nextInvoiceId(queue, 'c')).toBe('a');
    expect(nextInvoiceId([{ id: 'a' }], 'a')).toBeNull();
    expect(nextInvoiceId([{ id: 'a' }, { id: 'a' }], 'a')).toBeNull();
  });
});

describe('netFromEdits', () => {
  it('is gross less VAT in minor units, null when negative or unknown', () => {
    expect(netFromEdits('118000', '18000')).toBe('100000');
    expect(netFromEdits('100', '0')).toBe('100');
    expect(netFromEdits('100', '200')).toBeNull();
    expect(netFromEdits(null, '1')).toBeNull();
    expect(netFromEdits('123456789012345678', '1')).toBe('123456789012345677');
  });
});

describe('outcomeKeyOf / entryLinkOf', () => {
  it('names what an approval made', () => {
    expect(outcomeKeyOf(invoiceItem({ status: 'APPROVED', outcome: { action: 'add', receivableId: 'r' } }))).toBe('addedOwed');
    expect(outcomeKeyOf(invoiceItem({ status: 'APPROVED', outcome: { action: 'add', receivableId: 'r', paymentId: 'p' }, fields: { docType: 'INVOICE_RECEIPT' } }))).toBe('addedReceived');
    expect(outcomeKeyOf(invoiceItem({ status: 'APPROVED', outcome: { action: 'attach' } }))).toBe('attached');
    expect(outcomeKeyOf(invoiceItem({ status: 'MOVED', outcome: { action: 'moved', receiptId: 'x' } }))).toBe('moved');
    expect(outcomeKeyOf(invoiceItem({ status: 'DISCARDED' }))).toBe('discarded');
    expect(outcomeKeyOf(invoiceItem())).toBeNull();
  });

  it('opens the entry it made: an Owed, else a Received, else a moved receipt', () => {
    expect(entryLinkOf('p1', { action: 'add', receivableId: 'r', paymentId: 'p' }, 'TAX_INVOICE')).toEqual({ to: '/p/p1/owed', search: { income: 'r' } });
    expect(entryLinkOf('p1', { action: 'settle', receivableId: 'r', paymentId: 'p' }, 'RECEIPT')).toEqual({ to: '/p/p1/owed', search: { view: 'received', payment: 'p' } });
    expect(entryLinkOf('p1', { action: 'moved', receiptId: 'x' }, null)).toEqual({ to: '/p/p1/expenses/receipts/x', search: {} });
    expect(entryLinkOf('p1', null, null)).toBeNull();
  });
});

describe('asOf (the As column)', () => {
  const { items, dailyGroups } = uxSample();
  const rows = rowsOf(items, dailyGroups, new Set(['daily:2026-12-03:ILS']));
  const row = (key: string) => rows.find((r) => r.key === key)!;

  it('says what the chosen action registers the invoice as', () => {
    expect(asOf(row('a-3381'), 'attach')).toBe('owed');
    expect(asOf(row('b-3382'), 'attach')).toBe('received');
    expect(asOf(row('c-3383'), 'addOwed')).toBe('owed');
    expect(asOf(row('c-3383'), 'addReceived')).toBe('received');
    expect(asOf(row('a-3381'), 'settle')).toBe('received');
    expect(asOf(row('a-3381'), 'credit')).toBe('owed');
    expect(asOf(row('daily:2026-12-03:ILS'), 'daily')).toBe('daily');
    expect(asOf(row('w-1'), 'include')).toBe('daily');
    expect(asOf(row('e-bill'), 'move')).toBe('expense');
    expect(asOf(row('d-3375'), 'registerAnyway')).toBe('owed');
    expect(asOf(row('d-3375'), 'attachExisting')).toBe('owed');
    expect(asOf(row('d-3375'), 'skip')).toBeNull();
    expect(asOf(row('w-1'), 'leaveOut')).toBeNull();
    expect(asOf(row('a-3381'), null)).toBeNull();
  });
});
