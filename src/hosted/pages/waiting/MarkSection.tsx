import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackNeedsUnwaived } from '../../analytics/documentFirst';
import { ApiError, apiErrorReason, type HostedProfile } from '../../api/client';
import { InPlaceConfirm } from '../../components/InPlaceConfirm';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { useUnwaiveReceipts, useWaiveReceipts } from '../../data/documentFirstQueries';
import { markRefusal, useMarkNotForInvoice } from '../../data/documentsDueQueries';
import { useCanIssue } from '../../data/issuingAccess';
import { waitingSectionKey, type WaitingGroup, type WaitingItem, type WaitingSection } from '../../data/waitingQueries';
import { useWriteGate } from '../../session/me';
import { canWriteStatements } from '../statements/rules';
import { SectionHead, SelectAll, focusHead, type Bulk, type SectionPage } from './WaitingSections';
import { doorOf, type Door } from './waitingRules';
import { ASK_ABOVE, MARK_MAX, dueRefOf, keysOf, markKeyOf, neighbourOf, withKeys, withoutKeys, type MarkSource } from './sectionRules';
import { amountOf, factsOf, titleOf } from './waitingWords';

export interface MarkSectionProps {
  profile: HostedProfile;
  group: WaitingGroup & { source: MarkSource };
  /** The section read whole; the list's own rows stop at fifty. */
  whole: { data: WaitingSection | undefined; isError: boolean; refetch: () => unknown };
  page: SectionPage;
  onOpen: (group: WaitingGroup, item: WaitingItem) => void;
}

/**
 * MUT-2767: To issue, To attach and Needs receipt. Each row does its own thing or is marked Without receipt / Not for
 * invoice; ticked rows are marked together, all or nothing, with one Undo. Those older than a year wait in one closed
 * group with a Select all of its own.
 */
export function MarkSection({ profile, group, whole, page, onOpen }: MarkSectionProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { writable } = useWriteGate();
  const canIssue = useCanIssue(profile);
  const { mutateAsync: waive } = useWaiveReceipts(profile.id);
  const { mutateAsync: unwaive } = useUnwaiveReceipts(profile.id);
  const { mutateAsync: markDue } = useMarkNotForInvoice(profile.id);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [olderOpen, setOlderOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const actButton = useRef<HTMLButtonElement>(null);
  /** Whether the last press on the bar came from the keyboard: then Undo takes the focus the bar had. */
  const byKeyboard = useRef(false);

  const source = group.source;
  const receipts = source === 'needs_receipt';
  const section = whole.data;
  const may = receipts ? canWriteStatements(profile, writable) : canIssue && section?.notForInvoiceAllowed === true;
  const label = t(receipts ? 'hosted.statements.needs.noReceipt' : 'hosted.documentsDue.notForInvoice');
  const recent = useMemo(() => section?.items ?? [], [section]);
  const older = useMemo(() => section?.older.items ?? [], [section]);
  const recentKeys = useMemo(() => keysOf(recent), [recent]);
  const olderKeys = useMemo(() => keysOf(older), [older]);
  // Only what is still on the list counts as ticked: another page or person may have finished one meanwhile
  const chosen = useMemo(() => [...recentKeys, ...olderKeys].filter((key) => selected.has(key)), [recentKeys, olderKeys, selected]);
  const chosenSet = useMemo(() => new Set(chosen), [chosen]);

  const act = async (keys: string[], undoFocus: boolean, after: () => void) => {
    if (busy || keys.length === 0) return;
    setBusy(true);
    setRefused(null);
    try {
      const undo = receipts ? await waive(keys).then(({ ids }) => () => unwaive(ids).then(() => trackNeedsUnwaived('undo'))) : await markDue({ items: keys.map(dueRefOf), value: true }).then(() => () => markDue({ items: keys.map(dueRefOf), value: false }));
      const gone = new Set(keys);
      queryClient.setQueryData<WaitingSection>(waitingSectionKey(profile.id, source), (now) => now && withoutKeys(now, gone));
      setSelected((now) => new Set([...now].filter((key) => !gone.has(key))));
      toast(tp(receipts ? 'hosted.documentFirst.monthMarked' : 'hosted.documentsDue.toastMarked', keys.length), {
        tone: 'info',
        motion: 'undo',
        focusAction: undoFocus,
        action: {
          label: t('hosted.documentsDue.undo'),
          onAction: () => {
            focusHead();
            undo().catch(() => toast(t(receipts ? 'hosted.documentFirst.failed' : 'hosted.documentsDue.markFailed')));
          },
        },
      });
      after();
    } catch (error) {
      if (markRefusal(error) === 'HAS_TAX_DOCUMENT') {
        const { kind, id } = (error as ApiError).details as { kind?: string; id?: string };
        const key = `${kind}:${id}`;
        if (olderKeys.includes(key)) setOlderOpen(true);
        setRefused(key);
        if (keys.length > 1) requestAnimationFrame(() => actButton.current?.focus());
      } else if (error instanceof ApiError && (error.status === 404 || apiErrorReason(error) === 'NOT_IN_NEEDS_RECEIPT' || apiErrorReason(error) === 'NOT_FOR_INVOICE_NOT_ALLOWED')) {
        // Someone finished one meanwhile: nothing was marked, and the list reads the server again
        void whole.refetch();
        toast(t('hosted.approval.refreshed'), { tone: 'info' });
      } else toast(t(receipts ? 'hosted.documentFirst.failed' : 'hosted.documentsDue.markFailed'));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  const actOnChosen = () => void act(chosen, byKeyboard.current, () => byKeyboard.current || focusHead());
  const markOne = (item: WaitingItem) => {
    const key = markKeyOf(item);
    if (!key) return;
    const next = neighbourOf(recentKeys.includes(key) ? recent : older, key);
    void act([key], false, () =>
      requestAnimationFrame(() => {
        const button = next ? root.current?.querySelector<HTMLElement>(`[data-mark="${next}"]`) : null;
        if (button) button.focus();
        else focusHead();
      }),
    );
  };

  // One set of handlers for every row, so a tick redraws one row and not five hundred
  const latest = useRef({ markOne, onOpen });
  useEffect(() => {
    latest.current = { markOne, onOpen };
  });
  const toggle = useCallback((key: string, on: boolean) => {
    setRefused(null);
    setAsking(false);
    setSelected((now) => (on ? withKeys(now, [key]) : new Set([...now].filter((k) => k !== key))));
  }, []);
  const mark = useCallback((item: WaitingItem) => latest.current.markOne(item), []);
  const opened = useCallback((item: WaitingItem) => latest.current.onOpen({ ...group, items: [...recent, ...older] }, item), [group, recent, older]);

  if (!section) return (
    <>
      <SectionHead source={source} count={group.count} page={page} />
      {whole.isError ? <Unreachable onRetry={() => void whole.refetch()} /> : <Skeleton rows={4} />}
    </>
  );

  /** A list's own Select all: how many it takes, and what it does to the ticks. */
  const allOf = (keys: string[], total: number): Pick<Bulk, 'all' | 'of' | 'state' | 'onAll' | 'busy'> => {
    const ticked = keys.filter((key) => chosenSet.has(key)).length;
    const every = keys.length > 0 && ticked === keys.length;
    return {
      all: keys.length,
      ...(total > MARK_MAX ? { of: total } : {}),
      state: every ? 'all' : ticked > 0 ? 'some' : 'none',
      busy,
      onAll: () => {
        setRefused(null);
        setAsking(false);
        setSelected((now) => (every ? new Set([...now].filter((key) => !keys.includes(key))) : withKeys(now, keys)));
      },
    };
  };
  const asks = !receipts || chosen.length > ASK_ABOVE;
  const bulk: Bulk | null =
    may && recentKeys.length + olderKeys.length > 0
      ? {
          ...allOf(recentKeys, section.count - section.older.count),
          selected: chosen.length,
          ...(chosen.length >= MARK_MAX && section.count > MARK_MAX ? { outOf: section.count } : {}),
          onClear: () => {
            setSelected(new Set());
            setRefused(null);
            focusHead();
          },
          action: label,
          onAct: () => (asks ? setAsking(true) : actOnChosen()),
          ...(asking
            ? {
                confirm: (
                  <InPlaceConfirm
                    appearance="row"
                    variant="primary"
                    message={tp(receipts ? 'hosted.waiting.confirmNoReceipt' : 'hosted.documentsDue.markConfirm', chosen.length)}
                    cancelLabel={t('hosted.documentsDue.cancel')}
                    confirmLabel={tp('hosted.documentsDue.markN', chosen.length)}
                    busy={busy}
                    keepLabelWhileLoading
                    cancelWhileBusy={false}
                    onCancel={() => {
                      setAsking(false);
                      requestAnimationFrame(() => actButton.current?.focus());
                    }}
                    onConfirm={actOnChosen}
                  >
                    {!receipts && <p>{t('hosted.documentsDue.markConfirmBody')}</p>}
                  </InPlaceConfirm>
                ),
              }
            : {}),
        }
      : null;
  const refusedItem = refused ? [...recent, ...older].find((item) => markKeyOf(item) === refused) : undefined;
  const rows = (items: readonly WaitingItem[]): ReactNode =>
    items.map((item) => {
      const key = markKeyOf(item);
      return <MarkRow key={item.id} source={source} item={item} profileId={profile.id} markKey={may ? key : null} indent={may} label={label} selected={key !== null && chosenSet.has(key)} refused={key !== null && key === refused} onToggle={toggle} onMark={mark} onOpen={opened} />;
    });

  return (
    <div ref={root} onClickCapture={(event) => (byKeyboard.current = event.detail === 0)}>
      <SectionHead source={source} count={section.count} page={page} bulk={bulk} actRef={actButton}>
        {refusedItem && (
          <p className="hp-wait-refused" role="alert">
            <bdi>{titleOf(source, refusedItem, t, language)}</bdi> · {t('hosted.documentsDue.creditNoteFirst')}
          </p>
        )}
      </SectionHead>
      {recent.length > 0 && <ul className="hp-wait-marks">{rows(recent)}</ul>}
      {section.older.count > 0 && (
        <OlderGroup count={section.older.count} open={olderOpen} onToggle={() => setOlderOpen((now) => !now)} all={may ? <SelectAll bulk={allOf(olderKeys, section.older.count)} /> : null}>
          {rows(older)}
        </OlderGroup>
      )}
    </div>
  );
}

function OlderGroup({ count, open, onToggle, all, children }: { count: number; open: boolean; onToggle: () => void; all: ReactNode; children: ReactNode }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <div className="hp-wait-older">
      <div className="hp-wait-older-head">
        <button type="button" className="hp-wait-older-toggle press" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle}>
          <ChevronIcon size={16} className="hp-wait-chevron" aria-hidden="true" />
          <span>
            {t('hosted.waiting.older')} · {count}
          </span>
        </button>
        {all}
      </div>
      {open && (
        <ul id={id} className="hp-wait-marks">
          {children}
        </ul>
      )}
    </div>
  );
}

interface MarkRowProps {
  source: MarkSource;
  item: WaitingItem;
  profileId: string;
  /** Null: this row can't be marked (a repeat date, statement income) or this person can't mark. */
  markKey: string | null;
  /** Keeps the names in one line under the rows that have a box. */
  indent: boolean;
  label: string;
  selected: boolean;
  refused: boolean;
  onToggle: (key: string, on: boolean) => void;
  onMark: (item: WaitingItem) => void;
  onOpen: (item: WaitingItem) => void;
}

const MarkRow = memo(function MarkRow({ source, item, profileId, markKey, indent, label, selected, refused, onToggle, onMark, onOpen }: MarkRowProps) {
  const { t, language } = useLanguage();
  // The <bdi> keeps the name's own direction, and a reader hears it without the marks that do the same
  const name = titleOf(source, item, t, language).replace(/[\u2066-\u2069]/g, '');
  const facts = factsOf(source, item, t, language);
  const amount = amountOf(item, language);
  const main = t(`hosted.waiting.action.${item.action}`);
  const door = doorOf(source, item, profileId);
  const open = () => onOpen(item);
  return (
    <li className="hp-wait-mark" data-selected={selected ? 'true' : undefined} data-refused={refused ? 'true' : undefined}>
      {markKey ? (
        <label className="hp-wait-tick">
          <input type="checkbox" checked={selected} onChange={(event) => onToggle(markKey, event.target.checked)} aria-label={t('hosted.review.select', { name })} />
        </label>
      ) : (
        indent && <span className="hp-wait-tick" aria-hidden="true" />
      )}
      <RowDoor door={door} className="hp-wait-mark-open" onOpen={open}>
        <span className="hp-wait-name">
          <bdi>{name}</bdi>
        </span>
        {facts.length > 0 && (
          <span className="hp-wait-facts">
            {facts.map((fact, i) => (
              <span key={i}>
                {i > 0 && ' · '}
                <bdi>{fact}</bdi>
              </span>
            ))}
          </span>
        )}
      </RowDoor>
      <span className="hp-wait-amount">{amount && <bdi>{amount}</bdi>}</span>
      <span className="hp-wait-mark-acts">
        {markKey && (
          <button type="button" className="btn btn-ghost btn-md" data-mark={markKey} aria-label={`${label}: ${name}`} onClick={() => onMark(item)}>
            {label}
          </button>
        )}
        <RowDoor door={door} className="btn btn-secondary btn-md" label={`${main}: ${name}`} onOpen={open}>
          {main}
        </RowDoor>
      </span>
    </li>
  );
});

function RowDoor({ door, className, label, onOpen, children }: { door: Door; className: string; label?: string; onOpen: () => void; children: ReactNode }) {
  return door.at === 'page' ? (
    <Link to={door.to} {...(door.search ? { search: door.search as never } : {})} className={className} aria-label={label} onClick={onOpen}>
      {children}
    </Link>
  ) : (
    <button type="button" className={className} aria-label={label} onClick={onOpen}>
      {children}
    </button>
  );
}
