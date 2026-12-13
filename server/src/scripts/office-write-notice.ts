import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { OFFICE_WRITE_NOTICE_APPROVED } from '../email/templates/copy.js';
import { mailOffToken } from '../email/mail-off-token.js';
import type { SendResult, TemplateVars } from '../email/ports.js';
import { mailWanted, unsubscribeHeaders } from '../email/unsubscribe.js';
import { renderMail } from '../email/templates/index.js';
import { mailPrefsOf, type UserLocale } from '../repositories/ports.js';

/**
 * MUT-1873 (MUT-1725): the one-time notice to client owners that their accountant can now add and edit in their books
 * (`accountant_write` went live in api-v0.32.0 without it). Basel runs it once; nothing schedules it.
 *
 *   DATABASE_URL=… npm run mail:office-write-notice                  # dry run: counts per language, sends nothing
 *   DATABASE_URL=… SESSION_TOKEN_PEPPER=… RESEND_API_KEY=… MAIL_FROM_ADDRESS=… MAIL_DAILY_CAP=… PORTAL_ORIGIN=… \
 *     npm run mail:office-write-notice -- --apply [--limit 5]        # sends
 *
 * Who: every owner (memberships.role OWNER) of a profile that holds an ACTIVE accountant grant with `canWrite`. One mail per
 * owner, whatever the number of profiles: the link opens the Sharing page of the first such profile (oldest accepted grant).
 * Left out: owners whose account is not ACTIVE or is closing, and owners who turned Accountant notices off. Re-running is
 * safe: each owner's key is `office-write-notice:<ownerId>`, checked before a send. Output is counts only, never an address.
 */
export interface NoticePerson {
  ownerId: string;
  email: string;
  locale: string;
  status: string;
  closeRequestedAt: Date | null;
  mailPrefs: unknown;
  /** The first profile (oldest accepted grant) with an ACTIVE writing accountant grant. */
  profileId: string;
}

export type Skipped = 'inactive' | 'closing' | 'opted-out';

const LOCALES: readonly UserLocale[] = ['ar', 'en', 'he'];
/** ADR-077: Arabic wherever a person's language isn't one we write. */
export const localeOf = (value: string): UserLocale => LOCALES.find((l) => value.toLowerCase().startsWith(l)) ?? 'ar';
export const keyOf = (ownerId: string) => `office-write-notice:${ownerId}`;
/** The owner's Sharing page (the accountant's section of the profile's settings). */
export const sharingLink = (portalOrigin: string, profileId: string) => `${portalOrigin.replace(/\/+$/, '')}/p/${profileId}/profiles/${profileId}/accountant`;

export function skipReason(p: NoticePerson): Skipped | null {
  if (p.status !== 'ACTIVE') return 'inactive';
  if (p.closeRequestedAt) return 'closing';
  if (!mailWanted(mailPrefsOf(p.mailPrefs), 'accountantNotices')) return 'opted-out';
  return null;
}

export interface NoticeMailer {
  send: (input: { to: string; template: 'office-write-notice'; locale: UserLocale; vars: TemplateVars['office-write-notice']; idempotencyKey: string; headers?: Record<string, string> }) => Promise<SendResult>;
}

export interface NoticeDeps {
  /** One row per owner, with their first writing-grant profile. */
  people: () => Promise<NoticePerson[]>;
  /** Which of these send-log keys are already claimed (SENT, UNCERTAIN, rejected). */
  sentKeys: (keys: string[]) => Promise<Set<string>>;
  /** Built only for a real send. */
  mailer: () => Promise<NoticeMailer>;
  approved: boolean;
  out: (line: string) => void;
  err: (line: string) => void;
  event: (event: { locale: UserLocale }) => void;
  pauseMs?: number;
  links?: { portalOrigin: string; pepper: string };
}

export interface NoticeOptions {
  apply: boolean;
  limit: number | null;
}

export async function runOfficeWriteNotice(deps: NoticeDeps, options: NoticeOptions): Promise<number> {
  const { out, err } = deps;
  const all = await deps.people();
  const skipped = new Map<string, number>();
  const bump = (m: Map<string, number>, key: string) => m.set(key, (m.get(key) ?? 0) + 1);
  const candidates: NoticePerson[] = [];
  for (const person of all) {
    const reason = skipReason(person);
    if (reason) bump(skipped, reason);
    else candidates.push(person);
  }
  const claimed = await deps.sentKeys(candidates.map((p) => keyOf(p.ownerId)));
  const todo = candidates.filter((p) => {
    if (!claimed.has(keyOf(p.ownerId))) return true;
    bump(skipped, 'already-mailed');
    return false;
  });
  out(`[office-write:mail] ${all.length} owners with a writing accountant, ${todo.length} to mail (${LOCALES.map((l) => `${l} ${todo.filter((p) => localeOf(p.locale) === l).length}`).join(', ')})`);
  out(`[office-write:mail] left out: ${skipped.size === 0 ? 'none' : [...skipped].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  if (!options.apply) {
    out('[office-write:mail] dry run: nothing sent. Add --apply to send.');
    return 0;
  }
  if (!deps.approved) {
    err('[office-write:mail] the wording is a draft: Basel approves it first (OFFICE_WRITE_NOTICE_APPROVED in email/templates/copy.ts). Nothing sent.');
    return 2;
  }
  const links = deps.links;
  if (!links) {
    err('[office-write:mail] PORTAL_ORIGIN and SESSION_TOKEN_PEPPER are required to send.');
    return 2;
  }
  const batch = options.limit === null ? todo : todo.slice(0, options.limit);
  const mailer = await deps.mailer();
  const origin = links.portalOrigin.replace(/\/+$/, '');
  const tally = new Map<string, number>();
  let left = batch.length;
  for (const person of batch) {
    const locale = localeOf(person.locale);
    const result = await mailer.send({
      to: person.email,
      template: 'office-write-notice',
      locale,
      vars: { link: sharingLink(origin, person.profileId), offLink: `${origin}/mail-off?mail=accountant-notices#${mailOffToken(links.pepper, person.ownerId)}` },
      idempotencyKey: keyOf(person.ownerId),
      headers: unsubscribeHeaders(origin, 'accountant-notices', links.pepper, person.ownerId),
    });
    bump(tally, result.status);
    if (result.status === 'sent') deps.event({ locale });
    if ((result.status === 'capped' && result.scope === 'global') || result.status === 'disabled') {
      err(`[office-write:mail] the day's mail cap is reached or mail is off: ${left} not sent yet. Run it again tomorrow (nobody gets it twice).`);
      break;
    }
    left--;
    if (result.status === 'sent' && deps.pauseMs) await new Promise((resolve) => setTimeout(resolve, deps.pauseMs));
  }
  out(`[office-write:mail] ${[...tally].map(([status, n]) => `${status} ${n}`).join(', ') || 'nothing sent'}`);
  return left === 0 ? 0 : 3;
}

/** `renderMail` is only here so a bad template var fails the dry run too, before anything is sent. */
export function checkTemplates(): void {
  for (const locale of LOCALES) renderMail('office-write-notice', locale, { link: 'https://app.example.test/p/x/profiles/x/accountant', offLink: 'https://app.example.test/mail-off' });
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { apply: { type: 'boolean', default: false }, 'dry-run': { type: 'boolean', default: false }, limit: { type: 'string' } } });
  if (values.apply && values['dry-run']) {
    console.error('usage: npm run mail:office-write-notice -- [--dry-run | --apply] [--limit N]');
    return 2;
  }
  const limit = values.limit === undefined ? null : Number(values.limit);
  if (limit !== null && !(Number.isInteger(limit) && limit > 0)) {
    console.error('[office-write:mail] --limit must be a positive whole number');
    return 2;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('[office-write:mail] DATABASE_URL is required (npm run db:proxy)');
    return 2;
  }
  checkTemplates();
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const [{ PrismaLedgerStore }, { createLogger }] = await Promise.all([import('../repositories/prisma.js'), import('../logger.js')]);
  const ledger = PrismaLedgerStore.connect(url);
  const logger = createLogger('info');
  const env = (name: string) => process.env[name];
  const need = (name: string) => env(name) || (() => { throw new Error(`${name} is required to send`); })();
  try {
    return await runOfficeWriteNotice(
      {
        approved: OFFICE_WRITE_NOTICE_APPROVED,
        out: (l) => console.log(l),
        err: (l) => console.error(l),
        pauseMs: 600,
        event: (event) => logger.info({ event: 'office_write_notice_sent', ...event }, 'office_write_notice_sent'),
        people: async () => {
          const grants = await prisma.accountantGrant.findMany({ where: { status: 'ACTIVE', canWrite: true }, select: { organizationId: true }, orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }] });
          const order = new Map<string, number>();
          grants.forEach((g, i) => { if (!order.has(g.organizationId)) order.set(g.organizationId, i); });
          const owners = await prisma.membership.findMany({
            where: { role: 'OWNER', organizationId: { in: [...order.keys()] } },
            select: { organizationId: true, user: { select: { id: true, email: true, locale: true, status: true, closeRequestedAt: true, mailPrefs: true } } },
          });
          const byOwner = new Map<string, NoticePerson>();
          for (const m of owners.sort((a, b) => order.get(a.organizationId)! - order.get(b.organizationId)!)) {
            if (!byOwner.has(m.user.id)) byOwner.set(m.user.id, { ownerId: m.user.id, email: m.user.email, locale: m.user.locale, status: m.user.status, closeRequestedAt: m.user.closeRequestedAt, mailPrefs: m.user.mailPrefs, profileId: m.organizationId });
          }
          return [...byOwner.values()];
        },
        sentKeys: async (keys) => {
          const found = new Set<string>();
          for (let i = 0; i < keys.length; i += 500) for (const k of await ledger.email.sentKeys(keys.slice(i, i + 500))) found.add(k);
          return found;
        },
        ...(env('PORTAL_ORIGIN') && env('SESSION_TOKEN_PEPPER') ? { links: { portalOrigin: env('PORTAL_ORIGIN')!, pepper: env('SESSION_TOKEN_PEPPER')! } } : {}),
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
          }) as unknown as NoticeMailer;
        },
      },
      { apply: values.apply ?? false, limit },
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
