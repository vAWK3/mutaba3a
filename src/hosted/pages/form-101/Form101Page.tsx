import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { useLanguage } from '../../../lib/i18n/core';
import { portalLanguages } from '../../../lib/i18n/languages';
import type { Language } from '../../../lib/i18n/types';
import { Scene } from '../../components/Scene';
import { tokenFromHash } from '../auth/setupLink';
import { useNoReporterUser, usePrivatePageMeta } from '../share-link/privatePage';
import { FormFlow } from './FormFlow';
import { SignIn } from './SignIn';
import { form101Api, problemOf, type Form101Hello } from './form101Api';
import { useForm101Session } from './useForm101Session';
import './Form101Page.css';

/**
 * `/101#<token>` (MUT-1904, story MUT-1887, ADR-546; Basel's pick B, 2026-12-13): the page an employee opens from their
 * Form 101 invitation, on a phone or a computer. Public, no account, no client analytics (ADR-396; the events are the
 * server's), opens in Arabic. The token is read from the fragment and stripped at once (`replace`, as `/u`), kept for
 * this tab only, and sent only in request bodies; the signed session lives in memory. An expired, revoked, replaced or
 * unknown link, or an employee who has left, is one line.
 */
const PATH = '/101';
const TAB_KEY = 'mtb3a.form101';
const LANGUAGE_NAMES: Readonly<Record<Language, string>> = { ar: 'عربي', he: 'עברית', en: 'English' };

function rememberToken(token: string): void {
  try {
    sessionStorage.setItem(TAB_KEY, token);
  } catch {
    // Storage off: the page works until it is reloaded.
  }
}

function rememberedToken(): string | null {
  try {
    return sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
}

export function Form101Page() {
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

  return (
    <main className="hp-guest f101-page">
      <div className="hp-guest-card f101-card">
        <LanguageSwitch />
        {token ? <Visit key={token} token={token} /> : <Dead />}
      </div>
    </main>
  );
}

function LanguageSwitch() {
  const { language, setLanguage, t } = useLanguage();
  return (
    <nav className="f101-languages" aria-label={t('hosted.form101.language')}>
      {portalLanguages().map((id) => (
        <button key={id} type="button" className="hp-link-button" lang={id} aria-pressed={language === id} onClick={() => setLanguage(id)}>
          {LANGUAGE_NAMES[id]}
        </button>
      ))}
    </nav>
  );
}

function Dead() {
  const { t } = useLanguage();
  return (
    <section className="hp-guest-dead f101-dead" role="status">
      <Scene name="link-closed" size={120} motion="drop-in" />
      <h1>{t('hosted.form101.deadLink')}</h1>
    </section>
  );
}

function Visit({ token }: { token: string }) {
  const { t } = useLanguage();
  const query = useQuery({ queryKey: ['form101', 'hello', token], queryFn: () => form101Api.hello(token).then((a) => a.data), retry: false, staleTime: Infinity, gcTime: 0 });
  const [dead, setDead] = useState(false);
  const markDead = useCallback(() => setDead(true), []);

  if (dead || (query.isError && problemOf(query.error).problem === 'dead')) return <Dead />;
  if (query.isPending) {
    return (
      <div className="loading loading--section">
        <BrandLoader size={40} label={t('hosted.form101.loading')} />
      </div>
    );
  }
  if (query.isError) {
    const offline = problemOf(query.error).problem === 'offline';
    return (
      <section className="hp-guest-dead" role="alert">
        <h1>{t(offline ? 'hosted.form101.problem.offline' : 'hosted.form101.problem.failed')}</h1>
        <Button variant="primary" onClick={() => void query.refetch()}>{t('hosted.form101.retry')}</Button>
      </section>
    );
  }
  return <Door token={token} hello={query.data} onDead={markDead} onRefresh={() => void query.refetch()} />;
}

function Door({ token, hello, onDead, onRefresh }: { token: string; hello: Form101Hello; onDead: () => void; onRefresh: () => void }) {
  const [signedIn, setSignedIn] = useState(false);
  const ended = useCallback(() => {
    setSignedIn(false);
    onRefresh();
  }, [onRefresh]);
  const session = useForm101Session(ended);
  if (!signedIn) {
    return (
      <SignIn
        token={token}
        hello={hello}
        onDead={onDead}
        onSignedIn={(s) => {
          session.set(s);
          setSignedIn(true);
        }}
      />
    );
  }
  return <FormFlow employerName={hello.employerName} session={session} onDead={onDead} />;
}
