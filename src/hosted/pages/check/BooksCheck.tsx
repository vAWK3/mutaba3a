import { RecordQuestionSection } from '../../inquiries/RecordQuestionSection';
import { questionOfFinding } from '../../inquiries/inquiryRules';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useAccountDrawers } from '../../shell/AccountDrawers';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { ApiError, apiErrorReason, type BooksCheckFinding, type BooksCheckLatest, type BooksCheckWindow, type Expense, type ResolveBooksCheckFindingRequest } from '../../api/client';
import { trackBooksCheck, trackPortal } from '../../analytics/portalAnalytics';
import { profilePagePath } from '../../shell/youRoutes';
import { Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { ErrorIcon } from '../../../components/icons/generated';
import { useWriteOffOn } from '../../data/writeOffQueries';
import { booksCheckNext } from '../../data/booksCheckFollow';
import { countBucket, daysBucket, groupsOf, kindCountsOf, pageStateOf, rowOf, ruleEvent, summaryOf, type Kind, type Row, type Side } from '../../data/booksCheckRules';
import {
  isBooksCheckOff,
  staleReasonOf,
  useApplyFinding,
  useBooksCheckLatest,
  useBooksCheckWindow,
  useDismissFinding,
  useResolveFinding,
  useFixAll,
  useRestoreFinding,
  useRunBooksCheck,
  useUndoFinding,
  useUndoFixAll,
  dropFromReport,
  booksCheckKey,
} from '../../data/booksCheckQueries';
import { clearBatch } from '../../data/booksCheckBatch';
import { useAttachReceipt } from '../../data/bankStatementQueries';
import { checkReceiptFile } from '../../data/receiptFileRules';
import { useOnline } from '../../data/useOnline';
import { usePaymentsClosed } from '../../data/usePaymentsClosed';
import { useQueryClient } from '@tanstack/react-query';
import { formatRunTime } from './booksCheckFormat';
import { Amount, CandidateList, Chip, GroupTitle, RecordLine, ReportGroup, Spinner, StateScene } from './BooksCheckParts';
import { ExpenseDrawer, type ExpenseEditUndo } from '../../components/ExpenseDrawer';
import { useExpense, useUpdateExpense } from '../../data/expenseQueries';
import { holdExpenseDelete } from '../../data/heldExpenseDelete';
import { useReceipt } from '../../data/receiptQueries';
import { recordOf, recordParam, type BooksCheckSearch, type RecordRef } from './recordSearch';
import { ReceiptReviewDrawer } from '../views/ReceiptReview';
import { changedFieldsEvent, removedRow, removedLeftBucket } from './recordChanges';
import { PairCard, type PairState } from './PairCard';
import { SamePaymentCard } from './SamePaymentCard';
import { ComparePane } from './ComparePane';
import { comparisonOf, type Comparison } from '../../data/comparisonRules';
import { useMe, useOptionalProfile } from '../../session/me';
import { usePortalNav } from '../../session/features';
import { BusinessDetailsDrawer } from '../../components/BusinessDetailsDrawer';
import { useTaxIdentity } from '../../data/taxIdentityQueries';
import { useAccountWord } from '../../data/useAccountWord';
import { useCauseText } from './useCauseText';
import { useR17Text } from './useR17Text';
import { trackVatAtRiskOpened } from '../../analytics/vatAtRisk';
import { useBooksState, useCheckOnChange, type Books } from '../../data/booksMonths';
import './booksCheck.css';
import { useShownName } from '../../data/businessName';

/**
 * The Books check report (MUT-1062, ux.md §4, Basel's pick A). It reads the server's report and applies its fixes; it
 * never matches anything itself. Groups in severity order with needs-you rows first, a detail pane with both sides, the
 * cause and the fix, one tap per fix, Fix all for the sure ones, Dismiss with a list to Restore from, and Undo in the
 * toast (6 s). No confirm dialogs. `readOnly` (a lapsed profile, an accountant) shows the last report with no actions.
 */

const LAST_OPENED_KEY = 'mtb3a.booksCheck.lastOpened';
const WINDOWS: readonly BooksCheckWindow[] = ['MONTH', 'M3', 'M12'];
/** The pair card's collapse (the toggle spring's 350 ms) plus a frame; the card is drawn until then. Reduced motion fades in 150 ms. */
const PAIR_LEAVE_MS = 360;

interface BooksCheckProps {
  profileId: string;
  readOnly: boolean;
  /** Where to go when the server has the check off or the role has none. */
  leaveTo: string;
  /** An accountant on a client's books: the teaser has no See plans (the client pays). */
  accountant?: boolean;
  /** MUT-2817: one month of the books (YYYY-MM). */
  month?: string;
}

/** The rules whose things another step of the books counts (the server's `books/steps.ts`). */
const REVIEW_RULES: ReadonlySet<string> = new Set(['R3', 'R5']);
const NEEDS_RULES: ReadonlySet<string> = new Set(['R4', 'R17']);

/** MUT-2817: in the books, a finding is shown in one step only, and on a month's page in its month only. */
const inBooks = (finding: BooksCheckFinding, books: Books, month: string | undefined) =>
  !(books.hasReview && REVIEW_RULES.has(finding.rule)) && !(books.hasNeedsReceipt && NEEDS_RULES.has(finding.rule)) && (!month || finding.subjectOn?.slice(0, 7) === month);

export function BooksCheck({ profileId, readOnly, leaveTo, accountant = false, month }: BooksCheckProps) {
  const profile = useOptionalProfile();
  const state = useBooksState(accountant ? null : profile);
  const books = state.status === 'on' ? state.books : null;
  // In the books the whole year's report is read, so every month has its own; the period control goes
  const latest = useBooksCheckLatest(profileId, state.status !== 'pending', books ? 'M12' : undefined);
  const queryClient = useQueryClient();
  const { t } = useLanguage();
  if (latest.isError && isBooksCheckOff(latest.error)) return <Navigate to={leaveTo} replace />;
  if (latest.isPending) return <Skeleton rows={4} />;
  if (latest.isError) {
    return (
      <div className="hp-bc-error" role="alert">
        <ErrorIcon className="hp-banner-icon" />
        <span>{t('hosted.booksCheck.failed')}</span>
        <Button variant="secondary" size="sm" onClick={() => void queryClient.invalidateQueries({ queryKey: booksCheckKey(profileId, 'latest') })}>
          {t('hosted.booksCheck.retry')}
        </Button>
      </div>
    );
  }
  return <Report profileId={profileId} data={latest.data} readOnly={readOnly} accountant={accountant} books={books} month={month} />;
}

function readLastOpened(profileId: string): number | null {
  try {
    const value = Date.parse(localStorage.getItem(`${LAST_OPENED_KEY}.${profileId}`) ?? '');
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function writeLastOpened(profileId: string, at: number) {
  try {
    localStorage.setItem(`${LAST_OPENED_KEY}.${profileId}`, new Date(at).toISOString());
  } catch {
    // A convenience only
  }
}

function Report({ profileId, data, readOnly, accountant, books, month }: { profileId: string; data: BooksCheckLatest; readOnly: boolean; accountant: boolean; books: Books | null; month: string | undefined }) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const online = useOnline();
  const cause = useCauseText();
  const run = useRunBooksCheck(profileId);
  const apply = useApplyFinding(profileId);
  const resolve = useResolveFinding(profileId);
  const dismiss = useDismissFinding(profileId);
  const restore = useRestoreFinding(profileId);
  const undo = useUndoFinding(profileId);
  const fixAll = useFixAll(profileId);
  const undoFixAll = useUndoFixAll(profileId);
  const windowChoice = useBooksCheckWindow(profileId, (next) => trackBooksCheck('books_check_window_changed', { window: next.toLowerCase() }));
  const attach = useAttachReceipt(profileId);
  const fileInput = useRef<HTMLInputElement>(null);
  const addFor = useRef<Row | null>(null);

  // MUT-2117: R20's row names the account; ask for the accounts only when one is on the page.
  useAccountWord(profileId, (data.findings ?? []).some((f) => f.rule === 'R20'));
  // MUT-1662: R14 is a write-off surface: it hides with WRITE_OFF.
  const writeOffOn = useWriteOffOn();
  // MUT-1903: R15 waits for its row (the Form 101 employer surfaces, MUT-1905); the server sends it only while FORM_101 is on.
  // MUT-2206: a row whose expense is being deleted (held behind its Undo toast) is hidden until Undo or the next check.
  const [heldIds, setHeldIds] = useState<ReadonlySet<string>>(new Set());
  const findings = useMemo(
    () => (data.findings ?? []).filter((f) => (f.rule !== 'R14' || writeOffOn) && f.rule !== 'R15' && !f.expenseIds.some((id) => heldIds.has(id)) && (!books || inBooks(f, books, month))),
    [data.findings, writeOffOn, heldIds, books, month],
  );
  const state = pageStateOf(books ? { ...data, findings } : data);
  // Fix all applies the whole run, so it is offered only when every sure one is on this page
  const fixesAll = !books || summaryOf(data.findings ?? []).fixAll <= summaryOf(findings).fixAll;
  const [expanded, setExpanded] = useState<ReadonlySet<Kind>>(new Set());
  const allGroups = useMemo(() => groupsOf(findings, data.subjects, expanded), [findings, data.subjects, expanded]);
  // R8 and R27 pairs are cards in their own section (layout A, no detail pane); every other group is the list beside the pane.
  const groups = useMemo(() => allGroups.filter((g) => g.kind !== 'profiles' && g.kind !== 'samepay'), [allGroups]);
  const pairRows = useMemo(() => allGroups.find((g) => g.kind === 'profiles')?.rows ?? [], [allGroups]);
  const samePayments = useMemo(() => allGroups.find((g) => g.kind === 'samepay')?.rows ?? [], [allGroups]);
  const me = useMe();
  const thisProfile = me.profiles.find((p) => p.id === profileId);
  const thisName = thisProfile ? bizName(thisProfile) : null;
  const [leavingPairs, setLeavingPairs] = useState<ReadonlyMap<string, { row: Row; index: number }>>(new Map());
  const [stalePairs, setStalePairs] = useState<ReadonlySet<string>>(new Set());
  const summary = summaryOf(findings);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [changedIds, setChangedIds] = useState<ReadonlySet<string>>(new Set());
  // MUT-2089: a row whose record went since the check reads Changed since the check, with Check again.
  const shownChanged = useMemo(() => {
    const gone = allGroups.flatMap((g) => g.rows).filter((r) => r.gone).map((r) => r.id);
    return gone.length === 0 ? changedIds : new Set([...changedIds, ...gone]);
  }, [allGroups, changedIds]);
  const [chosenExpense, setChosenExpense] = useState<Record<string, string>>({});
  const [dismissedOpen, setDismissedOpen] = useState(false);
  // MUT-2091 (pick B): R2 receipts taken out of their group, rows re-checking. MUT-2207: the record open in its drawer is
  // in the address (`?record=…&finding=…`), so Back closes it and a reload opens it again.
  const search = useSearch({ strict: false }) as BooksCheckSearch;
  const router = useRouter();
  const recordRef = recordOf(search.record);
  const record = recordRef && !heldIds.has(recordRef.id) ? recordRef : null;
  const nav = usePortalNav();
  const fixingBusiness = nav && !accountant && !readOnly && search.fix === 'business';
  const recordRow = search.finding ? (allGroups.flatMap((g) => g.rows).find((r) => r.id === search.finding) ?? null) : null;
  // Whether this page pushed the open record's history entry: closing then goes back, leaving no entry behind.
  const pushed = useRef(false);
  useEffect(() => {
    if (!recordRef && !search.fix) pushed.current = false;
  }, [recordRef, search.fix]);
  const [removed, setRemoved] = useState<Readonly<Record<string, readonly string[]>>>({});
  const [checkingIds, setCheckingIds] = useState<ReadonlySet<string>>(new Set());
  // MUT-2206: an accountant's client book has no profile open (useProfile would throw there).
  const profile = useOptionalProfile();
  const updateExpense = useUpdateExpense(profileId);

  const shownPairs = useMemo(() => {
    const rows = pairRows.filter((r) => !leavingPairs.has(r.id));
    for (const { row, index } of [...leavingPairs.values()].sort((a, b) => a.index - b.index)) rows.splice(Math.min(index, rows.length), 0, row);
    return rows;
  }, [pairRows, leavingPairs]);
  const allRows = groups.flatMap((g) => g.rows);
  // The detail pane shows the picked row, else the one it showed (MUT-2818: followed over a new check's new ids, or the
  // next one when that is solved), else the first one that needs the person, else the first.
  const [shown, setShown] = useState<{ id: string; of: typeof findings; order: readonly BooksCheckFinding[] } | null>(null);
  const keptId = shown ? booksCheckNext(shown.order, shown.id, allRows.map((r) => r.finding)) : null;
  const listed = allRows.find((r) => r.id === pickedId) ?? allRows.find((r) => r.id === keptId) ?? allRows.find((r) => !r.exact) ?? allRows[0] ?? null;
  // Noted during render, so the next report is read against the one on screen.
  if (listed && (shown?.id !== listed.id || shown.of !== findings)) setShown({ id: listed.id, of: findings, order: allRows.map((r) => r.finding) });
  // MUT-2091: an R2 group with receipts taken out is drawn (and applied) without them.
  const selected = listed && removed[listed.id] ? removedRow(listed, removed[listed.id]!, data.subjects) : listed;
  const running = data.running || run.isPending;
  const idle = online && !running;
  const canAct = !readOnly && idle;

  // One count per visit: the report was opened (and how long since the last time).
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    clearBatch(profileId);
    trackBooksCheck('books_check_report_opened', { access: data.access });
    const before = readLastOpened(profileId);
    if (before !== null) trackBooksCheck('books_check_returned', { days_bucket: daysBucket((Date.now() - before) / 86_400_000) });
    writeLastOpened(profileId, Date.now());
    if (data.access === 'counts') trackBooksCheck('books_check_teaser_seen');
  }, [data.access, profileId]);

  const startCheck = () =>
    run.mutate(undefined, {
      onSuccess: () => {
        trackBooksCheck('books_check_run', { trigger: 'on_demand' });
        setChangedIds(new Set());
      },
    });

  useCheckOnChange(Boolean(books?.check?.changed) && !readOnly && !accountant && online && !data.running, () => startCheck());

  const undoToast = (message: string, onAction: () => void) => showToast(message, { tone: 'info', motion: 'undo', action: { label: t('hosted.booksCheck.undo'), onAction } });

  const onUndoOne = (findingId: string, otherProfileId?: string) =>
    undo.mutate(otherProfileId ? { findingId, otherProfileId } : findingId, {
      onSuccess: (result) => showToast(t(result.undone ? 'hosted.booksCheck.toast.undone' : 'hosted.booksCheck.changed'), { tone: 'info' }),
      onError: () => showToast(t('hosted.booksCheck.failed')),
    });

  const onApply = (row: Row) => {
    const expenseId = chosenExpense[row.id];
    const picked = expenseId && expenseId !== row.finding.actionArgs.expenseId ? expenseId : undefined;
    const excluded = removed[row.id];
    apply.mutate(
      { finding: row.finding, expenseId: picked, ...(excluded && excluded.length > 0 ? { excludeReceiptIds: [...excluded] } : {}) },
      {
        onSuccess: () => {
          trackBooksCheck('books_check_finding_applied', { rule: ruleEvent(row.finding.rule), confidence: row.exact ? 'exact' : 'suggested' });
          setPickedId(null);
          // MUT-1284: an entry in the books is never taken back, so R23 offers no Undo.
          if (row.finding.action === 'RESYNC_SOURCE') showToast(t('hosted.booksCheck.toast.R23'), { tone: 'info' });
          else undoToast(t(`hosted.booksCheck.toast.${row.finding.rule}`), () => onUndoOne(row.finding.id));
        },
        onError: (error) => onRefused(row, error),
      },
    );
  };

  /** 409 STALE: records moved → the row says so and offers Check again; already done → the row just leaves. */
  const onRefused = (row: Row, error: unknown) => {
    const reason = staleReasonOf(error);
    if (reason === 'CHANGED') setChangedIds((current) => new Set(current).add(row.id));
    else if (reason === 'NOT_OPEN') {
      dropFromReport(queryClient, profileId, [row.id]);
      void queryClient.invalidateQueries({ queryKey: booksCheckKey(profileId, 'latest') });
    } else if (error instanceof ApiError && error.status === 403) showToast(t('hosted.booksCheck.failed'));
    else showToast(t('hosted.booksCheck.failed'));
  };

  /** MUT-2819: every choice of the comparison in one save, with one Undo. */
  const onResolve = (row: Row, comparison: Comparison, body: ResolveBooksCheckFindingRequest) =>
    resolve.mutate(
      { finding: row.finding, body },
      {
        onSuccess: () => {
          trackBooksCheck('books_check_finding_applied', { rule: ruleEvent(row.finding.rule), confidence: row.exact ? 'exact' : 'suggested' });
          setPickedId(null);
          undoToast(t(comparison.kind === 'expense-receipt' ? 'hosted.booksCheck.toast.saved' : 'hosted.booksCheck.toast.R2'), () => onUndoOne(row.finding.id));
        },
        onError: (error) => {
          if (staleReasonOf(error) !== null) return onRefused(row, error);
          // A lock that came since the check (the pane says «Couldn't save»): the refetched report draws it.
          if (error instanceof ApiError && apiErrorReason(error) !== null) void queryClient.invalidateQueries({ queryKey: booksCheckKey(profileId, 'latest') });
        },
      },
    );

  const onDismiss = (row: Row, said = 'hosted.booksCheck.toast.dismissed') =>
    dismiss.mutate(row.finding, {
      onSuccess: () => {
        trackBooksCheck('books_check_finding_dismissed', { rule: ruleEvent(row.finding.rule) });
        setPickedId(null);
        undoToast(t(said), () => restore.mutate(row.finding));
      },
      onError: (error) => onRefused(row, error),
    });

  /** An R8 row takes its place back at the end of its collapse: it stays drawn while it leaves, though the report already lost it. */
  const leavePair = (row: Row) => {
    setLeavingPairs((current) => new Map(current).set(row.id, { row, index: Math.max(0, pairRows.findIndex((r) => r.id === row.id)) }));
    window.setTimeout(() => setLeavingPairs((current) => {
      const next = new Map(current);
      next.delete(row.id);
      return next;
    }), PAIR_LEAVE_MS);
  };

  const onKeepIn = (row: Row, keepIn: 'here' | 'other') => {
    const otherId = row.finding.otherProfile?.id;
    apply.mutate(
      { finding: row.finding, keepIn },
      {
        onSuccess: () => {
          trackBooksCheck('books_check_finding_applied', { rule: ruleEvent(row.finding.rule), confidence: row.exact ? 'exact' : 'suggested', keep_side: keepIn });
          leavePair(row);
          // The copy that went is on the side not kept.
          const gone = keepIn === 'here' ? (row.pair?.other?.name ?? t('hosted.booksCheck.r8.another')) : (thisName ?? t('hosted.booksCheck.r8.here'));
          undoToast(t('hosted.booksCheck.r8.toastKept', { p: gone }), () => onUndoOne(row.finding.id, otherId));
        },
        onError: (error) => onRefusedPair(row, error),
      },
    );
  };

  /** MUT-2560: the two entries become the one the server says stays. */
  const onKeepOne = (row: Row) =>
    apply.mutate(
      { finding: row.finding },
      {
        onSuccess: () => {
          trackBooksCheck('books_check_finding_applied', { rule: ruleEvent(row.finding.rule), confidence: 'suggested' });
          undoToast(t('hosted.lookalike.saved'), () => onUndoOne(row.finding.id));
        },
        // A document or a cheque since the check: the two can't be made one any more, which a new check says.
        onError: (error) => (error instanceof ApiError && error.status === 409 && staleReasonOf(error) === null ? setChangedIds((current) => new Set(current).add(row.id)) : onRefusedPair(row, error)),
      },
    );

  /** 409 on a pair: records moved → «Changed since the check»; gone or done already → «No longer applies»; both offer Check again, never a half action. */
  const onRefusedPair = (row: Row, error: unknown) => {
    const reason = staleReasonOf(error);
    if (reason === 'CHANGED') setChangedIds((current) => new Set(current).add(row.id));
    else if (reason === 'NOT_OPEN') setStalePairs((current) => new Set(current).add(row.id));
    else showToast(t('hosted.booksCheck.failed'));
  };

  const onBothRight = (row: Row) =>
    dismiss.mutate(row.finding, {
      onSuccess: () => {
        trackBooksCheck('books_check_finding_dismissed', { rule: ruleEvent(row.finding.rule) });
        leavePair(row);
        undoToast(t('hosted.booksCheck.toast.dismissed'), () => restore.mutate(row.finding));
      },
      onError: (error) => onRefusedPair(row, error),
    });

  const onFixAll = () => {
    if (!data.run) return;
    fixAll.mutate(data.run.id, {
      onSuccess: (result) => {
        const n = result.applied.length;
        if (n === 0) return showToast(t('hosted.booksCheck.changed'), { tone: 'info' });
        trackBooksCheck('books_check_fix_all', { count_bucket: countBucket(n) });
        setPickedId(null);
        undoToast(t('hosted.booksCheck.toast.all', { n }), () =>
          undoFixAll.mutate(result.fixAll.id, {
            onSuccess: (undone) => {
              trackBooksCheck('books_check_fix_all_undone');
              const total = undone.undone.length + undone.notUndone.length;
              showToast(undone.notUndone.length === 0 ? t('hosted.booksCheck.toast.undone') : t('hosted.booksCheck.toast.undoPart', { a: undone.undone.length, b: total, c: undone.notUndone.length }), { tone: 'info' });
            },
            onError: () => showToast(t('hosted.booksCheck.failed')),
          }),
        );
      },
      onError: () => showToast(t('hosted.booksCheck.failed')),
    });
  };

  const onOpen = (row: Row) => {
    const action = row.action;
    // MUT-2091: a next step that is the record itself opens it over the page.
    if (action.type === 'review') showRecord(row, { of: 'receipt', id: action.receiptId });
    else if (action.type === 'expense') showRecord(row, { of: 'expense', id: action.expenseId });
    else if (action.type === 'bill') void navigate({ to: `/p/${profileId}/expenses`, search: { view: 'bills', bill: action.billId, ...(action.pane ? { billPane: action.pane } : {}) } } as never);
    else if (action.type === 'statement') void navigate({ to: `/p/${profileId}/expenses/statements${action.readId ? `/${action.readId}` : ''}` } as never);
    else if (action.type === 'cheque') void navigate({ to: `/p/${profileId}/expenses`, search: { view: 'clear' } } as never);
    else if (action.type === 'needsReceipt') {
      trackVatAtRiskOpened('books_check');
      void navigate({ to: `/p/${profileId}/expenses`, search: { view: 'needs', from: action.from, to: action.to } } as never);
    } else if (action.type === 'writtenOff') void navigate({ to: `/p/${profileId}/owed`, search: { writtenOff: true } } as never);
    // MUT-2553: with the sidebar on they open over the list; off, the shell takes the person to the profile's page
    else if (action.type === 'businessDetails') openOver(nav ? { fix: 'business', finding: row.id } : { businessDetails: profileId });
    else if (action.type === 'addPayslip') {
      void trackPortal('payroll_payslip_ask_opened', { source: 'books_check' });
      void navigate({ to: profilePagePath(profileId, profileId, 'employees') } as never);
    } else if (action.type === 'addReceipt') {
      addFor.current = row;
      fileInput.current?.click();
    }
  };

  /** MUT-2207: opening pushes a history entry; closing goes back over it, or (opened by a reload) replaces the address. */
  const openOver = (params: Record<string, unknown>) => {
    pushed.current = true;
    void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...prev, ...params }) } as never);
  };
  const showRecord = (row: Row, ref: RecordRef) => openOver({ record: recordParam(ref), finding: row.id });
  const closeRecord = () => {
    if (pushed.current) {
      pushed.current = false;
      router.history.back();
      return;
    }
    void navigate({
      to: '.',
      replace: true,
      search: (prev: Record<string, unknown>) => {
        const rest = { ...prev };
        delete rest.record;
        delete rest.fix;
        delete rest.finding;
        return rest;
      },
    } as never);
  };

  const openRecord = (row: Row, side: Pick<Side, 'of' | 'id'>) => {
    trackBooksCheck('books_check_record_opened', { rule: ruleEvent(row.finding.rule), record_kind: side.of, read_only: String(readOnly) });
    showRecord(row, { of: side.of, id: side.id });
  };

  /** MUT-2091: a record changed in its drawer: its row re-checks itself (a new run); offline or a failed run, it reads Changed since the check. */
  const recheck = (row: Row | null) => {
    const mark = (set: ReadonlySet<string>, on: boolean) => {
      const next = new Set(set);
      if (!row) return next;
      if (on) next.add(row.id);
      else next.delete(row.id);
      return next;
    };
    if (!online || run.isPending) return setChangedIds((current) => mark(current, true));
    setCheckingIds((current) => mark(current, true));
    run.mutate(undefined, {
      onSuccess: () => setChangedIds((current) => mark(current, false)),
      onError: () => setChangedIds((current) => mark(current, true)),
      onSettled: () => setCheckingIds((current) => mark(current, false)),
    });
  };

  const ruleOf = (row: Row | null) => (row ? ruleEvent(row.finding.rule) : null);

  /** MUT-2206: Undo puts back the fields the edit changed (If-Match on the saved version), then the row re-checks. */
  const undoEdit = (row: Row | null, expenseId: string, undo: ExpenseEditUndo) =>
    updateExpense.mutate(
      { expenseId, body: undo.body, version: undo.version },
      {
        onSuccess: () => {
          const rule = ruleOf(row);
          if (rule) trackBooksCheck('books_check_record_undone', { rule, record_kind: 'expense', undid: 'edit' });
          showToast(t('hosted.booksCheck.toast.undone'), { tone: 'info' });
          recheck(row);
        },
        onError: (error) => showToast(t(error instanceof ApiError && (error.status === 409 || error.status === 412) ? 'hosted.booksCheck.changed' : 'hosted.booksCheck.failed')),
      },
    );

  const onRecordSaved = (row: Row | null, expenseId: string, changed: readonly string[], undo: ExpenseEditUndo) => {
    const rule = ruleOf(row);
    if (rule) trackBooksCheck('books_check_record_edited', { rule, record_kind: 'expense', changed: changedFieldsEvent(changed) });
    const canUndo = !readOnly && Object.keys(undo.body).length > 0;
    showToast(t('hosted.booksCheck.toast.saved'), { tone: 'info', ...(canUndo ? { motion: 'undo' as const, action: { label: t('hosted.booksCheck.undo'), onAction: () => undoEdit(row, expenseId, undo) } } : {}) });
    recheck(row);
  };

  /**
   * MUT-2206: Delete is held behind its Undo toast: the row hides at once, nothing is sent while Undo is up, and the
   * delete goes when the toast goes (or as the tab closes). Undo shows the row again with the expense untouched.
   */
  const onHoldDelete = (row: Row | null, expense: Expense) => {
    const id = expense.id;
    const unhide = () =>
      setHeldIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    const held = holdExpenseDelete({
      profileId,
      expenseId: id,
      queryClient,
      onDeleted: () => {
        const rule = ruleOf(row);
        if (rule) trackBooksCheck('books_check_record_deleted', { rule, record_kind: 'expense' });
        recheck(row);
      },
      onFailed: () => {
        unhide();
        showToast(t('hosted.booksCheck.failed'));
      },
    });
    setHeldIds((current) => new Set([...current, id]));
    showToast(t('hosted.booksCheck.toast.expenseDeleted'), {
      tone: 'info',
      motion: 'undo',
      action: {
        label: t('hosted.booksCheck.undo'),
        onAction: () => {
          held.cancel();
          unhide();
          const rule = ruleOf(row);
          if (rule) trackBooksCheck('books_check_record_undone', { rule, record_kind: 'expense', undid: 'delete' });
        },
      },
      onClose: held.send,
    });
  };

  const onRecordDeleted = (row: Row | null, of: Side['of']) => {
    closeRecord();
    if (of === 'expense') return;
    const rule = ruleOf(row);
    if (rule) trackBooksCheck('books_check_record_deleted', { rule, record_kind: of });
    showToast(t('hosted.booksCheck.toast.receiptDeleted'), { tone: 'info' });
    recheck(row);
  };

  /** MUT-2091 (R2): a receipt out of the group, at once; Undo puts it back. Down to one receipt and no expense, nothing is left to group: the row is ignored. */
  const onRemove = (row: Row, receiptId: string) => {
    const ids = row.sides.filter((side) => side.of === 'receipt').map((side) => side.id);
    const left = ids.filter((id) => id !== receiptId).length;
    trackBooksCheck('books_check_record_removed', { rule: ruleEvent(row.finding.rule), left: removedLeftBucket(left) });
    const put = (next: readonly string[]) => setRemoved((current) => ({ ...current, [row.id]: next }));
    const before = removed[row.id] ?? [];
    if (left < 2 && row.action.type !== 'apply') {
      dismiss.mutate(row.finding, {
        onSuccess: () => {
          setPickedId(null);
          undoToast(t('hosted.booksCheck.toast.removed'), () => restore.mutate(row.finding));
        },
        onError: (error) => onRefused(row, error),
      });
      return;
    }
    put([...before, receiptId]);
    undoToast(t('hosted.booksCheck.toast.removed'), () => put(before));
  };

  const onFilePicked = (file: File | undefined) => {
    const row = addFor.current;
    if (!file || !row || row.action.type !== 'addReceipt') return;
    const problem = checkReceiptFile(file);
    if (problem) return showToast(t(`hosted.receipts.errors.${problem}`, { name: file.name }));
    attach.mutate(
      { expenseId: row.action.expenseId, file },
      {
        onSuccess: () => {
          dropFromReport(queryClient, profileId, [row.id]);
          // The receipt is on the expense now; a new check says what that settles.
          run.mutate();
          showToast(t('hosted.booksCheck.toast.R4'), { tone: 'info' });
        },
        onError: () => showToast(t('hosted.statements.needs.attachFailed', { name: file.name })),
      },
    );
  };

  // The period is the report's own control: it is the person's, so an accountant on a client's books has it too.
  const windowTabs = (
    <SegmentedTabs<BooksCheckWindow>
      className="hp-bc-window"
      label={t('hosted.booksCheck.window.label')}
      options={WINDOWS.map((w) => ({ value: w, label: t(`hosted.booksCheck.window.${w}`) }))}
      value={windowChoice.pending ?? data.window}
      onChange={(next) => next !== (windowChoice.pending ?? data.window) && windowChoice.change(next)}
    />
  );

  const header = (
    <div className="hp-bc-head">
      <h2>{t('hosted.booksCheck.title')}</h2>
      {!books && windowTabs}
      {data.run?.finishedAt && (
        <p className="hp-bc-checked">
          {t('hosted.booksCheck.checked', { d: formatRunTime(data.run.finishedAt, language) })}
          {running && <Spinner />}
        </p>
      )}
      {state !== 'first' && !accountant && !readOnly && (
        <Button variant="secondary" size="sm" onClick={startCheck} disabled={!online || running} isLoading={run.isPending} keepLabelWhileLoading>
          {t('hosted.booksCheck.again')}
        </Button>
      )}
      {state !== 'first' && (accountant || readOnly) && <span />}
      {books?.check?.changed && !running && <p className="hp-bc-checked">{t('hosted.booksCheck.changed')}</p>}
    </div>
  );

  const offline = !online && (
    <p className="hp-bc-strip hp-bc-offline" role="status">
      {t('hosted.booksCheck.offline')}
    </p>
  );

  const runError = run.isError && (
    <div className="hp-bc-error" role="alert">
      <ErrorIcon className="hp-banner-icon" />
      <span>{t('hosted.booksCheck.failed')}</span>
      <Button variant="secondary" size="sm" onClick={startCheck}>
        {t('hosted.booksCheck.retry')}
      </Button>
    </div>
  );

  // First run: the shelf and Check now. The run swaps it for the scan.
  if (state === 'first' || (state === 'running' && !data.run)) {
    return (
      <div className="hp-bc">
        <div className="hp-bc-state" data-state={state}>
          <StateScene kind={state === 'first' ? 'first' : 'run'} />
          <h2>{t('hosted.booksCheck.title')}</h2>
          {state === 'running' ? (
            <>
              <p className="hp-bc-running" role="status">
                {t('hosted.booksCheck.running')}
              </p>
              <Skeleton rows={2} />
            </>
          ) : (
            !readOnly &&
            !accountant && (
              <Button variant="primary" onClick={startCheck} disabled={!online} isLoading={run.isPending} keepLabelWhileLoading>
                {t('hosted.booksCheck.now')}
              </Button>
            )
          )}
          {offline}
          {runError}
        </div>
      </div>
    );
  }

  if (state === 'counts') return <Teaser data={data} accountant={accountant} header={header} offline={offline} />;

  const dismissedFindings = (data.dismissed ?? []).filter((f) => !books || inBooks(f, books, month));
  const dismissedList = dismissedFindings.length > 0 && (
    <section className="hp-bc-dismissed" aria-labelledby="hp-bc-dismissed-title">
      <h3 id="hp-bc-dismissed-title">
        <button type="button" className="hp-link-button" aria-expanded={dismissedOpen} onClick={() => setDismissedOpen((open) => !open)}>
          {t('hosted.booksCheck.dismissedH', { n: dismissedFindings.length })}
        </button>
      </h3>
      {dismissedOpen && (
        <ul className="hp-bc-rows">
          {dismissedFindings.map((finding) => {
            const row = rowOf(finding, data.subjects);
            return (
              <li key={finding.id} className="hp-bc-dismissed-row">
                <bdi dir="auto">{row.headline?.vendor ?? t('hosted.booksCheck.noVendor')}</bdi>
                {row.headline && <Amount side={row.headline} />}
                <span className="hp-bc-row-cause">{cause(row.cause)}</span>
                {canAct && (
                  <Button variant="secondary" size="sm" onClick={() => restore.mutate(finding)} disabled={restore.isPending}>
                    {t('hosted.booksCheck.restore')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  if (state === 'empty') {
    return (
      <div className="hp-bc">
        {header}
        {offline}
        {runError}
        <div className="hp-bc-state" data-state="empty">
          <StateScene kind="empty" />
          <h2>{t('hosted.booksCheck.nothing')}</h2>
        </div>
        {dismissedList}
      </div>
    );
  }

  return (
    <div className="hp-bc" data-state="report">
      {header}
      {offline}
      {runError}
      <div className="hp-bc-strip" role="group" aria-label={t('hosted.booksCheck.title')}>
        {summary.fixAll > 0 && <span className="hp-bc-chip hp-bc-chip-exact">{t('hosted.booksCheck.exactN', { n: summary.fixAll })}</span>}
        {summary.need > 0 && <span className="hp-bc-chip hp-bc-chip-possible">{t('hosted.booksCheck.needN', { n: summary.need })}</span>}
        {/* With no exact finding there is nothing for Fix all to do: it isn't shown (MUT-1306), only the chips that remain. */}
        {summary.fixAll > 0 && fixesAll && !readOnly && !accountant && (
          <Button variant="primary" size="sm" onClick={onFixAll} disabled={!idle} isLoading={fixAll.isPending} keepLabelWhileLoading>
            {t('hosted.booksCheck.fixAll', { n: summary.fixAll })}
          </Button>
        )}
      </div>
      {groups.length > 0 && (
      <div className="hp-bc-body">
        <div className="hp-bc-list">
          {groups.map((group) => (
            <ReportGroup
              key={group.kind}
              group={group}
              selectedId={selected?.id ?? null}
              changedIds={shownChanged}
              checkingIds={checkingIds}
              onSelect={setPickedId}
              onExpand={() => setExpanded((current) => new Set(current).add(group.kind))}
            />
          ))}
        </div>
        {selected && (
          <Pane
            // A new check gives the same finding a new id; what the person has chosen in it stays (MUT-2819).
            key={selected.finding.subjectKey || selected.id}
            profileId={profileId}
            row={selected}
            comparison={comparisonOf(selected, data.subjects?.expenses)}
            changed={shownChanged.has(selected.id)}
            checking={checkingIds.has(selected.id)}
            openedId={record?.id ?? null}
            onOpenRecord={(side) => openRecord(selected, side)}
            onRemove={(receiptId) => onRemove(selected, receiptId)}
            chosen={chosenExpense[selected.id] ?? selected.candidates[0]?.expenseId ?? ''}
            onChoose={(expenseId) => setChosenExpense((current) => ({ ...current, [selected.id]: expenseId }))}
            readOnly={readOnly}
            accountant={accountant}
            canAct={canAct}
            busy={(resolve.isPending && resolve.variables?.finding.id === selected.id) || (apply.isPending && apply.variables?.finding.id === selected.id) || (attach.isPending && selected.action.type === 'addReceipt' && attach.variables?.expenseId === selected.action.expenseId)}
            failed={resolve.isError && staleReasonOf(resolve.error) === null && resolve.variables?.finding.id === selected.id}
            onResolve={(comparison, body) => onResolve(selected, comparison, body)}
            onKeep={() => onDismiss(selected, 'hosted.booksCheck.toast.saved')}
            onApply={() => onApply(selected)}
            onOpen={() => onOpen(selected)}
            onDismiss={() => onDismiss(selected)}
            onCheckAgain={startCheck}
          />
        )}
      </div>
      )}
      {samePayments.length > 0 && (
        <section className="hp-bc-group" aria-labelledby="hp-bc-samepay-title" data-kind="samepay">
          <GroupTitle id="hp-bc-samepay-title" kind="samepay" count={samePayments.length} />
          <ul className="hp-bc-pairs">
            {samePayments.map((row) => (
              <SamePaymentCard
                key={row.id}
                row={row}
                state={shownChanged.has(row.id) ? 'changed' : stalePairs.has(row.id) || row.finding.status === 'STALE' ? 'stale' : 'open'}
                canAct={canAct}
                busy={(apply.isPending && apply.variables?.finding.id === row.id) || (dismiss.isPending && dismiss.variables?.id === row.id)}
                readOnly={readOnly}
                onKeep={() => onKeepOne(row)}
                onIgnore={() => onDismiss(row)}
                onRefresh={startCheck}
              />
            ))}
          </ul>
        </section>
      )}
      {shownPairs.length > 0 && (
        <section className="hp-bc-group" aria-labelledby="hp-bc-pairs-title" data-kind="profiles">
          <GroupTitle id="hp-bc-pairs-title" kind="profiles" count={pairRows.length} />
          <ul className="hp-bc-pairs">
            {shownPairs.map((row) => {
              const gone = leavingPairs.has(row.id);
              const state: PairState = shownChanged.has(row.id) ? 'changed' : stalePairs.has(row.id) || row.finding.status === 'STALE' ? 'stale' : 'open';
              return (
                <PairCard
                  key={row.id}
                  row={row}
                  thisName={thisName}
                  state={state}
                  canAct={canAct}
                  leaving={gone}
                  readOnly={readOnly}
                  onKeep={(side) => onKeepIn(row, side)}
                  onBoth={() => onBothRight(row)}
                  onRefresh={startCheck}
                  {...(row.headline?.found ? { onOpenHere: () => openRecord(row, row.headline!) } : {})}
                />
              );
            })}
          </ul>
        </section>
      )}
      {dismissedList}
      {record && <MissingRecord profileId={profileId} record={record} onGone={closeRecord} />}
      {record?.of === 'expense' && (
        <ExpenseDrawer
          key={record.id}
          profileId={profileId}
          mode="edit"
          expenseId={record.id}
          timezone={profile?.timezone}
          firm={profile?.business ?? false}
          defaultCurrency={profile?.defaultCurrency}
          readOnly={readOnly}
          onClose={closeRecord}
          onSaved={(id, changed, undo) => onRecordSaved(recordRow, id, changed, undo)}
          {...(readOnly ? {} : { holdDelete: (expense: Expense) => onHoldDelete(recordRow, expense) })}
          onDeleted={() => onRecordDeleted(recordRow, 'expense')}
        />
      )}
      {record?.of === 'receipt' && (
        <ReceiptReviewDrawer
          key={record.id}
          profileId={profileId}
          receiptId={record.id}
          readOnly={readOnly}
          onClose={closeRecord}
          onDone={() => {
            closeRecord();
            recheck(recordRow);
          }}
          onDeleted={() => onRecordDeleted(recordRow, 'receipt')}
        />
      )}
      {fixingBusiness && <BusinessFix profileId={profileId} onClose={closeRecord} onSaved={() => recheck(recordRow)} />}
      <input ref={fileInput} type="file" hidden data-testid="books-check-add-receipt" accept="image/jpeg,image/png,application/pdf" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        onFilePicked(file);
      }} />
    </div>
  );
}

/** MUT-2553: Business details over the list; a save re-checks the row, however the drawer is then closed. */
function BusinessFix({ profileId, onClose, onSaved }: { profileId: string; onClose: () => void; onSaved: () => void }) {
  const version = useTaxIdentity(profileId).data?.version;
  const seen = useRef(version);
  useEffect(() => {
    if (version === undefined || version === seen.current) return;
    const saved = seen.current !== undefined;
    seen.current = version;
    if (saved) onSaved();
  }, [version, onSaved]);
  return <BusinessDetailsDrawer profileId={profileId} onClose={onClose} />;
}

function Pane({
  profileId,
  row,
  comparison,
  changed,
  checking,
  openedId,
  onOpenRecord,
  onRemove,
  chosen,
  onChoose,
  readOnly,
  accountant,
  canAct,
  busy,
  failed,
  onResolve,
  onKeep,
  onApply,
  onOpen,
  onDismiss,
  onCheckAgain,
}: {
  profileId: string;
  row: Row;
  /** MUT-2819: drawn side by side instead of the record lines and the one-tap fix. */
  comparison: Comparison | null;
  changed: boolean;
  checking: boolean;
  openedId: string | null;
  onOpenRecord: (side: Side) => void;
  onRemove: (receiptId: string) => void;
  chosen: string;
  onChoose: (expenseId: string) => void;
  readOnly: boolean;
  accountant: boolean;
  canAct: boolean;
  busy: boolean;
  failed: boolean;
  onResolve: (comparison: Comparison, body: ResolveBooksCheckFindingRequest) => void;
  onKeep: () => void;
  onApply: () => void;
  onOpen: () => void;
  onDismiss: () => void;
  onCheckAgain: () => void;
}) {
  const { t } = useLanguage();
  const cause = useCauseText();
  const r17 = useR17Text(row);
  const action = row.action;
  const choosing = row.candidates.length > 1 && !row.exact;
  // The expense side is picked in the list below, so the pair shows the receipt and the chosen expense.
  const sides = choosing ? row.sides.filter((side) => side.of !== 'expense') : row.sides;
  const accountWord = useAccountWord(profileId);
  const actionVars = 'vars' in action && action.vars ? { ...action.vars, ...(action.vars.accountId !== undefined ? { account: accountWord(action.vars.accountId) ?? '' } : {}) } : {};
  const label = action.type === 'none' ? '' : t(`hosted.booksCheck.${action.labelKey}`, actionVars);
  // MUT-2091 (R2): a receipt comes out of the group while two or more are left (one left with no expense ends the group).
  const receipts = sides.filter((side) => side.of === 'receipt').length;
  const removable = (side: Side) => row.finding.rule === 'R2' && side.of === 'receipt' && canAct && !changed && receipts >= 2 && (action.type === 'apply' || receipts === 2);
  const question = accountant ? questionOfFinding(row.finding, sides) : null;
  // A row whose records changed or are being checked again keeps the plain pane: its button is Check again.
  if (comparison && !changed && !checking) {
    return (
      <aside className="hp-bc-pane" aria-label={t('hosted.booksCheck.title')} data-rule={row.finding.rule} data-compare={comparison.kind}>
        <ComparePane key={JSON.stringify(comparison.compare)} profileId={profileId} row={row} comparison={comparison} readOnly={readOnly} canAct={canAct} busy={busy} failed={failed} openedId={openedId} onOpenRecord={onOpenRecord} onSave={(body) => onResolve(comparison, body)} onKeep={onKeep} onDismiss={onDismiss} />
        {question && <RecordQuestionSection key={question.subject.id} side="accountant" profileId={profileId} subject={question.subject} facts={{ expense: true, hasFile: row.finding.rule !== 'R4' }} place="books_check" startWith={question.reason} />}
      </aside>
    );
  }
  return (
    <aside className="hp-bc-pane" aria-label={t('hosted.booksCheck.title')} data-rule={row.finding.rule}>
      <div className="hp-bc-sides">
        {sides.map((side) => (
          <RecordLine
            key={`${side.of}:${side.id}`}
            side={side}
            deleted={row.gone && !side.found}
            opened={openedId === side.id}
            {...(side.found ? { onOpen: () => onOpenRecord(side) } : {})}
            {...(removable(side) ? { onRemove: () => onRemove(side.id) } : {})}
          />
        ))}
      </div>
      {choosing && <CandidateList candidates={row.candidates} chosen={chosen} onChoose={onChoose} disabled={!canAct} onOpen={onOpenRecord} />}
      <p className="hp-bc-pane-meta">
        <Chip exact={row.exact} changed={changed} checking={checking} />
        <span className="hp-bc-cause">{r17 ? [r17.headline, r17.meta].filter(Boolean).join(' · ') : cause(row.cause)}</span>
      </p>
      {!readOnly && (
        <div className="hp-bc-actions">
          {changed ? (
            <Button variant="primary" onClick={onCheckAgain} disabled={!canAct}>
              {t('hosted.booksCheck.again')}
            </Button>
          ) : action.type === 'apply' ? (
            <Button variant="primary" onClick={onApply} disabled={!canAct} isLoading={busy} keepLabelWhileLoading>
              {label}
            </Button>
          ) : action.type === 'none' ? null : (
            <Button variant="primary" onClick={onOpen} disabled={!canAct} isLoading={busy} keepLabelWhileLoading>
              {label}
            </Button>
          )}
          {/* MUT-2091 (Q1): Ignore on every rule (R8 keeps Both are right on its card). */}
          <Button variant="secondary" onClick={onDismiss} disabled={!canAct || changed}>
            {t('hosted.booksCheck.dismiss')}
          </Button>
        </div>
      )}
      {/* MUT-2440: the finding becomes a question about its one record, the chip chosen from the rule. */}
      {question && <RecordQuestionSection key={question.subject.id} side="accountant" profileId={profileId} subject={question.subject} facts={{ expense: true, hasFile: row.finding.rule !== 'R4' }} place="books_check" startWith={question.reason} />}
    </aside>
  );
}

function Teaser({ data, accountant, header, offline }: { data: BooksCheckLatest; accountant: boolean; header: React.ReactNode; offline: React.ReactNode }) {
  const { t } = useLanguage();
  const drawers = useAccountDrawers();
  const closed = usePaymentsClosed();
  const counts = data.run?.counts ? kindCountsOf(data.run.counts.byRule) : null;
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
  return (
    <div className="hp-bc" data-state="counts">
      {header}
      {offline}
      <section className="hp-bc-teaser" aria-label={t('hosted.booksCheck.title')}>
        <p className="hp-bc-teaser-total">
          <span className="hp-bc-chip hp-bc-chip-possible">{t('hosted.booksCheck.toFix', { n: total })}</span>
          <span className="hp-bc-chip hp-bc-chip-paid">{t('hosted.booksCheck.paidOnly')}</span>
        </p>
        <ul className="hp-bc-kinds">
          {(counts ? (Object.entries(counts) as [Kind, number][]) : []).filter(([, n]) => n > 0).map(([kind, n]) => (
            <li key={kind}>
              <span>{t(`hosted.booksCheck.g.${kind}`)}</span>
              <span className="hp-bc-kind-count">{n}</span>
            </li>
          ))}
        </ul>
        {!accountant && !closed && (
          <Button
            variant="primary"
            onClick={() => {
              trackBooksCheck('books_check_upgrade_clicked');
              drawers.openBilling();
            }}
          >
            {t('hosted.booksCheck.seePlans')}
          </Button>
        )}
      </section>
    </div>
  );
}

/** MUT-2207: an address naming a record that no longer exists opens no drawer; the page clears the param. */
function MissingRecord({ profileId, record, onGone }: { profileId: string; record: RecordRef; onGone: () => void }) {
  return record.of === 'expense' ? <ExpenseProbe profileId={profileId} id={record.id} onGone={onGone} /> : <ReceiptProbe profileId={profileId} id={record.id} onGone={onGone} />;
}

function useGone(error: unknown, onGone: () => void) {
  const gone = error instanceof ApiError && error.status === 404;
  const latest = useRef(onGone);
  useEffect(() => {
    latest.current = onGone;
  });
  useEffect(() => {
    if (gone) latest.current();
  }, [gone]);
}

function ExpenseProbe({ profileId, id, onGone }: { profileId: string; id: string; onGone: () => void }) {
  useGone(useExpense(profileId, id).error, onGone);
  return null;
}

function ReceiptProbe({ profileId, id, onGone }: { profileId: string; id: string; onGone: () => void }) {
  useGone(useReceipt(profileId, id).error, onGone);
  return null;
}
