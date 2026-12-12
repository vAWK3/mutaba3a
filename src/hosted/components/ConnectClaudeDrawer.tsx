import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { useLanguage, useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { api, ApiError, type Schemas } from '../api/client';
import { OAUTH_GRANTS_KEY } from '../data/oauthQueries';
import { formatInstant } from '../format/dates';
import { setAgentAccessInMe } from '../data/agentAccess';
import { useAgentAccess } from '../session/features';
import { CopyField } from './CopyField';
import { ErrorIcon } from '../../components/icons/generated';
import { Drawer } from './Drawer';
import { InPlaceConfirm } from './InPlaceConfirm';
import { QueryView } from './QueryView';
import { useToast } from './Toast';
import { RowSwitch } from './YouRows';

type Grant = Schemas['OAuthGrant'];

/**
 * You › Account › Connect Claude (MUT-434, D15; MUT-1158): the person's own switch at the top ("Allow Claude", on for
 * everyone), then the MCP address to paste into Claude, short how-tos for Claude.ai and Claude Code, and the agents
 * connected, each with an in-row Disconnect confirm (the PasskeysDrawer pattern; no window.confirm). Turning the switch
 * off with agents connected asks once, in place, naming how many lose access; with none it goes off at once and the toast
 * offers Undo. Off, the drawer shows only the switch; on again needs a fresh connect. Client names are the agent's own,
 * shown with dir="auto" and next to how much we trust where its codes go.
 */
export function ConnectClaudeDrawer({ onClose }: { onClose: () => void }) {
  const t = useT();
  const tp = useTp();
  const on = useAgentAccess();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const grants = useQuery({ queryKey: OAUTH_GRANTS_KEY, queryFn: ({ signal }) => api.listOauthGrants(signal), enabled: on });
  const [failed, setFailed] = useState(false);
  const [switchFailed, setSwitchFailed] = useState<'on' | 'off' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const serverOff = grants.error instanceof ApiError && grants.error.code === 'OAUTH_NOT_CONFIGURED';
  const connected = grants.data?.items.length ?? 0;

  const change = useMutation({
    mutationFn: (next: boolean) => api.setAgentAccess(next),
    onSuccess: ({ on: now }) => {
      setSwitchFailed(null);
      setConfirming(false);
      setAgentAccessInMe(queryClient, now);
      if (!now) showToast(t('hosted.connect.offDone'), { tone: 'info', motion: 'undo', action: { label: t('hosted.connect.undo'), onAction: () => change.mutate(true) } });
    },
    onError: (_error, next) => {
      setConfirming(false);
      setSwitchFailed(next ? 'on' : 'off');
    },
  });

  function toggle() {
    setSwitchFailed(null);
    if (!on) change.mutate(true);
    else if (connected > 0) setConfirming(true);
    else change.mutate(false);
  }

  const switchRow = confirming ? (
    <InPlaceConfirm
      message={tp('hosted.connect.offConfirm', connected)}
      cancelLabel={t('common.cancel')}
      confirmLabel={t('hosted.connect.offAction')}
      busy={change.isPending}
      onCancel={() => setConfirming(false)}
      onConfirm={() => change.mutate(false)}
    />
  ) : (
    <RowSwitch label={t('hosted.connect.switch')} on={on} busy={change.isPending} onToggle={toggle} />
  );

  return (
    <Drawer title={t('hosted.connect.title')} onClose={onClose} closeLabel={t('common.close')}>
      {switchFailed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(switchFailed === 'on' ? 'hosted.connect.onFailed' : 'hosted.connect.offFailed')}</span>
        </div>
      )}
      {!on ? (
        switchRow
      ) : serverOff ? (
        // The server answers 503 OAUTH_NOT_CONFIGURED until production turns OAuth on (Terraform oauth_enabled): say so,
        // rather than a retry that can't help. Nothing to switch either.
        <p className="hp-muted">{t('hosted.connect.notAvailable')}</p>
      ) : (
        <QueryView queries={[grants]} data={grants.data}>
          {(data) => (
            <>
              {switchRow}
              <CopyField label={t('hosted.connect.urlLabel')} value={data.mcpUrl} />
              <h3 className="hp-connect-heading">{t('hosted.connect.howTitle')}</h3>
              <ol className="hp-connect-steps">
                <li>{t('hosted.connect.howClaudeAi')}</li>
                <li>
                  {t('hosted.connect.howClaudeCode')}{' '}
                  <code dir="ltr">claude mcp add --transport http mtb3a {data.mcpUrl}</code>
                </li>
              </ol>
              <h3 className="hp-connect-heading">{t('hosted.connect.appsTitle')}</h3>
              {failed && (
                <div className="hp-banner hp-banner-error" role="alert">
                  <ErrorIcon className="hp-banner-icon" />
                  <span>{t('hosted.connect.revokeFailed')}</span>
                </div>
              )}
              {data.items.length === 0 ? (
                <p className="hp-muted">{t('hosted.connect.appsEmpty')}</p>
              ) : (
                <ul className="hp-passkey-list">
                  {data.items.map((grant) => (
                    <GrantRow key={grant.id} grant={grant} onFailed={setFailed} />
                  ))}
                </ul>
              )}
            </>
          )}
        </QueryView>
      )}
    </Drawer>
  );
}

/** The Settings row's sub-line: Off, or On with how many agents are connected (the same list the drawer reads). */
export function ConnectClaudeRowSub({ on }: { on: boolean }) {
  const t = useT();
  const tp = useTp();
  const grants = useQuery({ queryKey: OAUTH_GRANTS_KEY, queryFn: ({ signal }) => api.listOauthGrants(signal), enabled: on, retry: false });
  if (!on) return <>{t('hosted.connect.rowOff')}</>;
  const count = grants.data?.items.length ?? 0;
  return <>{count > 0 ? tp('hosted.connect.rowOnCount', count) : t('hosted.connect.rowOn')}</>;
}

function GrantRow({ grant, onFailed }: { grant: Grant; onFailed: (failed: boolean) => void }) {
  const t = useT();
  const { language } = useLanguage();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const ids = useId();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const revokeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  const meta = [
    t(`hosted.connect.trust.${grant.trust}`),
    t('hosted.connect.connectedOn', { date: formatInstant(grant.connectedAt, language) }),
    grant.lastUsedAt ? t('hosted.connect.lastUsed', { date: formatInstant(grant.lastUsedAt, language) }) : t('hosted.connect.neverUsed'),
    grant.scopes.includes('write') ? t('hosted.connect.scopeWrite') : t('hosted.connect.scopeRead'),
  ].join(' · ');

  function cancel() {
    setConfirming(false);
    requestAnimationFrame(() => revokeRef.current?.focus());
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && confirming) {
      event.stopPropagation();
      cancel();
    }
  }

  async function revoke() {
    setBusy(true);
    onFailed(false);
    try {
      await api.revokeOauthGrant(grant.id);
      await queryClient.invalidateQueries({ queryKey: OAUTH_GRANTS_KEY });
      showToast(t('hosted.connect.revoked', { name: grant.clientName }), { tone: 'info' });
    } catch {
      onFailed(true);
      setBusy(false);
    }
  }

  return (
    <li className="hp-passkey-row" onKeyDown={onKeyDown}>
      {confirming ? (
        <div className="hp-passkey-confirm" role="group" aria-labelledby={`${ids}-confirm`}>
          <p id={`${ids}-confirm`}>
            {t('hosted.connect.confirm', { name: grant.clientName })}
          </p>
          <div className="hp-passkey-actions">
            <Button ref={cancelRef} type="button" variant="secondary" size="sm" onClick={cancel}>
              {t('common.cancel')}
            </Button>
            <Button type="button" variant="danger" size="sm" aria-busy={busy} disabled={busy} onClick={() => void revoke()}>
              {t('hosted.connect.revoke')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <span className="hp-passkey-text">
            <span className="hp-passkey-name" dir="auto">
              {grant.clientName}
            </span>
            <span className="hp-option-sub">{meta}</span>
          </span>
          <span className="hp-passkey-actions">
            <button ref={revokeRef} type="button" className="hp-link-button hp-danger press" aria-label={t('hosted.connect.revokeLabel', { name: grant.clientName })} onClick={() => setConfirming(true)}>
              {t('hosted.connect.revoke')}
            </button>
          </span>
        </>
      )}
    </li>
  );
}
