import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { CalendarDay, SendResult } from '../email/ports.js';
import { MOVE_NOTICE_APPROVED } from '../email/templates/copy.js';
import { renderMail } from '../email/templates/index.js';
import type { UserLocale } from '../repositories/ports.js';

/**
 * MUT-1212 (AC7, ADR-433 d6): the one email before the me-west1 move, with the day and the window, to every active
 * account, through the mailer (its send log, suppression list, idempotency and global cap). Basel runs it; nothing
 * schedules it. The words are `move-notice` in email/templates/copy.ts; until Basel approves them
 * (MOVE_NOTICE_APPROVED) it only shows what it would send.
 *
 *   DATABASE_URL=… npm run move:notice -- --day 2026-12-12 --from 23:00 --to 00:15            # dry run: counts, subjects
 *   DATABASE_URL=… RESEND_API_KEY=… MAIL_FROM_ADDRESS=… MAIL_DAILY_CAP=… PORTAL_ORIGIN=… \
 *     npm run move:notice -- --day 2026-12-12 --from 23:00 --to 00:15 --send --yes          # sends
 *
 * Re-running is safe: each person's key is `move-notice:<day>:<user id>`, so nobody gets it twice. When the day's cap
 * is reached it stops and says how many are left; run it again the next day (or after raising MAIL_DAILY_CAP).
 * DATABASE_URL through `npm run db:proxy` (read-only for the list; the send log is the mailer's own table).
 */
export interface MoveNoticeRecipient {
  id: string;
  email: string;
  locale: string;
}

export interface MoveNoticeOptions {
  day: CalendarDay;
  from: string;
  to: string;
  send: boolean;
  yes: boolean;
}

export interface MoveNoticeDeps {
  recipients: () => Promise<MoveNoticeRecipient[]>;
  /** Built only for a real send. */
  mailer: () => Promise<{ send: (input: { to: string; template: 'move-notice'; locale: UserLocale; vars: { day: CalendarDay; from: string; to: string }; idempotencyKey: string }) => Promise<SendResult> }>;
  approved: boolean;
  out: (line: string) => void;
  err: (line: string) => void;
  pauseMs?: number;
}

const LOCALES: readonly UserLocale[] = ['ar', 'en', 'he'];
/** ADR-077: Arabic wherever a person's language isn't one we write. */
export const localeOf = (value: string): UserLocale => (LOCALES as readonly string[]).find((l) => value.toLowerCase().startsWith(l)) as UserLocale | undefined ?? 'ar';

/** "2026-12-12" → CalendarDay; null for anything that isn't a real date. */
export function parseDay(value: string | undefined): CalendarDay | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? { year, month, day } : null;
}
const isTime = (v: string | undefined): v is string => /^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '');
const dayKey = (d: CalendarDay) => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;

export async function runMoveNotice(deps: MoveNoticeDeps, options: MoveNoticeOptions): Promise<number> {
  const { out, err } = deps;
  const vars = { day: options.day, from: options.from, to: options.to };
  const people = await deps.recipients();
  const byLocale = new Map<UserLocale, number>();
  for (const p of people) byLocale.set(localeOf(p.locale), (byLocale.get(localeOf(p.locale)) ?? 0) + 1);
  out(`[move:notice] ${people.length} active accounts: ${LOCALES.map((l) => `${l} ${byLocale.get(l) ?? 0}`).join(', ')}`);
  for (const l of LOCALES) out(`[move:notice] ${l}: ${renderMail('move-notice', l, vars).subject}`);
  if (!options.send) {
    out('[move:notice] dry run: nothing sent. Preview the mail with npm run mail:preview.');
    return 0;
  }
  if (!deps.approved) {
    err('[move:notice] the move-notice wording is a draft: Basel approves it first (MOVE_NOTICE_APPROVED in email/templates/copy.ts). Nothing sent.');
    return 2;
  }
  if (!options.yes) {
    out(`[move:notice] would send ${people.length} mails. Add --yes to send.`);
    return 1;
  }
  const mailer = await deps.mailer();
  const tally = new Map<string, number>();
  let left = people.length;
  for (const p of people) {
    const result = await mailer.send({ to: p.email, template: 'move-notice', locale: localeOf(p.locale), vars, idempotencyKey: `move-notice:${dayKey(options.day)}:${p.id}` });
    tally.set(result.status, (tally.get(result.status) ?? 0) + 1);
    if (result.status === 'capped' && result.scope === 'global') {
      err(`[move:notice] the day's mail cap is reached: ${left} not sent yet. Run it again tomorrow (nobody gets it twice).`);
      break;
    }
    left--;
    if (result.status === 'sent' && deps.pauseMs) await new Promise((resolve) => setTimeout(resolve, deps.pauseMs));
  }
  out(`[move:notice] ${[...tally].map(([status, n]) => `${status} ${n}`).join(', ')}`);
  return left === 0 ? 0 : 3;
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { day: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, send: { type: 'boolean', default: false }, yes: { type: 'boolean', default: false } } });
  const day = parseDay(values.day);
  if (!day || !isTime(values.from) || !isTime(values.to)) {
    console.error('usage: npm run move:notice -- --day YYYY-MM-DD --from HH:MM --to HH:MM [--send --yes]   (Israel time)');
    return 2;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('[move:notice] DATABASE_URL is required (npm run db:proxy)');
    return 2;
  }
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  let store: { email: unknown; disconnect: () => Promise<void> } | null = null;
  try {
    return await runMoveNotice(
      {
        approved: MOVE_NOTICE_APPROVED,
        out: (l) => console.log(l),
        err: (l) => console.error(l),
        pauseMs: 600,
        recipients: () =>
          prisma.user.findMany({ where: { status: 'ACTIVE', closeRequestedAt: null }, select: { id: true, email: true, locale: true }, orderBy: { createdAt: 'asc' } }),
        mailer: async () => {
          const need = (name: string) => process.env[name] || (() => { throw new Error(`${name} is required to send`); })();
          const [{ createMailer }, { createResendTransport }, { createLogger }, { PrismaLedgerStore }] = await Promise.all([
            import('../email/mailer.js'),
            import('../email/transports/resend.js'),
            import('../logger.js'),
            import('../repositories/prisma.js'),
          ]);
          const ledger = PrismaLedgerStore.connect(url);
          store = ledger as unknown as typeof store;
          return createMailer({
            transport: createResendTransport({ apiKey: need('RESEND_API_KEY') }),
            store: ledger,
            logger: createLogger('info'),
            now: () => new Date(),
            fromAddress: need('MAIL_FROM_ADDRESS'),
            replyTo: process.env.MAIL_REPLY_TO ?? null,
            limits: { daily: Number(need('MAIL_DAILY_CAP')), securityReserve: Number(process.env.MAIL_SECURITY_RESERVE ?? 50), perRecipient: 10 },
            ...(process.env.PORTAL_ORIGIN ? { artOrigin: process.env.PORTAL_ORIGIN } : {}),
            ...(process.env.WEBSITE_ORIGIN ? { websiteOrigin: process.env.WEBSITE_ORIGIN } : {}),
          });
        },
      },
      { day, from: values.from, to: values.to, send: values.send ?? false, yes: values.yes ?? false },
    );
  } finally {
    await prisma.$disconnect();
    await (store as { disconnect: () => Promise<void> } | null)?.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
