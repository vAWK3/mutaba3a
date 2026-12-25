import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { useLanguage, useT } from '../../lib/i18n/core';
import { api, ApiError, type BusinessApp, type ConnectedApp } from '../api/client';
import { BUSINESS_APPS_KEY, CONNECTED_APPS_KEY } from '../data/oauthQueries';
import { formatInstant } from '../format/dates';
import { ErrorIcon, LinkIcon } from '../../components/icons/generated';
import { Drawer } from './Drawer';
import { MalafatMark } from './MalafatMark';
import { QueryView } from './QueryView';
import { useToast } from './Toast';

/**
 * Settings › Sign-in & security › Connected apps: two lists, told apart (MUT-2620). Apps acting in the person's name
 * (MUT-596, ADR-254 D9: Malafat, one row per firm, each with an in-row Disconnect confirm, no window.confirm;
 * disconnecting ends that firm's connection at once and what Malafat recorded stays), and apps connected to a business
 * the person owns, each with those businesses and what it can do (read only: no session route ends one). AI agents stay
 * in Connect Claude. The empty line shows only when both lists are empty.
 */
export function ConnectedAppsDrawer({ onClose }: { onClose: () => void }) {
  const t = useT();
  const acting = useQuery({ queryKey: CONNECTED_APPS_KEY, queryFn: ({ signal }) => noneWhereOff(api.listConnectedApps(signal)), retry: false });
  const business = useQuery({ queryKey: BUSINESS_APPS_KEY, queryFn: ({ signal }) => noneWhereOff(api.listBusinessApps(signal)), retry: false });
  const [failed, setFailed] = useState(false);
  const data = acting.data && business.data ? { acting: acting.data.items, business: business.data.items } : undefined;

  return (
    <Drawer title={t('hosted.connectedApps.title')} onClose={onClose} closeLabel={t('common.close')}>
      <QueryView queries={[acting, business]} data={data}>
        {(lists) => (
          <>
            {failed && (
              <div className="hp-banner hp-banner-error" role="alert">
                <ErrorIcon className="hp-banner-icon" />
                <span>{t('hosted.connect.revokeFailed')}</span>
              </div>
            )}
            {lists.acting.length === 0 && lists.business.length === 0 && <p className="hp-muted">{t('hosted.connectedApps.empty')}</p>}
            {lists.acting.length > 0 && (
              <section aria-label={t('hosted.connectedApps.acting')}>
                <h3 className="hp-you-group-label">{t('hosted.connectedApps.acting')}</h3>
                <ul className="hp-passkey-list">
                  {lists.acting.map((app) => (
                    <ConnectedAppRow key={app.grantId} app={app} onFailed={setFailed} />
                  ))}
                </ul>
              </section>
            )}
            {lists.business.length > 0 && (
              <section aria-label={t('hosted.connectedApps.business')}>
                <h3 className="hp-you-group-label">{t('hosted.connectedApps.business')}</h3>
                <ul className="hp-passkey-list">
                  {lists.business.map((app) => (
                    <BusinessAppRow key={app.app} app={app} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </QueryView>
    </Drawer>
  );
}

/** A 404 is a server without that list (Malafat access switched off, or older): nothing to show from it. */
async function noneWhereOff<T extends { items: unknown[] }>(list: Promise<T>): Promise<T | { items: [] }> {
  try {
    return await list;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { items: [] };
    throw error;
  }
}

function BusinessAppRow({ app }: { app: BusinessApp }) {
  const t = useT();
  const { language } = useLanguage();
  const list = new Intl.ListFormat(language, { style: 'short', type: 'conjunction' });
  const areas = (write: boolean) => app.access.filter((a) => a.write === write).map((a) => t(`hosted.connectedApps.area.${a.area}`));
  const sees = areas(false);
  const changes = areas(true);
  return (
    <li className="hp-passkey-row">
      {app.app === 'MALAFAT' ? <MalafatMark size={28} /> : <LinkIcon size={28} />}
      <span className="hp-passkey-text">
        <span className="hp-passkey-name">{t(`hosted.connectedApps.app.${app.app}`)}</span>
        <span className="hp-option-sub">
          {app.businesses.map((b, i) => (
            <Fragment key={b.profileId}>
              {i > 0 && ' · '}
              <bdi dir="auto">{b.name}</bdi>
            </Fragment>
          ))}
        </span>
        {sees.length > 0 && <span className="hp-option-sub">{t('hosted.connectedApps.sees', { list: list.format(sees) })}</span>}
        {changes.length > 0 && <span className="hp-option-sub">{t('hosted.connectedApps.changes', { list: list.format(changes) })}</span>}
      </span>
    </li>
  );
}

function ConnectedAppRow({ app, onFailed }: { app: ConnectedApp; onFailed: (failed: boolean) => void }) {
  const t = useT();
  const { language } = useLanguage();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const ids = useId();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const disconnectRef = useRef<HTMLButtonElement>(null);
  const firm = app.firmName ?? t('hosted.connectedApps.unknownFirm');

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  const meta = [
    t('hosted.connectedApps.since', { date: formatInstant(app.connectedAt, language) }),
    ...(app.lastUsedAt ? [t('hosted.connectedApps.lastUsed', { date: formatInstant(app.lastUsedAt, language) })] : []),
  ].join(' · ');

  function cancel() {
    setConfirming(false);
    requestAnimationFrame(() => disconnectRef.current?.focus());
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && confirming) {
      event.stopPropagation();
      cancel();
    }
  }

  async function disconnect() {
    setBusy(true);
    onFailed(false);
    try {
      await api.revokeConnectedApp(app.grantId);
      await queryClient.invalidateQueries({ queryKey: CONNECTED_APPS_KEY });
      showToast(t('hosted.connectedApps.disconnected', { firm }), { tone: 'info' });
    } catch {
      onFailed(true);
      setBusy(false);
    }
  }

  return (
    <li className="hp-passkey-row" onKeyDown={onKeyDown}>
      {confirming ? (
        <div className="hp-passkey-confirm" role="group" aria-labelledby={`${ids}-confirm`}>
          <p id={`${ids}-confirm`}>{t('hosted.connectedApps.confirm', { firm })}</p>
          <p className="hp-muted">{t('hosted.connectedApps.stops', { firm })}</p>
          <div className="hp-passkey-actions">
            <Button ref={cancelRef} type="button" variant="secondary" size="sm" onClick={cancel}>
              {t('hosted.connectedApps.keep')}
            </Button>
            <Button type="button" variant="danger" size="sm" aria-busy={busy} disabled={busy} onClick={() => void disconnect()}>
              {t('hosted.connectedApps.disconnect')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <MalafatMark size={28} />
          <span className="hp-passkey-text">
            <span className="hp-passkey-name">
              {app.clientName} · <bdi dir="auto">{firm}</bdi>
            </span>
            <span className="hp-option-sub">{t(app.scopes.includes('write') ? 'hosted.connectedApps.readsAndChanges' : 'hosted.connectedApps.readsOnly')}</span>
            <span className="hp-option-sub">{meta}</span>
          </span>
          <span className="hp-passkey-actions">
            <button ref={disconnectRef} type="button" className="hp-link-button hp-danger press" aria-label={`${t('hosted.connectedApps.disconnect')}: ${firm}`} onClick={() => setConfirming(true)}>
              {t('hosted.connectedApps.disconnect')}
            </button>
          </span>
        </>
      )}
    </li>
  );
}
