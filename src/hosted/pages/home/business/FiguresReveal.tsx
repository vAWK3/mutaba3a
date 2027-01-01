import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../../components/ui/Button';
import { VisibilityIcon, VisibilityOffIcon } from '../../../../components/icons/generated';
import { useLanguage } from '../../../../lib/i18n/core';
import { usePrefersReducedMotion } from '../../../../lib/motion/mediaQuery';
import { trackPortal } from '../../../analytics/portalAnalytics';
import { api, type ActivitySummary, type HostedProfile } from '../../../api/client';
import { useAnythingWithheld, useTakesWithholding } from '../../../data/withholdingQueries';
import { WITHHOLDING_ANCHOR } from '../../views/WithholdingCard';
import { periodRange } from '../../../data/reports';
import { DecimalAmount } from '../../../format/DecimalAmount';
import { todayInZone } from '../../../format/dates';
import { usePortalNav } from '../../../session/features';
import { profileKey } from '../../../session/me';
import { figureLines, withheldLines, type WithheldTotals, isNewBusiness, canSeeFigures, type FigureLine, type HideHow } from './figuresRules';
import type { HomeRead } from './useHomeViewed';

/**
 * MUT-2146 (epic MUT-2131, ADR-641, `ux.md` 4.6 and 4.7): This month's income and expenses on a business Home, hidden until
 * the person asks. The figures are read only on Show, from the same activity read In & out and Reports use, and they are
 * in neither the page nor the cache while hidden: the read has its own key, no placeholder and no garbage-collection
 * time, is removed on hide, and a reply that arrives after hiding is thrown away before it is stored. Per currency, never
 * added. Covers are opaque and of one size; only their opacity changes, never a blur. Each figure enters the page when its
 * cover starts to lift, in front of it (income, then expenses, main currency first), and leaves the page 150 ms after Hide.
 * Hiding by leaving, by the window going to the background or by Escape is the same, minus the fade when it is not by hand.
 * Under reduced motion the one 150 ms cross-fade is this component's own, because `--duration-fade` is 0 there.
 */

/** Gap between one figure's cover lifting and the next one's (`--stagger-step`, 50 ms). */
const STAGGER_MS = 50;
/** Hiding by hand: every figure out together. The digits leave the page when it ends. */
const HIDE_MS = 150;
/** A read slower than this shows the Show button's loading mark; the covers stay still. */
const SLOW_MS = 400;
/** A figure sits in the page, still covered, for this long before its cover starts to lift. */
const AT_REST_MS = 20;
/** Under reduced motion every figure and cover cross-fade at once for this long; `--duration-fade` is 0 there. */
const REDUCED_FADE_MS = 150;
const NONE = 0;
const ALL = Number.POSITIVE_INFINITY;

export function FiguresReveal({ profile, home }: { profile: HostedProfile; home: HomeRead }) {
  if (!canSeeFigures(profile) || isNewBusiness(home)) return null;
  return <BusinessFigures profile={profile} />;
}

interface BusinessFiguresRead {
  currencies: ActivitySummary['currencies'];
  /** Null: not read, so its line is left out and the others stay. */
  withheld: WithheldTotals | null;
}

function BusinessFigures({ profile }: { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const today = todayInZone(profile.timezone);
  const range = useMemo(() => periodRange('month', today, language), [today, language]);
  const year = useMemo(() => periodRange('year', today, language), [today, language]);
  // MUT-2763 (wireframe C): a line for what was withheld at source this year, once there is any. Its amount is covered and
  // read with the others; before Show only whether there is one is known.
  const takes = useTakesWithholding(profile) && profile.access.payments !== 'none';
  const withheld = useAnythingWithheld(profile.id, year, takes);
  const key = useMemo(() => profileKey(profile.id, 'summary', 'home-figures', range.from, range.to), [profile.id, range.from, range.to]);
  const read = async (): Promise<BusinessFiguresRead> => {
    const [activity, withholding] = await Promise.all([
      api.activitySummary(profile.id, { from: range.from, to: range.to, bucket: 'day' }),
      takes ? api.withholdingSummary(profile.id, { from: year.from, to: year.to }).catch(() => null) : null,
    ]);
    return { currencies: activity.currencies, withheld: withholding?.totals ?? null };
  };
  const slots = (data: BusinessFiguresRead | null): FigureSlot[] => [
    { label: t('hosted.destinations.income'), lines: data && figureLines(data.currencies, 'received', profile.defaultCurrency), link: (line) => <IncomeLink profileId={profile.id} range={range} line={line} /> },
    { label: t('hosted.destinations.expenses'), lines: data && figureLines(data.currencies, 'spent', profile.defaultCurrency), link: (line) => <ExpensesLink profileId={profile.id} range={range} line={line} /> },
    ...((data ? data.withheld?.length : withheld) ? [{ label: `${t('hosted.withholding.report.title')} · ${year.from.slice(0, 4)}`, lines: data && withheldLines(data.withheld ?? [], profile.defaultCurrency), link: (line: FigureLine) => <WithheldLink profileId={profile.id} line={line} /> }] : []),
  ];
  return <Reveal queryKey={key} read={read} slots={slots} />;
}

/** One figure's place: its label, and its lines once read (null while covered). */
export interface FigureSlot {
  label: string;
  lines: FigureLine[] | null;
  link?: (line: FigureLine) => ReactNode;
}

/** The covers and what lifts them, for any figures: You's Home has four (MUT-2455). `queryKey` must be stable while mounted. */
export function Reveal<T>({ queryKey: key, read, slots }: { queryKey: readonly unknown[]; read: () => Promise<T>; slots: (data: T | null) => FigureSlot[] }) {
  const { t } = useLanguage();
  const reduced = usePrefersReducedMotion();
  const queryClient = useQueryClient();
  const titleId = useId();
  const regionId = useId();

  // Whether the person wants the figures; the ref is what the handlers and the read itself check, so a late reply can't slip in.
  const [want, setWant] = useState(false);
  const wantRef = useRef(false);
  // How many figures are in the page, and how many of those have their cover lifted.
  const [mounted, setMounted] = useState(NONE);
  const [lifted, setLifted] = useState(NONE);
  // What the figures showed when Hide was pressed, so they can fade out; gone when they leave the page.
  const [leaving, setLeaving] = useState<T | null>(null);
  const [slowElapsed, setSlowElapsed] = useState(false);
  const timers = useRef<number[]>([]);
  const dataRef = useRef<T | undefined>(undefined);
  const revealing = useRef(false);

  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const reply = await read();
      if (!wantRef.current) throw new Error('hidden');
      return reply;
    },
    enabled: want,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    dataRef.current = query.data;
  });

  const clearTimers = useCallback(() => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  }, []);
  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);
  const dropRead = useCallback(() => {
    void queryClient.cancelQueries({ queryKey: key });
    queryClient.removeQueries({ queryKey: key });
  }, [queryClient, key]);

  const hide = useCallback(
    (how: HideHow, byHand: boolean) => {
      if (!wantRef.current) return;
      wantRef.current = false;
      revealing.current = false;
      clearTimers();
      setWant(false);
      setSlowElapsed(false);
      void trackPortal('home_figures_hidden', { how });
      const shownNow = dataRef.current ?? null;
      dropRead();
      if (byHand && shownNow) {
        setLeaving(shownNow);
        setLifted(NONE);
        later(() => {
          setMounted(NONE);
          setLeaving(null);
        }, HIDE_MS);
        return;
      }
      setLifted(NONE);
      setMounted(NONE);
      setLeaving(null);
    },
    [clearTimers, dropRead, later],
  );

  const show = useCallback(
    (retry = false) => {
      if (wantRef.current && !retry) return;
      clearTimers();
      wantRef.current = true;
      setWant(true);
      setSlowElapsed(false);
      later(() => setSlowElapsed(true), SLOW_MS);
      if (retry) {
        void query.refetch();
        return;
      }
      void trackPortal('home_figures_revealed', {});
      // Pressed again while the figures were still leaving: they turn back from where they are
      if (leaving) {
        revealing.current = true;
        setMounted(ALL);
        setLifted(ALL);
      }
    },
    [clearTimers, later, leaving, query],
  );

  const press = () => {
    if (!want) return show();
    if (query.isFetching && !query.data) return;
    hide('button', true);
  };

  // The read arrived: the covers lift, one after another, each figure entering the page as its cover starts to go.
  const ready = want && query.data !== undefined;
  const total = ready ? slots(query.data!).reduce((n, s) => n + (s.lines?.length ?? 0), 0) : NONE;
  useEffect(() => {
    if (!ready || revealing.current) return;
    revealing.current = true;
    clearTimers();
    const lift = (upTo: number) => {
      setMounted(upTo);
      // a moment in the page at rest, so the transition has something to go from
      later(() => setLifted(upTo), AT_REST_MS);
    };
    if (reduced) return later(() => lift(ALL), 0);
    for (let k = 0; k < total; k += 1) later(() => lift(k + 1), k * STAGGER_MS);
  }, [ready, total, reduced, clearTimers, later]);

  // Going away, the window going to the background, Escape: the figures leave the page.
  useEffect(() => {
    if (!want) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // a drawer or a dialog over Home closes first; the figures are the last thing Escape reaches
      if (document.querySelector('[role="dialog"], dialog[open]')) return;
      hide('escape', true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hide('background', false);
    };
    const onPageHide = () => hide('background', false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [want, hide]);
  useEffect(() => {
    // Back or Forward out of the browser's page cache starts hidden, whatever the page was showing when it left
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) hide('background', false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [hide]);
  // Leaving Home (or the profile) is an instant hide.
  const keyRef = useRef(key);
  useEffect(() => {
    keyRef.current = key;
  });
  useEffect(
    () => () => {
      if (wantRef.current) void trackPortal('home_figures_hidden', { how: 'left' satisfies HideHow });
      wantRef.current = false;
      clearTimers();
      void queryClient.cancelQueries({ queryKey: keyRef.current });
      queryClient.removeQueries({ queryKey: keyRef.current });
    },
    [queryClient, clearTimers],
  );

  const summary = want ? (query.data ?? leaving) : leaving;
  const failed = want && query.isError && !query.data;
  const loading = want && query.isFetching && !query.data;
  const shown = slots(summary ?? null);
  // Each slot's lines lift after the slots before it; a covered slot is one line
  const starts = shown.map((_, i) => shown.slice(0, i).reduce((n, s) => n + (s.lines?.length ?? 1), 0));
  const open = lifted > NONE;

  return (
    <section className="hp-home-figures" aria-labelledby={titleId} data-open={open || undefined} data-reduced={reduced || undefined}>
      <div className="hp-fig-head">
        <h2 id={titleId} className="hp-home-section-title">
          {t('hosted.home.month.title')}
        </h2>
        <p className="hp-fig-private" aria-hidden={open || mounted > NONE || undefined}>
          {t('hosted.home.month.private')}
        </p>
      </div>
      {failed ? (
        <div className="hp-fig-failed" role="status">
          <span>{t('hosted.home.failed')}</span>
          <Button variant="secondary" size="sm" onClick={() => show(true)}>
            {t('hosted.home.retry')}
          </Button>
        </div>
      ) : (
        <div id={regionId} className="hp-fig-slots" aria-hidden={mounted === NONE || undefined} onClick={want ? undefined : () => show()}>
          {shown.map((slot, i) => (
            <Slot key={slot.label} {...slot} start={starts[i]!} mounted={mounted} lifted={lifted} />
          ))}
        </div>
      )}
      <Button
        variant="secondary"
        size="md"
        className="hp-fig-button"
        aria-expanded={want}
        aria-controls={regionId}
        aria-describedby={titleId}
        isLoading={loading && slowElapsed}
        keepLabelWhileLoading
        onClick={press}
      >
        <span className="hp-fig-button-face">
          {want ? <VisibilityOffIcon size={20} aria-hidden="true" /> : <VisibilityIcon size={20} aria-hidden="true" />}
          <span>{want && !loading ? t('hosted.auth.hide') : t('hosted.auth.show')}</span>
        </span>
      </Button>
    </section>
  );
}

interface SlotProps extends FigureSlot {
  /** The index of this slot's first line among all the figures, for the order they lift in. */
  start: number;
  mounted: number;
  lifted: number;
}

function Slot({ label, lines, start, mounted, lifted, link }: SlotProps) {
  const id = useId();
  const rows = lines ?? [null];
  return (
    <div className="hp-fig-slot" role="group" aria-labelledby={id}>
      <span id={id} className="hp-fig-label">
        {label}
      </span>
      {rows.map((line, i) => {
        const k = start + i;
        return <Line key={line?.currency ?? 'cover'} index={k} line={line} mounted={k < mounted} lifted={k < lifted} link={link} />;
      })}
    </div>
  );
}

/**
 * One cover and the figure in front of it. Full motion is the stylesheet's transitions from `data-lifted`. Reduced motion
 * zeroes every CSS transition (theme.css), so its one 150 ms cross-fade is run here, from wherever the fade was if it is
 * turned back halfway, as `CountingAmount` runs its own.
 */
function Line({ index, line, mounted, lifted, link }: { index: number; line: FigureLine | null; mounted: boolean; lifted: boolean; link: SlotProps['link'] }) {
  const reduced = usePrefersReducedMotion();
  const cover = useRef<HTMLSpanElement>(null);
  const value = useRef<HTMLSpanElement>(null);
  const was = useRef(lifted);
  useLayoutEffect(() => {
    if (was.current === lifted) return;
    was.current = lifted;
    if (!reduced) return;
    crossFade(cover.current, lifted ? 0 : 1);
    crossFade(value.current, lifted ? 1 : 0);
  }, [lifted, reduced, mounted]);
  return (
    <span className="hp-fig-line" data-lifted={lifted || undefined} style={{ '--k': index } as CSSProperties}>
      <span className="hp-fig-cover" ref={cover} aria-hidden="true" />
      {line && mounted && (
        <span className="hp-fig-value" ref={value}>
          {link ? link(line) : <DecimalAmount value={line.value} currency={line.currency} />}
        </span>
      )}
    </span>
  );
}

/** Fades an element to `to` over the reduced-motion cross-fade, from the opacity it shows now. */
function crossFade(element: HTMLElement | null, to: 0 | 1) {
  if (!element || typeof element.animate !== 'function') return;
  const from = getComputedStyle(element).opacity;
  element.getAnimations().forEach((a) => a.cancel());
  element.animate([{ opacity: from }, { opacity: String(to) }], { duration: REDUCED_FADE_MS, easing: 'linear' });
}

type Range = { from: string; to: string };

function IncomeLink({ profileId, range, line }: { profileId: string; range: Range; line: FigureLine }) {
  return (
    <Link to={`/p/${profileId}/owed`} search={{ view: 'received', receivedFrom: range.from, receivedTo: range.to }} className="hp-fig-link">
      <DecimalAmount value={line.value} currency={line.currency} />
    </Link>
  );
}

/** MUT-2763: the year's report, at its withholding card. */
function WithheldLink({ profileId, line }: { profileId: string; line: FigureLine }) {
  return (
    <Link to={`/p/${profileId}/reports`} search={{ period: 'year' } as never} hash={WITHHOLDING_ANCHOR} className="hp-fig-link">
      <DecimalAmount value={line.value} currency={line.currency} />
    </Link>
  );
}

function ExpensesLink({ profileId, range, line }: { profileId: string; range: Range; line: FigureLine }) {
  // MUT-2539: the figure is what was spent, so the new page opens on Paid; bills due in the period are not part of it
  const nav = usePortalNav();
  return (
    <Link to={`/p/${profileId}/expenses`} search={{ ...(nav ? { view: 'documents', state: 'paid' } : {}), from: range.from, to: range.to, currency: line.currency } as never} className="hp-fig-link">
      <DecimalAmount value={line.value} currency={line.currency} />
    </Link>
  );
}
