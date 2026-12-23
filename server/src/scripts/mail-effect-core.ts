import { keyOf } from './earlier-accounts-mail.js';
import { keyDigestOf } from '../email/key-digest.js';

/**
 * MUT-2049: what the MUT-1852 earlier-accounts mail did. Pure: rows in, a table of counts out. Nothing per person ever
 * leaves this module, and a cell under SMALL_CELL prints "<3".
 */
export const SMALL_CELL = 3;
export const WINDOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface EffectPerson {
  id: string;
  /** normalizeEmail()'d, as in email_suppressions. Only used to join; never printed. */
  email: string;
  createdAt: Date;
  lastSignInAt: Date | null;
  /** Newest session row. */
  lastSessionAt: Date | null;
  /** Newest account-setup token this person redeemed. */
  setupUsedAt: Date | null;
  /** Oldest and newest income, expense or document the person created (null = none). */
  firstEntryAt: Date | null;
  lastEntryAt: Date | null;
  /** When the address was suppressed (bounce or complaint), null = never. */
  suppressedAt: Date | null;
}

export interface EffectDelivery {
  keyDigest: string;
  status: string;
  createdAt: Date;
}

export type EffectGroup = 'setup' | 'welcome' | 'baseline';
export const GROUPS: readonly EffectGroup[] = ['setup', 'welcome', 'baseline'];

export interface EffectInput {
  people: EffectPerson[];
  deliveries: EffectDelivery[];
  now: Date;
}

export interface EffectRow {
  metric: string;
  cells: Record<EffectGroup, number>;
}

export interface EffectTable {
  firstSendAt: Date | null;
  rows: EffectRow[];
}

const after = (when: Date | null, since: Date): boolean => when !== null && when.getTime() > since.getTime();
const within = (when: Date | null, since: Date, until: Date): boolean => after(when, since) && when!.getTime() <= until.getTime();

export function effectTable({ people, deliveries, now }: EffectInput): EffectTable {
  const byDigest = new Map(deliveries.map((d) => [d.keyDigest, d]));
  const mailed: { person: EffectPerson; group: 'setup' | 'welcome'; delivery: EffectDelivery }[] = [];
  const mailedIds = new Set<string>();
  for (const person of people) {
    for (const group of ['setup', 'welcome'] as const) {
      const delivery = byDigest.get(keyDigestOf(keyOf(group, person.id)));
      if (delivery) {
        mailed.push({ person, group, delivery });
        mailedIds.add(person.id);
      }
    }
  }
  const firstSendAt = mailed.length === 0 ? null : new Date(Math.min(...mailed.map((m) => m.delivery.createdAt.getTime())));
  const members: { person: EffectPerson; group: EffectGroup; since: Date; delivery: EffectDelivery | null }[] = mailed.map((m) => ({ person: m.person, group: m.group, since: m.delivery.createdAt, delivery: m.delivery }));
  if (firstSendAt) {
    for (const person of people) {
      if (!mailedIds.has(person.id) && person.createdAt.getTime() < firstSendAt.getTime()) members.push({ person, group: 'baseline', since: firstSendAt, delivery: null });
    }
  }

  const rows: EffectRow[] = [];
  const add = (metric: string, test: (m: (typeof members)[number]) => boolean, only?: EffectGroup[]) => {
    const cells: Record<EffectGroup, number> = { setup: 0, welcome: 0, baseline: 0 };
    for (const m of members) if ((!only || only.includes(m.group)) && test(m)) cells[m.group] += 1;
    rows.push({ metric, cells });
  };
  const windowEnd = (m: { since: Date }) => new Date(m.since.getTime() + WINDOW_DAYS * DAY_MS);

  add('people', () => true);
  add('mailed (send-log row)', (m) => m.delivery !== null, ['setup', 'welcome']);
  add('sent', (m) => m.delivery?.status === 'SENT', ['setup', 'welcome']);
  add('bounced or complained after the send', (m) => after(m.person.suppressedAt, m.since), ['setup', 'welcome']);
  for (const [label, end] of [[`${WINDOW_DAYS} days`, (m: { since: Date }) => windowEnd(m)], ['to now', () => now]] as const) {
    add(`signed in after the send, ${label}`, (m) => within(m.person.lastSignInAt, m.since, end(m)) || within(m.person.lastSessionAt, m.since, end(m)));
    add(`finished account setup after the send, ${label}`, (m) => within(m.person.setupUsedAt, m.since, end(m)));
    add(`first entry after the send (none before), ${label}`, (m) => after(m.person.firstEntryAt, m.since) && within(m.person.firstEntryAt, m.since, end(m)));
    add(`any entry after the send, ${label}`, (m) => within(m.person.lastEntryAt, m.since, end(m)));
  }
  return { firstSendAt, rows };
}

const cell = (n: number): string => (n < SMALL_CELL ? '<3' : String(n));

export function formatEffectTable(table: EffectTable, now: Date): string[] {
  const width = Math.max(...table.rows.map((r) => r.metric.length), 6);
  const lines = [
    `MUT-1852 earlier-accounts mail, effect read. Run at ${now.toISOString()}; first send ${table.firstSendAt?.toISOString() ?? 'none found'}.`,
    `Windows: send to +${WINDOW_DAYS} days, and send to run time. Baseline = accounts created before the first send and not mailed, same windows from the first send. Counts only; "<3" = under ${SMALL_CELL}.`,
    `${'metric'.padEnd(width)} | ${GROUPS.map((g) => g.padStart(8)).join(' | ')}`,
  ];
  for (const row of table.rows) lines.push(`${row.metric.padEnd(width)} | ${GROUPS.map((g) => cell(row.cells[g]).padStart(8)).join(' | ')}`);
  return lines;
}
