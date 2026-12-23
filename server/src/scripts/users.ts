import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { MAX_PROFILE_OWNERS } from '../co-owners.js';
import { FEATURES } from '../features.js';

/**
 * Operator CLI for hosted-portal users (MUT-37, ADR-037). Talks to the admin
 * API of a running service, like `npm run provision`. There is no other way to
 * create a user, grant access or reset a password — by design.
 *
 *   npm run provision:user  -- --url https://<portal origin> --email nour@firm.ps --name "Nour Haddad" --organization-id <uuid> [--locale en] [--valid-hours 72]  (Arabic by default, MUT-209)
 *   npm run provision:user  -- --email solo@me.ps --name "Solo" --currency ILS --timezone Asia/Jerusalem   (no firm; MUT-120)
 *   npm run grant:user      -- --email nour@firm.ps --organization-id <uuid> [--role owner]   (MUT-373: a co-owner)
 *   npm run transfer:owner  -- --organization-id <uuid> --to nour@firm.ps   (MUT-834: hand a profile over to a co-owner)
 *   npm run revoke:user     -- --email nour@firm.ps --organization-id <uuid>
 *   npm run rotate:password -- --email nour@firm.ps [--valid-hours 72] [--lock]
 *   npm run disable:user    -- --email nour@firm.ps
 *   npm run enable:user     -- --email nour@firm.ps
 *   npm run revoke:sessions -- --email nour@firm.ps   (sign out everywhere)
 *   npm run terms:report                                        (MUT-354: who is behind the current terms)
 *   npm run firm:requests                                       (MUT-300: pending requests for firm features)
 *   npm run firm:enable  -- --organization-id <uuid> [--owner nour@firm.ps,omar@firm.ps]
 *   npm run firm:disable -- --organization-id <uuid>
 *   npm run firm:decline -- --organization-id <uuid>
 *   npm run signups:review                                      (MUT-367: self-service signups waiting for review)
 *   npm run signups:review -- --approve rana@gmail.com          (opens the account, starts its trial, mails them)
 *   npm run signups:review -- --decline rana@gmail.com          (deletes the empty account, mails them)
 *   npm run signups:release [-- --apply]                        (MUT-737: every pending signup opens on Starter; dry run without --apply)
 *   npm run billing:trial-mail [-- --dry-run]                   (MUT-419: today's trial reminders, or who they would mail)
 *   npm run billing:renewal-mail [-- --dry-run]                 (MUT-525: today's launch-offer renewal notices, or who they would mail)
 *   npm run billing:card-failed-mail [-- --dry-run]             (MUT-533: this hour's failed-card mails, or who they would mail)
 *   npm run billing:comeback-mail [-- --dry-run]                (MUT-534: today's come-back mails, or who they would mail)
 *   npm run billing:monthly-summary-mail [-- --dry-run]         (MUT-535: this month's summary mails, or who they would mail)
 *   npm run accounts:purge [-- --dry-run]                       (MUT-333: delete closed accounts whose 30 days ran out, or see which)
 *   npm run feature:grant  -- --email nour@firm.ps --feature agent_access   (MUT-433: turn a per-user flag on)
 *   npm run feature:revoke -- --email nour@firm.ps --feature agent_access
 *   npm run feature:list   -- --feature agent_access                (who holds it now)
 *   npm run accountant:create -- --email dana@books.ps --name "Dana" --currency ILS --timezone Asia/Jerusalem [--create-limit 50 --lookup-limit 100]
 *   npm run push:test -- dana@books.ps [--url "$URL"]          (MUT-1251: a test push to every phone of theirs, one line per phone)
 *
 * MUT-300 (ADR-099): `firm-enable` turns firm features on in place. An owned
 * Business profile stays its owner's, who becomes OWNER; an operator firm
 * needs at least one --owner, each already a member. Everyone else becomes
 * BOOKKEEPER.
 *
 * MUT-235 (ADR-088): nobody here ever sees a password. `create` and `rotate`
 * print a one-time setup link instead, on a line of its own after a "shown
 * once" line; the person sets their own password through it. `rotate` leaves
 * the current password working until the link is used; `rotate --lock` (a
 * suspected takeover) stops it and signs every session out at once.
 *
 * MUTABA3A_ADMIN_TOKEN is read from the environment, never from a flag, so it
 * does not land in shell history.
 */

export interface UsersCliDeps {
  fetch: typeof fetch;
  /** Used when --url is not given. */
  url: string;
  token: string | undefined;
  out: (line: string) => void;
  err: (line: string) => void;
}

const COMMANDS = ['create', 'grant', 'transfer-owner', 'revoke', 'rotate', 'disable', 'enable', 'revoke-sessions', 'two-factor-reset', 'two-factor-coverage', 'security-incidents', 'security-incident-close', 'terms', 'firm-enable', 'firm-disable', 'billing-grant', 'billing-allowance', 'billing-revoke', 'billing-grants', 'billing-link', 'billing-unlinked', 'billing-reconcile', 'billing-status', 'billing-uncovered', 'billing-trial-mail', 'billing-pilot-end-mail', 'billing-renewal-mail', 'billing-card-failed-mail', 'billing-comeback-mail', 'billing-monthly-summary-mail', 'signup-reviews', 'release-pending-signups', 'accounts-purge', 'feature-grant', 'feature-revoke', 'feature-list', 'operator-grant', 'operator-revoke', 'accountant-create', 'attachments-scan-report', 'attachments-rescan', 'push-test', 'site-leads'] as const;
type Command = (typeof COMMANDS)[number];

const USAGE = [
  'usage: tsx src/scripts/users.ts <command> [--url <base url>] <options>',
  '  create  --email <email> --name <display name> [--organization-id <uuid>] [--currency ILS|USD|EUR] [--timezone <IANA>] [--locale en|ar] [--valid-hours <1-720>] [--marketing-email on|off]',
  '          (every user gets a personal profile; with no --organization-id, --currency and --timezone are required)',
  '          prints a one-time setup link (72 hours unless --valid-hours) through which the person sets their own password',
  '          --marketing-email on: the person told you they agree to marketing email (MUT-2375); off or left out: nothing is recorded, no marketing email',
  '  grant   --email <email> --organization-id <uuid> [--role owner]',
  '  transfer-owner --organization-id <uuid> --to <email>   (MUT-834: the co-owner becomes the main owner, at once)',
  `          --role owner: a co-owner of a Business profile someone created (MUT-373; at most ${MAX_PROFILE_OWNERS} owners); prints the note for both partners`,
  '  revoke  --email <email> --organization-id <uuid>',
  '  rotate  --email <email> [--valid-hours <1-720>] [--lock]',
  '          prints a new setup link; their current password keeps working until they use it.',
  '          --lock (a suspected takeover): the current password stops working and every session is signed out now',
  '  disable --email <email>',
  '  enable  --email <email>',
  '  revoke-sessions --email <email>',
  '  two-factor-reset --email <email>   (MUT-710: after checking who they are; turns two-step sign-in off, signs them out, mails a notice)',
  '  site-leads [--since YYYY-MM-DD]   (MUT-2268: npm run leads:week; the weekly Pulse line: site-attributed sign-ups since the day (default: the last 7 days), then the counts by page, language and source)',
  '  two-factor-coverage   (MUT-1151: npm run two-factor:coverage; owners of issuing profiles with two-step sign-in off; must print nobody before the issuing gate goes on)',
  '  security-incidents [--open]   (MUT-1151: npm run security:incidents; the incident register, newest first)',
  '  security-incident-close --id <uuid> --note <what was found and done>   (MUT-1151: npm run security:incident-close; closes one; docs/operations/incident-procedure.md)',
  '  terms   lists every user with the terms version they last accepted and the client release that showed it, flagging who is behind the current terms',
  '  firm-enable  --organization-id <uuid> [--owner <email>[,<email>]]',
  '          a team on (MUT-960): an owned Business profile needs no --owner (its owner gets team_access); an operator firm needs at least one member',
  '  firm-disable --organization-id <uuid>   (an owned profile\'s owner loses team_access)',
  '  billing-grant  (--email <email> | --organization-id <uuid>) --tier SOLO|BUSINESS|FIRM|FREELANCER|ACCOUNTANT --reason <text> [--expires <ISO date-time>]',
  '                 [--cohort <slug> [--accountant <email>] [--watch-consent]]   a pilot (MUT-752): a person only, ends in 60 days unless --expires;',
  '                 --watch-consent records the tester\'s yes to watched sessions (MUT-777)',
  '          covers the person\'s own profiles, or one profile (MUT-358); a pilot user gets one until their Stripe subscription is linked',
  '  billing-allowance --grant-id <uuid> --documents-per-month <n|none>   (also --documents-per-month on billing-grant with --cohort)',
  '  billing-revoke --grant-id <uuid>',
  '  billing-grants [--email <email> | --organization-id <uuid>] [--active]',
  '  billing-link   --customer cus_… --email <email> [--currency ILS|USD]   (currency only for a customer the server has not seen yet)',
  '  billing-unlinked   (Stripe customers not yet matched to a person)',
  '  billing-reconcile  (MUT-360: re-read every Stripe subscription now, as the nightly job does)',
  '  billing-status   --email <email> | --user-id <uuid>   (their Stripe mirror, and each profile with and without grants)',
  '  billing-uncovered  (MUT-361: profiles the lapse gate holds read-only or locked, with their active people; run before turning BILLING_GATE on)',
  '  billing-trial-mail [--dry-run]   (MUT-419: npm run billing:trial-mail; the daily job does the same)',
  '  billing-pilot-end-mail [--dry-run]   (MUT-1104: npm run billing:pilot-end-mail; the daily job does the same)',
  '  billing-renewal-mail [--dry-run] (MUT-525: npm run billing:renewal-mail; the daily job does the same)',
  '  billing-card-failed-mail [--dry-run] (MUT-533: npm run billing:card-failed-mail; the hourly job does the same)',
  '  billing-comeback-mail [--dry-run] (MUT-534: npm run billing:comeback-mail; the daily job does the same)',
  '  billing-monthly-summary-mail [--dry-run] (MUT-535: npm run billing:monthly-summary-mail; the job does the same on days 1-7)',
  '          mails each person in days 11-30 of an unpaid trial the reminder for their stage, once per stage;',
  '          --dry-run: lists who would get what (and why others are skipped), and mails nothing',
  '  accounts-purge [--dry-run]   (MUT-333: npm run accounts:purge; the hourly job does the same)',
  '          deletes every closed account whose 30 days of grace ran out (at most 25 a run);',
  '          --dry-run: lists each one with what would be deleted, passed on or left, and changes nothing',
  '  signup-reviews [--approve <email> | --decline <email>]   (MUT-367: npm run signups:review)',
  '          with neither: every self-service signup waiting for review, oldest first, with its domain and why it waits',
  '          --approve: the account opens, its 14-day trial starts now, and the person is mailed',
  '          --decline: the empty account and its personal profile are deleted, and the person is mailed',
  '  release-pending-signups [--apply]   (MUT-737: npm run signups:release; before OPEN_SIGNUP goes on, with STARTER_PLAN on)',
  '          with no flag: every signup still waiting for review (dry run, nothing changes)',
  '          --apply: each opens on Starter (no trial) and gets the \'your account is ready\' mail once; exit 1 if any failed (re-run: only undecided ones are released)',
  '  feature-grant  --email <email> --feature <name>   (MUT-433: turn a per-user flag on; every flag is off until granted)',
  '  feature-revoke --email <email> --feature <name>   (off at once: seen on their very next request)',
  '  feature-list   --feature <name>   (who holds it now, oldest grant first)',
  `          features: ${FEATURES.join(', ')} (server/src/features.ts)`,
  '  operator-grant  --email <email>   (MUT-459: the portal\'s operator console; the person must be active and hold a passkey)',
  '  operator-revoke --email <email>   (refused on their very next operator request)',
  '  accountant-create --email <email> --name <display name> --currency ILS|USD|EUR --timezone <IANA> [--locale en|ar] [--valid-hours <1-720>] [--create-limit <1-1000>] [--lookup-limit <1-1000>] [--marketing-email on|off]',
  '          (MUT-762: a new person, approved at once to create customers; prints the one-time setup link. Limits per UTC day, default 50 and 100)',
  '  attachments-scan-report   (MUT-56: npm run attachments:scan-report; stored files per malware-scan state: the proof every pilot file was scanned)',
  '  attachments-rescan --kind attachment|expense_receipt|income_invoice --id <uuid>   (a FAILED file goes back to PENDING; the sweep scans it within a minute)',
  '  push-test <email>   (MUT-1251: one test push to every phone of theirs; prints one line per phone, never a token)',
  'MUTABA3A_ADMIN_TOKEN is read from the environment.',
].join('\n');

const SHOWN_ONCE = 'Setup link — shown once; send it to the person over a secure channel.';

export interface UserSummary {
  id: string;
  email: string;
  locale: string;
  status: string;
}

export class CliError extends Error {}

export async function runUsersCommand(argv: string[], deps: UsersCliDeps): Promise<number> {
  const [command, ...rest] = argv;
  if (!isCommand(command)) {
    deps.err(USAGE);
    return 2;
  }
  let values: Record<string, string | boolean | undefined>;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args: rest,
      // MUT-1251: `push-test <email>` takes the address bare; every other command refuses a stray argument below.
      allowPositionals: true,
      options: {
        url: { type: 'string' },
        email: { type: 'string' },
        name: { type: 'string' },
        'organization-id': { type: 'string' },
        locale: { type: 'string' },
        currency: { type: 'string' },
        timezone: { type: 'string' },
        'valid-hours': { type: 'string' },
        lock: { type: 'boolean' },
        owner: { type: 'string' },
        role: { type: 'string' },
        to: { type: 'string' },
        tier: { type: 'string' },
        reason: { type: 'string' },
        expires: { type: 'string' },
        'grant-id': { type: 'string' },
        'documents-per-month': { type: 'string' },
        customer: { type: 'string' },
        active: { type: 'boolean' },
        approve: { type: 'string' },
        decline: { type: 'string' },
        'dry-run': { type: 'boolean' },
        apply: { type: 'boolean' },
        feature: { type: 'string' },
        cohort: { type: 'string' },
        accountant: { type: 'string' },
        'create-limit': { type: 'string' },
        'lookup-limit': { type: 'string' },
        // MUT-1151: the incident register.
        open: { type: 'boolean' },
        id: { type: 'string' },
        note: { type: 'string' },
        // MUT-2268: site-leads' first day.
        since: { type: 'string' },
        // MUT-2375: what the person said about marketing email, on create and accountant-create.
        'marketing-email': { type: 'string' },
      },
    }));
  } catch (e) {
    deps.err(`${(e as Error).message}\n${USAGE}`);
    return 2;
  }
  if (positionals.length > (command === 'push-test' ? 1 : 0)) {
    deps.err(`Unexpected argument: ${positionals.join(' ')}\n${USAGE}`);
    return 2;
  }

  try {
    if (!deps.token) throw new CliError('MUTABA3A_ADMIN_TOKEN is not set');
    const text = (name: string): string | undefined => {
      const value = values[name];
      return typeof value === 'string' && value !== '' ? value : undefined;
    };
    const client = adminClient(deps.fetch, text('url') ?? deps.url, deps.token);
    const need = (name: string): string => {
      const value = text(name);
      if (!value) throw new CliError(`--${name} is required`);
      return value;
    };
    await COMMAND_HANDLERS[command]({ client, need, optional: text, flag: (name) => values[name] === true, positional: positionals[0], out: deps.out });
    return 0;
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    deps.err(e.message);
    return 1;
  }
}

/** MUT-2268: what GET /admin/v1/acquisition/summary answers (counts only). */
interface SiteLeadsBucket {
  value: string;
  signups: number;
  documented: number;
  paying: number;
}
interface SiteLeadsSummary {
  line: string;
  pages: SiteLeadsBucket[];
  by: { ref_kind: SiteLeadsBucket[]; ai_source: SiteLeadsBucket[] };
}

export interface AdminClient {
  call<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>;
  userByEmail(email: string): Promise<UserSummary>;
}

/** Exported for seed-demo-account.ts (MUT-136), the admin-API half of seeding a local test account. */
export function adminClient(fetchFn: typeof fetch, baseUrl: string, token: string): AdminClient {
  const call = async <T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> => {
    const res = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-admin-token': token },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await res.json()) as T & { error?: { code: string; message: string } };
    if (!res.ok) throw new CliError(`${method} ${path.split('?')[0]} → ${res.status} ${json.error?.code}: ${json.error?.message}`);
    return json;
  };
  return {
    call,
    userByEmail: async (email) => {
      const { users } = await call<{ users: UserSummary[] }>('GET', `/admin/v1/users?email=${encodeURIComponent(email)}`);
      const [user] = users;
      if (!user) throw new CliError(`No user with email ${email}`);
      return user;
    },
  };
}

interface HandlerContext {
  client: AdminClient;
  need(name: string): string;
  optional(name: string): string | undefined;
  flag(name: string): boolean;
  /** MUT-1251: the one bare argument a command may take (`push-test <email>`). */
  positional: string | undefined;
  out(line: string): void;
}

/** MUT-235: what POST /admin/v1/users and …/setup-link return; the URL carries the token in its fragment. */
interface SetupLink {
  url: string;
  expiresAt: string;
}

/** --valid-hours, as a whole number of hours; the server enforces its 1–720 bounds. */
function validHours(optional: HandlerContext['optional']): number | undefined {
  const raw = optional('valid-hours');
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) throw new CliError('--valid-hours must be a whole number of hours');
  return Number(raw);
}

/** MUT-2375 (ADR-728): --marketing-email on|off, as the request's optional field. */
function marketingEmail(optional: HandlerContext['optional']): { marketingEmail?: boolean } {
  const raw = optional('marketing-email');
  if (raw === undefined) return {};
  if (raw !== 'on' && raw !== 'off') throw new CliError('--marketing-email must be on or off');
  return { marketingEmail: raw === 'on' };
}

function printSetupLink(out: HandlerContext['out'], link: SetupLink): void {
  out('');
  out(`${SHOWN_ONCE} Valid until ${link.expiresAt} (UTC).`);
  out(link.url);
}

/** MUT-300: the organization fields the firm verbs print. */
interface FirmOrganization {
  id: string;
  name: string;
}

const FIRM_HANDLERS: Record<Extract<Command, `firm-${string}`>, (ctx: HandlerContext) => Promise<void>> = {
  'firm-enable': async ({ client, need, optional, out }) => {
    const emails = (optional('owner') ?? '').split(',').map((e) => e.trim()).filter(Boolean);
    const ownerUserIds = [];
    for (const email of emails) ownerUserIds.push((await client.userByEmail(email)).id);
    const organizationId = need('organization-id');
    const body = { firmEnabled: true, ...(ownerUserIds.length > 0 ? { ownerUserIds } : {}) };
    const { organization } = await client.call<{ organization: FirmOrganization }>('PATCH', `/admin/v1/organizations/${organizationId}`, body);
    out(`${organization.id} ${organization.name}: team on`);
  },
  'firm-disable': async ({ client, need, out }) => {
    const { organization } = await client.call<{ organization: FirmOrganization }>('PATCH', `/admin/v1/organizations/${need('organization-id')}`, { firmEnabled: false });
    out(`${organization.id} ${organization.name}: team off`);
  },
};

/** MUT-358: the operator's billing levers (routes/admin-billing.ts). */
interface GrantRow {
  id: string;
  userId: string | null;
  organizationId: string | null;
  tier: string;
  reason: string;
  expiresAt: string | null;
  revokedAt: string | null;
  cohort?: string | null;
  documentsPerMonth?: number | null;
}

/** MUT-1275: `--documents-per-month`: a whole number, or `none` to go back to the plan's cap. */
function allowanceOf(value: string): number | null {
  if (value === 'none') return null;
  if (!/^[0-9]+$/.test(value)) throw new CliError('--documents-per-month is a whole number, or none');
  return Number(value);
}

interface BillingAccountRow {
  stripeCustomerId: string;
  userId: string | null;
  country: string | null;
  currency: string;
  createdAt: string;
}

function describeGrant(g: GrantRow): string {
  const target = g.userId ? `person ${g.userId}` : `profile ${g.organizationId}`;
  const state = g.revokedAt ? `revoked ${g.revokedAt}` : g.expiresAt ? `until ${g.expiresAt}` : 'no expiry';
  const pilot = g.cohort ? ` pilot ${g.cohort}${g.documentsPerMonth ? ` (${g.documentsPerMonth} documents a month)` : ''}` : '';
  return `${g.id} ${g.tier}${pilot} for ${target} (${state}): ${g.reason}`;
}

/** MUT-373 (DR8): what the operator sends both partners when a profile becomes shared, in both languages. */
export function partnerNote(profileName: string): string[] {
  return [
    '',
    'Send this to both partners:',
    `EN: ${profileName} is now shared. You both own it fully: income, clients, payments, expenses and its settings. Each of your personal profiles stays private.`,
    `AR: ${profileName} أصبح مشتركًا. يملكه كلٌّ منكما بالكامل: الدخل والزبائن والدفعات والمصاريف والإعدادات. ويبقى ملفّ كلٍّ منكما الشخصي خاصًّا به.`,
  ];
}

/** MUT-459 (ADR-212): operators of the portal's console. Only the admin token grants it; the server checks the passkey. */
const OPERATOR_HANDLERS: Record<Extract<Command, `operator-${string}`>, (ctx: HandlerContext) => Promise<void>> = {
  'operator-grant': async ({ client, need, out }) => {
    const user = await client.userByEmail(need('email'));
    const { changed } = await client.call<{ changed: boolean }>('PUT', `/admin/v1/users/${user.id}/operator`);
    out(`${changed ? 'operator' : 'already an operator'}: ${user.id} (${user.email})`);
  },
  'operator-revoke': async ({ client, need, out }) => {
    const user = await client.userByEmail(need('email'));
    const { changed } = await client.call<{ changed: boolean }>('DELETE', `/admin/v1/users/${user.id}/operator`);
    out(`${changed ? 'no longer an operator' : 'not an operator'}: ${user.id} (${user.email})`);
  },
};

/** MUT-433 (ADR-196): per-user feature flags; the server checks the name (422 for an unknown one). */
const ATTACHMENT_HANDLERS: Record<Extract<Command, `attachments-${string}`>, (ctx: HandlerContext) => Promise<void>> = {
  'attachments-scan-report': async ({ client, out }) => {
    const report = await client.call<{ attachments: Record<string, number>; expenseReceipts: Record<string, number>; incomeInvoices?: Record<string, number> }>('GET', '/admin/v1/attachments/scan-report');
    for (const [table, counts] of Object.entries(report)) out(`${table}  PENDING ${counts.PENDING}  CLEAN ${counts.CLEAN}  INFECTED ${counts.INFECTED}  FAILED ${counts.FAILED}`);
    const pending = report.attachments.PENDING! + report.expenseReceipts.PENDING! + (report.incomeInvoices?.PENDING ?? 0);
    out(pending === 0 ? 'every stored file has been scanned' : `${pending} still waiting to be scanned`);
  },
  'attachments-rescan': async ({ client, need, out }) => {
    const kind = need('kind');
    if (kind !== 'attachment' && kind !== 'expense_receipt' && kind !== 'income_invoice') throw new CliError('--kind is attachment, expense_receipt or income_invoice');
    await client.call('POST', '/admin/v1/attachments/rescan', { kind, id: need('id') });
    out(`${kind} ${need('id')}: back to PENDING`);
  },
};

const FEATURE_HANDLERS: Record<Extract<Command, `feature-${string}`>, (ctx: HandlerContext) => Promise<void>> = {
  'feature-grant': async ({ client, need, out }) => {
    const feature = need('feature');
    const user = await client.userByEmail(need('email'));
    const { granted } = await client.call<{ granted: boolean }>('PUT', `/admin/v1/users/${user.id}/features/${encodeURIComponent(feature)}`);
    out(`${granted ? 'granted' : 'already on'}: ${feature} for ${user.id} (${user.email})`);
  },
  'feature-revoke': async ({ client, need, out }) => {
    const feature = need('feature');
    const user = await client.userByEmail(need('email'));
    const { revoked } = await client.call<{ revoked: boolean }>('DELETE', `/admin/v1/users/${user.id}/features/${encodeURIComponent(feature)}`);
    out(`${revoked ? 'revoked' : 'already off'}: ${feature} for ${user.id} (${user.email})`);
  },
  'feature-list': async ({ client, need, out }) => {
    const feature = need('feature');
    const { holders } = await client.call<{ holders: { userId: string; email: string; grantedAt: string }[] }>('GET', `/admin/v1/features/${encodeURIComponent(feature)}`);
    if (holders.length === 0) out(`no one holds ${feature}`);
    for (const h of holders) out(`${h.userId}  ${h.email}  ${h.grantedAt}`);
  },
};

const BILLING_HANDLERS: Record<Extract<Command, `billing-${string}`>, (ctx: HandlerContext) => Promise<void>> = {
  'billing-grant': async ({ client, need, optional, flag, out }) => {
    const email = optional('email');
    const organizationId = optional('organization-id');
    if ((email === undefined) === (organizationId === undefined)) throw new CliError('give exactly one of --email and --organization-id');
    const expires = optional('expires');
    const cohort = optional('cohort');
    const accountant = optional('accountant');
    if (accountant !== undefined && cohort === undefined) throw new CliError('--accountant names a pilot\'s referring accountant: give --cohort too');
    const watchConsent = flag('watch-consent');
    if (watchConsent && cohort === undefined) throw new CliError('--watch-consent is a pilot tester\'s yes: give --cohort too');
    const allowance = optional('documents-per-month');
    if (allowance !== undefined && cohort === undefined) throw new CliError('--documents-per-month is a pilot\'s allowance: give --cohort too');
    const target = email ? { userId: (await client.userByEmail(email)).id } : { organizationId };
    const pilot = {
      ...(allowance !== undefined ? { documentsPerMonth: allowanceOf(allowance) ?? undefined } : {}),
      ...(cohort !== undefined ? { cohort } : {}),
      ...(accountant !== undefined ? { referredByUserId: (await client.userByEmail(accountant)).id } : {}),
      ...(watchConsent ? { watchConsent: true } : {}),
    };
    const grant = await client.call<GrantRow>('POST', '/admin/v1/billing/grants', { ...target, tier: need('tier'), reason: need('reason'), ...(expires ? { expiresAt: expires } : {}), ...pilot });
    out(`granted: ${describeGrant(grant)}`);
  },
  'billing-allowance': async ({ client, need, out }) => {
    const grant = await client.call<GrantRow>('PATCH', `/admin/v1/billing/grants/${need('grant-id')}`, { documentsPerMonth: allowanceOf(need('documents-per-month')) });
    out(`updated: ${describeGrant(grant)}`);
  },
  'billing-revoke': async ({ client, need, out }) => {
    const { grant, revoked } = await client.call<{ grant: GrantRow; revoked: boolean }>('DELETE', `/admin/v1/billing/grants/${need('grant-id')}`);
    out(revoked ? `revoked: ${describeGrant(grant)}` : `already revoked: ${describeGrant(grant)}`);
  },
  'billing-grants': async ({ client, optional, flag, out }) => {
    const email = optional('email');
    const params = new URLSearchParams();
    if (email) params.set('userId', (await client.userByEmail(email)).id);
    const organizationId = optional('organization-id');
    if (organizationId) params.set('organizationId', organizationId);
    if (flag('active')) params.set('active', 'true');
    const query = params.size > 0 ? `?${params.toString()}` : '';
    const { grants } = await client.call<{ grants: GrantRow[] }>('GET', `/admin/v1/billing/grants${query}`);
    for (const g of grants) out(describeGrant(g));
    if (grants.length === 0) out('no grants');
  },
  'billing-link': async ({ client, need, optional, out }) => {
    const user = await client.userByEmail(need('email'));
    const currency = optional('currency');
    const { account, linked } = await client.call<{ account: BillingAccountRow; linked: boolean }>('POST', '/admin/v1/billing/accounts/link', {
      stripeCustomerId: need('customer'),
      userId: user.id,
      ...(currency ? { currency } : {}),
    });
    out(`${account.stripeCustomerId} ${linked ? 'linked to' : 'was already linked to'} ${user.email} (${account.currency})`);
  },
  'billing-unlinked': async ({ client, out }) => {
    const { accounts } = await client.call<{ accounts: BillingAccountRow[] }>('GET', '/admin/v1/billing/accounts?linked=false');
    for (const a of accounts) out(`${a.stripeCustomerId} ${a.currency}${a.country ? ` ${a.country}` : ''}: seen ${a.createdAt}`);
    if (accounts.length === 0) out('every Stripe customer is linked');
  },
  'billing-reconcile': async ({ client, out }) => {
    const s = await client.call<{ checked: number; changed: number; unlinked: number; pruned: number; errors: { subscriptionId: string | null; code: string }[] }>(
      'POST',
      '/admin/v1/billing/stripe/reconcile',
    );
    out(`checked ${s.checked}, changed ${s.changed}, unlinked ${s.unlinked}, pruned ${s.pruned}`);
    for (const e of s.errors) out(`  ${e.subscriptionId ?? '(listing)'}: ${e.code}`);
  },
  'billing-status': async ({ client, need, optional, out }) => {
    const email = optional('email');
    const query = email ? `email=${encodeURIComponent(email)}` : `userId=${encodeURIComponent(need('user-id'))}`;
    type Entitlement = { state: string; source: string };
    const s = await client.call<{
      user: { id: string; email: string };
      accounts: { stripeCustomerId: string; currency: string; country: string | null }[];
      subscriptions: { stripeSubscriptionId: string; tier: string; status: string; currentPeriodEnd: string; cancelAtPeriodEnd: boolean; priceLookupKey: string | null; payerUserId: string | null }[];
      profiles: { name: string; billing: Entitlement; billingWithoutGrants: Entitlement; pilotGraceUntil?: string | null }[];
      countryCheck: { stripeCustomerId: string; country: string | null; taxIds: number | null; flagged: boolean | null }[];
    }>('GET', `/admin/v1/billing/status?${query}`);
    out(`${s.user.email} (${s.user.id})`);
    if (s.accounts.length === 0) out('  no Stripe customer linked');
    for (const a of s.accounts) out(`  customer ${a.stripeCustomerId} ${a.currency}${a.country ? ` ${a.country}` : ''}`);
    if (s.subscriptions.length === 0) out('  no subscription');
    for (const sub of s.subscriptions) {
      const extras = [sub.cancelAtPeriodEnd ? 'cancels at period end' : null, sub.priceLookupKey, sub.payerUserId === null ? 'payer not linked' : sub.payerUserId !== s.user.id ? 'paid by someone else' : null].filter(Boolean);
      out(`  subscription ${sub.stripeSubscriptionId} ${sub.tier} ${sub.status} until ${sub.currentPeriodEnd.slice(0, 10)}${extras.length > 0 ? ` (${extras.join(', ')})` : ''}`);
    }
    // MUT-1102 (ADR-388): the pilot grace goes out as OPERATOR; name it here, with the day it ends.
    const sourceOf = (p: (typeof s.profiles)[number]) => (p.pilotGraceUntil ? `PILOT_GRACE until ${p.pilotGraceUntil}` : p.billing.source);
    for (const p of s.profiles) out(`  profile ${p.name}: now ${p.billing.state} ${sourceOf(p)} · without grants ${p.billingWithoutGrants.state} ${p.billingWithoutGrants.source}`);
    // MUT-362 (eng review D9): a consumer may have paid from a country not open to consumers.
    for (const check of s.countryCheck) {
      if (check.flagged) out(`  CHECK ${check.stripeCustomerId}: billed in ${check.country}, not open to consumers, and no tax ID — confirm it is a business`);
      else if (check.flagged === null && check.country !== null) out(`  ${check.stripeCustomerId}: couldn't ask Stripe for tax IDs; country check skipped`);
    }
  },
  // MUT-419: today's trial reminders, or (--dry-run) who they would mail and why the others are skipped.
  'billing-trial-mail': async ({ client, flag, out }) => {
    const dryRun = flag('dry-run');
    type Row = { email: string; stage: string; action: 'send' | 'skip'; skip: string | null; outcome: string | null };
    type CardSummary = { due: number; sent: number; duplicate: number; notSent: number; incomplete: boolean; skipped: Record<string, number> };
    type Summary = { due: number; sent: number; duplicate: number; notSent: number; incomplete: boolean; skipped: { paying: number; covered: number; otherProfiles: number; suppressed: number; gateOff: number }; cardTrial: CardSummary | null };
    type CardRow = { email: string; stripeSubscriptionId: string; stage: string; action: 'send' | 'skip'; skip: string | null; outcome: string | null };
    const { summary: s, rows, cardTrialRows } = await client.call<{ summary: Summary; rows: Row[]; cardTrialRows: CardRow[] }>('POST', '/admin/v1/billing/trial-mail', { dryRun });
    // MUT-1356: the card trial's reminders, sent first in the same run.
    for (const r of cardTrialRows) out(`${r.action === 'skip' ? `skip (${r.skip})` : dryRun ? 'would send' : r.outcome}  card-trial ${r.stage}  ${r.stripeSubscriptionId}  ${r.email}`);
    if (s.cardTrial) {
      const c = s.cardTrial;
      const cardSkipped = `skipped ${Object.entries(c.skipped).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ') || 'none'}`;
      out(dryRun ? `Card trials: ${c.due} would be mailed; ${cardSkipped}.` : `Card trials: sent ${c.sent}, already sent ${c.duplicate}, not sent ${c.notSent}; ${cardSkipped}.`);
    }
    for (const r of rows) out(`${r.action === 'skip' ? `skip (${r.skip})` : dryRun ? 'would send' : r.outcome}  ${r.stage}  ${r.email}`);
    const k = s.skipped;
    const skipped = `skipped ${k.paying} paying, ${k.covered} covered, ${k.otherProfiles} with other profiles, ${k.suppressed} suppressed, ${k.gateOff} gate off.`;
    if (s.incomplete || s.cardTrial?.incomplete) out('Stopped at its time budget; run it again to continue.');
    out(dryRun ? `Dry run: ${s.due} would be mailed; ${skipped}` : `Sent ${s.sent}, already sent ${s.duplicate}, not sent ${s.notSent}; ${skipped}`);
  },
  // MUT-1104: today's pilot-end mails, or (--dry-run) who they would mail and why the others are skipped.
  'billing-pilot-end-mail': async ({ client, flag, out }) => {
    const dryRun = flag('dry-run');
    type Row = { email: string; role: string; stage: string | null; action: 'send' | 'skip'; skip: string | null; outcome: string | null };
    type Summary = { due: number; sent: number; duplicate: number; notSent: number; incomplete: boolean; skipped: Record<string, number> };
    const { summary: s, rows } = await client.call<{ summary: Summary; rows: Row[] }>('POST', '/admin/v1/billing/pilot-end', { dryRun });
    for (const r of rows) out(`${r.action === 'skip' ? `skip (${r.skip})` : dryRun ? 'would send' : r.outcome}  ${r.stage ?? '-'}  ${r.role}  ${r.email}`);
    const skipped = `skipped ${Object.entries(s.skipped).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ') || 'none'}.`;
    if (s.incomplete) out('Stopped at its time budget; run it again to continue.');
    out(dryRun ? `Dry run: ${s.due} would be mailed; ${skipped}` : `Sent ${s.sent}, already sent ${s.duplicate}, not sent ${s.notSent}; ${skipped}`);
  },
  // MUT-525 (DD8): today's launch-offer renewal notices, or (--dry-run) who they would mail and why the others are skipped.
  'billing-renewal-mail': async ({ client, flag, out }) => {
    const dryRun = flag('dry-run');
    type Row = { email: string; stripeSubscriptionId: string; renewsAt: string; action: 'send' | 'skip'; skip: string | null; outcome: string | null };
    type Summary = { due: number; sent: number; duplicate: number; notSent: number; incomplete: boolean; skipped: Record<string, number> };
    const { summary: s, rows } = await client.call<{ summary: Summary; rows: Row[] }>('POST', '/admin/v1/billing/renewal-mail', { dryRun });
    for (const r of rows) out(`${r.action === 'skip' ? `skip (${r.skip})` : dryRun ? 'would send' : r.outcome}  ${r.renewsAt.slice(0, 10)}  ${r.stripeSubscriptionId}  ${r.email}`);
    const skipped = `skipped ${Object.entries(s.skipped).map(([k, n]) => `${n} ${k}`).join(', ')}.`;
    if (s.incomplete) out('Stopped at its time budget; run it again to continue.');
    out(dryRun ? `Dry run: ${s.due} would be mailed; ${skipped}` : `Sent ${s.sent}, already sent ${s.duplicate}, not sent ${s.notSent}; ${skipped}`);
  },
  // MUT-533: this hour's failed-card mails, or (--dry-run) who they would mail.
  'billing-card-failed-mail': async ({ client, flag, out }) => {
    const dryRun = flag('dry-run');
    type Row = { email: string; stripeSubscriptionId: string; stage: string | null; action: 'send' | 'skip'; skip: string | null; outcome: string | null };
    type Summary = { due: number; sent: number; duplicate: number; notSent: number; incomplete: boolean; skipped: Record<string, number> };
    const { summary: s, rows } = await client.call<{ summary: Summary; rows: Row[] }>('POST', '/admin/v1/billing/card-failed-mail', { dryRun });
    for (const r of rows) out(`${r.action === 'skip' ? `skip (${r.skip})` : dryRun ? `would send ${r.stage}` : `${r.outcome} ${r.stage}`}  ${r.stripeSubscriptionId}  ${r.email}`);
    const skipped = `skipped ${Object.entries(s.skipped).map(([k, n]) => `${n} ${k}`).join(', ')}.`;
    if (s.incomplete) out('Stopped at its time budget; run it again to continue.');
    out(dryRun ? `Dry run: ${s.due} would be mailed; ${skipped}` : `Sent ${s.sent}, already sent ${s.duplicate}, not sent ${s.notSent}; ${skipped}`);
  },
  // MUT-534: today's come-back mails, or (--dry-run) who they would mail.
  'billing-monthly-summary-mail': async ({ client, flag, out }) => {
    const dryRun = flag('dry-run');
    type Row = { email: string; profiles: number; action: 'send' | 'skip'; skip: string | null; outcome: string | null };
    type Summary = { month: string; due: number; sent: number; duplicate: number; notSent: number; failed: number; incomplete: boolean; skipped: Record<string, number> };
    const { summary: s, rows } = await client.call<{ summary: Summary; rows: Row[] }>('POST', '/admin/v1/billing/monthly-summary-mail', { dryRun });
    for (const r of rows) out(`${r.action === 'skip' ? `skip (${r.skip})` : dryRun ? `would send ${r.profiles} profile(s)` : `${r.outcome} ${r.profiles} profile(s)`}  ${r.email}`);
    const skipped = `skipped ${Object.entries(s.skipped).map(([k, n]) => `${n} ${k}`).join(', ')}.`;
    if (s.incomplete) out('Stopped at its send or time budget, or the mail cap; the next day\'s run (or this command again) continues.');
    out(dryRun ? `${s.month}: dry run, nothing sent: ${s.due} would be mailed (figures without posting due installments); ${skipped}` : `${s.month}: sent ${s.sent}, already sent ${s.duplicate}, not sent ${s.notSent}, failed ${s.failed}; ${skipped}`);
  },
  'billing-comeback-mail': async ({ client, flag, out }) => {
    const dryRun = flag('dry-run');
    type Row = { email: string; stripeSubscriptionId: string; stage: string | null; action: 'send' | 'skip'; skip: string | null; outcome: string | null };
    type Summary = { due: number; sent: number; duplicate: number; notSent: number; incomplete: boolean; skipped: Record<string, number> };
    const { summary: s, rows } = await client.call<{ summary: Summary; rows: Row[] }>('POST', '/admin/v1/billing/comeback-mail', { dryRun });
    for (const r of rows) out(`${r.action === 'skip' ? `skip (${r.skip})` : dryRun ? `would send ${r.stage}` : `${r.outcome} ${r.stage}`}  ${r.stripeSubscriptionId}  ${r.email}`);
    const skipped = `skipped ${Object.entries(s.skipped).map(([k, n]) => `${n} ${k}`).join(', ')}.`;
    if (s.incomplete) out('Stopped at its time budget; run it again to continue.');
    out(dryRun ? `Dry run: ${s.due} would be mailed; ${skipped}` : `Sent ${s.sent}, already sent ${s.duplicate}, not sent ${s.notSent}; ${skipped}`);
  },
  // MUT-361 (comment 12278): before the gate goes live, nobody active may be held by it by mistake.
  'billing-uncovered': async ({ client, out }) => {
    const { profiles } = await client.call<{ profiles: { organizationId: string; name: string; billing: { state: string; source: string; until: string | null }; people: { userId: string; email: string }[] }[] }>('GET', '/admin/v1/billing/uncovered');
    if (profiles.length === 0) return out('Nobody active is held read-only or locked.');
    const bySource = new Map<string, number>();
    for (const p of profiles) {
      bySource.set(p.billing.source, (bySource.get(p.billing.source) ?? 0) + 1);
      out(`${p.billing.state} ${p.billing.source}${p.billing.until ? ` until ${p.billing.until}` : ''}  ${p.name} (${p.organizationId}): ${p.people.map((x) => x.email).join(', ')}`);
    }
    out(`${profiles.length} profile(s): ${[...bySource].map(([source, n]) => `${n} ${source}`).join(', ')}. NONE means nothing ever covered it: billing:grant each person.`);
  },
};

const COMMAND_HANDLERS: Record<Command, (ctx: HandlerContext) => Promise<void>> = {
  // MUT-333: the hard delete of closed accounts, or (--dry-run) what it would do now.
  'accounts-purge': async ({ client, flag, out }) => {
    const dryRun = flag('dry-run');
    type Row = { userId: string; outcome: string; reason: string | null; deleteProfileIds: string[]; transfers: { organizationId: string; toUserId: string }[]; leaveProfileIds: string[]; stripeCustomers: number };
    type Summary = { closing: number; due: number; purged: number; skipped: number; failed: number; storagePrefixesEmptied: number; storagePending: number; incomplete: boolean; issuingProfilesSwept?: number };
    const { summary: s, rows } = await client.call<{ summary: Summary; rows: Row[] }>('POST', '/admin/v1/accounts/purge', { dryRun });
    for (const r of rows) {
      const what = `delete ${r.deleteProfileIds.length} profile(s), pass ${r.transfers.length} to a co-owner, leave ${r.leaveProfileIds.length}, ${r.stripeCustomers} Stripe customer(s)`;
      out(`${r.reason ? `${r.outcome} (${r.reason})` : r.outcome}  ${r.userId}  ${r.reason ? '' : what}`.trimEnd());
    }
    if (s.incomplete) out('Stopped at its cap or time budget; run it again to continue.');
    out(`${s.closing} closing, ${s.due} due. ${dryRun ? `Dry run: ${s.purged} would be deleted.` : `Deleted ${s.purged}, skipped ${s.skipped}, failed ${s.failed}; bucket prefixes emptied ${s.storagePrefixesEmptied}, still queued ${s.storagePending}; closed profiles' issued documents deleted after 7 years: ${s.issuingProfilesSwept ?? 0}.`}`);
  },
  create: async ({ client, need, optional, out }) => {
    const locale = optional('locale');
    const organizationId = optional('organization-id');
    const defaultCurrency = optional('currency');
    const timezone = optional('timezone');
    const setupLinkValidHours = validHours(optional);
    const created = await client.call<{
      user: UserSummary;
      memberships: { organizationId: string }[];
      personalProfile: { id: string; name: string };
      setupLink: SetupLink;
    }>('POST', '/admin/v1/users', {
      email: need('email'),
      displayName: need('name'),
      ...(organizationId ? { organizationId } : {}),
      ...(defaultCurrency ? { defaultCurrency } : {}),
      ...(timezone ? { timezone } : {}),
      ...(locale ? { locale } : {}),
      ...(setupLinkValidHours === undefined ? {} : { setupLinkValidHours }),
      ...marketingEmail(optional),
    });
    out(`user ${created.user.id} ${created.user.email} (${created.user.locale})`);
    out(`personal ${created.personalProfile.id} ${created.personalProfile.name}`);
    for (const m of created.memberships) out(`membership ${m.organizationId}`);
    printSetupLink(out, created.setupLink);
  },
  grant: async ({ client, need, optional, out }) => {
    const role = optional('role');
    if (role !== undefined && role !== 'owner') throw new CliError('--role takes only "owner" (a co-owner of a Business profile; MUT-373)');
    const user = await client.userByEmail(need('email'));
    const organizationId = need('organization-id');
    const { created } = await client.call<{ created: boolean }>('POST', `/admin/v1/users/${user.id}/memberships`, { organizationId, ...(role ? { role: 'OWNER' } : {}) });
    if (!role) {
      out(`${user.email} → ${organizationId}: ${created ? 'access granted' : 'already had access'}`);
      return;
    }
    out(`${user.email} → ${organizationId}: ${created ? 'co-owner added' : 'already a co-owner'}`);
    if (created) {
      // MUT-373 (design review DR8): the app says nothing when a profile appears, so the operator tells both partners.
      const { organization } = await client.call<{ organization: { name: string } }>('GET', `/admin/v1/organizations/${organizationId}`);
      for (const line of partnerNote(organization.name)) out(line);
    }
  },
  // MUT-834: the main owner leaves or is gone; the co-owner takes the profile (and its billing) over at once.
  'transfer-owner': async ({ client, need, out }) => {
    const organizationId = need('organization-id');
    const user = await client.userByEmail(need('to'));
    const { fromUserId } = await client.call<{ fromUserId: string }>('POST', `/admin/v1/organizations/${organizationId}/handover`, { toUserId: user.id });
    out(`${organizationId}: ${user.email} is now the main owner (was ${fromUserId}; they stay a co-owner and may leave)`);
  },
  revoke: async ({ client, need, out }) => {
    const user = await client.userByEmail(need('email'));
    const organizationId = need('organization-id');
    const { removed } = await client.call<{ removed: boolean }>('DELETE', `/admin/v1/users/${user.id}/memberships/${organizationId}`);
    out(`${user.email} → ${organizationId}: ${removed ? 'access removed' : 'had no access'}`);
  },
  rotate: async ({ client, need, optional, flag, out }) => {
    const user = await client.userByEmail(need('email'));
    const hours = validHours(optional);
    const issued = await client.call<{ setupLink: SetupLink; lock: boolean }>('POST', `/admin/v1/users/${user.id}/setup-link`, {
      ...(hours === undefined ? {} : { validHours: hours }),
      lock: flag('lock'),
    });
    const { setupLink } = issued;
    out(`setup link issued for ${user.email}`);
    // From the server's answer, not the flag: the message must say what actually happened.
    out(issued.lock ? 'Their password no longer works and every session is signed out.' : 'Their current password keeps working until they use this link.');
    printSetupLink(out, setupLink);
  },
  disable: async (ctx) => setStatus(ctx, 'disable'),
  enable: async (ctx) => setStatus(ctx, 'enable'),
  // MUT-324 T1: who hasn't accepted the current terms (someone on the phone only is never asked until MUT-344).
  terms: async ({ client, out }) => {
    const report = await client.call<{
      current: string;
      users: Array<{ email: string; status: string; latestVersion: string | null; clientRelease: string | null; accepted: boolean }>;
    }>('GET', '/admin/v1/terms-acceptance');
    out(`current terms ${report.current}`);
    // MUT-354: the client release that showed the latest accepted version, - when none was recorded
    for (const u of report.users) out(`${u.email}  ${u.status}  ${u.latestVersion ?? 'never'}  ${u.clientRelease ?? '-'}  ${u.accepted ? 'ok' : 'BEHIND'}`);
    const active = report.users.filter((u) => u.status === 'ACTIVE');
    out(`${active.filter((u) => !u.accepted).length} of ${active.length} active users behind the current terms`);
  },
  'revoke-sessions': async ({ client, need, out }) => {
    const user = await client.userByEmail(need('email'));
    const { revoked } = await client.call<{ revoked: number }>('POST', `/admin/v1/users/${user.id}/sessions/revoke`);
    out(`${user.email}: ${revoked} ${revoked === 1 ? 'session' : 'sessions'} revoked`);
  },
  'site-leads': async ({ client, optional, out }) => {
    const since = optional('since');
    const summary = await client.call<SiteLeadsSummary>('GET', `/admin/v1/acquisition/summary${since ? `?since=${encodeURIComponent(since)}` : ''}`);
    out(summary.line);
    for (const [label, buckets] of [['page', summary.pages], ['source', summary.by.ref_kind], ['assistant', summary.by.ai_source]] as const) {
      for (const b of buckets) out(`  ${label.padEnd(9)} ${b.value.padEnd(16)} ${b.signups}  (first document ${b.documented}, paying ${b.paying})`);
    }
  },
  'two-factor-coverage': async ({ client, out }) => {
    const { people } = await client.call<{ people: { userId: string; email: string }[] }>('GET', '/admin/v1/two-factor/coverage');
    if (people.length === 0) out('every owner of an issuing profile has two-step sign-in on');
    for (const p of people) out(`${p.userId}  ${p.email}`);
  },
  'security-incidents': async ({ client, flag, out }) => {
    const { incidents } = await client.call<{ incidents: { id: string; kind: string; severity: string; openedAt: string; closedAt: string | null; details: Record<string, unknown> }[] }>('GET', `/admin/v1/security-incidents${flag('open') ? '?open=true' : ''}`);
    if (incidents.length === 0) out(flag('open') ? 'no open incidents' : 'no incidents');
    for (const i of incidents) out(`${i.id}  ${i.severity.padEnd(6)}  ${i.kind}  opened ${i.openedAt}${i.closedAt ? `  closed ${i.closedAt}` : '  OPEN'}  ${JSON.stringify(i.details)}`);
  },
  'security-incident-close': async ({ client, need, out }) => {
    const closed = await client.call<{ id: string; closedAt: string }>('POST', `/admin/v1/security-incidents/${need('id')}/close`, { note: need('note') });
    out(`${closed.id}: closed ${closed.closedAt}`);
  },
  'two-factor-reset': async ({ client, need, out }) => {
    const user = await client.userByEmail(need('email'));
    const { revoked } = await client.call<{ revoked: number }>('DELETE', `/admin/v1/users/${user.id}/two-factor`);
    out(`${user.email}: two-step sign-in reset; ${revoked} ${revoked === 1 ? 'session' : 'sessions'} signed out`);
  },
  ...FIRM_HANDLERS,
  ...BILLING_HANDLERS,
  ...FEATURE_HANDLERS,
  ...ATTACHMENT_HANDLERS,
  ...OPERATOR_HANDLERS,
  'accountant-create': accountantCreate,
  'push-test': pushTest,
  'signup-reviews': signupReviews,
  'release-pending-signups': releasePendingSignups,
};


/** MUT-1251: what POST /admin/v1/users/{id}/push-test answers per phone; never a token. */
interface PushTestDevice {
  platform: string;
  environment: string;
  result: 'sent' | 'failed' | 'token_gone';
  errorCode?: string;
}

/** MUT-1251: what an FCM error code means for the operator, for the codes a misconfiguration or a lost phone gives. */
const PUSH_ERROR_HINTS: Readonly<Record<string, string>> = {
  PERMISSION_DENIED: 'the API\'s service account lacks the FCM role on the Firebase project',
  ACCESS_TOKEN_UNAVAILABLE: 'Google gave the API no access token: check its service account or FCM_SERVICE_ACCOUNT_JSON',
  UNREGISTERED: 'the app was removed or its token rotated; the row is deleted',
  SENDER_ID_MISMATCH: 'the phone registered with another Firebase project',
  THIRD_PARTY_AUTH_ERROR: 'the APNs key in Firebase is missing or wrong',
  INVALID_ARGUMENT: 'FCM refused the message or the token',
  QUOTA_EXCEEDED: 'FCM\'s sending limit; try again later',
  UNAVAILABLE: 'FCM is unavailable; try again',
  INTERNAL: 'FCM failed; try again',
  SEND_ERROR: 'FCM never answered (network or timeout)',
};

function describePushDevice(d: PushTestDevice): string {
  const result = d.result === 'token_gone' ? 'token gone' : d.result;
  const hint = d.errorCode ? PUSH_ERROR_HINTS[d.errorCode] : undefined;
  return `  ${d.platform} ${d.environment}: ${result}${d.errorCode ? ` ${d.errorCode}` : ''}${hint ? ` (${hint})` : ''}`;
}

/** MUT-1251: `push:test <email>` (or --email): one test push to every phone of the person; one line per phone. */
async function pushTest({ client, optional, positional, out }: HandlerContext): Promise<void> {
  const email = positional ?? optional('email');
  if (!email) throw new CliError('push-test needs the person\'s email: push:test -- <email>');
  const user = await client.userByEmail(email);
  const answer = await client.call<{ sent: number; failed: number; removed: number; devices: PushTestDevice[] }>('POST', `/admin/v1/users/${user.id}/push-test`);
  out(`${user.email}: ${answer.devices.length} ${answer.devices.length === 1 ? 'phone' : 'phones'}`);
  for (const d of answer.devices) out(describePushDevice(d));
  out(`${answer.sent} sent, ${answer.failed} failed, ${answer.removed} removed`);
}

/** MUT-762: a whole number from 1 to 1000 (the server's own bound), or undefined when the flag is absent. */
function dailyLimit(optional: HandlerContext['optional'], name: string): number | undefined {
  const raw = optional(name);
  if (raw === undefined) return undefined;
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!(value >= 1 && value <= 1000)) throw new CliError(`--${name} must be a whole number from 1 to 1000`);
  return value;
}

/** MUT-762 (accountant channel): create the person, then approve them to create customers (the console's approval, by the admin token). */
async function accountantCreate({ client, need, optional, out }: HandlerContext): Promise<void> {
  const createLimitPerDay = dailyLimit(optional, 'create-limit');
  const lookupLimitPerDay = dailyLimit(optional, 'lookup-limit');
  const setupLinkValidHours = validHours(optional);
  const locale = optional('locale');
  const created = await client.call<{ user: UserSummary; personalProfile: { id: string; name: string }; setupLink: SetupLink }>('POST', '/admin/v1/users', {
    email: need('email'),
    displayName: need('name'),
    defaultCurrency: need('currency'),
    timezone: need('timezone'),
    ...(locale ? { locale } : {}),
    ...(setupLinkValidHours === undefined ? {} : { setupLinkValidHours }),
    ...marketingEmail(optional),
  });
  out(`user ${created.user.id} ${created.user.email} (${created.user.locale})`);
  out(`personal ${created.personalProfile.id} ${created.personalProfile.name}`);
  printSetupLink(out, created.setupLink);
  try {
    const approval = await client.call<{ createLimitPerDay: number | null; lookupLimitPerDay: number | null; defaults: { createLimitPerDay: number; lookupLimitPerDay: number } }>(
      'PUT',
      `/admin/v1/users/${created.user.id}/accountant-provisioning`,
      { createLimitPerDay: createLimitPerDay ?? null, lookupLimitPerDay: lookupLimitPerDay ?? null },
    );
    const create = approval.createLimitPerDay ?? approval.defaults.createLimitPerDay;
    const lookup = approval.lookupLimitPerDay ?? approval.defaults.lookupLimitPerDay;
    out(`approved to create customers: ${create} a day, ${lookup} address checks a day`);
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    throw new CliError(`account ${created.user.email} was created but not approved: ${e.message}. Approve it in the operator console.`);
  }
}

async function setStatus({ client, need, out }: HandlerContext, verb: 'disable' | 'enable'): Promise<void> {
  const target = await client.userByEmail(need('email'));
  const { user } = await client.call<{ user: UserSummary }>('POST', `/admin/v1/users/${target.id}/${verb}`);
  out(`${user.email} is now ${user.status}`);
}

/** MUT-367: what GET /admin/v1/signup-reviews returns per row. */
interface SignupReviewRow {
  userId: string | null;
  email: string | null;
  domain: string;
  classification: string;
  reasons: string[];
  createdAt: string;
}

/** MUT-367 (D17): lists the queue, or decides one signup by its address. */
async function signupReviews({ client, optional, out }: HandlerContext): Promise<void> {
  const approve = optional('approve');
  const decline = optional('decline');
  if (approve && decline) throw new CliError('Use --approve or --decline, not both');
  const email = approve ?? decline;
  if (email) {
    const user = await client.userByEmail(email);
    const verb = approve ? 'approve' : 'decline';
    const { mail } = await client.call<{ mail: string }>('POST', `/admin/v1/signup-reviews/${user.id}/${verb}`);
    const done = approve ? 'approved: the account is open and its trial started' : 'declined: the account and its profile were deleted';
    out(`${email} ${done} (mail: ${mail})`);
    return;
  }
  let cursor: string | null = null;
  let printed = 0;
  do {
    const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const page: { data: SignupReviewRow[]; nextCursor: string | null } = await client.call('GET', `/admin/v1/signup-reviews?state=pending${query}`);
    for (const r of page.data) out(`${r.email ?? '(deleted)'} — ${r.classification} ${r.reasons.join(', ')} — waiting since ${r.createdAt}`);
    printed += page.data.length;
    cursor = page.nextCursor;
  } while (cursor);
  out(printed === 0 ? 'no signups waiting for review' : `${printed} waiting. Decide one: npm run signups:review -- --approve <email> | --decline <email>`);
}

/** Every review still waiting, oldest first, across pages. */
async function pendingReviews(client: AdminClient): Promise<SignupReviewRow[]> {
  const rows: SignupReviewRow[] = [];
  let cursor: string | null = null;
  do {
    const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const page: { data: SignupReviewRow[]; nextCursor: string | null } = await client.call('GET', `/admin/v1/signup-reviews?state=pending${query}`);
    rows.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}

/**
 * MUT-737 (ADR-289, AC5): the one-off release before OPEN_SIGNUP goes on. Lists first (so a refusal never loops),
 * then releases each one through POST /admin/v1/signup-reviews/{userId}/release. Re-runnable: a released review is no
 * longer pending, and its mail is keyed per review.
 */
async function releasePendingSignups({ client, flag, out }: HandlerContext): Promise<void> {
  const rows = (await pendingReviews(client)).filter((r) => r.userId !== null);
  for (const r of rows) out(`${r.email ?? '(deleted)'} — ${r.classification} ${r.reasons.join(', ')} — waiting since ${r.createdAt}`);
  if (!flag('apply')) {
    out(`${rows.length} waiting; dry run, nothing changed. Release them: --apply`);
    return;
  }
  let released = 0;
  let failed = 0;
  for (const r of rows) {
    try {
      const { mail } = await client.call<{ mail: string }>('POST', `/admin/v1/signup-reviews/${r.userId}/release`);
      out(`${r.email} released on Starter (mail: ${mail})`);
      released++;
    } catch (e) {
      if (!(e instanceof CliError)) throw e;
      out(`${r.email} failed: ${e.message}`);
      failed++;
    }
  }
  out(`${released} released, ${failed} failed`);
  if (failed > 0) throw new CliError(`${failed} not released; run again with --apply`);
}

function isCommand(value: string | undefined): value is Command {
  return (COMMANDS as readonly string[]).includes(value ?? '');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const code = await runUsersCommand(process.argv.slice(2), {
    fetch,
    url: 'http://localhost:8787',
    token: process.env.MUTABA3A_ADMIN_TOKEN,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  });
  process.exit(code);
}
