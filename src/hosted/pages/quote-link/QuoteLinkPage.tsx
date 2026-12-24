import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { Input, Textarea } from '../../../components/ui/Input';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { api, ApiError, apiErrorReason, type Schemas } from '../../api/client';
import { countPublicPage } from '../../analytics/portalAnalytics';
import { openPdf } from '../../data/issuedQueries';
import { Scene } from '../../components/Scene';
import { tokenFromHash } from '../auth/setupLink';
import { useNoReporterUser, usePrivatePageMeta } from '../share-link/privatePage';
import { acceptedWhen, browserLanguage, longDate, longInstant, QUOTE_LINK_COPY, type QuoteLinkCopy, type QuoteLinkLanguage } from './quoteLinkCopy';

type PublicQuote = Schemas['PublicQuote'];

const TAB_KEY = 'mtb3a.quoteLink';
const MIN_NAME = 2;
const MIN_NOTE = 2;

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

/** An unknown, turned-off or cancelled link: one calm answer for every cause (the server's own). */
const isGone = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 410);

/**
 * `/q#<token>` (MUT-2214, MUT-2010): a quote's public page, no account. The token is read from the fragment and stripped
 * at once, then kept for this tab only, as /s. Open: the quote and one name field with Accept. Accepted: the locked line.
 * Expired or closed: it says so, no button. Never a signature: a typed name only.
 */
export function QuoteLinkPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const incoming = tokenFromHash(location.hash);
  const [token, setToken] = useState(() => incoming ?? rememberedToken());
  if (incoming && incoming !== token) setToken(incoming);

  useEffect(() => {
    if (!location.hash) return;
    if (incoming) rememberToken(incoming);
    void navigate({ to: '/q', replace: true });
  }, [location.hash, incoming, navigate]);

  usePrivatePageMeta();
  useNoReporterUser();

  if (!token) return <Off language={browserLanguage()} />;
  return <QuoteView key={token} token={token} />;
}

function QuoteView({ token }: { token: string }) {
  const query = useQuery({ queryKey: ['quoteLink', token], queryFn: ({ signal }) => api.viewQuoteLink(token, signal), retry: false, staleTime: 60_000 });
  const fallback = browserLanguage();
  const viewed = useRef(false);
  const state = query.data?.state;
  useEffect(() => {
    if (state && !viewed.current) {
      viewed.current = true;
      countPublicPage({ event: 'quote_page_viewed', properties: { state } });
    }
  }, [state]);
  if (query.isPending) {
    const copy = QUOTE_LINK_COPY[fallback];
    return (
      <Shell copy={copy} language={fallback}>
        <div className="loading loading--section">
          <BrandLoader size={40} label={copy.loading} />
        </div>
      </Shell>
    );
  }
  if (query.isError) {
    if (isGone(query.error)) return <Off language={fallback} />;
    const copy = QUOTE_LINK_COPY[fallback];
    return (
      <Shell copy={copy} language={fallback}>
        <section className="hp-quote-link-off" role="alert">
          <p className="hp-banner hp-banner-error">{copy.failed}</p>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {copy.retry}
          </Button>
        </section>
      </Shell>
    );
  }
  return <Quote token={token} quote={query.data} />;
}

function Shell({ copy, language, children }: { copy: QuoteLinkCopy; language: QuoteLinkLanguage; children: ReactNode }) {
  // The quote's language, not the portal's, sets the direction (literal dir values, as the statement page).
  const page = <main className="hp-statement hp-quote-link">{children}</main>;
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

function Off({ language }: { language: QuoteLinkLanguage }) {
  const copy = QUOTE_LINK_COPY[language];
  return (
    <Shell copy={copy} language={language}>
      <section className="hp-statement-off" role="status">
        <Scene name="link-closed" motion="drop-in" />
        <h1>{copy.offTitle}</h1>
        <p className="hp-statement-mark">{copy.made}</p>
      </section>
    </Shell>
  );
}

function Quote({ token, quote }: { token: string; quote: PublicQuote }) {
  const language = quote.language as QuoteLinkLanguage;
  const copy = QUOTE_LINK_COPY[language];
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [short, setShort] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [pdfFailed, setPdfFailed] = useState(false);
  const [replaced, setReplaced] = useState(false);
  /** Expired, closed or replaced meanwhile: show what the quote now is. Anything else keeps what was typed and says so. */
  const moved = (error: unknown) => {
    if (!(error instanceof ApiError) || error.status !== 409) return;
    const reason = apiErrorReason(error);
    if (reason === 'QUOTE_EXPIRED' || reason === 'QUOTE_CLOSED') return void queryClient.setQueryData(['quoteLink', token], { ...quote, state: reason === 'QUOTE_EXPIRED' ? 'expired' : 'closed' });
    if (reason === 'QUOTE_REPLACED') setReplaced(true);
    void queryClient.invalidateQueries({ queryKey: ['quoteLink', token] });
  };
  const accept = useMutation({
    mutationFn: (typed: string) => api.acceptQuoteLink(token, typed, quote.number),
    onSuccess: (next) => queryClient.setQueryData(['quoteLink', token], next),
    onError: moved,
  });
  const ask = useMutation({
    mutationFn: (note: string) => api.requestQuoteChanges(token, note, quote.number),
    onSuccess: (next) => queryClient.setQueryData(['quoteLink', token], next),
    onError: moved,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (accept.isPending) return;
    const typed = name.trim();
    if (typed.length < MIN_NAME) return setShort(true);
    setShort(false);
    countPublicPage({ event: 'quote_accept_clicked', properties: {} });
    accept.mutate(typed);
  };
  const download = async () => {
    setDownloading(true);
    setPdfFailed(false);
    try {
      openPdf(await api.quoteLinkPdf(token), `${quote.business.name} · ${quote.number}.pdf`);
    } catch {
      setPdfFailed(true);
    } finally {
      setDownloading(false);
    }
  };
  return (
    <Shell copy={copy} language={language}>
      <header className="hp-statement-head">
        {quote.business.logo ? <img className="hp-statement-logo" src={quote.business.logo} alt="" /> : null}
        <div className="hp-statement-business">
          <p className="hp-statement-business-name">{quote.business.name}</p>
        </div>
        {quote.pdf ? (
          <Button variant="secondary" className="hp-statement-download" onClick={() => void download()} disabled={downloading} aria-busy={downloading}>
            {downloading ? copy.downloading : copy.download}
          </Button>
        ) : null}
      </header>
      {pdfFailed ? (
        <p className="hp-banner hp-banner-error" role="alert">
          {copy.failed}
        </p>
      ) : null}
      {replaced ? (
        <p className="hp-banner" role="status" data-testid="quote-link-replaced">
          {copy.replaced}
        </p>
      ) : null}
      <section className="hp-statement-summary">
        <div>
          <h1>
            {copy.title} <bdi>{quote.number}</bdi>
          </h1>
          <p>{quote.customer.name}</p>
          <p className="hp-statement-asof">
            <bdi>{longDate(quote.date, language)}</bdi> · {copy.validUntil(longDate(quote.validUntil, language))}
          </p>
          {quote.replaces ? (
            <p className="hp-statement-asof" data-testid="quote-link-replaces">
              {copy.replaces(`\u2066${quote.replaces}\u2069`)}
            </p>
          ) : null}
        </div>
        <div className="hp-statement-due">
          <p>{copy.total}</p>
          <p className="hp-statement-due-value">
            <bdi>{quote.totals.gross}</bdi>
          </p>
        </div>
      </section>
      <div className="hp-statement-table-wrap hp-quote-link-lines">
        <table className="hp-statement-table">
          <thead>
            <tr>
              <th scope="col">{copy.columns[0]}</th>
              <th scope="col" className="hp-num">{copy.columns[1]}</th>
              <th scope="col" className="hp-num">{copy.columns[2]}</th>
              <th scope="col" className="hp-num">{copy.columns[3]}</th>
            </tr>
          </thead>
          <tbody>
            {quote.lines.map((line, i) => (
              <tr key={i}>
                <td>{line.description}</td>
                <td className="hp-num"><bdi>{line.quantity}</bdi></td>
                <td className="hp-num"><bdi>{line.unitPrice}</bdi></td>
                <td className="hp-num"><bdi>{line.net}</bdi></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="hp-quote-link-totals">
        <div>
          <dt>{copy.net}</dt>
          <dd><bdi>{quote.totals.net}</bdi></dd>
        </div>
        <div>
          <dt>{copy.vat}</dt>
          <dd><bdi>{quote.totals.vat}</bdi></dd>
        </div>
        <div className="hp-quote-link-total">
          <dt>{copy.total}</dt>
          <dd><bdi>{quote.totals.gross}</bdi></dd>
        </div>
      </dl>
      <Outcome quote={quote} copy={copy} language={language} name={name} onName={setName} short={short} pending={accept.isPending} failed={accept.isError && !(accept.error instanceof ApiError && accept.error.status === 409)} onSubmit={submit} />
      {quote.canAskChanges ? <AskChanges key={quote.number} quote={quote} copy={copy} language={language} pending={ask.isPending} failed={ask.isError && !(ask.error instanceof ApiError && ask.error.status === 409 && apiErrorReason(ask.error) !== 'TOO_MANY_REQUESTS')} onSend={(note, done) => ask.mutate(note, { onSuccess: done })} /> : null}
      <p className="hp-statement-mark">{copy.made}</p>
    </Shell>
  );
}

/** MUT-2545: what the customer asked last, and a short note for the business. Nothing says who wrote it. */
function AskChanges({ quote, copy, language, pending, failed, onSend }: { quote: PublicQuote; copy: QuoteLinkCopy; language: QuoteLinkLanguage; pending: boolean; failed: boolean; onSend: (note: string, done: () => void) => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [short, setShort] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (note.trim().length < MIN_NOTE) return setShort(true);
    setShort(false);
    onSend(note, () => {
      setOpen(false);
      setNote('');
    });
  };
  return (
    <section className="hp-quote-link-changes">
      {quote.asked ? (
        <div role="status" data-testid="quote-link-asked">
          <p className="hp-statement-asof">{copy.changesAsked(longInstant(quote.asked.at, language))}</p>
          <p className="hp-quote-link-note" dir="auto">
            {quote.asked.note}
          </p>
        </div>
      ) : null}
      {open ? (
        <form onSubmit={submit} noValidate className="hp-quote-link-accept" data-testid="quote-link-changes-form">
          {failed ? (
            <p className="hp-banner hp-banner-error" role="alert">
              {copy.notSent}
            </p>
          ) : null}
          <Textarea label={copy.whatToChange} id="hp-quote-link-note" value={note} dir="auto" rows={3} maxLength={500} autoFocus onChange={(e) => setNote(e.target.value)} error={short ? copy.noteShort : undefined} />
          <Button variant="secondary" type="submit" isLoading={pending} disabled={pending} data-testid="quote-link-changes-send">
            {copy.sendChanges}
          </Button>
        </form>
      ) : (
        <Button variant="secondary" onClick={() => setOpen(true)} data-testid="quote-link-ask">
          {copy.askChanges}
        </Button>
      )}
    </section>
  );
}

function Outcome({ quote, copy, language, name, onName, short, pending, failed, onSubmit }: { quote: PublicQuote; copy: QuoteLinkCopy; language: QuoteLinkLanguage; name: string; onName: (v: string) => void; short: boolean; pending: boolean; failed: boolean; onSubmit: (e: FormEvent) => void }) {
  if (quote.state === 'accepted' && quote.acceptance) {
    return (
      <p className="hp-quote-link-accepted" role="status" data-testid="quote-link-accepted">
        {copy.acceptedBy(quote.acceptance.name, acceptedWhen(quote.acceptance, language))}
      </p>
    );
  }
  if (quote.state === 'expired') {
    return (
      <p className="hp-quote-link-closed" role="status" data-testid="quote-link-expired">
        {copy.expired(longDate(quote.validUntil, language))}
      </p>
    );
  }
  if (quote.state === 'closed') {
    return (
      <p className="hp-quote-link-closed" role="status" data-testid="quote-link-closed">
        {copy.closed}
      </p>
    );
  }
  return (
    <form className="hp-quote-link-accept" onSubmit={onSubmit} noValidate data-testid="quote-link-form">
      {failed ? (
        <p className="hp-banner hp-banner-error" role="alert">
          {copy.notSaved}
        </p>
      ) : null}
      <Input label={copy.yourName} id="hp-quote-link-name" value={name} dir="auto" maxLength={80} autoComplete="name" onChange={(e) => onName(e.target.value)} error={short ? copy.nameShort : undefined} />
      <Button variant="primary" type="submit" isLoading={pending} disabled={pending} data-testid="quote-link-accept">
        {pending ? copy.accepting : copy.acceptQuote}
      </Button>
    </form>
  );
}
