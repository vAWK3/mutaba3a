import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1606 (ADR-488): additive. Six columns on payment_accounts and one on organizations, the CHECKs that keep the full
 * transfer details on the one printed BANK account only, and the partial unique index for that account. Nothing
 * existing is dropped, rewritten or backfilled.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261209200000_mut1606_business_details';
const sql = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1606 migration (additive)', () => {
  it('adds the transfer columns and the print mark, nullable or with a constant default', () => {
    for (const column of ['"bankName" VARCHAR(60)', '"branchCode" VARCHAR(4)', '"accountNumber" VARCHAR(20)', '"holderName" VARCHAR(80)', '"iban" VARCHAR(34)']) {
      expect(statements).toContain(`ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS ${column};`);
    }
    expect(statements).toContain('ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS "onDocuments" BOOLEAN NOT NULL DEFAULT false;');
    expect(statements).toContain('ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "customersPayByTransfer" BOOLEAN;');
  });

  it('keeps the full details on the printed bank account only (Basel, 2026-12-09)', () => {
    expect(statements).toMatch(/"payment_accounts_transfer_bank_only" CHECK \("kind" = 'BANK' OR \(.*NOT "onDocuments"\)\)/);
    expect(statements).toMatch(/"payment_accounts_full_details_printed_only" CHECK \("onDocuments" OR \("branchCode" IS NULL AND "accountNumber" IS NULL AND "holderName" IS NULL AND "iban" IS NULL\)\)/);
    expect(statements).toMatch(/"payment_accounts_on_documents_live" CHECK \(NOT "onDocuments" OR "archivedAt" IS NULL\)/);
    expect(statements).toMatch(/right\("accountNumber", 4\) = "tail"/);
    expect(statements).toContain('CREATE UNIQUE INDEX "payment_accounts_on_documents_key" ON "payment_accounts"("organizationId") WHERE "onDocuments";');
    expect(statements).toMatch(/"organizations_pay_by_transfer_business_check" CHECK \("customersPayByTransfer" IS NULL OR "profileType" = 'BUSINESS'\)/);
  });

  it('drops, rewrites and backfills nothing', () => {
    expect(statements).not.toMatch(/DROP |RENAME|DELETE |INSERT |UPDATE |SET NOT NULL|DROP NOT NULL/i);
  });

  it('runs after MUT-1472 and matches the Prisma models', () => {
    expect(NAME > '20261208180000_mut1472_payment_accounts').toBe(true);
    const model = /model PaymentAccount \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/accountNumber\s+String\?\s+@db\.VarChar\(20\)/);
    expect(model).toMatch(/onDocuments\s+Boolean\s+@default\(false\)/);
    expect(/model Organization \{[\s\S]*?\n\}/.exec(schema)?.[0]).toMatch(/customersPayByTransfer\s+Boolean\?/);
  });
});
