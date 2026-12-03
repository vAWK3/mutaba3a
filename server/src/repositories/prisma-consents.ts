import type { ConsentAnswer, ConsentCount, Prisma, PrismaClient } from '@prisma/client';
import type { ConsentChoice, ConsentSource } from '../consent/rules.js';
import type { ConsentSurface } from '../consent/catalog.js';
import { byCountKey } from './memory-consents.js';
import type { ConsentAnswerRecord, ConsentCountRecord, ConsentRepository } from './ports.js';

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
    surface: row.surface as ConsentSurface,
    answeredAt: row.answeredAt,
  };
}

const toCount = (row: ConsentCount): ConsentCountRecord => ({ consentId: row.consentId, version: row.version, surface: row.surface as ConsentSurface, choice: toChoice(row.choice), count: row.count });

async function bump(tx: Prisma.TransactionClient, input: Omit<ConsentCountRecord, 'count'>): Promise<void> {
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

    // Sorted here, as in memory: Postgres orders an enum by declaration (YES before NO), not by name.
    counts: async () => (await db().consentCount.findMany()).map(toCount).sort(byCountKey),
  };
}
