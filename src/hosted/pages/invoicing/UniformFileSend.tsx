import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { ApiError, api, type HostedProfile, type UniformFileTransmission } from '../../api/client';
import { profileKey } from '../../session/me';
import { TwoFactorIssuingPrompt } from '../../twoFactor/TwoFactorIssuingPrompt';
import { isTwoFactorRefusal } from '../../twoFactor/twoFactor';

/**
 * MUT-1321 (wireframe `.claude/designs/mut-1321-uniform-file-upload-wireframe.html`, placement A): the outlined Send
 * button beside the uniform-file download, only for the owner of a profile connected to the Tax Authority, with the
 * sends listed under it. The server does the upload; the Tax Authority's answer (Uploaded, then Approved or Rejected)
 * is read when the list opens and while a send is still Uploaded.
 */

const POLL_MS = 15_000;

const REFUSALS: Record<string, string> = {
  UNIFORM_FILE_TOO_LARGE: 'hosted.invoicing.uniformFile.send.tooLarge',
  UNIFORM_FILE_NO_PERMISSION: 'hosted.invoicing.uniformFile.send.noPermission',
  UNIFORM_FILE_NO_REQUIREMENT: 'hosted.invoicing.uniformFile.send.noRequirement',
  TAX_AUTHORITY_RECONNECT: 'hosted.invoicing.uniformFile.send.reconnect',
};

type Overall = 'Uploaded' | 'Approved' | 'Rejected';

/** Rejected if either file is, Approved when both are, otherwise still Uploaded. */
export const overallOf = (row: Pick<UniformFileTransmission, 'ini' | 'bkm'>): Overall =>
  row.ini === 'Rejected' || row.bkm === 'Rejected' ? 'Rejected' : row.ini === 'Approved' && row.bkm === 'Approved' ? 'Approved' : 'Uploaded';

const reasonOf = (error: unknown): string | null => {
  const reason = error instanceof ApiError ? (error.details as { reason?: unknown } | null)?.reason : null;
  return typeof reason === 'string' ? reason : null;
};

export function UniformFileSend({ profile, range }: { profile: HostedProfile; range: { from: string; to: string } }) {
  const t = useT();
  const queryClient = useQueryClient();
  const statusKey = profileKey(profile.id, 'issuing', 'tax-authority');
  const listKey = profileKey(profile.id, 'issuing', 'uniform-file-transmissions');

  const status = useQuery({ queryKey: statusKey, queryFn: ({ signal }) => api.taxAuthorityStatus(profile.id, signal), enabled: profile.owned });
  const visible = profile.owned && status.data?.state === 'connected';
  const list = useQuery({ queryKey: listKey, queryFn: ({ signal }) => api.uniformFileTransmissions(profile.id, signal), enabled: visible });
  const rows = list.data?.transmissions ?? [];

  const replace = (next: UniformFileTransmission) =>
    queryClient.setQueryData<{ transmissions: UniformFileTransmission[] }>(listKey, (old) => ({
      transmissions: [next, ...(old?.transmissions ?? []).filter((r) => r.id !== next.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    }));

  const send = useMutation({ mutationFn: () => api.uniformFileSend(profile.id, range), onSuccess: replace });

  // Reads the answer for every send still Uploaded, now and then about every 15 s while one is.
  const pending = rows.filter((r) => overallOf(r) === 'Uploaded').map((r) => r.id).join(',');
  useEffect(() => {
    if (!pending) return undefined;
    let live = true;
    const read = () => {
      for (const id of pending.split(',')) {
        api.uniformFileRefresh(profile.id, id).then((next) => live && replace(next), () => undefined);
      }
    };
    read();
    const timer = setInterval(read, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
    // `replace` only writes the query cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, profile.id]);

  if (!visible) return null;

  const refusal = send.error;
  const known = reasonOf(refusal);
  const message = known && REFUSALS[known] ? t(REFUSALS[known]) : t('hosted.invoicing.uniformFile.send.failed');

  return (
    <div className="hp-uniform-send">
      <Button variant="secondary" onClick={() => send.mutate()} disabled={send.isPending} aria-busy={send.isPending}>
        {send.isPending ? t('hosted.invoicing.uniformFile.send.sending') : t('hosted.invoicing.uniformFile.send.action')}
      </Button>
      {refusal && isTwoFactorRefusal(refusal) && <TwoFactorIssuingPrompt error={refusal} />}
      {refusal && !isTwoFactorRefusal(refusal) && (
        <p className="hp-uniform-file-status is-failed" role="status">
          {message}
          {!(known && REFUSALS[known]) && (
            <Button variant="ghost" onClick={() => send.mutate()}>
              {t('hosted.invoicing.uniformFile.retry')}
            </Button>
          )}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="hp-uniform-sends">
          {rows.map((r) => {
            const overall = overallOf(r);
            return (
              <li key={r.id}>
                <bdi dir="ltr">{r.from} – {r.to}</bdi>
                <span className={`hp-uniform-chip is-${overall.toLowerCase()}`}>{t(`hosted.invoicing.uniformFile.send.${overall.toLowerCase()}`)}</span>
                {overall === 'Rejected' && r.description && <small>{r.description}</small>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
