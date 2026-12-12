import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { ReviewItem, SupplierCredit, SupplierCreditSuggestion } from '../../api/client';
import { useToast } from '../../components/Toast';
import { useAttemptKey } from '../../data/attemptKey';
import { canonicalAmount, leftAfter } from '../../data/billRules';
import { useApplySupplierCredit, useCreateSupplierCredit, useCreditSuggestions, useKeepSupplierCredit, useOpenBills, useReverseSupplierCredit } from '../../data/supplierCreditQueries';
import {
  ageBucket,
  applyAmountError,
  applyCap,
  createCreditBody,
  creditMatchOf,
  creditReadOf,
  creditRefusal,
  missingOf,
  openBillsOf,
  overridesOf,
  preselectedKey,
  suggestionKey,
  suggestionOfBill,
  visibleSuggestions,
  type CreditAnswers,
  type CreditAskKey,
  type CreditOverrides,
  type CreditRead,
} from '../../data/supplierCreditRules';
import { endsAttempt } from '../../components/bills/billApiErrors';
import { formatDecimal, isZeroDecimal } from '../../format/DecimalAmount';

/**
 * MUT-1809 (epic MUT-1402, Basel's pick A, 2026-12-12): what the To review drawer knows about a supplier credit note. The
 * suggestions come from the server (`GET /v1/supplier-credits/suggest`); only a referenced-number match is chosen for the
 * person; the amount defaults to what the credit and the target both can take and can only go down; Apply makes the credit
 * and its first application in one write, Keep as credit makes it with nothing applied. The draft belongs to one item:
 * walking to another starts clean.
 */
export interface CreditNoteReview {
  /** Loading the suggestions, ready to act (`read` is whole), or unusable (the suggestions could not be read: the receipt's own review is the way). */
  state: 'loading' | 'ready' | 'unreadable';
  /** MUT-1826: the parts the scan's read lacks, asked first; empty once the read is whole. `read` stays null until they are answered. */
  ask: CreditAskKey[];
  answers: Partial<CreditAnswers>;
  answer: (key: CreditAskKey, value: string) => void;
  /** The profile's id and the supplier, for the "Other bill…" picker. */
  profileId: string;
  /** MUT-1826: the supplier's other open bills in the credit's currency (beyond the suggestions), and the picker's state. */
  otherBills: Array<{ key: string; suggestion: SupplierCreditSuggestion }>;
  pickOther: (key: string) => void;
  /** MUT-1826: part of the credit is already applied: the note waits in To review with what is left. */
  partlyApplied: boolean;
  read: CreditRead | null;
  suggestions: SupplierCreditSuggestion[];
  chosen: SupplierCreditSuggestion | null;
  choose: (key: string) => void;
  amount: string;
  setAmount: (value: string) => void;
  /** The most the chosen target can take now. */
  cap: string | null;
  amountMessage: string | null;
  banner: string | null;
  pending: boolean;
  apply: () => Promise<void>;
  keep: () => Promise<void>;
}

interface Draft {
  itemId: string;
  picked: string | null;
  typed: string | null;
  banner: string | null;
  field: string | null;
  /** MUT-1826: what was typed for the parts the read lacks, the overrides sent once they are whole, the picker's bill. */
  answers: Partial<CreditAnswers>;
  committed: CreditOverrides | null;
  other: SupplierCreditSuggestion | null;
}

/** The pause after the last keystroke before the suggestions are asked again with what was typed. */
const ANSWER_SETTLE_MS = 350;

const lower = (value: string) => value.toLowerCase();
const blankDraft = (itemId: string): Draft => ({ itemId, picked: null, typed: null, banner: null, field: null, answers: {}, committed: null, other: null });

/** The application a create or apply just made: the newest one still live. */
const newestLive = (credit: SupplierCredit) => [...credit.applications].reverse().find((a) => !a.reversedAt) ?? null;

export function useCreditNoteReview({ profileId, item, enabled, onDone }: { profileId: string; item: ReviewItem; enabled: boolean; onDone: () => void }): CreditNoteReview {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const attempt = useAttemptKey();
  const create = useCreateSupplierCredit(profileId);
  const applyExisting = useApplySupplierCredit(profileId);
  const keepExisting = useKeepSupplierCredit(profileId);
  const reverse = useReverseSupplierCredit(profileId);
  const [stored, setDraft] = useState<Draft>(() => blankDraft(item.id));
  const draft = stored.itemId === item.id ? stored : blankDraft(item.id);
  const patch = (next: Partial<Omit<Draft, 'itemId'>>) => setDraft({ ...draft, ...next });

  // The read as the scan gave it says which parts to ask; once they are typed, the suggestions are asked again with them.
  const base = useCreditSuggestions(profileId, item.opens.id, enabled);
  const asked = useMemo(() => (base.data?.creditId ? [] : missingOf(base.data?.read)), [base.data]);
  const typedOverrides = overridesOf(asked, draft.answers, base.data?.read);
  const typedKey = JSON.stringify(typedOverrides);
  const committedKey = JSON.stringify(draft.committed);
  useEffect(() => {
    const next = JSON.parse(typedKey) as CreditOverrides | null;
    const timer = setTimeout(() => setDraft((d) => ({ ...(d.itemId === item.id ? d : blankDraft(item.id)), committed: next })), ANSWER_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [typedKey, item.id]);
  const overridden = useCreditSuggestions(profileId, item.opens.id, enabled && draft.committed !== null, draft.committed);
  const suggest = draft.committed ? overridden : base;
  const answered = draft.committed !== null && typedKey === committedKey;

  const read = asked.length > 0 && !answered ? null : creditReadOf(suggest.data?.read);
  const suggestions = visibleSuggestions(asked.length > 0 && !answered ? [] : (suggest.data?.suggestions ?? []));
  const supplier = suggest.data?.read;
  const billsPool = useOpenBills(profileId, read?.currency ?? null, enabled && read !== null);
  const otherBills = useMemo(() => {
    if (!read || !supplier) return [];
    return openBillsOf(billsPool.data ?? [], { vendorId: supplier.vendorId, vendor: read.vendor }, read.currency, suggestions.map((s) => s.target.id)).map((b) => ({ key: `bill:${b.id}`, suggestion: suggestionOfBill(b) }));
  }, [billsPool.data, read, supplier, suggestions]);
  const options = draft.other && !suggestions.some((s) => suggestionKey(s) === suggestionKey(draft.other!)) ? [...suggestions, draft.other] : suggestions;
  const chosenKey = draft.picked ?? preselectedKey(suggestions);
  const chosen = options.find((s) => suggestionKey(s) === chosenKey) ?? null;
  const existingCredit = suggest.data?.creditId ? { id: suggest.data.creditId, version: suggest.data.creditVersion ?? 0 } : null;
  const cap = chosen && read ? applyCap(read.amount, chosen.left, read.currency) : null;
  const amount = draft.typed ?? cap ?? '';
  const ruleError = read && cap && draft.typed !== null ? applyAmountError(amount, cap, read.currency) : null;
  const amountMessage = draft.field ?? (ruleError === 'over' && cap && read ? t('hosted.credits.max', { amount: formatDecimal(cap, read.currency, language) }) : ruleError ? t('hosted.bills.errors.amountInvalid') : null);

  // Suggestions shown, once per item (counts only).
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!suggest.data || !read || told.current === item.id) return;
    told.current = item.id;
    const shown = visibleSuggestions(suggest.data.suggestions);
    void trackPortal('supplier_credit_suggested', { match: shown.some((s) => s.matchedBy === 'reference') ? 'reference' : shown.length > 0 ? 'supplier_amount' : 'none', candidates: shown.length, place: 'review' });
  }, [suggest.data, read, item.id]);

  const state: CreditNoteReview['state'] = base.isPending ? 'loading' : base.isError ? 'unreadable' : 'ready';

  const refused = (error: unknown) => {
    if (endsAttempt(error)) attempt.succeeded();
    const refusal = creditRefusal(error);
    if (refusal.reason) void trackPortal('supplier_credit_refused', { reason: refusal.reason, place: 'review' });
    if (refusal.reason === 'over_outstanding' && refusal.left && read) patch({ field: t('hosted.credits.max', { amount: formatDecimal(refusal.left, read.currency, language) }), banner: null });
    else patch({ banner: refusal.key, field: null });
    if (refusal.reread) void Promise.all([base.refetch(), draft.committed ? overridden.refetch() : null]);
  };

  const undoer = (credit: SupplierCredit, applicationId: string, target: 'bill' | 'expense', createdAt: string) => async () => {
    try {
      await reverse.mutateAsync({ creditId: credit.id, applicationId });
      void trackPortal('supplier_credit_unapplied', { via: 'toast', target, age_days_bucket: ageBucket(createdAt, new Date()) });
      showToast(t('hosted.credits.undone'), { tone: 'info' });
    } catch {
      showToast(t('hosted.bills.errors.generic'));
    }
  };

  const apply = async () => {
    if (!read || !chosen || !cap) return;
    const canonical = canonicalAmount(amount, read.currency);
    if (!canonical || applyAmountError(amount, cap, read.currency)) {
      patch({ typed: amount });
      return;
    }
    patch({ banner: null, field: null });
    const target = chosen.target.kind === 'bill' ? { billId: chosen.target.id } : { expenseId: chosen.target.id };
    try {
      // A credit note applied in part already made its credit: the rest goes through it. Otherwise the first apply makes it.
      let credit: SupplierCredit;
      if (existingCredit) {
        const body = { ...target, amount: canonical };
        credit = await applyExisting.mutateAsync({ creditId: existingCredit.id, body, version: existingCredit.version, idempotencyKey: attempt.keyFor({ creditId: existingCredit.id, ...body }) });
      } else {
        const body = createCreditBody(item.opens.id, read, { target: chosen.target, amount: canonical });
        credit = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      }
      attempt.succeeded();
      const made = newestLive(credit);
      const left = leftAfter(chosen.left, canonical, read.currency);
      const partial = !isZeroDecimal(credit.left);
      void trackPortal('supplier_credit_applied', {
        match: draft.other && suggestionKey(draft.other) === suggestionKey(chosen) ? 'picked' : creditMatchOf(chosen),
        target: chosen.target.kind,
        place: 'review',
        currency: read.currency,
        partial,
        settled: chosen.target.kind === 'bill' && left !== null && isZeroDecimal(left),
      });
      showToast(chosen.target.kind === 'bill' && chosen.reference ? t('hosted.credits.applied', { n: chosen.reference }) : t('hosted.credits.appliedPlain'), {
        tone: 'info',
        motion: 'undo',
        ...(made ? { action: { label: t('hosted.credits.undo'), onAction: () => void undoer(credit, made.id, chosen.target.kind, made.createdAt)() } } : {}),
      });
      // Applied in part: the note stays in To review with what is left, and the drawer offers the next bill.
      if (partial) patch({ picked: null, typed: null, other: null });
      else onDone();
    } catch (error) {
      refused(error);
    }
  };

  const keep = async () => {
    if (!read) return;
    patch({ banner: null, field: null });
    try {
      if (existingCredit) await keepExisting.mutateAsync({ creditId: existingCredit.id });
      else {
        const body = createCreditBody(item.opens.id, read, null);
        await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      }
      attempt.succeeded();
      void trackPortal('credit_note_kept', { source: lower(item.source), currency: read.currency, had_suggestions: suggestions.length > 0, partial: existingCredit !== null });
      showToast(t('hosted.credits.kept'), { tone: 'info' });
      onDone();
    } catch (error) {
      refused(error);
    }
  };

  return {
    state,
    ask: asked,
    answers: draft.answers,
    answer: (key, value) => patch({ answers: { ...draft.answers, [key]: value } }),
    profileId,
    otherBills,
    pickOther: (key) => {
      const found = otherBills.find((o) => o.key === key);
      if (found) patch({ other: found.suggestion, picked: suggestionKey(found.suggestion), typed: null, field: null, banner: null });
    },
    partlyApplied: existingCredit !== null,
    read,
    suggestions: options,
    chosen,
    choose: (key) => patch({ picked: key, typed: null, field: null, banner: null }),
    amount,
    setAmount: (value) => patch({ typed: value, field: null }),
    cap,
    amountMessage,
    banner: draft.banner,
    pending: create.isPending || applyExisting.isPending || keepExisting.isPending,
    apply,
    keep,
  };
}
