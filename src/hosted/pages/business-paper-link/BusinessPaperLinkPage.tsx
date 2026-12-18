import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { api, ApiError, type Schemas } from '../../api/client';
import { Scene } from '../../components/Scene';
import { tokenFromHash } from '../auth/setupLink';
import { useNoReporterUser, usePrivatePageMeta } from '../share-link/privatePage';
import { browserLanguage } from '../statement-link/statementLinkCopy';
import { PAPER_LINK_COPY, type PaperLinkLanguage } from './paperLinkCopy';

type PublicPaper = Schemas['PublicBusinessPaper'];

const TAB_KEY = 'mtb3a.businessPaperLink';

function rememberToken(token: string) {
  try {
    sessionStorage.setItem(TAB_KEY, token);
  } catch {
    // Private mode or storage off: the page still works until it is reloaded.
  }
}
function rememberedToken(): string | null {
  try {
    return sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
}

/** Unknown, stopped, ended or off: the server answers one 404 for all of them, so the page says one calm line. */
const isGone = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 410);

/**
 * `/bp#<token>` (MUT-2224, server MUT-2012): a business paper's public page. The token is read from the fragment and
 * stripped at once, then kept for this tab only. Public, `noindex`, no referrer, never tied to whoever is signed in
 * here. It shows the business name, the paper's label and Download; nothing else.
 */
export function BusinessPaperLinkPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const incoming = tokenFromHash(location.hash);
  const [token, setToken] = useState(() => incoming ?? rememberedToken());
  if (incoming && incoming !== token) setToken(incoming);

  useEffect(() => {
    if (!location.hash) return;
    if (incoming) rememberToken(incoming);
    void navigate({ to: '/bp', replace: true });
  }, [location.hash, incoming, navigate]);

  usePrivatePageMeta();
  useNoReporterUser();

  if (!token) return <Off language={browserLanguage()} />;
  return <PaperView key={token} token={token} />;
}

function Shell({ language, children }: { language: PaperLinkLanguage; children: ReactNode }) {
  const page = <main className="hp-statement hp-paper-public">{children}</main>;
  return PAPER_LINK_COPY[language].dir === 'rtl' ? (
    <div className="hp-statement-page" dir="rtl" lang={language}>
      {page}
    </div>
  ) : (
    <div className="hp-statement-page" dir="ltr" lang={language}>
      {page}
    </div>
  );
}

function Off({ language }: { language: PaperLinkLanguage }) {
  const copy = PAPER_LINK_COPY[language];
  return (
    <Shell language={language}>
      <section className="hp-statement-off" role="status" data-testid="paper-link-off">
        <Scene name="link-closed" motion="drop-in" />
        <h1>{copy.offTitle}</h1>
      </section>
    </Shell>
  );
}

function PaperView({ token }: { token: string }) {
  const language = browserLanguage();
  const copy = PAPER_LINK_COPY[language];
  const query = useQuery({ queryKey: ['businessPaperLink', token], queryFn: ({ signal }) => api.viewBusinessPaperLink(token, signal), retry: false, staleTime: 60_000 });
  const [opening, setOpening] = useState(false);
  if (query.isPending) {
    return (
      <Shell language={language}>
        <div className="loading loading--section">
          <BrandLoader size={40} label={copy.loading} />
        </div>
      </Shell>
    );
  }
  if (query.isError) {
    if (isGone(query.error)) return <Off language={language} />;
    return (
      <Shell language={language}>
        <section className="hp-statement-off" role="alert">
          <p className="hp-banner hp-banner-error">{copy.failed}</p>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {copy.retry}
          </Button>
        </section>
      </Shell>
    );
  }
  const paper: PublicPaper = query.data;
  const open = () => {
    setOpening(true);
    window.location.assign(paper.download.url);
    window.setTimeout(() => setOpening(false), 1500);
  };
  return (
    <Shell language={language}>
      <section className="hp-paper-public-body" data-testid="paper-link-page">
        <p className="hp-statement-business-name">{paper.business.name}</p>
        <h1>{paper.labels[language]}</h1>
        <Button variant="primary" className="hp-statement-download" onClick={open} disabled={opening} aria-busy={opening}>
          {opening ? copy.downloading : copy.download}
        </Button>
        <p className="hp-statement-mark">{copy.made}</p>
      </section>
    </Shell>
  );
}
