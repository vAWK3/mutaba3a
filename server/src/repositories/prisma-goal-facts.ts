import type { PrismaClient } from '@prisma/client';
import type { GoalFactsRepository } from './ports.js';

/**
 * MUT-1232 (ADR-444): when people did the things the moment goals count, from the product's own tables (the nightly goals
 * job; one indexed read per goal id, over the people exposed). The memory store reads the same facts from the same maps.
 */
export function prismaGoalFacts(db: () => PrismaClient): GoalFactsRepository {
  const rows = <T extends { userId: string | null; at: Date }>(list: readonly T[]) => list.filter((r): r is T & { userId: string } => r.userId !== null);
  return {
    times: async (fact, userIds, from, to) => {
      const users = [...userIds];
      if (users.length === 0) return [];
      const between = { gte: from, lte: to };
      const prisma = db();
      switch (fact.kind) {
        case 'entry': {
          const [expenses, payments] = await Promise.all([
            prisma.expense.findMany({ where: { createdByUserId: { in: users }, deletedAt: null, createdAt: between }, select: { createdByUserId: true, createdAt: true } }),
            prisma.payment.findMany({ where: { createdByUserId: { in: users }, origin: 'CAPTURE', createdAt: between }, select: { createdByUserId: true, createdAt: true } }),
          ]);
          return rows([...expenses, ...payments].map((r) => ({ userId: r.createdByUserId, at: r.createdAt })));
        }
        case 'receipt':
          return rows((await prisma.expenseReceipt.findMany({ where: { uploadedByUserId: { in: users }, status: 'READY', deletedAt: null, createdAt: between }, select: { uploadedByUserId: true, createdAt: true } })).map((r) => ({ userId: r.uploadedByUserId, at: r.createdAt })));
        case 'shared_in':
          return rows((await prisma.expense.findMany({ where: { createdByUserId: { in: users }, deletedAt: null, captureSource: 'share', createdAt: between }, select: { createdByUserId: true, createdAt: true } })).map((r) => ({ userId: r.createdByUserId, at: r.createdAt })));
        case 'portal_session':
          return (await prisma.session.findMany({ where: { userId: { in: users }, kind: 'cookie', createdAt: between }, select: { userId: true, createdAt: true } })).map((r) => ({ userId: r.userId, at: r.createdAt }));
        case 'push_device':
          return (await prisma.pushDevice.findMany({ where: { userId: { in: users }, createdAt: between }, select: { userId: true, createdAt: true } })).map((r) => ({ userId: r.userId, at: r.createdAt }));
        case 'passkey':
          return (await prisma.passkey.findMany({ where: { userId: { in: users }, createdAt: between }, select: { userId: true, createdAt: true } })).map((r) => ({ userId: r.userId, at: r.createdAt }));
        case 'accountant_grant':
          return rows((await prisma.accountantGrant.findMany({ where: { invitedByUserId: { in: users }, createdAt: between }, select: { invitedByUserId: true, createdAt: true } })).map((r) => ({ userId: r.invitedByUserId, at: r.createdAt })));
        case 'issued_document': {
          // Documents belong to a profile; the person is its owner.
          const owners = await prisma.organization.findMany({ where: { ownerUserId: { in: users } }, select: { id: true, ownerUserId: true } });
          const ownerOf = new Map(owners.map((o) => [o.id, o.ownerUserId]));
          const documents = await prisma.issuedDocument.findMany({ where: { organizationId: { in: [...ownerOf.keys()] }, issuedAt: between }, select: { organizationId: true, issuedAt: true } });
          return rows(documents.map((d) => ({ userId: ownerOf.get(d.organizationId) ?? null, at: d.issuedAt })));
        }
        case 'consent':
          return (await prisma.consentAnswer.findMany({ where: { userId: { in: users }, consentId: fact.consentId, ...(fact.source ? { source: fact.source } : {}), answeredAt: between }, select: { userId: true, answeredAt: true } })).map((r) => ({ userId: r.userId, at: r.answeredAt }));
      }
    },
  };
}
