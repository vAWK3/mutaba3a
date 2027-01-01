import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { closeRefusal, owedNow, retryOf, STRANGE_BALANCE, stripeHeldReader, type HeldReader, type StripeFacts } from '../billing/engine/held.js';
import { EngineBusy, NotHeld, type BillingEngine } from '../billing/engine/service.js';
import type { Account } from '../billing/engine/ledger.js';
import type { EngineStore, OperatorNote, Payment } from '../billing/engine/store.js';
import { StripeGatewayError } from '../billing/stripe/gateway.js';

/**
 * MUT-2748: lists the billing engine's held payments, and settles one (docs/operations/billing-tax.md, "A held payment").
 *
 *   DATABASE_URL=… npm run billing:held                                     # our records; with STRIPE_SECRET_KEY, Stripe's too
 *   DATABASE_URL=… STRIPE_SECRET_KEY=… npm run billing:held -- --retry <id>   # shows both and what it would do, writes nothing
 *   … --retry <id> --apply --reason "<why>"     # Stripe has the money: the job turns on what was bought
 *   … --close <id> --apply --reason "<why>"     # Stripe has none of it: the business can buy again
 *
 * It asks Stripe with GET alone, so it can't charge, refund or void anything. A live key needs --live. Every settling goes in
 * the organization's audit log with its reason. Closing a monthly bill also needs MALAFAT_PAYS, STARTER_PLAN, PILOT_END and
 * PAID_BUSINESS_CAPS as the server has them. It prints ids and amounts, never a name or an email.
 * Exit 0: listed, shown or settled. 1: refused, nothing written. 2: bad arguments or settings.
 */
export interface HeldDeps {
  store: Pick<EngineStore, 'heldPayments' | 'payment' | 'read'>;
  engine: Pick<BillingEngine, 'retryHeld' | 'closeHeld'>;
  /** Null without a key: only our records are listed. */
  stripe: HeldReader | null;
  /** Why what the server knows of plans isn't known here; null when it is. A monthly bill is closed only then: it writes what is on. */
  settings: string | null;
  now: () => Date;
  out: (line: string) => void;
}
export interface HeldOptions { retry?: string; close?: string; otherName?: boolean; apply?: boolean; reason?: string }

const TAG = '[billing-held]';
const money = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;

export async function runHeld(deps: HeldDeps, o: HeldOptions): Promise<0 | 1> {
  const { store, out } = deps;
  const accountOf = async (p: Payment): Promise<Account> => (await store.read({ accountIds: [p.accountId] })).accounts[p.accountId]!;

  const ours = (p: Payment, account: Account) => {
    out(`${TAG} ${p.id}`);
    out(`  ours: ${money(p.totalMinor, p.currency)}, tax ${money(p.taxMinor, p.currency)} in it, and up to ${money(p.carriedMinor, p.currency)} from earlier small bills`);
    out(`  ours: ${p.kind === 'step' ? `a purchase (${p.command?.op ?? 'unknown'})` : `the bill ${p.documentId}`}, ${p.lines.map((l) => `${l.line} ${l.month}`).join(', ')}`);
    out(`  ours: organizations ${p.orgIds.join(', ') || 'none'}; account ${p.accountId}, which owes ${money(account.carriedMinor ?? 0, p.currency)} from small bills`);
    out(`  ours: asked ${p.createdAt.toISOString()}, held ${p.finishedAt?.toISOString() ?? 'unknown'}${p.stripeInvoiceId ? `, known as paid by ${p.stripeInvoiceId}` : ''}`);
  };
  const theirs = (p: Payment, s: StripeFacts) => {
    if (!s.invoices.length) out('  Stripe: no invoice');
    for (const i of s.invoices) out(`  Stripe: ${i.id} is ${i.status}, total ${money(i.totalMinor, i.currency)}, from before ${money(i.startingMinor, i.currency)}, paid ${money(i.paidMinor, i.currency)}, returned ${money(i.refundedMinor + i.creditedMinor, i.currency)}${i.offStripeMinor > 0 ? ', marked as paid outside Stripe' : ''}${i.forgiven ? ', taken off the balance' : ''}${i.disputed ? ', disputed' : ''}${i.named || i.status === 'draft' ? '' : ', made out to another name or country'}`);
    if (s.balanceMinor !== null) out(`  Stripe: the customer's balance is ${money(s.balanceMinor, p.currency)}`);
  };

  const id = o.retry ?? o.close;
  if (id === undefined) {
    const held = await store.heldPayments();
    for (const p of held) {
      const account = await accountOf(p);
      ours(p, account);
      if (p.status === 'pending') { out("  retried: the server's job finishes it. Still here after 10 minutes: look in the server's log"); continue; }
      if (!deps.stripe) continue;
      const s = await deps.stripe(p, account);
      theirs(p, s);
      const retry = retryOf(p, account, s, { now: deps.now(), otherName: false }), close = closeRefusal(p, s, deps.now());
      out(`  retry: ${'refused' in retry ? `no, ${retry.refused}` : 'possible'}`);
      out(`  close: ${close === null ? 'possible' : `no, ${close}`}`);
    }
    const waiting = held.filter((p) => p.status === 'pending').length;
    out(`${TAG} held: ${held.length - waiting}${waiting ? `; retried and not finished: ${waiting}` : ''}. Nothing written.`);
    return 0;
  }

  const refuse = (why: string): 1 => { out(`${TAG} refused: ${why}. Nothing written.`); return 1; };
  const p = await store.payment(id);
  if (p?.status !== 'held') return refuse(p ? `it is ${p.status}, not held` : 'there is no such payment');
  const account = await accountOf(p), s = await deps.stripe!(p, account);
  ours(p, account);
  theirs(p, s);

  const status = s.invoices.map((i) => `${i.id} ${i.status}`).join(', ') || 'no invoice';
  // Each organization reads its own log: a bill for several is not for one of them to see.
  const facts: OperatorNote['facts'] = p.orgIds.length > 1 ? { status } : { status, totalMinor: p.totalMinor, currency: p.currency, paidMinor: s.invoices.reduce((n, i) => n + i.paidMinor, 0), refundedMinor: s.invoices.reduce((n, i) => n + i.refundedMinor + i.creditedMinor, 0) };
  const owed = owedNow(account, s), strange = s.balanceMinor !== null && (!owed || s.balanceMinor < 0);
  if (strange) out(`${TAG} WARNING: ${s.balanceMinor! < 0 ? 'the customer has a credit in Stripe' : STRANGE_BALANCE}. The account's next bill is held for it, until it is put right in Stripe`);
  const settle = async (does: string, write: (note: Pick<OperatorNote, 'reason' | 'facts'>) => Promise<void>, done: string): Promise<0 | 1> => {
    out(`${TAG} ${o.apply ? 'doing' : 'would do'}: ${does}`);
    if (!o.apply) { out(`${TAG} dry run: nothing written. Add --apply --reason "<why>".`); return 0; }
    try {
      await write({ reason: o.reason!, facts });
    } catch (e) {
      if (e instanceof NotHeld || e instanceof EngineBusy) return refuse('it changed meanwhile, or another bill of the account is being paid: look again');
      throw e;
    }
    out(`${TAG} done, and in the audit log. ${done}`);
    return 0;
  };
  if (o.retry !== undefined) {
    const retry = retryOf(p, account, s, { now: deps.now(), otherName: o.otherName ?? false });
    if ('refused' in retry) return refuse(retry.refused);
    return settle(`put it back to waiting, paid by ${retry.stripeInvoiceId}. No card is asked`, (note) => deps.engine.retryHeld(id, retry, { ...note, facts: { ...note.facts, otherName: !s.invoices.find((i) => i.id === retry.stripeInvoiceId)!.named } }), 'The server\'s next billing job finishes it, within about 5 minutes. List again after it: one that no longer fits is held again.');
  }
  const why = closeRefusal(p, s, deps.now());
  if (why !== null) return refuse(why);
  if (p.kind === 'document' && o.apply && deps.settings !== null) return refuse(deps.settings);
  return settle(p.kind === 'step' ? 'end it as declined. Nothing it asked for is turned on' : `end it as declined. The bill ${p.documentId} stays unpaid, and THE SERVER ASKS THE CARD FOR IT AGAIN from tomorrow`, (note) => deps.engine.closeHeld(id, note, owed ?? undefined), strange ? '' : 'The business can buy again.');
}

/** The server's switches that say what a business has. */
const SETTINGS = ['MALAFAT_PAYS', 'STARTER_PLAN', 'PILOT_END', 'PAID_BUSINESS_CAPS'] as const;
const USAGE = 'usage: npm run billing:held -- [--retry <id> [--other-name] | --close <id>] [--apply --reason "<why, 5 to 500 characters>"] [--live]';

/** What is wrong with the arguments; null for nothing. */
export function usageError(o: HeldOptions & { live?: boolean }, key: string | undefined): string | null {
  const settling = o.retry !== undefined || o.close !== undefined, reason = o.reason?.trim() ?? '';
  if (o.retry !== undefined && o.close !== undefined) return USAGE;
  if (!settling && (o.apply || o.reason !== undefined)) return USAGE;
  if (o.otherName && o.retry === undefined) return USAGE;
  if (o.apply && (reason.length < 5 || reason.length > 500)) return USAGE;
  if (settling && !key) return 'STRIPE_SECRET_KEY is required to settle: a restricted key that only reads is enough';
  if (key && !/^[rs]k_test_/.test(key) && !o.live) return 'this is a live Stripe key: add --live';
  if (key && /^[rs]k_test_/.test(key) && o.live) return '--live was given with a test key';
  return null;
}

async function main(argv: string[]): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { retry: { type: 'string' }, close: { type: 'string' }, 'other-name': { type: 'boolean' }, apply: { type: 'boolean' }, reason: { type: 'string' }, live: { type: 'boolean' } } }));
  } catch {
    console.error(USAGE);
    return 2;
  }
  const o: HeldOptions = { ...(values.retry !== undefined ? { retry: values.retry } : {}), ...(values.close !== undefined ? { close: values.close } : {}), otherName: values['other-name'] ?? false, apply: values.apply ?? false, ...(values.reason !== undefined ? { reason: values.reason.trim() } : {}) };
  const key = process.env.STRIPE_SECRET_KEY || undefined, url = process.env.DATABASE_URL;
  const wrong = usageError({ ...o, live: values.live ?? false }, key) ?? (url ? null : 'DATABASE_URL is required (npm run db:proxy)');
  if (wrong !== null) { console.error(`${TAG} ${wrong}`); return 2; }

  const [{ PrismaClient }, { PrismaLedgerStore }, { PrismaEngineStore }, { BillingEngine: Engine }, { personFacts }, { SUITE_CATALOG }] = await Promise.all([
    import('@prisma/client'), import('../repositories/prisma.js'), import('../billing/engine/prisma-store.js'), import('../billing/engine/service.js'), import('../billing/engine/facts.js'), import('../billing/engine/catalog.js')]);
  const prisma = new PrismaClient({ datasources: { db: { url: url! } }, errorFormat: 'minimal' });
  const unset = SETTINGS.filter((n) => !/^(true|false)$/.test(process.env[n] ?? '')), on = (n: (typeof SETTINGS)[number]) => process.env[n] === 'true';
  const never = async (): Promise<never> => { throw new Error('this command never asks for money'); };
  try {
    const store = new PrismaEngineStore(prisma);
    const engine = new Engine({
      store, catalog: SUITE_CATALOG, collector: { customer: never, collect: never, cardPage: never, savedCard: never, invoiceFile: never },
      facts: personFacts({ store: new PrismaLedgerStore(prisma, { billingEngine: true, malafatPays: on('MALAFAT_PAYS'), starterPlan: on('STARTER_PLAN'), pilotEnd: on('PILOT_END'), paidBusinessCaps: on('PAID_BUSINESS_CAPS') }), catalog: SUITE_CATALOG, idsAfter: (cursor, limit) => store.planOrgIdsAfter(cursor, limit) }),
      logger: { info: () => undefined, warn: (...a: unknown[]) => console.error(...a), error: (...a: unknown[]) => console.error(...a) } as never,
    });
    return await runHeld({ store, engine, stripe: key ? stripeHeldReader({ secretKey: key }) : null, settings: unset.length ? `a monthly bill is closed with the server's own settings: give ${unset.join(', ')} as true or false` : null, now: () => new Date(), out: (line) => console.log(line) }, o);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error: unknown) => {
    // Stripe's own words can quote what was sent.
    console.error(error instanceof StripeGatewayError ? `${TAG} Stripe refused or didn't answer (${error.message}). Nothing written.` : error);
    process.exit(1);
  });
}
