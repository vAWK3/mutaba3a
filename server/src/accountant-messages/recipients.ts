import { clientBooksOf } from '../accountants/grants.js';
import { ACCOUNTANT_PLAN_OFF, clientCapOf, resolveAccountantPlan, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { mailWanted } from '../email/unsubscribe.js';
import type { AccountantMessageBodies, AccountantMessageFilter, AccountantMessageLocale, LedgerStore, Organization, UserRecord } from '../repositories/ports.js';
import { effectiveKind } from '../routes/vat-periods.js';
import { todayIn } from '../dates.js';
import { channelPlanFor, channelsUsed, type ChannelPlan } from './channels.js';
import { fill } from './fill.js';
import { cadenceExclusion, dayWindow, nextSendableAt, weekWindow } from './rules.js';
import { MESSAGE_LOCALES, MESSAGE_VARIABLES, valuesFor, vatPeriodFor, type MessageVariable, type VatFacts } from './variables.js';
import { pickName } from '../business-brand/names.js';
import type { BusinessNames } from '../repositories/ports.js';

/**
 * MUT-981 (epic MUT-977, plan §Recipients): the one recipient resolver. The Check step's preview, the send (which compares
 * it with what the accountant confirmed) and the dispatcher (which writes the messages) all read client books through it,
 * so the count the accountant saw is the count that is sent.
 *
 * The base set is what GET /v1/clients lists as readable: ACTIVE grants, the owner not closing, and not past the free
 * client books of a lapsed Accountant plan. Then the filter. Each book is read for its owners (each gets their own
 * message, in their own language), the variables, and the channels each owner would get.
 */
export type ExclusionReason = 'CADENCE_DAY' | 'CADENCE_WEEK';

export interface OwnerMessage {
  userId: string;
  locale: AccountantMessageLocale;
  /** The filled text (null when no message was given: a preview of the list only). Never logged. */
  text: string | null;
  missing: MessageVariable[];
  channels: ChannelPlan[];
}

export interface ResolvedBook {
  profileId: string;
  name: string;
  /** The first owner's language (what the Check step shows for the row). */
  locale: AccountantMessageLocale;
  /** The variables any owner of the book has no value for: the book goes only when the accountant says send anyway. */
  missing: MessageVariable[];
  channels: ('app' | 'push' | 'email')[];
  excluded: ExclusionReason | null;
  owners: OwnerMessage[];
}

export interface ResolverDeps {
  /** The store beneath every guard: the resolver reads other people's names, devices and mutes for the accountant. */
  store: LedgerStore;
  accountantPlan?: AccountantPlanConfig;
  /** Whether the server can push at all (no sender = no push channel). */
  pushEnabled: boolean;
}

export interface ResolveInput {
  accountantUserId: string;
  /** The text with its tokens, when there is one yet. */
  bodies: AccountantMessageBodies | null;
  /** The instant the send goes out (now, or the scheduled time): cadence, variables and quiet hours are read at it. */
  sendAt: Date;
  now: Date;
  /** MUT-1189: read every owner's message in this language (a test the accountant asked for in one), instead of each owner's own. */
  locale?: AccountantMessageLocale;
}

/** The readable client books of the accountant, in the desk's order (GET /v1/clients). */
export async function readableBooksOf(deps: ResolverDeps, accountantUserId: string, now: Date): Promise<string[]> {
  const config = deps.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const plan = config.on ? resolveAccountantPlan(accountantUserId, await deps.store.billing.factsFor({ ownerUserIds: [accountantUserId], organizationIds: [] }), now) : null;
  const { rows } = await clientBooksOf(deps.store, accountantUserId, plan ? clientCapOf(plan, config) : null);
  return rows.filter((r) => r.status === 'active' && !r.needsPlan).map((r) => r.profileId);
}

/** The filter over the readable books, in the readable order. */
export async function filterBooks(store: LedgerStore, books: readonly string[], filter: AccountantMessageFilter, at: Date): Promise<string[]> {
  switch (filter.kind) {
    case 'all':
      return [...books];
    case 'pick': {
      const picked = new Set(filter.profileIds);
      return books.filter((id) => picked.has(id));
    }
    case 'vatPeriod':
    case 'noReceipts': {
      if (books.length === 0) return [];
      const views = await store.vatPeriods.viewsOf(books);
      return books.filter((id) => {
        const view = views.get(id);
        if (!view) return false;
        const kind = effectiveKind(view);
        if (filter.kind === 'vatPeriod') return kind === filter.periodKind;
        return owesReceipts({ kind, country: view.country, latest: view.latest ? { periodKey: view.latest.periodKey, state: view.latest.state } : null }, todayIn('Asia/Jerusalem', at));
      });
    }
  }
}

/**
 * MUT-782: a client who has not sent their receipts for the period a message is about: it files VAT, and that period is
 * not Done by the client nor confirmed by the accountant.
 */
export function owesReceipts(facts: VatFacts, today: string): boolean {
  const period = vatPeriodFor(facts, today);
  if (!period) return false;
  const latest = facts.latest;
  if (!latest || latest.periodKey !== period.key) return true;
  return latest.state !== 'CLIENT_DONE' && latest.state !== 'CONFIRMED';
}

/** The language a message reads in: the owner's if it has a body, else the first of ar, en, he that does. */
function localeFor(bodies: AccountantMessageBodies | null, wanted: AccountantMessageLocale): AccountantMessageLocale {
  if (!bodies || bodies[wanted]) return wanted;
  return MESSAGE_LOCALES.find((l) => bodies[l]) ?? wanted;
}

/** Each book's owners, texts and channels, in the given order; cadence marks the books another send already fills. */
export async function resolveBooks(deps: ResolverDeps, profileIds: readonly string[], input: ResolveInput): Promise<ResolvedBook[]> {
  if (profileIds.length === 0) return [];
  const { store } = deps;
  const ids = [...profileIds];
  const brandNames = await store.businessBrand.names(ids);
  const [organizations, ownerEntries, views, accountant, officeName, cadence] = await Promise.all([
    Promise.all(ids.map((id) => store.organizations.getById(id))),
    store.memberships.listOwnersOf(ids),
    store.vatPeriods.viewsOf(ids),
    store.users.getById(input.accountantUserId),
    store.accountantMessageTemplates.getOfficeName(input.accountantUserId),
    store.accountantMessages.cadenceOf(input.accountantUserId, ids, { dayFrom: dayWindow(input.sendAt).from, dayTo: dayWindow(input.sendAt).to, weekFrom: weekWindow(input.sendAt).from, weekTo: weekWindow(input.sendAt).to }),
  ]);
  const ownerIds = [...new Set(ownerEntries.map((o) => o.userId))];
  const [people, muted, pushes] = await Promise.all([
    Promise.all(ownerIds.map((id) => store.users.getById(id))),
    store.accountantMessages.mutedAmong(input.accountantUserId, ownerIds),
    Promise.all(ownerIds.map(async (id) => (deps.pushEnabled ? (await store.pushDevices.countLive(id, input.now)) > 0 : false))),
  ]);
  const personOf = new Map(ownerIds.map((id, i) => [id, people[i] ?? null]));
  const pushOf = new Map(ownerIds.map((id, i) => [id, pushes[i] ?? false]));
  const sendableAt = nextSendableAt(input.sendAt);

  const books: ResolvedBook[] = [];
  ids.forEach((profileId, i) => {
    const organization = organizations[i];
    if (!organization) return;
    const owners = ownerEntries
      .filter((o) => o.organizationId === profileId)
      .map((o) => personOf.get(o.userId))
      .filter((u): u is UserRecord => !!u && u.closure === null);
    if (owners.length === 0) return;
    const vat = views.get(profileId);
    const vatFacts: VatFacts = { kind: vat ? effectiveKind(vat) : 'NONE', country: vat?.country ?? null, latest: vat?.latest ? { periodKey: vat.latest.periodKey, state: vat.latest.state } : null };
    const names = brandNames.get(profileId);
    const messages = owners.map((owner) =>
      ownerMessage({ owner, organization, names, accountantName: accountant?.displayName ?? null, officeName, vatFacts, bodies: input.bodies, sendAt: input.sendAt, now: input.now, sendableAt, muted: muted.has(owner.id), hasPush: pushOf.get(owner.id) ?? false, ...(input.locale ? { locale: input.locale } : {}) }),
    );
    const first = messages[0]!;
    const missing = MESSAGE_VARIABLES.filter((v) => messages.some((m) => m.missing.includes(v)));
    books.push({ profileId, name: organization.name, locale: first.locale, missing, channels: channelsUsed(first.channels), excluded: cadenceExclusion(cadence.get(profileId)), owners: messages });
  });
  return books;
}

function ownerMessage(input: {
  names: BusinessNames | undefined;
  owner: UserRecord;
  organization: Organization;
  accountantName: string | null;
  officeName: string | null;
  vatFacts: VatFacts;
  bodies: AccountantMessageBodies | null;
  sendAt: Date;
  now: Date;
  sendableAt: Date;
  muted: boolean;
  hasPush: boolean;
  locale?: AccountantMessageLocale;
}): OwnerMessage {
  const { owner, bodies } = input;
  const locale = localeFor(bodies, input.locale ?? owner.locale);
  let text: string | null = null;
  let missing: MessageVariable[] = [];
  const body = bodies?.[locale];
  if (body) {
    const values = valuesFor({ locale, clientName: owner.displayName, businessName: pickName(input.names, locale, input.organization.name), accountantName: input.accountantName, officeName: input.officeName, vat: input.vatFacts, timezone: input.organization.timezone, now: input.sendAt });
    ({ text, missing } = fill(body, values));
  }
  const channels = channelPlanFor(
    {
      active: owner.status === 'ACTIVE',
      hasPush: input.hasPush,
      claimed: owner.passwordHash !== null || owner.lastSignInAt !== null,
      muted: input.muted,
      mailWanted: mailWanted(owner.mailPrefs, 'accountantNotices'),
      hasEmail: owner.email.length > 0,
    },
    input.now,
    input.sendableAt.getTime() > input.now.getTime() ? input.sendableAt : input.now,
  );
  return { userId: owner.id, locale, text, missing, channels };
}

/** The resolver end to end: readable books, the filter, then each book's details. */
export async function resolveRecipients(deps: ResolverDeps, filter: AccountantMessageFilter, input: ResolveInput): Promise<ResolvedBook[]> {
  const books = await readableBooksOf(deps, input.accountantUserId, input.now);
  return resolveBooks(deps, await filterBooks(deps.store, books, filter, input.sendAt), input);
}
