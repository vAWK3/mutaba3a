import { useState } from 'react';
import { markQuickEntrySaved } from '../analytics/quickEntryAnalytics';
import { useNavigate } from '@tanstack/react-router';
import { useLanguage } from '../../lib/i18n/core';
import { useToast } from '../components/Toast';
import { limitFromUsage, planLimitOf, type PlanLimit } from './planUsage';
import { useUploadStatement } from './bankStatementQueries';
import { useStarterUsage } from './useStarterUsage';
import { giftBeforeTyping, useAcceptGift, usePlanUsage } from './usePlanUsage';

/** A statement is a PDF of at most 10 MB (the server's file limit; 20 pages are the reader's). */
export const STATEMENT_MAX_BYTES = 10 * 1024 * 1024;

export function checkStatementFile(file: Pick<File, 'type' | 'name' | 'size'>): 'type' | 'size' | null {
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) return 'type';
  return file.size > STATEMENT_MAX_BYTES ? 'size' : null;
}

/**
 * Files picked or dropped for reading (MUT-793 F1): a non-PDF is refused by name before any request, Starter at its
 * scans cap shows the plan notice and sends nothing, each other PDF becomes its own statement and the first opens.
 * MUT-2090 (MUT-2180): `onFiles(files, { accountId })` names the card or bank account Add was pressed on; the server links it
 * only when the statement prints no digits of its own. A file held for a gift keeps its account.
 */
export function useStatementUpload(profileId: string) {
  const { t } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  const upload = useUploadStatement(profileId);
  const starter = useStarterUsage();
  const paid = usePlanUsage();
  const acceptGift = useAcceptGift(profileId);
  const [planLimit, setPlanLimit] = useState<PlanLimit | null>(null);
  const [held, setHeld] = useState<{ files: File[]; accountId: string | undefined }>({ files: [], accountId: undefined });

  const open = (readId: string) => void navigate({ to: `/p/${profileId}/expenses/statements/${readId}` } as never);

  const onFiles = async (files: File[], { giftTaken = false, accountId }: { giftTaken?: boolean; accountId?: string | undefined } = {}) => {
    if (starter.usage && starter.billing && starter.usage.scans.level === 'at_cap') {
      setPlanLimit(limitFromUsage(starter.usage, 'scans', starter.billing));
      return;
    }
    const gift = giftTaken ? null : giftBeforeTyping(paid.usage, 'scans');
    if (gift) {
      setHeld({ files, accountId });
      setPlanLimit(gift);
      return;
    }
    const accepted: File[] = [];
    for (const file of files) {
      const problem = checkStatementFile(file);
      if (problem) showToast(t(`hosted.statements.errors.${problem}`, { name: file.name }));
      else accepted.push(file);
    }
    let first: string | null = null;
    for (const file of accepted) {
      try {
        const read = await upload.mutateAsync({ file, accountId });
        markQuickEntrySaved();
        first ??= read.id;
      } catch (error) {
        const limit = planLimitOf(error);
        if (limit) {
          setPlanLimit(limit);
          if (limit.gift) setHeld({ files: [file], accountId });
          break;
        }
        showToast(t('hosted.statements.errors.upload', { name: file.name }));
      }
    }
    if (first) open(first);
  };

  const continueWithGift = () =>
    acceptGift.mutate('scans', {
      onSuccess: () => {
        const again = held;
        setHeld({ files: [], accountId: undefined });
        setPlanLimit(null);
        if (again.files.length > 0) void onFiles(again.files, { giftTaken: true, accountId: again.accountId });
      },
    });

  const byHand = () => {
    setPlanLimit(null);
    void navigate({ to: `/p/${profileId}/expenses`, search: { newExpense: '1' } } as never);
  };

  return { onFiles, uploading: upload.isPending, planLimit, byHand, continueWithGift, acceptingGift: acceptGift.isPending };
}
