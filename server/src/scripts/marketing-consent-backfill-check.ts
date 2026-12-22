import { pathToFileURL } from 'node:url';

/**
 * MUT-2318 (epic MUT-2316, ADR-724): what the marketing_email backfill (migration 20261222120000) will do, or did, on a
 * database. Read-only: it prints counts, never an address or an id.
 *
 *   DATABASE_URL=… npm run consent:marketing-check
 *
 * Before the migration: how many accounts it will turn on (IN) and how many stay off (OUT: Product news or offers
 * already turned off). After it: how many answers there are by choice and source, and how many accounts have none
 * (made since, by an invite or the operator, or with the box unticked on the older screens: no marketing mail).
 */
export interface BackfillPerson {
  offerMail: string | null;
  mailPrefs: unknown;
  marketing: { choice: 'YES' | 'NO'; source: string } | null;
}

export interface BackfillCounts {
  accounts: number;
  wouldBeIn: number;
  wouldBeOut: number;
  answered: Record<string, number>;
}

const productNewsOff = (mailPrefs: unknown) => Boolean(mailPrefs && typeof mailPrefs === 'object' && (mailPrefs as Record<string, unknown>).productNews === 'OFF');

/** The backfill's rule, for an account with no answer yet; and the answers already there, by choice and source. */
export function backfillCounts(people: readonly BackfillPerson[]): BackfillCounts {
  const counts: BackfillCounts = { accounts: people.length, wouldBeIn: 0, wouldBeOut: 0, answered: {} };
  for (const p of people) {
    if (p.marketing) {
      const key = `${p.marketing.choice} ${p.marketing.source}`;
      counts.answered[key] = (counts.answered[key] ?? 0) + 1;
    } else if (p.offerMail === 'OFF' || productNewsOff(p.mailPrefs)) counts.wouldBeOut += 1;
    else counts.wouldBeIn += 1;
  }
  return counts;
}

export function reportLines(c: BackfillCounts): string[] {
  const answered = Object.entries(c.answered).sort(([a], [b]) => a.localeCompare(b));
  return [
    `accounts: ${c.accounts}`,
    `no marketing_email answer: ${c.wouldBeIn + c.wouldBeOut} (the backfill gives ${c.wouldBeIn} IN, ${c.wouldBeOut} OUT; after the migration these are accounts made since, with no marketing mail)`,
    ...answered.map(([key, n]) => `answered ${key}: ${n}`),
  ];
}

async function main(): Promise<number> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required');
    return 2;
  }
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const rows = await prisma.user.findMany({ select: { offerMail: true, mailPrefs: true, consentAnswers: { where: { consentId: 'marketing_email' }, select: { choice: true, source: true } } } });
    const people = rows.map((r) => ({ offerMail: r.offerMail, mailPrefs: r.mailPrefs, marketing: r.consentAnswers[0] ?? null }));
    for (const line of reportLines(backfillCounts(people))) console.log(line);
    return 0;
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err);
      process.exit(1);
    },
  );
}
