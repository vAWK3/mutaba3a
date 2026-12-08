import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SUPPORT_CATEGORIES } from '../../support/priority.js';

/**
 * MUT-1240 (ADR-470): the support desk migration is additive (old revisions of a rolling deploy never name the new
 * tables or the nullable users column) and cascades with the account and the profile. Reads the files, no database;
 * the store contract (memory and test:db) checks the behaviour.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261207180000_mut1240_support_desk/migration.sql'), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

describe('MUT-1240 migration', () => {
  it('creates the desk’s tables and one nullable users column, and drops or narrows nothing existing', () => {
    for (const table of ['support_threads', 'support_messages', 'support_saved_replies', 'support_settings', 'support_thread_views']) expect(statements).toContain(`CREATE TABLE "${table}"`);
    expect(statements).toMatch(/ALTER TABLE "users" ADD COLUMN\s+"supportName" VARCHAR\(80\);/);
    expect(statements).not.toMatch(/DROP |RENAME|DELETE FROM|ALTER COLUMN|SET NOT NULL/i);
    expect(statements.match(/ALTER TABLE "(?!support_)/g)).toHaveLength(1);
  });

  it('the category enum is the code’s list', () => {
    const values = /CREATE TYPE "SupportCategory" AS ENUM \(([^)]+)\)/.exec(statements)?.[1]?.split(',').map((v) => v.trim().replaceAll("'", ''));
    expect(values).toEqual([...SUPPORT_CATEGORIES]);
  });

  it('threads go with the account and the profile; an owner or an author leaving keeps the thread', () => {
    expect(statements).toMatch(/"support_threads_userId_fkey" FOREIGN KEY \("userId"\) REFERENCES "users"\("id"\) ON DELETE CASCADE/);
    expect(statements).toMatch(/"support_threads_organizationId_fkey" FOREIGN KEY \("organizationId"\) REFERENCES "organizations"\("id"\) ON DELETE CASCADE/);
    expect(statements).toMatch(/"support_threads_ownerId_fkey" FOREIGN KEY \("ownerId"\) REFERENCES "users"\("id"\) ON DELETE SET NULL/);
    expect(statements).toMatch(/"support_messages_authorUserId_fkey" FOREIGN KEY \("authorUserId"\) REFERENCES "users"\("id"\) ON DELETE SET NULL/);
    expect(statements).toMatch(/"support_messages_threadId_fkey" FOREIGN KEY \("threadId"\) REFERENCES "support_threads"\("id"\) ON DELETE CASCADE/);
  });

  it('indexes the queue (status, reply-by) and the person’s list (user, latest message)', () => {
    expect(statements).toContain('ON "support_threads"("status", "replyBy")');
    expect(statements).toContain('ON "support_threads"("userId", "lastMessageAt" DESC)');
  });
});
