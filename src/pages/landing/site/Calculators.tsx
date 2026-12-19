import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { HelpLanguage } from '../../../content/help/types.ts';
import { captureLandingEvent } from '../analytics/landingAnalytics';
import { fill, formatHelpDate } from '../help/copy';
import { useHelpLanguage } from '../help/HelpShell';
import { dueDateOf, parseAmount, vatOf, type DueBase, type VatMode } from './calc';
import { TOOL_EVENT_NAME, type ToolSlug } from './siteContent';
import { formatShekels } from './siteFormat';
import { SITE_COPY } from './siteCopy';

/**
 * MUT-2020 (W4 final, B + C): the two calculators. A big result, Copy result and Link to this result. The first render
 * is the fixed example (so the prerendered page and a visit without JavaScript show an answer); `?` parameters of a
 * shared link are read after mount. The events carry the tool only, never the inputs (MUT-2248).
 */

const DEBOUNCE_MS = 800;

const noopSubscribe = () => () => {};

/** The page's query string: empty on the server and for the first client render, so hydration matches; the shared link's values show right after. */
function useQuery(): URLSearchParams {
  const search = useSyncExternalStore(noopSubscribe, () => window.location.search, () => '');
  return useMemo(() => new URLSearchParams(search), [search]);
}

/** Fires the tool's events: result shown once, input changed debounced (which input, never its value). */
function useToolEvents(slug: ToolSlug, hasResult: boolean) {
  const tool = TOOL_EVENT_NAME[slug];
  const shown = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!hasResult || shown.current) return;
    shown.current = true;
    captureLandingEvent('landing_tool_result_shown', { tool });
  }, [hasResult, tool]);
  return {
    changed(input: string) {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => captureLandingEvent('landing_tool_input_changed', { tool, input }), DEBOUNCE_MS);
    },
    copied: () => captureLandingEvent('landing_tool_result_copied', { tool }),
    shared: () => captureLandingEvent('landing_tool_result_shared', { tool }),
  };
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function ResultActions({ sentence, link, events }: { sentence: string; link: () => string; events: { copied: () => void; shared: () => void } }) {
  const language = useHelpLanguage();
  const copy = SITE_COPY[language].tools;
  const [done, setDone] = useState<'copy' | 'link' | null>(null);
  const run = (kind: 'copy' | 'link') => async () => {
    const ok = await copyText(kind === 'copy' ? sentence : link());
    if (!ok) return;
    setDone(kind);
    (kind === 'copy' ? events.copied : events.shared)();
  };
  return (
    <p className="site-actions">
      <button type="button" className="help-button" onClick={run('copy')}>
        {done === 'copy' ? copy.copied : copy.copyResult}
      </button>
      <button type="button" className="help-button" onClick={run('link')}>
        {done === 'link' ? copy.copied : copy.linkToResult}
      </button>
      <span className="sr-only" role="status">
        {done ? copy.copied : ''}
      </span>
    </p>
  );
}

const shareLink = (params: Record<string, string>) => {
  const url = new URL(window.location.href);
  url.search = new URLSearchParams(params).toString();
  return url.toString();
};

export function VatCalculator({ titleId = 'site-calc-title' }: { titleId?: string } = {}) {
  const language = useHelpLanguage();
  const copy = SITE_COPY[language].tools;
  const query = useQuery();
  const [typed, setText] = useState<string | null>(null);
  const [picked, setMode] = useState<VatMode | null>(null);
  const queryAmount = query.get('amount');
  const queryMode = query.get('mode');
  const text = typed ?? (queryAmount && parseAmount(queryAmount) !== null ? queryAmount : '1000');
  const mode: VatMode = picked ?? (queryMode === 'inc' ? 'inc' : 'ex');
  const agorot = parseAmount(text);
  const result = agorot === null ? null : vatOf(agorot, mode);
  const events = useToolEvents('vat-calculator', result !== null);


  const sentence = result
    ? fill(copy.vatSentence, { amount: formatShekels(result.net, language), vat: formatShekels(result.vat, language), total: formatShekels(result.gross, language) })
    : '';
  return (
    <section className="site-calc" aria-labelledby={titleId} data-tool="vat">
      <form className="site-form" onSubmit={(event) => event.preventDefault()}>
        <label>
          <span>{copy.amount}</span>
          <input
            type="text"
            inputMode="decimal"
            dir="ltr"
            value={text}
            aria-invalid={result === null}
            onChange={(event) => {
              setText(event.target.value);
              events.changed('amount');
            }}
          />
        </label>
        <fieldset>
          <legend className="sr-only">{copy.amount}</legend>
          {(['ex', 'inc'] as const).map((value) => (
            <label key={value} className="site-radio">
              <input
                type="radio"
                name="vat-mode"
                checked={mode === value}
                onChange={() => {
                  setMode(value);
                  events.changed('mode');
                }}
              />
              <span>{value === 'ex' ? copy.exVat : copy.incVat}</span>
            </label>
          ))}
        </fieldset>
      </form>
      <div className="site-result" aria-live="polite" data-part="site-result">
        {result ? (
          <>
            <p className="site-result-main">
              <span>{copy.total}</span> <bdi dir="ltr">{formatShekels(result.gross, language)}</bdi>
            </p>
            <dl className="site-result-parts">
              <div>
                <dt>{copy.exVat}</dt>
                <dd>
                  <bdi dir="ltr">{formatShekels(result.net, language)}</bdi>
                </dd>
              </div>
              <div>
                <dt>{copy.vatLabel}</dt>
                <dd>
                  <bdi dir="ltr">{formatShekels(result.vat, language)}</bdi>
                </dd>
              </div>
            </dl>
            <ResultActions sentence={sentence} link={() => shareLink({ amount: text, mode })} events={events} />
          </>
        ) : (
          <p>{copy.enterAmount}</p>
        )}
      </div>
      <p className="site-note">{copy.rateFrom}</p>
    </section>
  );
}

function weekdayName(language: HelpLanguage, weekday: number): string {
  const copy = SITE_COPY[language].tools;
  return fill(copy.weekday, { day: copy.weekdays[weekday] ?? '' });
}

export function DueDateCalculator({ titleId = 'site-calc-title' }: { titleId?: string } = {}) {
  const language = useHelpLanguage();
  const copy = SITE_COPY[language].tools;
  const query = useQuery();
  const [typedDate, setDate] = useState<string | null>(null);
  const [typedDays, setDays] = useState<string | null>(null);
  const [pickedBase, setBase] = useState<DueBase | null>(null);
  const queryDate = query.get('date');
  const queryDays = query.get('days');
  const date = typedDate ?? (queryDate && dueDateOf(queryDate, 0, 'invoice') ? queryDate : '2027-03-10');
  const days = typedDays ?? (queryDays && /^\d{1,3}$/.test(queryDays) ? queryDays : '60');
  const base: DueBase = pickedBase ?? (query.get('base') === 'invoice' ? 'invoice' : 'eom');
  const result = useMemo(() => dueDateOf(date, /^\d+$/.test(days) ? Number(days) : Number.NaN, base), [date, days, base]);
  const events = useToolEvents('payment-due-date', result !== null);


  const dueText = result ? `${formatHelpDate(result.due, language)} · ${weekdayName(language, result.weekday)}` : '';
  return (
    <section className="site-calc" aria-labelledby={titleId} data-tool="due">
      <form className="site-form" onSubmit={(event) => event.preventDefault()}>
        <label>
          <span>{copy.invDate}</span>
          <input
            type="text"
            inputMode="numeric"
            dir="ltr"
            placeholder="2027-03-10"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              events.changed('date');
            }}
          />
        </label>
        <label>
          <span>{copy.days}</span>
          <input
            type="text"
            inputMode="numeric"
            dir="ltr"
            value={days}
            onChange={(event) => {
              setDays(event.target.value);
              events.changed('days');
            }}
          />
        </label>
        <fieldset>
          <legend>{copy.countFrom}</legend>
          {(['eom', 'invoice'] as const).map((value) => (
            <label key={value} className="site-radio">
              <input
                type="radio"
                name="due-base"
                checked={base === value}
                onChange={() => {
                  setBase(value);
                  events.changed('base');
                }}
              />
              <span>{value === 'eom' ? copy.eom : copy.fromInvoice}</span>
            </label>
          ))}
        </fieldset>
      </form>
      <div className="site-result" aria-live="polite" data-part="site-result">
        {result ? (
          <>
            <p className="site-result-main">
              <span>{copy.dueOn}</span> <bdi>{dueText}</bdi>
            </p>
            <ResultActions sentence={fill(copy.dueSentence, { date: dueText })} link={() => shareLink({ date, days, base })} events={events} />
          </>
        ) : (
          <p>{copy.invalidDate}</p>
        )}
      </div>
    </section>
  );
}
