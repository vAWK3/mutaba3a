import type { BooksCheckFinding } from '../api/client';

/**
 * MUT-2818: a finding's id is one run's own, so the open one is followed by what it is about. The phone's rules
 * (lib/domain/services/books_check_follow.dart); the server keeps the like as `subjectKey` and doesn't send it.
 */
const SUBJECT_ARGS = new Set(['account', 'currency', 'taxYear', 'periodKey', 'rowKey']);

/** R7 may name one expense several times, once for each field. */
const fieldOf = (f: BooksCheckFinding) => (f.rule === 'R7' ? String((f.actionArgs as Record<string, unknown>).field) : '');

function keyOf(f: BooksCheckFinding): string {
  const records = [...f.receiptIds.map((id) => `r:${id}`), ...f.expenseIds.map((id) => `e:${id}`)].sort();
  // A finding with no receipt or expense: a bill, a cheque, a period.
  const subject = () => Object.entries(f.actionArgs as Record<string, unknown>).filter(([key]) => key.endsWith('Id') || SUBJECT_ARGS.has(key)).map(([key, value]) => `${key}:${String(value)}`).sort();
  return [f.rule, fieldOf(f), ...(records.length > 0 ? records : subject())].join('|');
}

const sharesRecord = (a: BooksCheckFinding, b: BooksCheckFinding) => a.receiptIds.some((id) => b.receiptIds.includes(id)) || a.expenseIds.some((id) => b.expenseIds.includes(id));

/** Where each finding of `before` is in `after`, old id to new; one that isn't open any more is left out. */
export function booksCheckFollow(before: readonly BooksCheckFinding[], after: readonly BooksCheckFinding[]): ReadonlyMap<string, string> {
  const left = new Map(after.map((f) => [f.id, f]));
  const found = new Map<string, string>();
  const match = (same: (was: BooksCheckFinding, now: BooksCheckFinding) => boolean) => {
    for (const was of before) {
      if (found.has(was.id)) continue;
      const now = [...left.values()].find((f) => same(was, f));
      if (!now) continue;
      found.set(was.id, now.id);
      left.delete(now.id);
    }
  };
  match((was, now) => was.id === now.id);
  match((was, now) => keyOf(was) === keyOf(now));
  // A group that lost or gained a record is still the same finding.
  match((was, now) => was.rule === now.rule && fieldOf(was) === fieldOf(now) && sharesRecord(was, now));
  return found;
}

/** The id in `after` of the finding `id` of `before`, or of the next one still open when it was solved. */
export function booksCheckNext(before: readonly BooksCheckFinding[], id: string, after: readonly BooksCheckFinding[]): string | null {
  const now = booksCheckFollow(before, after);
  const at = Math.max(0, before.findIndex((f) => f.id === id));
  for (const was of [...before.slice(at), ...before.slice(0, at)]) {
    const next = now.get(was.id);
    if (next) return next;
  }
  return null;
}
