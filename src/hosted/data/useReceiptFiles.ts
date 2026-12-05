import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { useToast } from '../components/Toast';
import { checkReceiptFile } from './receiptFileRules';
import { limitFromUsage, planLimitOf, type PlanLimit } from './planUsage';
import { uploadErrorOf, useUploadReceipts } from './receiptQueries';
import { useStarterUsage } from './useStarterUsage';
import { BATCH_MIN_FILES, watchBatch } from './booksCheckBatch';
import { useBooksCheckAccess } from './booksCheckQueries';
import { isSubmitter } from './roleAccess';
import { useOptionalProfile } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { giftBeforeTyping, useAcceptGift, usePlanUsage } from './usePlanUsage';

/**
 * Files picked or dropped into the receipts library (MUT-260 D9), wherever they come from: the gallery's Upload and
 * home's drop zone (MUT-657). The same rules before any request (`checkReceiptFile`), one upload at a time, and one
 * toast: the first file refused, else the first upload that failed (the pending cap told apart from the per-minute
 * budget), else how many landed in To review. `onLanded` hears how many did, once they are all in.
 * MUT-731 (wireframe 2): on Starter at 12 of 12 nothing is sent ("refused before the upload"); a refusal the server
 * answers (PLAN_LIMIT) shows the same notice instead of a toast. `byHand` opens a new expense, so it isn't lost.
 */
export function useReceiptFiles(profileId: string, { onLanded }: { onLanded?: (count: number) => void } = {}) {
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const uploads = useUploadReceipts(profileId);
  const starter = useStarterUsage();
  const navigate = useNavigate();
  const [planLimit, setPlanLimit] = useState<PlanLimit | null>(null);
  // MUT-733: the files the gift holds until Continue (the first refusal on a paid plan, or known before the upload).
  const [held, setHeld] = useState<File[]>([]);
  const paid = usePlanUsage();
  const profile = useOptionalProfile();
  const local = useIsLocalMode();
  const booksCheckOn = useBooksCheckAccess() !== null && !local && !(profile && isSubmitter(profile));
  const acceptGift = useAcceptGift(profileId);
  const byHand = () => {
    setPlanLimit(null);
    void navigate({ to: `/p/${profileId}/expenses`, search: { newExpense: '1' } } as never);
  };

  // `giftTaken`: Continue was just recorded, and the usage this render holds still says the gift is open (the refetch has not landed), so the files go up without asking again.
  const onFiles = async (files: File[], giftTaken = false) => {
    if (starter.usage && starter.billing && starter.usage.scans.level === 'at_cap') {
      setPlanLimit(limitFromUsage(starter.usage, 'scans', starter.billing));
      return;
    }
    const gift = giftTaken ? null : giftBeforeTyping(paid.usage, 'scans');
    if (gift) {
      setHeld(files);
      setPlanLimit(gift);
      return;
    }
    const problems: string[] = [];
    const accepted = files.filter((file) => {
      const problem = checkReceiptFile(file);
      if (problem) problems.push(t(`hosted.receipts.errors.${problem}`, { name: file.name }));
      return !problem;
    });
    if (problems.length > 0) showToast(problems[0]);
    if (accepted.length === 0) return;
    const { outcomes, batchId } = await uploads.upload(accepted);
    const failed = outcomes.find((o) => o.error !== null);
    const landed = outcomes.filter((o) => o.error === null).length;
    const limit = failed ? planLimitOf(failed.error) : null;
    if (limit) {
      setPlanLimit(limit);
      if (limit.gift) setHeld(outcomes.filter((o) => planLimitOf(o.error)).map((o) => o.file));
    } else if (failed) {
      const { key, seconds } = uploadErrorOf(failed.error);
      showToast(t(`hosted.receipts.errors.${key}`, { name: failed.file.name, seconds: seconds ?? 0 }));
    } else if (problems.length === 0 && landed > 0) {
      // MUT-1062 (AC5): a batch of three or more is answered by the books check's banner on Receipts, not by this toast.
      if (batchId && landed >= BATCH_MIN_FILES && booksCheckOn) watchBatch(profileId, batchId);
      else showToast(tp('hosted.receipts.uploaded', landed), { tone: 'info' });
    }
    if (landed > 0) onLanded?.(landed);
  };

  /** MUT-733: Continue on the gift: record it, then upload the held files again. */
  const continueWithGift = () =>
    acceptGift.mutate('scans', {
      onSuccess: () => {
        const again = held;
        setHeld([]);
        setPlanLimit(null);
        if (again.length > 0) void onFiles(again, true);
      },
    });

  return { onFiles, uploading: uploads.uploading, pending: uploads.pending, planLimit, byHand, dismissLimit: () => setPlanLimit(null), continueWithGift, acceptingGift: acceptGift.isPending };
}
