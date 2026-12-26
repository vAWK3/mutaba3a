import type { PluralTranslate } from '../../../lib/i18n/plural';
import type { BusinessSummary } from '../../api/client';
import type { BusinessCardId } from './businessCards';

/**
 * MUT-2617: the line under each card's name. `need` blocks issuing or is about to lapse (butter); `gap` is simply not
 * there yet (grey, never a warning); `plain` is the fact itself. A card with nothing to say has no line. Pure.
 */
export interface CardState {
  text: string;
  tone: 'need' | 'gap' | 'plain';
  /** An address or a number: left to right in every language. */
  ltr?: boolean;
}

export interface CardFacts {
  /** Undefined while it loads or when it failed; a null part is a page this person can't open. */
  summary: BusinessSummary | undefined;
  currency: string;
  hasLogo: boolean;
  managedInMalafat: boolean;
  taxMissing: boolean;
  /** The settings page's Invoicing line, as its i18n key. */
  invoicingKey: string | null;
  copies: { enabled: boolean; address: string | null } | null;
}

/** Cards whose line waits for the summary (the others know theirs already). */
export const FROM_SUMMARY: ReadonlySet<BusinessCardId> = new Set(['team', 'accountant', 'employees', 'details', 'papers', 'accounts', 'categories', 'priceList']);

type T = (key: string, vars?: Record<string, string>) => string;

const K = 'hosted.businessPage';

export function cardStates(facts: CardFacts, t: T, tp: PluralTranslate): Partial<Record<BusinessCardId, CardState>> {
  const out: Partial<Record<BusinessCardId, CardState>> = {};
  const plain = (text: string): CardState => ({ text, tone: 'plain' });
  const gap = (text: string): CardState => ({ text, tone: 'gap' });
  const need = (text: string): CardState => ({ text, tone: 'need' });
  const s = facts.summary;

  if (s?.team) {
    const { people, invited } = s.team;
    if (facts.managedInMalafat) out.team = plain(`${tp(`${K}.people`, people)} · ${t('hosted.malafat.managed')}`);
    else if (people <= 1 && invited === 0) out.team = gap(tp('hosted.profilePage.ownersCount', 1));
    else out.team = plain([tp(`${K}.people`, people), ...(invited > 0 ? [tp(`${K}.invited`, invited)] : [])].join(' · '));
  }
  if (s?.accountant) {
    const { names, invited } = s.accountant;
    if (names.length > 0) out.accountant = plain(names.join(' · '));
    else out.accountant = invited > 0 ? plain(tp(`${K}.invited`, invited)) : gap(t(`${K}.noAccountant`));
  }
  if (s?.employees) out.employees = s.employees.active > 0 ? plain(tp(`${K}.onPayroll`, s.employees.active)) : gap(t('hosted.employees.empty'));

  if (facts.taxMissing) out.details = need(t('hosted.taxIdentity.neededToIssue'));
  else if (s?.details) out.details = s.details.taxNumber ? { text: `${s.details.taxNumber} · ${facts.currency}`, tone: 'plain', ltr: true } : { text: facts.currency, tone: 'plain', ltr: true };

  out.brand = facts.hasLogo ? plain(t(`${K}.logoAdded`)) : gap(t(`${K}.noLogo`));

  if (s?.papers) {
    const { count, withholdingDaysLeft: left } = s.papers;
    if (left !== null) out.papers = need(left < 0 ? t(`${K}.withholdingExpired`) : left === 0 ? t(`${K}.withholdingToday`) : tp(`${K}.withholdingIn`, left));
    else out.papers = count > 0 ? plain(tp(`${K}.papers`, count)) : gap(t(`${K}.noPapers`));
  }
  if (s?.accounts) {
    const { banks, cards } = s.accounts;
    const parts = [...(banks > 0 ? [tp(`${K}.accounts`, banks)] : []), ...(cards > 0 ? [tp(`${K}.cards`, cards)] : [])];
    if (parts.length === 0) out.accounts = gap(t(`${K}.noAccounts`));
    else out.accounts = plain(parts.length === 2 ? t(`${K}.accountsAndCards`, { accounts: parts[0]!, cards: parts[1]! }) : parts[0]!);
  }
  if (s?.categories && s.categories.count > 0) out.categories = plain(tp(`${K}.categories`, s.categories.count));

  if (facts.invoicingKey) out.invoicing = facts.invoicingKey === 'hosted.invoicing.entrySub' ? need(t(`${K}.invoicingNotReady`)) : plain(t(facts.invoicingKey));
  if (s?.priceList) out.priceList = s.priceList.items > 0 ? plain(tp(`${K}.items`, s.priceList.items)) : gap(t('hosted.priceList.empty'));
  if (facts.copies) out.copies = facts.copies.enabled && facts.copies.address ? { text: facts.copies.address, tone: 'plain', ltr: true } : gap(t(`${K}.copiesOff`));
  return out;
}
