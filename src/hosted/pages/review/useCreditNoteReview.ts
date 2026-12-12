import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { ReviewItem, SupplierCredit, SupplierCreditSuggestion } from '../../api/client';
import { useToast } from '../../components/Toast';
import { useAttemptKey } from '../../data/attemptKey';
import { canonicalAmount, leftAfter } from '../../data/billRules';
import { useCreateSupplierCredit, useCreditSuggestions, useReverseSupplierCredit } from '../../data/supplierCreditQueries';
import {
  ageBucket,
  applyAmountError,
  applyCap,
  createCreditBody,
  creditMatchOf,
  creditReadOf,
  creditRefusal,
  preselectedKey,
  suggestionKey,
  visibleSuggestions,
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
  /** Loading the suggestions, ready to act, or unusable (the read lacks a part a credit needs: the receipt's own review is the way). */
  state: 'loading' | 'ready' | 'unreadable';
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
}

const lower = (value: string) => value.toLowerCase();
const blankDraft = (itemId: string): Draft => ({ itemId, picked: null, typed: null, banner: null, field: null });

/** The application a create or apply just made: the newest one still live. */
const newestLive = (credit: SupplierCredit) => [...credit.applications].reverse().find((a) => !a.reversedAt) ?? null;

export function useCreditNoteReview({ profileId, item, enabled, onDone }: { profileId: string; item: ReviewItem; enabled: boolean; onDone: () => void }): CreditNoteReview {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const attempt = useAttemptKey();
  const suggest = useCreditSuggestions(profileId, item.opens.id, enabled);
  const create = useCreateSupplierCredit(profileId);
  const reverse = useReverseSupplierCredit(profileId);
  const [stored, setDraft] = useState<Draft>(() => blankDraft(item.id));
  const draft = stored.itemId === item.id ? stored : blankDraft(item.id);
  const patch = (next: Partial<Omit<Draft, 'itemId'>>) => setDraft({ ...draft, ...next });

  const read = creditReadOf(suggest.data?.read);
  const suggestions = visibleSuggestions(suggest.data?.suggestions ?? []);
  const chosenKey = draft.picked ?? preselectedKey(suggestions);
  const chosen = suggestions.find((s) => suggestionKey(s) === chosenKey) ?? null;
  const cap = chosen && read ? applyCap(read.amount, chosen.left, read.currency) : null;
  const amount = draft.typed ?? cap ?? '';
  const ruleError = read && cap && draft.typed !== null ? applyAmountError(amount, cap, read.currency) : null;
  const amountMessage = draft.field ?? (ruleError === 'over' && cap && read ? t('hosted.credits.max', { amount: formatDecimal(cap, read.currency, language) }) : ruleError ? t('hosted.bills.errors.amountInvalid') : null);

  // Suggestions shown, once per item (counts only).
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!suggest.data || told.current === item.id) return;
    told.current = item.id;
    const shown = visibleSuggestions(suggest.data.suggestions);
    void trackPortal('supplier_credit_suggested', { match: shown.some((s) => s.matchedBy === 'reference') ? 'reference' : shown.length > 0 ? 'supplier_amount' : 'none', candidates: shown.length, place: 'review' });
  }, [suggest.data, item.id]);

  const state: CreditNoteReview['state'] = suggest.isPending ? 'loading' : read ? 'ready' : 'unreadable';

  const refused = (error: unknown) => {
    if (endsAttempt(error)) attempt.succeeded();
    const refusal = creditRefusal(error);
    if (refusal.reason) void trackPortal('supplier_credit_refused', { reason: refusal.reason, place: 'review' });
    if (refusal.reason === 'over_outstanding' && refusal.left && read) patch({ field: t('hosted.credits.max', { amount: formatDecimal(refusal.left, read.currency, language) }), banner: null });
    else patch({ banner: refusal.key, field: null });
    if (refusal.reread) void suggest.refetch();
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
    const body = createCreditBody(item.opens.id, read, { target: chosen.target, amount: canonical });
    try {
      const credit = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      const made = newestLive(credit);
      const left = leftAfter(chosen.left, canonical, read.currency);
      void trackPortal('supplier_credit_applied', {
        match: creditMatchOf(chosen),
        target: chosen.target.kind,
        place: 'review',
        currency: read.currency,
        partial: !isZeroDecimal(credit.left),
        settled: chosen.target.kind === 'bill' && left !== null && isZeroDecimal(left),
      });
      showToast(chosen.target.kind === 'bill' && chosen.reference ? t('hosted.credits.applied', { n: chosen.reference }) : t('hosted.credits.appliedPlain'), {
        tone: 'info',
        motion: 'undo',
        ...(made ? { action: { label: t('hosted.credits.undo'), onAction: () => void undoer(credit, made.id, chosen.target.kind, made.createdAt)() } } : {}),
      });
      onDone();
    } catch (error) {
      refused(error);
    }
  };

  const keep = async () => {
    if (!read) return;
    patch({ banner: null, field: null });
    const body = createCreditBody(item.opens.id, read, null);
    try {
      await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      void trackPortal('credit_note_kept', { source: lower(item.source), currency: read.currency, had_suggestions: suggestions.length > 0 });
      showToast(t('hosted.credits.kept'), { tone: 'info' });
      onDone();
    } catch (error) {
      refused(error);
    }
  };

  return {
    state,
    read,
    suggestions,
    chosen,
    choose: (key) => patch({ picked: key, typed: null, field: null, banner: null }),
    amount,
    setAmount: (value) => patch({ typed: value, field: null }),
    cap,
    amountMessage,
    banner: draft.banner,
    pending: create.isPending,
    apply,
    keep,
  };
}
