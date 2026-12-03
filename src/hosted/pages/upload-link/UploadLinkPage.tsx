import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { useLanguage } from '../../../lib/i18n/core';
import { api } from '../../api/client';
import { putToSignedUrl } from '../../data/receiptUpload';
import { tokenFromHash } from '../auth/setupLink';
import { useNoReporterUser, usePrivatePageMeta } from '../share-link/privatePage';
import { guestFileProblem, isDeadLink, isItemClosed, mimeOf, nextItem, progressOf, rememberToken, rememberedToken } from './uploadLinkRules';
import './UploadLinkPage.css';

/**
 * `/u#<token>` (MUT-998, epic MUT-989, ADR-396; Basel's pick A, 2026-12-03): the page an employee opens from their upload
 * link. Public, no account, no analytics, opens in Arabic until the browser says otherwise. The token is read from the
 * fragment and stripped at once (`replace`, as /s), kept for this tab only, and sent only in request bodies. One item at
 * a time: its name, Take a photo or Choose a file, and Next to pass it; then "Sent". The page shows the first name and
 * the item names and nothing else; an expired, revoked or unknown link is one line.
 */
const PATH = '/u';

export function UploadLinkPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const incoming = tokenFromHash(location.hash);
  const [token, setToken] = useState(() => incoming ?? rememberedToken());
  if (incoming && incoming !== token) setToken(incoming);

  useEffect(() => {
    if (!location.hash) return;
    if (incoming) rememberToken(incoming);
    void navigate({ to: PATH, replace: true });
  }, [location.hash, incoming, navigate]);

  usePrivatePageMeta();
  useNoReporterUser();

  return <Shell>{token ? <Visit key={token} token={token} /> : <Dead />}</Shell>;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="hp-guest">
      <div className="hp-guest-card">{children}</div>
    </main>
  );
}

function Dead() {
  const { t } = useLanguage();
  return (
    <section className="hp-guest-dead" role="status">
      <h1>{t('hosted.guestUpload.dead')}</h1>
    </section>
  );
}

function Visit({ token }: { token: string }) {
  const { t } = useLanguage();
  const query = useQuery({ queryKey: ['uploadLink', 'check', token], queryFn: ({ signal }) => api.uploadLinkCheck(token, signal), retry: false, staleTime: Infinity, gcTime: 0 });
  const [dead, setDead] = useState(false);

  if (dead || (query.isError && isDeadLink(query.error))) return <Dead />;
  if (query.isPending) {
    return (
      <div className="loading loading--section">
        <BrandLoader size={40} label={t('hosted.guestUpload.loading')} />
      </div>
    );
  }
  if (query.isError) {
    return (
      <section className="hp-guest-dead" role="alert">
        <h1>{t('hosted.guestUpload.unreachable')}</h1>
        <Button variant="primary" onClick={() => void query.refetch()}>
          {t('hosted.guestUpload.retry')}
        </Button>
      </section>
    );
  }
  return <Items token={token} check={query.data} onDead={() => setDead(true)} />;
}

function Items({ token, check, onDead }: { token: string; check: { firstName: string; items: Parameters<typeof nextItem>[0] }; onDead: () => void }) {
  const { t, language } = useLanguage();
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  // What this visit has uploaded or passed: the page asks again for nothing it settled.
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'type' | 'size' | 'failed' | null>(null);
  const item = nextItem(check.items, settled);
  const settle = (key: string) => setSettled((current) => new Set([...current, key]));

  if (!item) {
    return (
      <section className="hp-guest-done" role="status">
        <h1>{t('hosted.guestUpload.done')}</h1>
      </section>
    );
  }
  const { n, total } = progressOf(check.items, settled);

  async function send(file: File | undefined) {
    if (!file || !item) return;
    const early = guestFileProblem(file);
    if (early) {
      setProblem(early);
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      const { fileId, upload } = await api.uploadLinkStart({ token, itemKey: item.key, filename: file.name, mimeType: mimeOf(file) as 'application/pdf', sizeBytes: file.size });
      await putToSignedUrl(upload.url, upload.headers, file);
      await api.uploadLinkComplete({ token, itemKey: item.key, fileId });
      settle(item.key);
    } catch (failure) {
      if (isDeadLink(failure)) onDead();
      else if (isItemClosed(failure)) settle(item.key);
      else setProblem('failed');
    } finally {
      setBusy(false);
    }
  }

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    void send(e.target.files?.[0]);
    e.target.value = '';
  };

  return (
    <section key={item.key} aria-live="polite" className="hp-guest-step">
      <h1 className="hp-guest-hello" dir="auto">
        {t('hosted.guestUpload.hello', { firstName: check.firstName })}
      </h1>
      <p className="hp-guest-progress">{t('hosted.guestUpload.progress', { n: String(n), total: String(total) })}</p>
      <p className="hp-guest-item" dir="auto">
        {item.names[language]}
      </p>
      {problem && (
        <p className="hp-field-error" role="alert">
          {t(`hosted.guestUpload.errors.${problem}`)}
        </p>
      )}
      <div className="hp-guest-actions">
        <input ref={camera} type="file" hidden accept="image/*" capture="environment" aria-label={t('hosted.guestUpload.takePhoto')} onChange={pick} />
        <input ref={files} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.heic,application/pdf,image/jpeg,image/png,image/heic" aria-label={t('hosted.guestUpload.chooseFile')} onChange={pick} />
        <Button variant="primary" size="lg" isLoading={busy} keepLabelWhileLoading onClick={() => camera.current?.click()}>
          {t(busy ? 'hosted.guestUpload.sending' : 'hosted.guestUpload.takePhoto')}
        </Button>
        <Button variant="secondary" size="lg" disabled={busy} onClick={() => files.current?.click()}>
          {t('hosted.guestUpload.chooseFile')}
        </Button>
        <Button variant="ghost" size="lg" disabled={busy} onClick={() => settle(item.key)}>
          {t('hosted.guestUpload.next')}
        </Button>
      </div>
    </section>
  );
}
