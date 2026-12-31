import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { checkable, downloadCheckQuery, useDownloadCheck, type CheckRequest, type CopyChoice, type DownloadCheck } from './afterIssue';

export interface PendingNotice {
  act: 'download' | 'send';
  mark?: CopyChoice | undefined;
}

export interface DownloadFlowOptions {
  profileId: string;
  /** The documents; null while nothing is picked. */
  request: CheckRequest | null;
  /** Run the download; `mark` is the choice made, if one was asked. */
  download: (mark?: CopyChoice) => void;
  send: () => void;
  /** Off on the list of documents without a number: the person is already looking at them. */
  notice?: boolean;
  enabled?: boolean;
}

/**
 * MUT-2799, MUT-2800: what stands between a press of Download or Send and the thing itself. Download first asks Copy or
 * Certified copy when the server offers a choice; then, for either, the documents without an allocation number are shown
 * with "anyway". A check that fails holds nothing back: the server still gives the original first and marks the rest.
 */
export function useDownloadFlow({ profileId, request, download, send, notice = true, enabled = true }: DownloadFlowOptions) {
  const queryClient = useQueryClient();
  const check = useDownloadCheck(profileId, request, enabled);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState<PendingNotice | null>(null);

  const read = async (): Promise<DownloadCheck | null> => {
    if (!enabled || !checkable(request)) return null;
    try {
      // Asked afresh at the press: a download or another person may have taken an original since.
      return await queryClient.fetchQuery(downloadCheckQuery(profileId, request));
    } catch {
      return null;
    }
  };
  const run = (next: PendingNotice) => (next.act === 'send' ? send() : download(next.mark));
  const proceed = async (next: PendingNotice) => {
    const answer = await read();
    if (notice && (answer?.allocation?.items.length ?? 0) > 0) setPending(next);
    else run(next);
  };

  const choices = check.data?.copies?.choices ?? [];
  return {
    check: check.data ?? null,
    /** Download opens a choice: the button says so before the press. */
    asks: choices.length > 0,
    asking,
    closeAsk: () => setAsking(false),
    pressDownload: async () => {
      const answer = await read();
      if ((answer?.copies?.choices.length ?? 0) > 0) setAsking((open) => !open);
      else await proceed({ act: 'download' });
    },
    pick: (mark: CopyChoice) => {
      setAsking(false);
      void proceed({ act: 'download', mark });
    },
    pressSend: () => void proceed({ act: 'send' }),
    pending,
    cancel: () => setPending(null),
    anyway: () => {
      if (!pending) return;
      setPending(null);
      run(pending);
    },
  };
}
export type DownloadFlow = ReturnType<typeof useDownloadFlow>;
