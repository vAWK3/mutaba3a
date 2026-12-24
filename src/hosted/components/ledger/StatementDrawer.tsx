import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { api, ApiError, type Currency } from '../../api/client';
import { saveBlobAs } from '../../data/download';
import type { LedgerPeriod } from '../../data/filters';
import { openPdf } from '../../data/issuedQueries';
import { useProjectDirectory } from '../../data/queries';
import { fetchFullStatement, StatementTooLargeError } from '../../data/statementExport';
import { initialStatementFormat, readStatementFormat, rememberStatementFormat, STATEMENT_FORMATS, statementFormatKey, type StatementFormat } from '../../data/statementFormat';
import type { StatementLanguage } from '../../data/statementLinks';
import { periodProblem, rangeOf, selectionFromCard, telemetryPeriod, type StatementSelection } from '../../data/statementPeriod';
import { useCustomerBalances, useCustomerStatement } from '../../data/statementQueries';
import { formatDay, todayLocalISO } from '../../format/dates';
import { formatBalance } from '../../format/ledger';
import { buildStatementCsv, statementFileName, type FullStatement, type StatementCsvLabels } from '../../format/statementCsv';
import { trackPortal } from '../../analytics/portalAnalytics';
import { useMeOrNull } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { Drawer } from '../Drawer';
import { ErrorIcon } from '../../../components/icons/generated';
import { RadioCards } from '../RadioCards';
import { Scene } from '../Scene';
import { useToast } from '../Toast';
import { StatementLinkSection } from './StatementLinkSection';
import { StatementPeriod } from './StatementPeriod';
import { useStatementMaking, type StatementMakingPhase } from './useStatementMaking';

/**
 * MUT-9 (ADR-355): download the client's statement as a CSV. A drawer over the ledger card (`?statement=true`): it shows
 * the period the card shows and what the file will hold (one block per currency, never summed), and Download fetches
 * every page of every currency, builds the file on this device and saves it. The range is the page's Period (D2); no
 * inputs. Signed out, the local backend answers the same route, so the code path is the same. Closing the drawer
 * mid-download cancels the requests and says nothing.
 *
 * MUT-665 (ADR-355 point 9): the same drawer is the one entry point for the PDFs too. Format at the top (For the
 * client, For the accountant, Spreadsheet); the period shared; currency, statement language and (client layout only) a
 * note for the PDFs; the live link section for the owner on the PDF formats. Signed out the server's PDF and link routes
 * do not exist, so only the spreadsheet shows and the drawer is MUT-9's. A viewer who does not own the profile starts
 * on For the accountant.
 *
 * MUT-665 round 2 (Basel, 2026-11-29): the drawer opens on the format last picked for this profile (`statementFormat.ts`,
 * per person and profile, within what the viewer is offered). A period with no movements still prints when it has an
 * opening balance (the statement is that balance alone). A PDF that takes a while shows the making wait
 * (`useStatementMaking`, motion-statement-making's portal bar).
 *
 * MUT-803 (Basel's pick C + B, 2026-12-02): the drawer owns its period (it reverses MUT-9 D2's "no inputs"): it opens on the
 * card's Period and a month, a run of months, this year, all, or exact From/To days replaces it for the file, without
 * touching the card's own select. The period is not remembered (it follows the card); the format still is.
 */

const KINDS = ['CHARGE', 'CREDIT', 'PAYMENT', 'PAYMENT_REVERSAL', 'REFUND'] as const;
const METHODS = ['BANK', 'CASH'] as const;
const FORM_ID = 'hosted-statement-download';

type Failure = 'failed' | 'tooLarge';
export type { StatementFormat };
type PdfFormat = Exclude<StatementFormat, 'CSV'>;
const STATEMENT_LANGUAGES: readonly StatementLanguage[] = ['ar', 'he', 'en'];
/** The server's cap on the note (MUT-665 brief, i18n section). */
const NOTE_MAX = 500;

export interface StatementDrawerProps {
  profileId: string;
  customerId: string;
  clientName: string;
  /** What the client has movements in; one block each. */
  currencies: readonly Currency[];
  period: LedgerPeriod;
  /** MUT-665: the currency the ledger card shows; the PDF starts on it. */
  currency?: Currency;
  /** MUT-665: owns the profile, so manages the live link and starts on For the client. */
  owner: boolean;
  onClose: () => void;
}

export function StatementDrawer({ profileId, customerId, clientName, currencies, period, currency: shown, owner, onClose }: StatementDrawerProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const signedOut = useIsLocalMode();
  const ids = useId();
  const projects = useProjectDirectory(profileId, customerId, 'all');
  const balances = useCustomerBalances(profileId);
  const userId = useMeOrNull()?.user.id;
  // Signed out there is no person to keep a format for, and only the spreadsheet anyway.
  const formatKey = !signedOut && userId ? statementFormatKey(userId, profileId) : null;
  const [format, setFormat] = useState<StatementFormat>(() => initialStatementFormat({ signedOut, owner, remembered: formatKey ? readStatementFormat(formatKey) : null }));
  const pick = (next: StatementFormat) => {
    setFormat(next);
    if (formatKey) rememberStatementFormat(formatKey, next);
  };
  const [currency, setCurrency] = useState<Currency>(shown && currencies.includes(shown) ? shown : currencies[0]!);
  const [statementLanguage, setStatementLanguage] = useState<StatementLanguage>(() => statementLanguageFor(language));
  const [note, setNote] = useState('');
  const pdf = format !== 'CSV';
  // The ledger card has this query in hand already; an empty period has nothing to print.
  const today = todayLocalISO();
  const [selection, setSelection] = useState<StatementSelection>(() => selectionFromCard(period, today));
  const problem = periodProblem(selection);
  const range = rangeOf(selection);
  const ledger = useCustomerStatement(profileId, customerId, pdf && !problem ? currency : undefined, range);
  // Nothing to print: no movements and no opening balance. An opening balance alone still prints (Basel, 2026-11-29).
  const empty = pdf && ledger.isSuccess && ledger.data.lines.length === 0 && isZeroAmount(ledger.data.head.openingBalance);
  const [pending, setPending] = useState(false);
  const making = useStatementMaking();
  const [failure, setFailure] = useState<Failure | null>(null);
  const controller = useRef<AbortController | null>(null);
  // Closing the drawer (or leaving the page) cancels what is in flight, quietly.
  useEffect(() => () => controller.current?.abort(), []);

  const rangeText = range.from && range.to ? t('hosted.ledger.statement.range', { from: formatDay(range.from, language), to: formatDay(range.to, language) }) : t('hosted.ledger.periods.all');
  const balanceOf = (currency: Currency) => balances.data?.get(customerId)?.find((b) => b.currency === currency)?.balance;

  const labels = (): StatementCsvLabels => ({
    title: t('hosted.ledger.statement.csv.title'),
    period: t('hosted.ledger.statement.csv.period'),
    periodAll: t('hosted.ledger.periods.all'),
    generated: t('hosted.ledger.statement.csv.generated'),
    currency: t('hosted.ledger.statement.csv.currency'),
    cols: {
      date: t('hosted.ledger.statement.csv.cols.date'),
      type: t('hosted.ledger.statement.csv.cols.type'),
      number: t('hosted.ledger.statement.csv.cols.number'),
      matter: t('hosted.ledger.statement.csv.cols.matter'),
      details: t('hosted.ledger.statement.csv.cols.details'),
      billed: t('hosted.ledger.statement.csv.cols.billed'),
      received: t('hosted.ledger.statement.csv.cols.received'),
      balance: t('hosted.ledger.statement.csv.cols.balance'),
    },
    opening: t('hosted.ledger.statement.csv.opening'),
    total: t('hosted.ledger.statement.csv.total'),
    inCredit: t('hosted.ledger.statement.csv.inCredit'),
    installment: t('hosted.ledger.statement.csv.installment', { position: '{position}', of: '{of}' }),
    kinds: Object.fromEntries(KINDS.map((k) => [k, t(`hosted.ledger.export.kinds.${k}`)])) as StatementCsvLabels['kinds'],
    methods: Object.fromEntries(METHODS.map((m) => [m, t(`hosted.issue.methods.${m}`)])),
  });

  async function makePdf() {
    if (pending || empty || problem || format === 'CSV') return;
    setFailure(null);
    setPending(true);
    making.start();
    try {
      const trimmed = note.trim();
      const counted = telemetryPeriod(selection);
      const body = { layout: format, currency, language: statementLanguage, ...range, ...(format === 'CLIENT' && trimmed ? { note: trimmed } : {}) };
      const blob = await api.statementPdf(profileId, customerId, body);
      await making.finish();
      void trackPortal('statement_made', { period: counted, format: format === 'CLIENT' ? 'client' : 'accountant' });
      if (formatKey) rememberStatementFormat(formatKey, format);
      openPdf(blob, statementFileName(clientName, range.from ?? null, range.to ?? null, todayLocalISO()).replace(/\.csv$/, '.pdf'));
      onClose();
    } catch (error) {
      making.stop();
      setFailure(error instanceof ApiError && error.code === 'STATEMENT_TOO_LONG' ? 'tooLarge' : 'failed');
      setPending(false);
    }
  }

  async function download() {
    if (pending || problem) return;
    const own = new AbortController();
    controller.current = own;
    setFailure(null);
    setPending(true);
    try {
      const sections: { currency: Currency; statement: FullStatement }[] = [];
      // One currency after another, so a client in three does not burst the API's rate limit.
      for (const currency of currencies) sections.push({ currency, statement: await fetchFullStatement(profileId, customerId, currency, range, own.signal) });
      const head = sections[0]?.statement;
      const csv = buildStatementCsv({ client: clientName, generatedOn: today, sections, labels: labels(), matterName: (id) => projects.data?.get(id)?.name });
      saveBlobAs(new Blob([csv], { type: 'text/csv;charset=utf-8' }), statementFileName(clientName, head?.from ?? null, head?.to ?? null, today));
      void trackPortal('statement_made', { period: telemetryPeriod(selection), format: 'csv' });
      if (formatKey) rememberStatementFormat(formatKey, 'CSV');
      showToast(t('hosted.ledger.statement.done'), { tone: 'info' });
      onClose();
    } catch (error) {
      if (own.signal.aborted) return;
      setFailure(error instanceof StatementTooLargeError ? 'tooLarge' : 'failed');
    } finally {
      if (!own.signal.aborted) setPending(false);
    }
  }

  return (
    <Drawer
      title={t('hosted.ledger.statement.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} isLoading={pending} keepLabelWhileLoading disabled={problem !== null || (pdf ? empty || pending : projects.isLoading)}>
            {t(pdf ? 'hosted.ledger.statement.open' : 'hosted.ledger.statement.download')}
          </Button>
        </div>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void (pdf ? makePdf() : download());
        }}
      >
        {failure && (
          <div className="hp-banner hp-banner-error" role="alert">
            <ErrorIcon className="hp-banner-icon" />
            <span>{t(`hosted.ledger.statement.${failure}`)}</span>
          </div>
        )}
        {!signedOut && (
          <div className="hp-statement-formats">
            <span id={`${ids}-format`} className="hp-statement-formats-label">
              {t('hosted.ledger.statement.format')}
            </span>
            <RadioCards<StatementFormat>
              name={`${ids}-format`}
              labelledBy={`${ids}-format`}
              value={format}
              onChange={(next) => {
                pick(next);
                setFailure(null);
              }}
              options={STATEMENT_FORMATS.map((value) => ({
                value,
                label: t(`hosted.ledger.statement.formats.${value}`),
                note: t(`hosted.ledger.statement.formatNotes.${value}`),
                art: value === 'CSV' ? undefined : <LayoutGlyph layout={value} selected={format === value} />,
              }))}
            />
          </div>
        )}
        <StatementPeriod
          value={selection}
          onChange={(next) => {
            setSelection(next);
            setFailure(null);
          }}
          today={today}
        />
        <p className="hp-statement-range">
          <strong>{clientName}</strong>
          {!problem && <span>{rangeText}</span>}
        </p>
        {pdf ? (
          <>
            {empty && <p className="hp-statement-empty">{t('hosted.ledger.statement.empty')}</p>}
            <div className="hp-field">
              <label htmlFor={`${ids}-currency`}>{t('hosted.ledger.statement.currency')}</label>
              <select id={`${ids}-currency`} className="input" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="hp-field">
              <label htmlFor={`${ids}-language`}>{t('hosted.ledger.statement.language')}</label>
              <select id={`${ids}-language`} className="input" value={statementLanguage} onChange={(e) => setStatementLanguage(e.target.value as StatementLanguage)}>
                {STATEMENT_LANGUAGES.map((l) => (
                  <option key={l} value={l} lang={l}>
                    {t(`hosted.ledger.statement.languages.${l}`)}
                  </option>
                ))}
              </select>
            </div>
            {format === 'CLIENT' && (
              <div className="hp-field">
                <label htmlFor={`${ids}-note`}>{t('hosted.ledger.statement.note')}</label>
                <textarea id={`${ids}-note`} className="input" rows={2} dir="auto" maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            )}
            <MakingStatus phase={making.phase} />
            {owner && <StatementLinkSection profileId={profileId} customerId={customerId} currency={currency} language={statementLanguage} />}
          </>
        ) : (
          <ul className="hp-statement-currencies">
            {currencies.map((c) => {
              const balance = balanceOf(c);
              const text = balance === undefined ? undefined : formatBalance(balance, c, language);
              return (
                <li key={c}>
                  <span className="hp-chip">{c}</span>
                  {text && <bdi className={text.inCredit ? 'hp-ledger-credit' : undefined}>{text.inCredit ? t('hosted.ledger.inCredit', { amount: text.text }) : text.text}</bdi>}
                </li>
              );
            })}
          </ul>
        )}
      </form>
    </Drawer>
  );
}

/**
 * The making wait (motion-statement-making, portal): the status line and the thin indeterminate bar, then the "still
 * making it" line at 3 s. The region is always there (empty until the wait shows), so its words are announced; the bar
 * is decoration. On ready the bar fills to full width. Reduced motion: the bar rests, then jumps to full.
 */
function MakingStatus({ phase }: { phase: StatementMakingPhase | null }) {
  const { t } = useLanguage();
  return (
    <div className="hp-statement-making" role="status" data-testid="statement-making">
      {phase && (
        <>
          <span className="hp-statement-making-line">
            <span>{t('hosted.ledger.statement.making')}</span>
            <span className={phase === 'ready' ? 'hp-statement-making-bar hp-statement-making-bar--ready' : 'hp-statement-making-bar'} aria-hidden="true">
              <i />
            </span>
          </span>
          {phase === 'slow' && <span className="hp-statement-making-slow">{t('hosted.ledger.statement.makingSlow')}</span>}
        </>
      )}
    </div>
  );
}

/** An API amount ("0.00", "-0.00", "1200.50") that is zero. */
function isZeroAmount(amount: string): boolean {
  return /^-?0*(\.0*)?$/.test(amount);
}

/** The layout's glyph (Claude Design, MUT-665): quiet, or full ink with the nuqta when picked; `Scene` picks `-rtl`. */
function LayoutGlyph({ layout, selected }: { layout: PdfFormat; selected: boolean }) {
  const base = layout === 'CLIENT' ? 'statement-layout-client' : 'statement-layout-accountant';
  return <Scene name={selected ? `${base}-selected` : base} size={layout === 'CLIENT' ? 28 : 38} />;
}

/** The statement's language starts on the portal's own (D17); Hebrew prints even where the portal has no Hebrew yet. */
function statementLanguageFor(language: string): StatementLanguage {
  return (STATEMENT_LANGUAGES as readonly string[]).includes(language) ? (language as StatementLanguage) : 'en';
}
