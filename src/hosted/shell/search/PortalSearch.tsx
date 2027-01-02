import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { SearchIcon } from '../../../components/icons/generated';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackSearchAnswered, trackSearchOpened, trackSearchResultOpened } from '../../analytics/searchAnalytics';
import type { Currency, HostedProfile } from '../../api/client';
import { omitShellOverlay } from '../../data/filters';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal } from '../../format/minor';
import { useMe } from '../../session/me';
import { useProfileDrawers } from '../ProfileDrawers';
import { keepTabInside } from '../focusLoop';
import { useDeskOpen, type NavModel } from '../nav/useNavSections';
import { settingsPath } from '../youRoutes';
import { focusOrigin, forgetOrigin, noteOrigin, notePage, SEARCH_BUTTON_ID, searchOrigin } from './searchReturn';
import { GROUP_TITLE, isSearchKey, MAX_QUERY, pagesMatching, scopesOf, targetOf, type ClientMatch, type PageMatch, type SearchItem, type SearchKind, type SearchScope } from './searchRules';
import { usePortalSearch } from './usePortalSearch';
import './search.css';
import { useShownClientName } from '../../data/clientBooksQueries';
import { useShownName, useShownProfileName } from '../../data/businessName';

/**
 * MUT-2546 (ADR-765): the search at the top of every page, from its button or `/`. Its state is `?find=1`, so Back closes
 * it; what is typed stays in the box and in the request's body, never in the address. A result takes the search's place in
 * history: a record's drawer over the same page, or its page, and Back or Escape is where the person was.
 */
const PANEL_ID = 'hp-search-panel';
const DIALOG = '[role="dialog"], [role="alertdialog"], [role="menu"]';
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function PortalSearch({ profile, model, icon = false }: { profile: HostedProfile | null; model: NavModel; icon?: boolean }) {
  const { t } = useLanguage();
  const me = useMe();
  const router = useRouter();
  const drawers = useProfileDrawers();
  const deskOpen = useDeskOpen();
  const href = useLocation({ select: (location) => location.href });
  const scopes = useMemo(() => scopesOf(me, profile, model.desk, deskOpen), [me, profile, model.desk, deskOpen]);
  const open = drawers.state.find !== undefined && scopes.length > 0;
  const label = t(scopes[0]?.kind === 'clients' ? 'hosted.search.clients' : 'hosted.search.everything');

  const show = (by: 'button' | 'key') => {
    noteOrigin(href);
    trackSearchOpened(by, scopes[0]!.kind);
    drawers.openFind();
  };
  const latest = useRef({ show, open, available: scopes.length > 0 });
  useEffect(() => {
    latest.current = { show, open, available: scopes.length > 0 };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || typing(event.target) || document.querySelector(DIALOG)) return;
      if (isSearchKey(event) && latest.current.available && !latest.current.open) {
        event.preventDefault();
        latest.current.show('key');
      } else if (event.key === 'Escape' && searchOrigin()?.page === router.state.location.pathname) {
        router.history.back();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [router]);

  // Back on the page the search was opened over, from a page it went to: the focus is there again
  useEffect(() => {
    const from = searchOrigin();
    if (!from?.page) return;
    if (href === from.href) {
      focusOrigin();
      forgetOrigin();
    } else if (href.split(/[?#]/)[0] !== from.page) forgetOrigin();
  }, [href]);

  if (scopes.length === 0) return null;
  return (
    <>
      <button
        type="button"
        id={SEARCH_BUTTON_ID}
        className={icon ? 'hp-topbar-button hp-search-icon press' : 'hp-search-open press'}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? PANEL_ID : undefined}
        aria-keyshortcuts="/"
        onClick={() => show('button')}
      >
        <SearchIcon size={icon ? 20 : 18} aria-hidden="true" />
        {!icon && (
          <>
            <span className="hp-search-open-name">{label}</span>
            <kbd aria-hidden="true">/</kbd>
          </>
        )}
      </button>
      {open && <Panel profile={profile} model={model} scopes={scopes} label={label} onClose={drawers.close} />}
    </>
  );
}

type Option =
  | { type: 'client'; client: ClientMatch }
  | { type: 'item'; kind: SearchKind; item: SearchItem }
  | { type: 'more'; kind: SearchKind }
  | { type: 'page'; page: PageMatch };
interface Group {
  id: string;
  title: string;
  options: Option[];
}

function Panel({ profile, model, scopes, label, onClose }: { profile: HostedProfile | null; model: NavModel; scopes: SearchScope[]; label: string; onClose: () => void }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');
  const [scopeAt, setScopeAt] = useState(0);
  const [kind, setKind] = useState<SearchKind | null>(null);
  const scope = scopes[scopeAt] ?? scopes[0]!;
  // MUT-2861: a result names its business by id: the person's own, or on the desk their client's.
  const shownProfile = useShownProfileName();
  const shownClient = useShownClientName(scope.kind === 'clients');
  const { state, found, retry } = usePortalSearch(typed, scope, kind);

  const groups = useMemo<Group[]>(() => {
    const pages = kind ? [] : pagesMatching(typed, model, { to: settingsPath(profile?.id ?? null), label: t('hosted.settings.title') }, t);
    return [
      ...(found && found.clients.length > 0 ? [{ id: 'clients', title: t('hosted.nav.places.clients'), options: found.clients.map((client): Option => ({ type: 'client', client })) }] : []),
      ...(found?.groups ?? []).map((group) => ({
        id: group.kind,
        title: t(GROUP_TITLE[group.kind]),
        options: [...group.items.map((item): Option => ({ type: 'item', kind: group.kind, item })), ...(group.more && !kind ? [{ type: 'more', kind: group.kind } as Option] : [])],
      })),
      ...(pages.length > 0 ? [{ id: 'pages', title: t('hosted.search.goTo'), options: pages.map((page): Option => ({ type: 'page', page })) }] : []),
    ];
  }, [found, kind, model, profile, t, typed]);
  const options = groups.flatMap((group) => group.options);

  // The highlighted row belongs to the list it was chosen in; a finished answer starts on its first row, so Enter opens it
  const listKey = `${typed}|${scopeAt}|${kind ?? ''}`;
  const [chosen, setChosen] = useState({ listKey, at: -1 });
  const at = chosen.listKey === listKey && chosen.at >= 0 ? Math.min(chosen.at, options.length - 1) : state === 'done' && options.length > 0 ? 0 : -1;
  const choose = (next: number) => setChosen({ listKey, at: next });

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (at >= 0) document.getElementById(`${id}-${at}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [id, at]);

  const count = found ? found.clients.length + found.groups.reduce((sum, group) => sum + group.items.length, 0) : 0;
  const counted = useRef('');
  useEffect(() => {
    if (state !== 'done' || counted.current === listKey) return;
    counted.current = listKey;
    trackSearchAnswered(scope.kind, count);
  }, [state, listKey, scope.kind, count]);

  const close = () => {
    onClose();
    focusOrigin();
    forgetOrigin();
  };
  const toPage = (to: string, search?: { [key: string]: string }) => {
    notePage(to);
    void navigate({ to, ...(search ? { search } : {}), replace: true } as never);
  };
  const pick = (option: Option) => {
    if (option.type === 'more') {
      setKind(option.kind);
      input.current?.focus();
      return;
    }
    trackSearchResultOpened(option.type === 'item' ? option.kind : option.type === 'client' ? 'clients' : 'page', scope.kind);
    if (option.type === 'page') return toPage(option.page.to, option.page.search);
    if (option.type === 'client') return toPage(`/client-books/${option.client.profileId}`);
    if (scope.kind === 'clients') return toPage(`/client-books/${option.item.profileId}`, { view: 'invoices', invoice: option.item.id });
    const target = targetOf(option.kind, option.item);
    if (target.at === 'page') return toPage(target.to, target.search);
    if (option.item.profileId !== profile?.id) return toPage(target.page, { found: target.found });
    // The drawer gives the focus back to whatever has it as it opens
    focusOrigin();
    forgetOrigin();
    void navigate({ to: '.', search: (prev: { [key: string]: unknown }) => ({ ...omitShellOverlay(prev), found: target.found }), replace: true } as never);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab' && panel.current) keepTabInside(event, panel.current);
  };
  const onInputKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || options.length === 0) return;
    if (event.key === 'ArrowDown') choose(at + 1 >= options.length ? 0 : at + 1);
    else if (event.key === 'ArrowUp') choose(at <= 0 ? options.length - 1 : at - 1);
    else if (event.key === 'Enter' && at >= 0) pick(options[at]!);
    else return;
    event.preventDefault();
  };

  let index = -1;
  return (
    <div className="hp-sheet-layer">
      <div className="hp-sheet-scrim" onClick={close} aria-hidden="true" />
      <div ref={panel} id={PANEL_ID} role="dialog" aria-modal="true" aria-label={label} className="hp-nav-sheet hp-search-panel" onKeyDown={onKeyDown}>
        <div className="hp-search-head">
          <input
            ref={input}
            type="text"
            role="combobox"
            className="hp-search-input"
            aria-label={label}
            placeholder={label}
            aria-expanded={options.length > 0}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            dir="auto"
            maxLength={MAX_QUERY}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setKind(null);
            }}
            onKeyDown={onInputKey}
          />
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            {t('common.close')}
          </Button>
        </div>
        {scopes.length > 1 && (
          <div className="hp-search-scopes" role="group" aria-label={label}>
            {scopes.map((option, position) => (
              <button
                key={option.kind}
                type="button"
                className="hp-search-scope press"
                aria-pressed={position === scopeAt}
                onClick={() => {
                  setScopeAt(position);
                  setKind(null);
                  input.current?.focus();
                }}
              >
                {option.kind === 'business' ? <bdi dir="auto">{bizName(option)}</bdi> : t('hosted.nav.allBusinesses')}
              </button>
            ))}
          </div>
        )}
        <div id={`${id}-list`} role="listbox" aria-label={label} aria-busy={state === 'waiting'} className={state === 'waiting' ? 'hp-search-list is-waiting' : 'hp-search-list'}>
          {groups.map((group) => (
            <div key={group.id} role="group" aria-labelledby={`${id}-${group.id}`}>
              <p className="hp-desk-results-group" id={`${id}-${group.id}`}>
                {group.title}
              </p>
              {group.options.map((option) => {
                index += 1;
                const position = index;
                return (
                  <div
                    key={keyOf(option)}
                    id={`${id}-${position}`}
                    role="option"
                    aria-selected={position === at}
                    className={position === at ? 'hp-desk-result press is-active' : 'hp-desk-result press'}
                    data-testid={`search-${option.type === 'item' ? option.kind : option.type}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pick(option)}
                  >
                    <Row option={option} named={scope.kind !== 'business'} nameOf={scope.kind === 'clients' ? shownClient : shownProfile} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {state === 'error' ? (
          <div className="hp-desk-results-note" role="alert">
            <p>{t('hosted.search.failed')}</p>
            <Button type="button" variant="secondary" size="sm" onClick={retry}>
              {t('hosted.states.unreachable.retry')}
            </Button>
          </div>
        ) : (
          <p className={state === 'done' && options.length > 0 ? 'sr-only' : 'hp-muted hp-desk-results-note'} role="status">
            {state === 'waiting' ? t('hosted.desk.documents.searching') : state === 'offline' ? t('hosted.search.offline') : state === 'done' && options.length === 0 ? t('hosted.moneyPages.nothing') : ''}
          </p>
        )}
      </div>
    </div>
  );
}

const keyOf = (option: Option): string =>
  option.type === 'item' ? `${option.kind}:${option.item.id}` : option.type === 'client' ? option.client.profileId : option.type === 'more' ? `more:${option.kind}` : option.page.id;

const Amount = ({ minor, currency }: { minor: string; currency: string }) => <DecimalAmount value={minorStringToDecimal(minor, currency as Currency, minor.startsWith('-'))} currency={currency as Currency} />;

/** Facts with a dot between them, the missing ones left out. */
function Facts({ items }: { items: ReactNode[] }) {
  const shown = items.filter((item) => item !== null && item !== undefined && item !== '' && item !== false);
  return shown.length === 0 ? null : (
    <span className="hp-muted">
      {shown.map((item, position) => (
        <span key={position}>
          {position > 0 && '· '}
          {item}
        </span>
      ))}
    </span>
  );
}
const text = (value: string | null) => value && <bdi dir="auto">{value}</bdi>;
const code = (value: string | null) => value && <bdi dir="ltr">{value}</bdi>;

/** `named`: the row says whose it is, since the results are of more than one business. */
function Row({ option, named, nameOf }: { option: Option; named: boolean; /** MUT-2861: the shown name of a result's business. */ nameOf: (profileId: string, fallback: string) => string }) {
  const { t, language } = useLanguage();
  if (option.type === 'more') return <span className="hp-search-more">{t('hosted.states.showMore')}</span>;
  if (option.type === 'page') return <span className="hp-desk-result-main">{option.page.label}</span>;
  if (option.type === 'client') {
    const { profileId, name, ownerName } = option.client;
    return (
      <span className="hp-desk-result-main">
        <bdi dir="auto">{nameOf(profileId, name)}</bdi>
        <Facts items={[ownerName !== name && text(ownerName)]} />
      </span>
    );
  }
  const { kind, item } = option;
  const whose = named && text(item.profileName && nameOf(item.profileId, item.profileName));
  if (kind === 'customers' || kind === 'suppliers') {
    return (
      <span className="hp-desk-result-main">
        <bdi dir="auto">{item.name}</bdi>
        <Facts
          items={[
            whose,
            ...item.balances.map((balance) =>
              kind === 'customers' ? (
                <>
                  {t('hosted.search.owes')} <Amount minor={balance.amountMinor} currency={balance.currency} />
                </>
              ) : (
                <>
                  <Amount minor={balance.amountMinor} currency={balance.currency} /> {t('hosted.moneyPages.toPay')}
                </>
              ),
            ),
          ]}
        />
      </span>
    );
  }
  const document = item.docType && kind === 'documents' ? <>{t(`hosted.issue.types.${item.docType}`)} {code(item.number)}</> : null;
  const title = kind === 'projects' || kind === 'matters' ? text(item.name) : kind === 'cheques' ? <>{t('hosted.cheques.cheque')} {code(item.number)}</> : (document ?? text(item.detail) ?? text(item.name) ?? code(item.number));
  return (
    <>
      <span className="hp-desk-result-main">
        <span>
          {title}
          {item.draft && (
            <Badge variant="neutral" size="sm">
              {t('hosted.quotesPage.draft')}
            </Badge>
          )}
        </span>
        <Facts
          items={[
            whose,
            kind === 'projects' || kind === 'matters' ? text(item.detail) : (item.detail !== null || document || kind === 'cheques') && text(item.name),
            (kind === 'quotes' || kind === 'bills') && code(item.number),
            kind === 'quotes' && item.round !== null && item.round > 1 && t('hosted.quotesPage.round', { round: String(item.round) }),
          ]}
        />
      </span>
      {(item.amountMinor !== null || item.on) && (
        <span className="hp-desk-result-end">
          {item.amountMinor !== null && item.currency && <Amount minor={item.amountMinor} currency={item.currency} />}
          {item.on && <span className="hp-muted">{formatDay(item.on, language)}</span>}
        </span>
      )}
    </>
  );
}
