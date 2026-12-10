import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-1448 (ADR-480): CARD and CHEQUE join the PaymentMethod enum; nothing else changes. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const NAME = '20261208140000_mut1448_card_cheque_methods';
const sql = readFileSync(join(SERVER, `prisma/migrations/${NAME}/migration.sql`), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1448 migration (additive enum values)', () => {
  it('adds CARD and CHEQUE and touches no row, column or constraint', () => {
    expect(statements).toMatch(/ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'CARD';/);
    expect(statements).toMatch(/ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'CHEQUE';/);
    expect(statements).not.toMatch(/DROP |RENAME|DELETE |UPDATE |INSERT |ALTER TABLE/i);
  });

  it('runs after MUT-1456 and matches the Prisma enum', () => {
    expect(NAME > '20261208120000_mut1456_project_fields').toBe(true);
    const enumBlock = /enum PaymentMethod \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    for (const value of ['CASH', 'BANK', 'CARD', 'CHEQUE']) expect(enumBlock).toMatch(new RegExp(`\\n\\s+${value}\\n`));
  });
});
