import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Prisma, type PrismaClient } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { MONEY_TABLES, withPosting } from '../../repositories/prisma-gl-posting.js';
import { SOURCE_TYPES } from '../journal.js';
import { POSTING_RULES } from '../rules/index.js';

/**
 * MUT-1282 AC 6: no money write skips the journal. Every write goes through the store's client, and `withPosting` notes each
 * row written to a money table; so the guard is that every table with amounts is either one of those or named here as one
 * that posts nothing, and that no SQL writes a money table behind the client's back.
 */
const POSTS_NOTHING: Record<string, string> = {
  // The journal itself, and what the records are made from: a plan, a term, a document, a reading, a limit.
  GlLine: 'the journal',
  Agreement: 'terms; its charges are receivables',
  AgreementSupplement: 'terms',
  Installment: 'a planned line; it posts as a receivable when billed',
  RetainerVersion: 'terms',
  RetainerCharge: 'its receivable posts',
  FeeProposal: 'a proposal',
  IssuedDocumentLine: 'the records the document creates post',
  IssuedDocumentPaymentLine: 'its payment posts',
  QuoteConversion: 'a quote moves no money',
  QuoteDraft: 'a quote not sent yet; a quote moves no money',
  AllocationHold: 'an issue waiting for a decision',
  BankStatementRead: 'a reading; its Confirm creates expenses and payments',
  SavedItem: 'a price list',
  IssuedDayClose: 'totals of documents that already post; the counted cash is what was seen, no adjustment is booked (ADR-740)',
  RegularItem: 'what is expected to come in or go out; no money moves',
  SavingsGoal: 'a target on the personal profile; no money moves',
  SavingsGoalEntry: 'a note of what was set aside; no money moves',
};

type Delegates = Record<string, Record<string, (args: unknown) => Promise<unknown>>>;
type Client = Delegates & { $transaction(run: (tx: Delegates) => Promise<unknown>): Promise<unknown> };

const src = join(import.meta.dirname, '../..');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === '__tests__' ? [] : files(join(dir, e.name))) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));
const models = Prisma.dmmf.datamodel.models;
const camel = (name: string) => name[0]!.toLowerCase() + name.slice(1);

describe('every money write posts (MUT-1282)', () => {
  it('has a rule for every source type', () => {
    expect(Object.keys(POSTING_RULES).sort()).toEqual([...SOURCE_TYPES].sort());
  });

  it('knows every profile table that holds an amount', () => {
    const amounts = models.filter((m) => m.fields.some((f) => f.name === 'organizationId') && m.fields.some((f) => /Minor$/.test(f.name) && f.type === 'BigInt')).map((m) => m.name);
    const unknown = amounts.filter((name) => !(camel(name) in MONEY_TABLES) && !(name in POSTS_NOTHING));
    expect(Object.keys(POSTS_NOTHING).filter((name) => !amounts.includes(name)), 'no longer a table with amounts').toEqual([]);
    expect(unknown, 'add it to MONEY_TABLES (and a posting rule), or to POSTS_NOTHING with why').toEqual([]);
  });

  it('writes no money table with raw SQL', () => {
    const tables = models.filter((m) => camel(m.name) in MONEY_TABLES).map((m) => m.dbName);
    expect(tables).toHaveLength(Object.keys(MONEY_TABLES).length);
    const write = new RegExp(`(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+(ONLY\\s+)?"?(${tables.join('|')})"?\\b`, 'i');
    // Two exceptions, neither about money: one fixed `origin` once, before books existed; the other erases the note a person wrote on
    // their own You when their account goes, and must not be refused because the business closed a month.
    const NOTE_ERASED = 'UPDATE "own_withdrawals" SET "note" = NULL, "noteFrom" = NULL WHERE';
    const found = files(src).filter((file) => !file.endsWith('scripts/post-roll.ts') && write.test(readFileSync(file, 'utf8').replace(NOTE_ERASED, '')));
    expect(found).toEqual([]);
  });

  it('sends each write of each money table to the journal, and refuses one it cannot note', async () => {
    const organizationId = '00000000-0000-4000-8000-000000000001';
    const row = { id: 'x', organizationId, paymentId: 'p', refundId: 'f', billPaymentId: 'b', creditId: 'c' };
    const askedBooks: string[] = [];
    const behind = async () => { throw new Error('written without noting its rows'); };
    const delegate = { updateMany: behind, createMany: behind, create: async () => row, update: async () => row, upsert: async () => row, delete: async () => row, updateManyAndReturn: async () => [row], createManyAndReturn: async () => [row], findMany: async () => [], deleteMany: async () => ({ count: 1 }) };
    const tx = { ...Object.fromEntries(Object.keys(MONEY_TABLES).map((m) => [m, delegate])), glBooks: { findUnique: async ({ where }: { where: { organizationId: string } }) => (askedBooks.push(where.organizationId), null) }, vendor: delegate };
    const client = withPosting({ ...tx, $transaction: async (run: (t: unknown) => unknown) => run(tx) } as unknown as PrismaClient) as unknown as Client;
    for (const model of Object.keys(MONEY_TABLES)) {
      for (const operation of ['create', 'update', 'upsert', 'delete', 'updateMany', 'createMany']) {
        askedBooks.length = 0;
        await client[model]![operation]!({ where: {}, data: {} });
        expect(askedBooks, `${model}.${operation}`).toEqual([organizationId]);
        askedBooks.length = 0;
        await client.$transaction(async (t) => t[model]![operation]!({ where: {}, data: {} }));
        expect(askedBooks, `${model}.${operation} in a transaction`).toEqual([organizationId]);
      }
      await expect(client[model]!.deleteMany!({}), model).rejects.toThrow('has no posting');
      await client[model]!.findMany!({});
    }
    askedBooks.length = 0;
    await client.vendor!.update!({});
    expect(askedBooks).toEqual([]);
  });
});
