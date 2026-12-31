/**
 * MUT-1062: the books check's routes as the server answers them (MUT-1060/1061/1094/1219 and this ticket's restore), in
 * memory, for the portal's recorded flows. FakeApi (qa/support/portalApi.ts) hands every /v1/books-check call to it and
 * tells it about each upload's `batchId`. A run reveals the seeded findings; apply, Undo, Fix all, dismiss and Restore
 * move them the way the server does (Undo marks UNDONE, so the next run brings the row back; a restore of a dismissal
 * is at once). Nothing reaches a real server.
 */

type Wire = Record<string, unknown>;
type Status = 'OPEN' | 'APPLIED' | 'DISMISSED' | 'UNDONE' | 'STALE';

export interface StubFinding {
  id: string;
  rule: 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'R9' | 'R17';
  confidence: 'EXACT' | 'SUGGESTED';
  action: string;
  actionArgs: Wire;
  receiptIds: string[];
  expenseIds: string[];
  candidates: Array<{ expenseId: string; score: number; amountMatch: 'exact' | 'conversion' | 'notes' | 'slip' | 'fx' }>;
  subjectOn: string | null;
  /** MUT-1365 (R8): the profile holding the other copy and the sides the caller may keep. */
  otherProfile?: { id: string; name: string | null; keepIn: Array<'here' | 'other'>; actionable: boolean };
  /** MUT-2819: what the side-by-side comparison draws (1.671.0-mut2819); absent = an older server. */
  compare?: Wire;
}

export interface BooksCheckSeed {
  access?: 'full' | 'counts';
  /** What a check finds, in order. */
  findings: StubFinding[];
  subjects: { receipts: Record<string, Wire>; expenses: Record<string, Wire> };
  /** false: no check has run yet (the first-run state); the first POST /runs reveals `findings`. */
  ran?: boolean;
  /** Findings whose apply answers 409 BOOKS_CHECK_STALE (records changed since the check). */
  changed?: string[];
  /** Findings whose apply answers 409 NOT_OPEN (the other copy is gone). */
  gone?: string[];
  /** A Fix all Undo that cannot take this finding back (it changed since). */
  notUndoable?: string[];
  /** What a batch summary says (GET /v1/books-check/batches/{id}). */
  batch?: { total: number; matched: number; needYou: number };
  /** The counts a free or trial plan gets, per rule. */
  counts?: Record<string, number>;
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const stale = (reason: 'CHANGED' | 'NOT_OPEN') => json({ error: { code: 'BOOKS_CHECK_STALE', message: 'stale', details: { reason }, requestId: 'qa' } }, 409);
const FIX_ALL = new Set(['R1', 'R2', 'R5']);
const STAMP = '2026-12-02T14:32:00.000Z';
const RUN_ID = 'aaaaaaaa-0000-4000-8000-000000000001';

type Window = 'MONTH' | 'M3' | 'M12';
const MONTHS_BACK: Record<Window, number> = { MONTH: 0, M3: 3, M12: 12 };
/** MUT-1654: the first day of a period (this month and the N before), in the QA machine's local calendar. */
function windowFrom(window: Window): string {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() - MONTHS_BACK[window], 1);
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-01`;
}

export class BooksCheckStub {
  /** MUT-1654: the person's remembered period (PATCH /v1/me/books-check-window); a finding is listed when its day is in it. */
  window: Window = 'M3';
  readonly access: 'full' | 'counts';
  readonly batches = new Map<string, { total: number; matched: number; needYou: number }>();
  private ran: boolean;
  private status = new Map<string, Status>();
  private fixAlls = new Map<string, string[]>();
  private runs = 0;
  /** MUT-1053/1054: what an applied or undone finding does to the receipts library (set by FakeApi). */
  hooks: { applied?: (f: StubFinding, expenseId?: string) => void; undone?: (f: StubFinding) => void } = {};

  constructor(private readonly seed: BooksCheckSeed) {
    this.access = seed.access ?? 'full';
    this.ran = seed.ran ?? true;
    for (const f of seed.findings) this.status.set(f.id, 'OPEN');
  }

  /** An upload carrying a batch id: the batch is known, with what the check says of it. */
  /** PATCH /v1/me/books-check-window. */
  setWindow(body: unknown) {
    const next = (body as { window?: string } | undefined)?.window;
    if (next !== 'MONTH' && next !== 'M3' && next !== 'M12') return json({ error: { code: 'VALIDATION_ERROR', message: 'window', details: null, requestId: 'qa' } }, 422);
    this.window = next;
    return json({ window: next });
  }

  noteUpload(batchId: unknown) {
    if (typeof batchId === 'string' && this.seed.batch) this.batches.set(batchId, this.seed.batch);
  }

  private wire(f: StubFinding, status: Status) {
    return { ...f, status };
  }

  private of(status: Status) {
    const from = windowFrom(this.shown);
    return this.seed.findings.filter((f) => this.status.get(f.id) === status && (f.subjectOn === null || f.subjectOn >= from));
  }

  /** The period the current request reads: its `window` query, else the remembered one (Home's count asks for M3). */
  private shown: Window = 'M3';

  private run() {
    const open = this.of('OPEN');
    const byRule = Object.fromEntries(['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R17', 'R27'].map((r) => [r, this.seed.counts?.[r] ?? open.filter((f) => f.rule === r).length]));
    return { id: RUN_ID, trigger: 'ON_DEMAND', status: 'DONE', startedAt: STAMP, finishedAt: STAMP, counts: { byRule, exact: open.filter((f) => f.confidence === 'EXACT').length, suggested: open.filter((f) => f.confidence === 'SUGGESTED').length } };
  }

  /** MUT-1053/1054: a receipt's open findings as `checks` on the library (full: findings and the records they name; counts: the rule only). */
  checksFor(receiptId: string): Wire[] | undefined {
    const mine = this.of('OPEN').filter((f) => f.receiptIds.includes(receiptId));
    if (!this.ran || mine.length === 0) return undefined;
    if (this.access === 'counts') return mine.map((f) => ({ rule: f.rule }));
    return mine.map((f) => {
      const keep = typeof f.actionArgs.keepReceiptId === 'string' ? f.actionArgs.keepReceiptId : null;
      const subject = this.seed.subjects.receipts[receiptId] as { kind?: string | null } | undefined;
      const role = f.rule === 'R1' ? (receiptId === keep ? 'original' : 'copy') : f.rule === 'R2' ? (subject?.kind === 'invoice' ? 'invoice' : subject?.kind === 'receipt' ? 'receipt' : 'document') : null;
      const expenseIds = [...f.expenseIds, ...f.candidates.map((c) => c.expenseId)];
      return {
        rule: f.rule, findingId: f.id, confidence: f.confidence, action: f.action, candidates: f.candidates, receiptIds: f.receiptIds, role,
        subjects: { receipts: Object.fromEntries(f.receiptIds.map((id) => [id, this.seed.subjects.receipts[id]])), expenses: Object.fromEntries(expenseIds.map((id) => [id, this.seed.subjects.expenses[id]])) },
      };
    });
  }

  /** An approve with `fileWith`: the open R2 finding naming these receipts is applied with it (its Undo unfiles them). */
  applyPair(receiptId: string): StubFinding | undefined {
    const f = this.of('OPEN').find((x) => x.rule === 'R2' && x.receiptIds.includes(receiptId));
    if (f) this.status.set(f.id, 'APPLIED');
    return f;
  }

  /** The answer to one /v1/books-check call, or undefined for a path that is not one of them. */
  answer(e: { method: string; path: string; body: unknown; query?: URLSearchParams }) {
    const asked = e.query?.get('window');
    this.shown = asked === 'MONTH' || asked === 'M3' || asked === 'M12' ? asked : this.window;
    const path = e.path.replace('/v1/books-check', '');
    if (e.method === 'GET' && path === '/latest') {
      const base = { access: this.access, window: this.shown, nextPlan: this.access === 'counts' ? 'solo' : null, run: this.ran ? this.run() : null, running: false };
      if (this.access === 'counts') return json(base);
      return json({ ...base, findings: this.ran ? this.of('OPEN').map((f) => this.wire(f, 'OPEN')) : [], dismissed: this.of('DISMISSED').map((f) => this.wire(f, 'DISMISSED')), ...(this.ran ? { subjects: this.seed.subjects } : {}) });
    }
    if (e.method === 'POST' && path === '/runs') {
      this.ran = true;
      this.runs += 1;
      // a check brings back what Undo took back; what a person dismissed stays dismissed
      for (const f of this.seed.findings) if (this.status.get(f.id) === 'UNDONE') this.status.set(f.id, 'OPEN');
      return json({ run: this.run() }, 201);
    }
    const batch = /^\/batches\/([^/]+)$/.exec(path);
    if (e.method === 'GET' && batch) {
      const summary = this.batches.get(batch[1]!);
      return summary ? json({ state: 'done', ...summary }) : json({ error: { code: 'NOT_FOUND', message: 'No such batch', details: null, requestId: 'qa' } }, 404);
    }
    if (this.access === 'counts' && e.method === 'POST') return json({ error: { code: 'PLAN_REQUIRED', message: 'plan', details: { feature: 'booksCheck', nextPlan: 'solo' }, requestId: 'qa' } }, 403);
    const one = /^\/findings\/([^/]+)\/(apply|resolve|dismiss|restore|undo)$/.exec(path);
    if (e.method === 'POST' && one) return this.finding(one[1]!, one[2]!, e);
    const fix = /^\/runs\/([^/]+)\/fix-all$/.exec(path);
    if (e.method === 'POST' && fix) {
      const applied = this.of('OPEN').filter((f) => f.confidence === 'EXACT' && FIX_ALL.has(f.rule));
      for (const f of applied) this.status.set(f.id, 'APPLIED');
      const id = `bbbbbbbb-0000-4000-8000-00000000000${this.fixAlls.size + 1}`;
      this.fixAlls.set(id, applied.map((f) => f.id));
      return json({ fixAll: { id, runId: RUN_ID, appliedAt: STAMP, findingIds: applied.map((f) => f.id) }, applied: applied.map((f) => ({ finding: this.wire(f, 'APPLIED'), affected: { receipts: f.receiptIds, expenses: f.expenseIds } })), skipped: [] });
    }
    const undoAll = /^\/fix-alls\/([^/]+)\/undo$/.exec(path);
    if (e.method === 'POST' && undoAll) {
      const ids = this.fixAlls.get(undoAll[1]!) ?? [];
      const notUndone = ids.filter((id) => this.seed.notUndoable?.includes(id));
      const undone = ids.filter((id) => !notUndone.includes(id));
      for (const id of undone) this.status.set(id, 'UNDONE');
      return json({ undone, notUndone: notUndone.map((findingId) => ({ findingId, reason: 'CHANGED' })) });
    }
    return undefined;
  }

  private finding(id: string, verb: string, e: { body: unknown } = { body: undefined }) {
    const f = this.seed.findings.find((x) => x.id === id);
    if (!f) return json({ error: { code: 'NOT_FOUND', message: 'No such finding', details: null, requestId: 'qa' } }, 404);
    const status = this.status.get(id)!;
    if (verb === 'apply') {
      if (status !== 'OPEN') return stale('NOT_OPEN');
      if (this.seed.changed?.includes(id)) return stale('CHANGED');
      if (this.seed.gone?.includes(id)) return stale('NOT_OPEN');
      this.status.set(id, 'APPLIED');
      // MUT-2091: a receipt taken out of an R2 group is not filed with the rest (`excludeReceiptIds`).
      const excluded = (e.body as { excludeReceiptIds?: string[] } | undefined)?.excludeReceiptIds ?? [];
      const filed = excluded.length > 0 ? { ...f, receiptIds: f.receiptIds.filter((r) => !excluded.includes(r)) } : f;
      this.hooks.applied?.(filed, (e.body as { expenseId?: string } | undefined)?.expenseId);
      return json({ finding: this.wire(f, 'APPLIED'), affected: { receipts: f.receiptIds, expenses: f.expenseIds } });
    }
    // MUT-2819: every choice of the comparison in one save; the spec reads what was sent.
    if (verb === 'resolve') {
      if (status !== 'OPEN') return stale('NOT_OPEN');
      if (this.seed.changed?.includes(id)) return stale('CHANGED');
      this.status.set(id, 'APPLIED');
      return json({ finding: this.wire(f, 'APPLIED'), affected: { receipts: f.receiptIds, expenses: f.expenseIds }, expenseId: f.expenseIds[0] ?? BC.e(1) });
    }
    if (verb === 'undo') {
      if (status !== 'APPLIED') return json({ undone: false, reason: 'NOT_APPLIED' });
      this.status.set(id, 'UNDONE');
      this.hooks.undone?.(f);
      return json({ undone: true });
    }
    if (verb === 'dismiss') {
      if (status !== 'OPEN') return stale('NOT_OPEN');
      this.status.set(id, 'DISMISSED');
      return json({ finding: this.wire(f, 'DISMISSED') });
    }
    if (status !== 'DISMISSED') return stale('NOT_OPEN');
    this.status.set(id, 'OPEN');
    return json({ finding: this.wire(f, 'OPEN') });
  }
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const BC = { aws: id(301), netlify: id(302), bezeq: id(303), detail: id(304), copy: id(305), pair: id(306), twin: id(307), twinGone: id(308), other: id(77), r: (n: number) => id(100 + n), e: (n: number) => id(200 + n) };

const receipt = (n: number, vendorName: string, totalMinor: string, currency: string, date: string): Wire => ({ id: BC.r(n), vendorName, totalMinor, currency, date, time: null, documentNumber: null, filingStatus: 'TO_REVIEW', expenseId: null, kind: 'invoice', mimeType: 'application/pdf', hasPreview: false });
const expense = (n: number, vendorName: string, amountMinor: string, occurredOn: string): Wire => ({ id: BC.e(n), vendorName, amountMinor, currency: 'ILS', occurredOn, occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false });

/**
 * A books check on a profile with: two exact matches by a recorded conversion (AWS, Netlify), one possible match with two
 * candidates (Bezeq) and one amount to fix (153.00 for 153.03). A batch of three says «2 matched · 1 need you».
 */
export function booksCheckWorld(over: Partial<BooksCheckSeed> = {}): BooksCheckSeed {
  const match = (fid: string, r: number, e: number): StubFinding => ({ id: fid, rule: 'R5', confidence: 'EXACT', action: 'FILE_ONTO', actionArgs: { receiptId: BC.r(r), expenseId: BC.e(e) }, receiptIds: [BC.r(r)], expenseIds: [BC.e(e)], candidates: [{ expenseId: BC.e(e), score: 1, amountMatch: 'conversion' }], subjectOn: '2026-11-05' });
  return {
    findings: [
      match(BC.aws, 1, 1),
      match(BC.netlify, 2, 2),
      { id: BC.bezeq, rule: 'R5', confidence: 'SUGGESTED', action: 'FILE_ONTO', actionArgs: { receiptId: BC.r(3), expenseId: BC.e(3) }, receiptIds: [BC.r(3)], expenseIds: [], candidates: [{ expenseId: BC.e(3), score: 0.8, amountMatch: 'exact' }, { expenseId: BC.e(4), score: 0.6, amountMatch: 'exact' }], subjectOn: '2026-11-08' },
      { id: BC.detail, rule: 'R7', confidence: 'SUGGESTED', action: 'SET_FIELD', actionArgs: { expenseId: BC.e(5), field: 'amountMinor', value: '15303' }, receiptIds: [BC.r(4)], expenseIds: [BC.e(5)], candidates: [], subjectOn: '2026-11-12' },
    ],
    subjects: {
      receipts: { [BC.r(1)]: receipt(1, 'AWS', '2999', 'USD', '2026-11-05'), [BC.r(2)]: receipt(2, 'Netlify', '1900', 'USD', '2026-11-06'), [BC.r(3)]: receipt(3, 'Bezeq', '11990', 'ILS', '2026-11-08'), [BC.r(4)]: receipt(4, 'Partner', '15303', 'ILS', '2026-11-12') },
      expenses: { [BC.e(1)]: expense(1, 'AWS', '11152', '2026-11-06'), [BC.e(2)]: expense(2, 'Netlify', '7068', '2026-11-07'), [BC.e(3)]: expense(3, 'Bezeq', '11990', '2026-11-09'), [BC.e(4)]: expense(4, 'Bezeq', '11990', '2026-11-12'), [BC.e(5)]: expense(5, 'Partner', '15300', '2026-11-12') },
    },
    batch: { total: 3, matched: 2, needYou: 1 },
    ...over,
  };
}

const subject = (n: number, over: Wire = {}): Wire => ({ ...receipt(n, 'AWS', '2999', 'USD', '2026-11-05'), ...over });

/**
 * MUT-1053/1054: receipts the books check matched, for the review and the library: AWS (exact, receipt 1 onto expense 1),
 * Bezeq (possible, receipt 3, expenses 3 and 4), a copy (receipt 5 of the filed receipt 6) and Netlify's invoice and
 * receipt, one payment (receipts 7 and 8, UESWCH-00020, nothing filed).
 */
export function booksCheckReviewWorld(over: Partial<BooksCheckSeed> = {}): BooksCheckSeed {
  const base = booksCheckWorld();
  const aws = base.findings[0]!;
  const bezeq = base.findings[2]!;
  return {
    findings: [
      aws,
      bezeq,
      { id: BC.copy, rule: 'R1', confidence: 'EXACT', action: 'DELETE_COPY', actionArgs: { keepReceiptId: BC.r(6), deleteReceiptIds: [BC.r(5)] }, receiptIds: [BC.r(5), BC.r(6)], expenseIds: [], candidates: [], subjectOn: '2026-11-05' },
      { id: BC.pair, rule: 'R2', confidence: 'EXACT', action: 'FILE_TOGETHER', actionArgs: { receiptIds: [BC.r(7), BC.r(8)], expenseId: null }, receiptIds: [BC.r(7), BC.r(8)], expenseIds: [], candidates: [], subjectOn: '2026-11-06' },
    ],
    subjects: {
      receipts: {
        [BC.r(1)]: base.subjects.receipts[BC.r(1)]!,
        [BC.r(3)]: base.subjects.receipts[BC.r(3)]!,
        [BC.r(5)]: subject(5),
        [BC.r(6)]: subject(6, { filingStatus: 'FILED', expenseId: BC.e(6) }),
        [BC.r(7)]: subject(7, { vendorName: 'Netlify', kind: 'invoice', documentNumber: 'UESWCH-00020' }),
        [BC.r(8)]: subject(8, { vendorName: 'Netlify', kind: 'receipt', documentNumber: 'UESWCH-00020' }),
      },
      expenses: { [BC.e(1)]: base.subjects.expenses[BC.e(1)]!, [BC.e(3)]: base.subjects.expenses[BC.e(3)]!, [BC.e(4)]: base.subjects.expenses[BC.e(4)]!, [BC.e(6)]: expense(6, 'AWS', '11152', '2026-11-06') },
    },
    ...over,
  };
}

/**
 * MUT-1365 (R8): one profile's report with a pair of the same file also saved in «Personal» (Shufersal, both sides may
 * be kept) and a pair of the same purchase whose other copy is gone by the time it is applied.
 */
export function booksCheckR8World(over: Partial<BooksCheckSeed> = {}): BooksCheckSeed {
  const otherProfile = { id: BC.other, name: 'Personal', keepIn: ['here', 'other'] as Array<'here' | 'other'>, actionable: true };
  return {
    findings: [
      { id: BC.twin, rule: 'R8', confidence: 'EXACT', action: 'KEEP_ONE_OF_PAIR', actionArgs: { otherProfileId: BC.other, thisReceiptId: BC.r(9), otherReceiptId: id(110) }, receiptIds: [BC.r(9)], expenseIds: [], candidates: [], subjectOn: '2026-11-05', otherProfile },
      { id: BC.twinGone, rule: 'R8', confidence: 'SUGGESTED', action: 'KEEP_ONE_OF_PAIR', actionArgs: { otherProfileId: BC.other, thisExpenseId: BC.e(7), otherExpenseId: id(210) }, receiptIds: [], expenseIds: [BC.e(7)], candidates: [], subjectOn: '2026-11-06', otherProfile },
    ],
    subjects: { receipts: { [BC.r(9)]: receipt(9, 'Shufersal', '4500', 'ILS', '2026-11-05') }, expenses: { [BC.e(7)]: expense(7, 'AWS', '11152', '2026-11-06') } },
    gone: [BC.twinGone],
    ...over,
  };
}
