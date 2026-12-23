import type { Prisma, PrismaClient, ProductNewsIssue } from '@prisma/client';
import { MARKETING_EMAIL_ID, marketingMailAllowed } from '../consent/marketing-email.js';
import type { ConsentSource } from '../consent/rules.js';
import { mailPrefsOf, type GuidePerson, type ProductNewsIssueRecord, type ProductNewsRepository, type UserLocale } from './ports.js';

/**
 * MUT-1233: the monthly product-news issues on Postgres. Every state change is one conditional statement
 * (`updateMany` on the status it expects), so two Approves or two Sends of the same month change it once.
 */
function toRecord(row: ProductNewsIssue): ProductNewsIssueRecord {
  return {
    id: row.id,
    month: row.month,
    status: row.status,
    subject: { ar: row.subjectAr, en: row.subjectEn, he: row.subjectHe },
    body: { ar: row.bodyAr, en: row.bodyEn, he: row.bodyHe },
    features: [...row.features],
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt,
    sentAt: row.sentAt,
    recipients: row.recipients,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** MUT-2318, MUT-2375: whether a person's stored marketing_email answer lets marketing mail out. */
function marketingAllowed(person: { passwordHash: string | null; consentAnswers: ReadonlyArray<{ choice: string; source: string }> }): boolean {
  const [row] = person.consentAnswers;
  const answer = row ? { choice: row.choice === 'YES' ? ('yes' as const) : ('no' as const), source: row.source as ConsentSource } : null;
  return marketingMailAllowed(answer, person.passwordHash !== null);
}

/** MUT-2053: what the weekly guide reads of a person. */
const GUIDE_PERSON = {
  id: true,
  email: true,
  locale: true,
  createdAt: true,
  lastSignInAt: true,
  closeRequestedAt: true,
  accountantProvisioningEnabledAt: true,
  mailPrefs: true,
  passwordHash: true,
  sessions: { take: 1, select: { id: true } },
  accountantGrants: { take: 1, select: { id: true } },
  consentAnswers: { where: { consentId: MARKETING_EMAIL_ID }, select: { choice: true, source: true } },
} satisfies Prisma.UserSelect;

const toGuidePerson = (p: Prisma.UserGetPayload<{ select: typeof GUIDE_PERSON }>): GuidePerson => ({
  userId: p.id,
  email: p.email,
  locale: p.locale as UserLocale,
  createdAt: p.createdAt,
  signedIn: p.lastSignInAt !== null || p.sessions.length > 0,
  closing: p.closeRequestedAt !== null,
  accountant: p.accountantGrants.length > 0 || p.accountantProvisioningEnabledAt !== null,
  marketing: marketingAllowed(p),
  optedOut: mailPrefsOf(p.mailPrefs).weeklyGuide === 'OFF',
});

export function prismaProductNews(db: () => PrismaClient): ProductNewsRepository {
  const read = async (month: string) => {
    const row = await db().productNewsIssue.findUnique({ where: { month } });
    return row ? toRecord(row) : null;
  };
  return {
    list: async () => (await db().productNewsIssue.findMany({ orderBy: { month: 'desc' } })).map(toRecord),

    get: read,

    saveDraft: async ({ month, subject, body, features, at }) => {
      const data = {
        status: 'DRAFT' as const,
        subjectAr: subject.ar,
        subjectEn: subject.en,
        subjectHe: subject.he,
        bodyAr: body.ar,
        bodyEn: body.en,
        bodyHe: body.he,
        features: [...features],
        approvedBy: null,
        approvedAt: null,
        updatedAt: at,
      } satisfies Prisma.ProductNewsIssueUncheckedUpdateManyInput;
      // A SENT issue is never touched; a missing month is created, a race on the unique month falls back to the update.
      const { count } = await db().productNewsIssue.updateMany({ where: { month, status: { not: 'SENT' } }, data });
      if (count === 0) {
        const existing = await read(month);
        if (existing) return { issue: existing, saved: false };
        try {
          const row = await db().productNewsIssue.create({ data: { month, createdAt: at, ...data } });
          return { issue: toRecord(row), saved: true };
        } catch (err) {
          if ((err as { code?: string }).code !== 'P2002') throw err;
          const again = await db().productNewsIssue.updateMany({ where: { month, status: { not: 'SENT' } }, data });
          return { issue: (await read(month))!, saved: again.count === 1 };
        }
      }
      return { issue: (await read(month))!, saved: true };
    },

    approve: async (month, by, at) => {
      const { count } = await db().productNewsIssue.updateMany({ where: { month, status: 'DRAFT' }, data: { status: 'APPROVED', approvedBy: by, approvedAt: at, updatedAt: at } });
      const issue = await read(month);
      return issue ? { issue, changed: count === 1 } : null;
    },

    markSent: async (month, at, recipients) => {
      const { count } = await db().productNewsIssue.updateMany({ where: { month, status: 'APPROVED' }, data: { status: 'SENT', sentAt: at, recipients, updatedAt: at } });
      const issue = await read(month);
      return issue ? { issue, changed: count === 1 } : null;
    },

    sentSince: async (since) => (await db().productNewsIssue.findMany({ where: { status: 'SENT', sentAt: { gt: since } }, orderBy: { sentAt: 'desc' } })).map(toRecord),

    recipientsPage: async ({ after, limit }) => {
      const rows = await db().user.findMany({
        // The mail is for owners: an accountant (an accepted grant, ended or not, or an approved provisioner) has their own news.
        where: { status: 'ACTIVE', closeRequestedAt: null, accountantGrants: { none: {} }, accountantProvisioningEnabledAt: null, ...(after ? { id: { gt: after } } : {}) },
        // MUT-2318 (ADR-724): Product news goes only to a yes to marketing_email; no answer is off.
        // MUT-2375 (ADR-728): a yes their provisioner recorded waits until the account is claimed (has a password).
        select: { id: true, email: true, locale: true, passwordHash: true, consentAnswers: { where: { consentId: MARKETING_EMAIL_ID }, select: { choice: true, source: true } } },
        orderBy: { id: 'asc' },
        take: limit,
      });
      return rows.map((p) => ({ userId: p.id, email: p.email, locale: p.locale as UserLocale, optedOut: !marketingAllowed(p) }));
    },

    guidePeople: async ({ after, limit }) =>
      (await db().user.findMany({ where: { status: 'ACTIVE', ...(after ? { id: { gt: after } } : {}) }, select: GUIDE_PERSON, orderBy: { id: 'asc' }, take: limit })).map(toGuidePerson),

    guidePersonOf: async (userId) => {
      const person = await db().user.findFirst({ where: { id: userId, status: 'ACTIVE' }, select: GUIDE_PERSON });
      return person ? toGuidePerson(person) : null;
    },
  };
}
