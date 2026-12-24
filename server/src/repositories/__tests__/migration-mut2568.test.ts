import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** MUT-2568: additive. One new table for the mark beside a delivery note; no existing table or row is changed. */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261224200000_mut2568_delivery_note_marks/migration.sql'), 'utf8');
const statements = sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n').split(';').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);

describe('MUT-2568 migration (additive)', () => {
  it('only adds one table, its index and its foreign key to the profile', () => {
    expect(statements.map((s) => s.split(' ').slice(0, 2).join(' '))).toEqual(['CREATE TABLE', 'CREATE INDEX', 'ALTER TABLE']);
    expect(statements[2]).toContain('ALTER TABLE "delivery_note_marks" ADD CONSTRAINT');
    expect(sql.replace(/^--.*$/gm, '')).not.toMatch(/\b(DROP|UPDATE "|DELETE FROM|INSERT)\b/);
  });

  it('matches the Prisma model', () => {
    const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');
    const model = /model DeliveryNoteMark \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/documentId\s+String\s+@id/);
    expect(model).toContain('@@map("delivery_note_marks")');
  });
});
