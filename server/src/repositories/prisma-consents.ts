import type { ConsentAnswer, ConsentCount, ConsentEvent, Prisma, PrismaClient } from '@prisma/client';
import { replacesAnswer, type ConsentChoice, type ConsentSource } from '../consent/rules.js';
import type { ConsentSurface } from '../consent/catalog.js';
import { byCountKey } from './memory-consents.js';
import type { ConsentAnswerRecord, ConsentCountRecord, ConsentEventRecord, ConsentEventSurface, ConsentRepository } from './ports.js';

/**
 * MUT-1112 (ADR-386): consent answers and anonymous counters on Postgres. `recordAnswer` inserts first (ON CONFLICT DO
 * NOTHING), so two first answers racing can't both count; an existing row is locked (FOR UPDATE) before it is compared
 * and replaced, and the counter goes up in the same transaction.
 */
const toChoice = (c: 'YES' | 'NO'): ConsentChoice => (c === 'YES' ? 'yes' : 'no');
const fromChoice = (c: ConsentChoice): 'YES' | 'NO' => (c === 'yes' ? 'YES' : 'NO');

export function toConsentAnswer(row: ConsentAnswer): ConsentAnswerRecord {
  return {
    userId: row.userId,
    consentId: row.consentId,
    version: row.version,
    choice: toChoice(row.choice),
    source: row.source as ConsentSource,
    surface: row.surface as ConsentEventSurface,
    answeredAt: row.answeredAt,
  };
}

const toConsentEvent = (row: ConsentEvent): ConsentEventRecord => ({
  userId: row.userId,
  consentId: row.consentId,
  version: row.version,
  choice: toChoice(row.choice),
  source: row.source as ConsentSource,
  surface: row.surface as ConsentEventSurface,
  at: row.at,
  ...(row.recordedByUserId ? { recordedByUserId: row.recordedByUserId } : {}),
  ...(row.recordedByRef ? { recordedByRef: row.recordedByRef } : {}),
});

/**
 * MUT-2318 (ADR-724): one change of a consent with a history, inside the caller's transaction (also the sign-up redeem's).
 * The person's answer row is locked first (FOR UPDATE), so two changes racing are applied one after the other, each
 * against the row the other left.
 */
export async function recordConsentChangeTx(tx: Prisma.TransactionClient, change: ConsentEventRecord): Promise<{ answer: ConsentAnswerRecord; changed: boolean }> {
  const [locked] = await tx.$queryRaw<ConsentAnswer[]>`
    SELECT * FROM "consent_answers" WHERE "userId" = ${change.userId}::uuid AND "consentId" = ${change.consentId} FOR UPDATE`;
  const existing = locked ? toConsentAnswer(locked) : null;
  if (existing && !replacesAnswer(existing, change)) return { answer: existing, changed: false };
  const row = { version: change.version, choice: fromChoice(change.choice), source: change.source, surface: change.surface, answeredAt: change.at };
  await tx.consentAnswer.upsert({ where: { userId_consentId: { userId: change.userId, consentId: change.consentId } }, create: { userId: change.userId, consentId: change.consentId, ...row }, update: row });
  await tx.consentEvent.create({ data: { userId: change.userId, consentId: change.consentId, version: change.version, choice: fromChoice(change.choice), source: change.source, surface: change.surface, at: change.at, recordedByUserId: change.recordedByUserId ?? null, recordedByRef: change.recordedByRef ?? null } });
  return { answer: { userId: change.userId, consentId: change.consentId, version: change.version, choice: change.choice, source: change.source, surface: change.surface, answeredAt: change.at }, changed: true };
}

const toCount = (row: ConsentCount): ConsentCountRecord => ({ consentId: row.consentId, version: row.version, surface: row.surface as ConsentSurface, choice: toChoice(row.choice), count: row.count });

/** Only a prompt answer counts, and a prompt is only ever asked on a client surface (ios, android, portal). */
async function bump(tx: Prisma.TransactionClient, input: Omit<ConsentCountRecord, 'count' | 'surface'> & { surface: string }): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO "consent_counts" ("consentId", "version", "surface", "choice", "count")
    VALUES (${input.consentId}, ${input.version}, ${input.surface}, ${fromChoice(input.choice)}::"ConsentChoice", 1)
    ON CONFLICT ("consentId", "version", "surface", "choice") DO UPDATE SET "count" = "consent_counts"."count" + 1`;
}

export function prismaConsents(db: () => PrismaClient): ConsentRepository {
  return {
    answersOf: async (userId) => (await db().consentAnswer.findMany({ where: { userId }, orderBy: { consentId: 'asc' } })).map(toConsentAnswer),

    recordAnswer: (answer) =>
      db().$transaction(async (tx) => {
        const inserted = await tx.$executeRaw`
          INSERT INTO "consent_answers" ("userId", "consentId", "version", "choice", "source", "surface", "answeredAt")
          VALUES (${answer.userId}::uuid, ${answer.consentId}, ${answer.version}, ${fromChoice(answer.choice)}::"ConsentChoice", ${answer.source}, ${answer.surface}, ${answer.answeredAt})
          ON CONFLICT ("userId", "consentId") DO NOTHING`;
        if (inserted > 0) {
          const counted = answer.source === 'prompt';
          if (counted) await bump(tx, answer);
          return { answer: { ...answer }, changed: true, counted };
        }
        const [locked] = await tx.$queryRaw<ConsentAnswer[]>`
          SELECT * FROM "consent_answers" WHERE "userId" = ${answer.userId}::uuid AND "consentId" = ${answer.consentId} FOR UPDATE`;
        const existing = toConsentAnswer(locked!);
        if (answer.source === 'legacy' || (existing.version === answer.version && existing.choice === answer.choice && existing.source === answer.source)) {
          return { answer: existing, changed: false, counted: false };
        }
        await tx.consentAnswer.update({
          where: { userId_consentId: { userId: answer.userId, consentId: answer.consentId } },
          data: { version: answer.version, choice: fromChoice(answer.choice), source: answer.source, surface: answer.surface, answeredAt: answer.answeredAt },
        });
        const counted = answer.source === 'prompt' && (existing.version !== answer.version || existing.choice !== answer.choice);
        if (counted) await bump(tx, answer);
        return { answer: { ...answer }, changed: true, counted };
      }),

    countAnswer: async (input) => {
      await db().$transaction((tx) => bump(tx, input));
    },

    recordWithHistory: (change) => db().$transaction((tx) => recordConsentChangeTx(tx, change)),

    historyOf: async (userId, consentId) => (await db().consentEvent.findMany({ where: { userId, consentId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] })).map(toConsentEvent),

    // Sorted here, as in memory: Postgres orders an enum by declaration (YES before NO), not by name.
    counts: async () => (await db().consentCount.findMany()).map(toCount).sort(byCountKey),
  };
}
