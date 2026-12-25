import { pathToFileURL } from 'node:url';
import { featureOnFor } from '../features.js';
import { parseArgs } from 'node:util';
import { generateSetupToken, setupUrl } from '../auth/account-setup.js';
import { EARLIER_FEATURE, EARLIER_MAIL_APPROVED } from '../email/templates/copy.js';
import { RECEIPTS_ADDRESS } from '../receipt-email/senders.js';
import { mailOffToken } from '../email/mail-off-token.js';
import type { SendResult, TemplateVars } from '../email/ports.js';
import { unsubscribeHeaders } from '../email/unsubscribe.js';
import { renderMail } from '../email/templates/index.js';
import { mailPrefsOf, type UserLocale } from '../repositories/ports.js';

/**
 * MUT-1852: the one-time mail to every account that existed before the welcome mail (MUT-469) went on. Basel runs it once,
 * after the release; nothing schedules it. Two mails, split by real sign-in data (`lastSignInAt` set, or any session row):
 *
 *   never signed in  `earlier-setup`    "Continue setting up your account": a FRESH setup link (the same token flow as recovery)
 *   signed in        `earlier-welcome`  the welcome and one feature (EARLIER_FEATURE in email/templates/copy.ts)
 *
 * The signed-in mail also carries the receipts-by-email block (a button that opens a new mail to the receipts address, the address as text, the
 * guide) for those who can use it: EMAIL_RECEIPTS on, their door (EMAIL_RECEIPTS_ALL_PAID or the `email_receipts` grant), a verified address and a
 * Solo, Business, Firm or Malafat plan on their personal profile. The others get the mail without it.
 *
 *   DATABASE_URL=… npm run mail:earlier-accounts                  # dry run: counts per audience and language, sends nothing
 *   DATABASE_URL=… SESSION_TOKEN_PEPPER=… RESEND_API_KEY=… MAIL_FROM_ADDRESS=… MAIL_DAILY_CAP=… PORTAL_ORIGIN=… WEBSITE_ORIGIN=… \
 *     npm run mail:earlier-accounts -- --apply [--limit 5]          # sends
 *     npm run mail:earlier-accounts -- --apply --only you@example.com  # sends to that one account (the test before the full run)
 *
 * Left out: accounts not ACTIVE, closing, waiting on an accountant's claim code (ADR-294: only his link and code open those),
 * created after `--created-before` (default: now), anyone who already had a welcome (`welcome:<id>`) or this mail, and anyone who
 * turned Product news or offers off. Re-running is safe: each person's key is `earlier:<audience>:<id>`, checked before a link
 * is made, so nothing is sent or issued twice. When the day's mail cap is reached it stops and says how many are left; run it
 * again the next day. Until Basel approves the wording (EARLIER_MAIL_APPROVED) `--apply` refuses.
 */
export type EarlierAudience = 'setup' | 'welcome';

export interface EarlierPerson {
  id: string;
  email: string;
  locale: string;
  status: string;
  closeRequestedAt: Date | null;
  passwordHash: string | null;
  provisionedAt: Date | null;
  createdAt: Date;
  lastSignInAt: Date | null;
  sessionCount: number;
  mailPrefs: unknown;
  offerMail: string | null;
}

export type Skipped = 'inactive' | 'closing' | 'unclaimed' | 'created-later' | 'opted-out';

export const SETUP_LINK_DAYS = 7;
/** The guide for the receipts block (src/content/guides). */
export const RECEIPTS_GUIDE_ID = 'receipts-by-email';
const LOCALES: readonly UserLocale[] = ['ar', 'en', 'he'];
/** ADR-077: Arabic wherever a person's language isn't one we write. */
export const localeOf = (value: string): UserLocale => LOCALES.find((l) => value.toLowerCase().startsWith(l)) ?? 'ar';

export const keyOf = (audience: EarlierAudience, userId: string) => `earlier:${audience}:${userId}`;
const welcomeKeyOf = (userId: string) => `welcome:${userId}`;

/** Real sign-in data: the stamp every sign-in method writes, or a session that ever existed. */
export const signedIn = (p: Pick<EarlierPerson, 'lastSignInAt' | 'sessionCount'>): boolean => p.lastSignInAt !== null || p.sessionCount > 0;

export function skipReason(p: EarlierPerson, createdBefore: Date): Skipped | null {
  if (p.status !== 'ACTIVE') return 'inactive';
  if (p.closeRequestedAt) return 'closing';
  if (p.passwordHash === null && p.provisionedAt !== null) return 'unclaimed';
  if (p.createdAt.getTime() >= createdBefore.getTime()) return 'created-later';
  if (mailPrefsOf(p.mailPrefs).productNews === 'OFF' || p.offerMail === 'OFF') return 'opted-out';
  return null;
}

export interface EarlierMailer {
  send: (input: { to: string; template: 'earlier-setup' | 'earlier-welcome'; locale: UserLocale; vars: TemplateVars['earlier-setup'] | TemplateVars['earlier-welcome']; idempotencyKey: string; headers?: Record<string, string> }) => Promise<SendResult>;
}

export interface EarlierDeps {
  people: () => Promise<EarlierPerson[]>;
  /** Which of these send-log keys are already claimed (SENT, UNCERTAIN, rejected). */
  sentKeys: (keys: string[]) => Promise<Set<string>>;
  /**
   * Whether the person can email receipts now: the email-receipts flag and their door, a verified address, and a payer plan that has it
   * (the inbound pipeline's own checks). The welcome mail carries the receipts block only for those.
   */
  canEmailReceipts: (person: EarlierPerson) => Promise<boolean>;
  /** A fresh setup link for the person; returns its URL. Only called for a real send. */
  issueSetupLink: (person: EarlierPerson, validDays: number) => Promise<string>;
  /** Built only for a real send. */
  mailer: () => Promise<EarlierMailer>;
  approved: boolean;
  out: (line: string) => void;
  err: (line: string) => void;
  event: (event: { audience: EarlierAudience; locale: UserLocale }) => void;
  pauseMs?: number;
  /** For the real send: the origins the links hang off, and the signing key of the unsubscribe tokens. */
  links?: { portalOrigin: string; websiteOrigin: string; stores: { ios: string | null; android: string | null }; pepper: string };
}

export interface EarlierOptions {
  apply: boolean;
  createdBefore: Date;
  limit: number | null;
  /** One address only (case-insensitive): the test send to the owner before the full run. */
  only?: string | null;
  /** With `only`: send again to an account already mailed, under a one-off key; the account stays claimed, so the full run still skips it. */
  again?: boolean;
}

interface Todo {
  person: EarlierPerson;
  audience: EarlierAudience;
}

export async function runEarlierAccountsMail(deps: EarlierDeps, options: EarlierOptions): Promise<number> {
  const { out, err } = deps;
  const only = options.only?.trim().toLowerCase() || null;
  const all = (await deps.people()).filter((p) => only === null || p.email.toLowerCase() === only);
  if (only !== null && all.length === 0) {
    err(`[earlier:mail] no account has the address ${only}. Nothing to do.`);
    return 2;
  }
  const skipped = new Map<string, number>();
  const bump = (m: Map<string, number>, key: string) => m.set(key, (m.get(key) ?? 0) + 1);
  const candidates: Todo[] = [];
  for (const person of all) {
    const reason = skipReason(person, options.createdBefore);
    if (reason) bump(skipped, reason);
    else candidates.push({ person, audience: signedIn(person) ? 'welcome' : 'setup' });
  }
  const claimed = await deps.sentKeys(candidates.flatMap(({ person, audience }) => [keyOf(audience, person.id), welcomeKeyOf(person.id)]));
  const todo = candidates.filter(({ person, audience }) => {
    if (!options.again && (claimed.has(welcomeKeyOf(person.id)) || claimed.has(keyOf(audience, person.id)))) {
      bump(skipped, 'already-mailed');
      return false;
    }
    return true;
  });
  const withReceipts = new Set<string>();
  for (const { person, audience } of todo) if (audience === 'welcome' && (await deps.canEmailReceipts(person))) withReceipts.add(person.id);
  const counts = (audience: EarlierAudience) => {
    const rows = todo.filter((t) => t.audience === audience);
    return `${rows.length} (${LOCALES.map((l) => `${l} ${rows.filter((r) => localeOf(r.person.locale) === l).length}`).join(', ')})`;
  };
  out(`[earlier:mail] ${all.length} accounts, ${todo.length} to mail`);
  out(`[earlier:mail] never signed in, ${'earlier-setup'}: ${counts('setup')}`);
  out(`[earlier:mail] signed in, ${'earlier-welcome'}: ${counts('welcome')}`);
  out(`[earlier:mail] of the signed in, with the receipts-by-email block: ${withReceipts.size}, without (no plan, switch or verified address): ${todo.filter((t) => t.audience === 'welcome').length - withReceipts.size}`);
  out(`[earlier:mail] left out: ${skipped.size === 0 ? 'none' : [...skipped].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  if (!options.apply) {
    out('[earlier:mail] dry run: nothing sent. Add --apply to send.');
    return 0;
  }
  if (!deps.approved) {
    err('[earlier:mail] the wording is a draft: Basel approves it first (EARLIER_MAIL_APPROVED in email/templates/copy.ts). Nothing sent.');
    return 2;
  }
  const links = deps.links;
  if (!links) {
    err('[earlier:mail] PORTAL_ORIGIN and WEBSITE_ORIGIN are required to send.');
    return 2;
  }
  const batch = options.limit === null ? todo : todo.slice(0, options.limit);
  const mailer = await deps.mailer();
  const tally = new Map<string, number>();
  let left = batch.length;
  for (const { person, audience } of batch) {
    const locale = localeOf(person.locale);
    const idempotencyKey = options.again ? `${keyOf(audience, person.id)}:again:${Date.now()}` : keyOf(audience, person.id);
    const origin = links.portalOrigin.replace(/\/+$/, '');
    const site = links.websiteOrigin.replace(/\/+$/, '');
    const result =
      audience === 'setup'
        ? await mailer.send({ to: person.email, template: 'earlier-setup', locale, vars: { link: await deps.issueSetupLink(person, SETUP_LINK_DAYS), validDays: SETUP_LINK_DAYS }, idempotencyKey })
        : await mailer.send({
            to: person.email,
            template: 'earlier-welcome',
            locale,
            vars: { featureLink: `${site}/help/${EARLIER_FEATURE.guideId}`, receipts: withReceipts.has(person.id) ? { address: RECEIPTS_ADDRESS, guideLink: `${site}/help/${RECEIPTS_GUIDE_ID}` } : null, stores: links.stores, offLink: `${origin}/mail-off?mail=product-news#${mailOffToken(links.pepper, person.id)}` },
            idempotencyKey,
            headers: unsubscribeHeaders(origin, 'product-news', links.pepper, person.id),
          });
    bump(tally, result.status);
    if (result.status === 'sent') deps.event({ audience, locale });
    if ((result.status === 'capped' && result.scope === 'global') || result.status === 'disabled') {
      err(`[earlier:mail] the day's mail cap is reached or mail is off: ${left} not sent yet. Run it again tomorrow (nobody gets it twice).`);
      break;
    }
    left--;
    if (result.status === 'sent' && deps.pauseMs) await new Promise((resolve) => setTimeout(resolve, deps.pauseMs));
  }
  out(`[earlier:mail] ${[...tally].map(([status, n]) => `${status} ${n}`).join(', ') || 'nothing sent'}`);
  return left === 0 ? 0 : 3;
}

/** `renderMail` is only here so a bad template var fails the dry run too, before anything is sent. */
export function checkTemplates(): void {
  const stores = { ios: 'https://apps.apple.com/app/id1', android: null };
  for (const locale of LOCALES) {
    renderMail('earlier-setup', locale, { link: 'https://app.example.test/setup#x', validDays: SETUP_LINK_DAYS });
    renderMail('earlier-welcome', locale, { featureLink: 'https://example.test/help/x', receipts: { address: RECEIPTS_ADDRESS, guideLink: 'https://example.test/help/y' }, stores, offLink: 'https://app.example.test/mail-off' });
  }
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { apply: { type: 'boolean', default: false }, 'dry-run': { type: 'boolean', default: false }, 'created-before': { type: 'string' }, limit: { type: 'string' }, only: { type: 'string' }, again: { type: 'boolean', default: false } } });
  if (values.apply && values['dry-run']) {
    console.error('usage: npm run mail:earlier-accounts -- [--dry-run | --apply] [--created-before ISO] [--limit N] [--only EMAIL [--again]]');
    return 2;
  }
  if (values.again && !values.only) {
    console.error('[earlier:mail] --again needs --only EMAIL: a second copy goes to one account, never to everyone.');
    return 2;
  }
  const createdBefore = values['created-before'] ? new Date(values['created-before']) : new Date();
  const limit = values.limit === undefined ? null : Number(values.limit);
  if (Number.isNaN(createdBefore.getTime()) || (limit !== null && !(Number.isInteger(limit) && limit > 0))) {
    console.error('[earlier:mail] --created-before must be a date and --limit a positive whole number');
    return 2;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('[earlier:mail] DATABASE_URL is required (npm run db:proxy)');
    return 2;
  }
  checkTemplates();
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const [{ PrismaLedgerStore }, { createLogger }, { sessionDigest }, { ownedProfilesOf }, { payerPlanOf }, { EMAIL_RECEIPT_PLANS }] = await Promise.all([import('../repositories/prisma.js'), import('../logger.js'), import('../auth/sessions.js'), import('../personal-profile.js'), import('../usage/plan-of.js'), import('../routes/receipt-email.js')]);
  const ledger = PrismaLedgerStore.connect(url);
  const logger = createLogger('info');
  const env = (name: string) => process.env[name];
  const need = (name: string) => env(name) || (() => { throw new Error(`${name} is required to send`); })();
  try {
    return await runEarlierAccountsMail(
      {
        approved: EARLIER_MAIL_APPROVED,
        out: (l) => console.log(l),
        err: (l) => console.error(l),
        pauseMs: 600,
        event: (event) => logger.info({ event: 'earlier_mail_sent', ...event }, 'earlier_mail_sent'),
        people: async () =>
          (await prisma.user.findMany({ select: { id: true, email: true, locale: true, status: true, closeRequestedAt: true, passwordHash: true, provisionedAt: true, createdAt: true, lastSignInAt: true, mailPrefs: true, offerMail: true, _count: { select: { sessions: true } } }, orderBy: { createdAt: 'asc' } })).map(({ _count, ...u }) => ({ ...u, sessionCount: _count.sessions })),
        sentKeys: async (keys) => {
          const found = new Set<string>();
          for (let i = 0; i < keys.length; i += 500) for (const k of await ledger.email.sentKeys(keys.slice(i, i + 500))) found.add(k);
          return found;
        },
        canEmailReceipts: async (person) => {
          if (env('EMAIL_RECEIPTS') !== 'true') return false;
          if (!(await featureOnFor(ledger, person.id, 'email_receipts', env('EMAIL_RECEIPTS_ALL_PAID') === 'true'))) return false;
          const user = await ledger.users.getById(person.id);
          if (!user?.emailVerifiedAt) return false;
          const personal = (await ownedProfilesOf(ledger, person.id)).find((p) => p.personalOwnerUserId === person.id);
          return personal ? EMAIL_RECEIPT_PLANS.has(await payerPlanOf(ledger, personal, new Date())) : false;
        },
        issueSetupLink: async (person, validDays) => {
          const token = generateSetupToken();
          const at = new Date();
          const expiresAt = new Date(at.getTime() + validDays * 24 * 3_600_000);
          const purpose = person.passwordHash === null ? 'SETUP' : 'RESET';
          const memberships = await ledger.memberships.listByUser(person.id);
          await ledger.accountSetup.issue({
            userId: person.id,
            tokenDigest: sessionDigest(need('SESSION_TOKEN_PEPPER'), token),
            purpose,
            at,
            expiresAt,
            lock: false,
            mailed: true,
            audit: memberships.map((m) => ({ organizationId: m.organizationId, actorType: 'SYSTEM' as const, actorId: null, action: 'user.setup_link_issued', entityType: 'user', entityId: person.id, metadata: { purpose, expiresAt: expiresAt.toISOString(), via: 'earlier-accounts-mail' }, requestId: null })),
          });
          return setupUrl(need('PORTAL_ORIGIN'), token);
        },
        ...(env('PORTAL_ORIGIN') && env('WEBSITE_ORIGIN') && env('SESSION_TOKEN_PEPPER')
          ? { links: { portalOrigin: env('PORTAL_ORIGIN')!, websiteOrigin: env('WEBSITE_ORIGIN')!, pepper: env('SESSION_TOKEN_PEPPER')!, stores: { ios: env('STORE_LINK_IOS') ?? null, android: env('STORE_LINK_ANDROID') ?? null } } }
          : {}),
        mailer: async () => {
          const [{ createMailer }, { createResendTransport }] = await Promise.all([import('../email/mailer.js'), import('../email/transports/resend.js')]);
          return createMailer({
            transport: createResendTransport({ apiKey: need('RESEND_API_KEY') }),
            store: ledger,
            logger,
            now: () => new Date(),
            fromAddress: need('MAIL_FROM_ADDRESS'),
            replyTo: env('MAIL_REPLY_TO') ?? null,
            limits: { daily: Number(need('MAIL_DAILY_CAP')), securityReserve: Number(env('MAIL_SECURITY_RESERVE') ?? 50), perRecipient: 10 },
            ...(env('PORTAL_ORIGIN') ? { artOrigin: env('PORTAL_ORIGIN')! } : {}),
            ...(env('WEBSITE_ORIGIN') ? { websiteOrigin: env('WEBSITE_ORIGIN')! } : {}),
          }) as unknown as EarlierMailer;
        },
      },
      { apply: values.apply ?? false, createdBefore, limit, only: values.only ?? null, again: values.again ?? false },
    );
  } finally {
    await prisma.$disconnect();
    await (ledger as unknown as { disconnect: () => Promise<void> }).disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
