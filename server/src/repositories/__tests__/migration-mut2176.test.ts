import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-2176 (epic MUT-2175, ADR-643): additive. Four nullable columns on attachments, one restricting key, one index. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261218100000_mut2176_issued_papers';
const statements = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8')
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-2176 migration (additive)', () => {
  it('adds nullable columns, a RESTRICT key and an index, and drops or rewrites nothing', () => {
    for (const col of ['"issuedDocumentId" UUID', '"paperKind" VARCHAR\\(20\\)', '"linkedAt" TIMESTAMP\\(3\\)', '"linkedByUserId" UUID']) expect(statements).toMatch(new RegExp(`ALTER TABLE "attachments" ADD COLUMN IF NOT EXISTS ${col};`));
    expect(statements).toMatch(/FOREIGN KEY \("issuedDocumentId"\) REFERENCES "issued_documents"\("id"\) ON DELETE RESTRICT/);
    expect(statements).toMatch(/CREATE INDEX IF NOT EXISTS "attachments_organizationId_issuedDocumentId_linkedAt_idx"/);
    expect(statements).not.toMatch(/DROP |RENAME|DELETE FROM|INSERT |^UPDATE |SET NOT NULL|NOT NULL|DEFAULT/im);
  });

  it('runs after MUT-2167 and matches the Prisma model', () => {
    expect(NAME > '20261217210000_mut2167_receipt_tax_invoice_state').toBe(true);
    const model = /model Attachment \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/issuedDocumentId\s+String\?\s+@db\.Uuid/);
    expect(model).toMatch(/onDelete: Restrict/);
    expect(model).toMatch(/paperKind\s+String\?\s+@db\.VarChar\(20\)/);
  });
});
