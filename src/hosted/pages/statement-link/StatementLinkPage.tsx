import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { api, ApiError, type Schemas } from '../../api/client';
import { openPdf } from '../../data/issuedQueries';
import { Scene } from '../../components/Scene';
import { tokenFromHash } from '../auth/setupLink';
import { useNoReporterUser, usePrivatePageMeta } from '../share-link/privatePage';
import { PayMethodsSection } from './PayMethods';
import { usePayMethods } from './usePayMethods';
import { PAY_COPY } from './payCopy';
import { browserLanguage, longDate, STATEMENT_LINK_COPY, type StatementLinkCopy, type StatementLinkLanguage } from './statementLinkCopy';

type LiveStatement = Schemas['LiveStatement'];

const TAB_KEY = 'mtb3a.statementLink';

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

/** A turned-off link (410), an unknown one (404): one calm page, the business name only when known (D23). */
const isGone = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 410);

/**
 * `/s#<token>` (MUT-665): a live statement link's page, public, no account. The token is read from the fragment and
 * stripped at once (`replace`, as /share), then kept for this tab only. The page speaks the link's language (it can be
 * Hebrew), is `noindex`, sends no referrer, and never ties an error to whoever is signed in on this browser.
 */
export function StatementLinkPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const incoming = tokenFromHash(location.hash);
  const [token, setToken] = useState(() => incoming ?? rememberedToken());
  if (incoming && incoming !== token) setToken(incoming);

  useEffect(() => {
    if (!location.hash) return;
    if (incoming) rememberToken(incoming);
    void navigate({ to: '/s', replace: true });
  }, [location.hash, incoming, navigate]);

  usePrivatePageMeta();
  useNoReporterUser();

  if (!token) return <Off language={browserLanguage()} business={null} />;
  return <LiveStatementView key={token} token={token} />;
}

function LiveStatementView({ token }: { token: string }) {
  const query = useQuery({ queryKey: ['statementLink', token], queryFn: ({ signal }) => api.viewStatementLink(token, signal), retry: false, staleTime: 60_000 });
  const fallback = browserLanguage();
  if (query.isPending) {
    const copy = STATEMENT_LINK_COPY[fallback];
    return (
      <Shell copy={copy} language={fallback}>
        <div className="loading loading--section">
          <BrandLoader size={40} label={copy.loading} />
        </div>
      </Shell>
    );
  }
  if (query.isError) {
    if (isGone(query.error)) return <Off language={fallback} business={null} />;
    const copy = STATEMENT_LINK_COPY[fallback];
    return (
      <Shell copy={copy} language={fallback}>
        <section className="hp-statement-off" role="alert">
          <p className="hp-banner hp-banner-error">{copy.failed}</p>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {copy.retry}
          </Button>
        </section>
      </Shell>
    );
  }
  return <Statement token={token} statement={query.data} />;
}

function Shell({ copy, language, children }: { copy: StatementLinkCopy; language: StatementLinkLanguage; children: ReactNode }) {
  // The link's language, not the portal's, sets the page's direction (literal dir values, as LegalPage does).
  const page = <main className="hp-statement">{children}</main>;
  return copy.dir === 'rtl' ? (
    <div className="hp-statement-page" dir="rtl" lang={language}>
      {page}
    </div>
  ) : (
    <div className="hp-statement-page" dir="ltr" lang={language}>
      {page}
    </div>
  );
}

function Off({ language, business }: { language: StatementLinkLanguage; business: string | null }) {
  const copy = STATEMENT_LINK_COPY[language];
  return (
    <Shell copy={copy} language={language}>
      <section className="hp-statement-off" role="status">
        <Scene name="link-closed" motion="drop-in" />
        <h1>{copy.offTitle}</h1>
        <p>{copy.offBody(business)}</p>
        <p className="hp-statement-mark">{copy.made}</p>
      </section>
    </Shell>
  );
}

function Statement({ token, statement }: { token: string; statement: LiveStatement }) {
  const language = statement.language as StatementLinkLanguage;
  const copy = STATEMENT_LINK_COPY[language];
  const [downloading, setDownloading] = useState(false);
  const [failed, setFailed] = useState(false);
  const download = async () => {
    setDownloading(true);
    setFailed(false);
    try {
      openPdf(await api.statementLinkPdf(token), `${statement.client.name} · ${copy.title}.pdf`);
    } catch {
      setFailed(true);
    } finally {
      setDownloading(false);
    }
  };
  const ways = usePayMethods(token, statement.pay);
  const waysRef = useRef<HTMLElement>(null);
  const jump = () => {
    waysRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    waysRef.current?.focus({ preventScroll: true });
  };
  const [cDate, cMove, cDoc, cDebit, cCredit, cBalance] = copy.columns;
  return (
    <Shell copy={copy} language={language}>
      <header className="hp-statement-head">
        {statement.business.logo ? <img className="hp-statement-logo" src={statement.business.logo} alt="" /> : null}
        <div className="hp-statement-business">
          <p className="hp-statement-business-name">{statement.business.name}</p>
          {statement.business.idLine ? <p>{statement.business.idLine}</p> : null}
          {statement.business.address ? <p>{statement.business.address}</p> : null}
        </div>
        <Button variant="primary" className="hp-statement-download" onClick={() => void download()} disabled={downloading} aria-busy={downloading}>
          {downloading ? copy.downloading : copy.download}
        </Button>
      </header>
      {ways.has ? (
        <Button variant="tonal" className="hp-pay-jump" onClick={jump}>
          {PAY_COPY[language].waysJump}
        </Button>
      ) : null}
      {failed ? (
        <p className="hp-banner hp-banner-error" role="alert">
          {copy.failed}
        </p>
      ) : null}
      <section className="hp-statement-summary">
        <div>
          <h1>{copy.title}</h1>
          <p>
            {statement.client.name} · {statement.currency}
          </p>
          <p className="hp-statement-asof">{copy.asOf(longDate(statement.asOf, language))}</p>
        </div>
        <div className="hp-statement-due">
          <p>{statement.inCredit ? copy.inCredit : copy.balanceOwed}</p>
          <p className="hp-statement-due-value">
            <bdi>{statement.closing}</bdi>
          </p>
        </div>
      </section>
      {ways.has ? <PayMethodsSection methods={ways.methods} language={language} used={ways.used} cashAddress={statement.business.address} sectionRef={waysRef} /> : null}
      {statement.truncatedBefore ? <p className="hp-statement-asof">{copy.earlierHidden}</p> : null}
      <div className="hp-statement-table-wrap">
        <table className="hp-statement-table">
          <thead>
            <tr>
              <th scope="col">{cDate}</th>
              <th scope="col">{cMove}</th>
              <th scope="col">{cDoc}</th>
              <th scope="col" className="hp-num">{cDebit}</th>
              <th scope="col" className="hp-num">{cCredit}</th>
              <th scope="col" className="hp-num">{cBalance}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="hp-statement-opening">
              <td colSpan={5}>{copy.opening}</td>
              <td className="hp-num">
                <bdi>{statement.opening}</bdi>
              </td>
            </tr>
            {statement.lines.map((line, i) => (
              <tr key={i}>
                <td>
                  <bdi>{line.date}</bdi>
                </td>
                <td>{line.movement}</td>
                <td className="hp-statement-doc">{line.document}</td>
                <td className="hp-num">
                  <bdi>{line.debit}</bdi>
                </td>
                <td className="hp-num">
                  <bdi>{line.credit}</bdi>
                </td>
                <td className="hp-num hp-statement-balance">
                  <bdi>{line.balance}</bdi>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="hp-statement-rows">
        {statement.lines.map((line, i) => (
          <li key={i}>
            <span className="hp-statement-row-date">
              <bdi>{line.date.slice(0, 5)}</bdi>
            </span>
            <span className="hp-statement-row-main">
              {line.movement}
              <span className="hp-statement-doc">{line.document}</span>
            </span>
            <span className="hp-statement-row-amount">
              <bdi>{line.debit ? `+${line.debit}` : `−${line.credit}`}</bdi>
              <span className="hp-statement-doc">
                <bdi>{line.balance}</bdi>
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="hp-statement-asof">{copy.notTax}</p>
      <p className="hp-statement-mark">{copy.made}</p>
    </Shell>
  );
}
