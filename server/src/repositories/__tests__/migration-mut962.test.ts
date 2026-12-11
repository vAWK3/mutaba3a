import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-962 (ADR-512): Firm is a person's plan. The migration records, then clears, every stored subscription tie to a
 * profile someone owns (it covers nothing the payer's ownership doesn't already: entitlement.ts reads ties only on
 * owner-less operator firms). Ties to operator firms stay (compat). Reads the file, no database.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sql = readFileSync(join(SERVER, 'prisma/migrations/20261211210000_mut962_firm_person_plan/migration.sql'), 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

describe('MUT-962 migration', () => {
  it('records each tie it clears as an audit row on the profile it named, before clearing', () => {
    const insert = statements.indexOf('INSERT INTO "audit_events"');
    const update = statements.indexOf('UPDATE "billing_subscriptions"');
    expect(insert).toBeGreaterThanOrEqual(0);
    expect(update).toBeGreaterThan(insert);
    expect(statements).toMatch(/'billing\.subscription_unbound'/);
    expect(statements).toMatch(/"stripeSubscriptionId"/);
  });

  it('touches only ties to owned profiles, so operator firms keep theirs', () => {
    const owned = /"ownerUserId" IS NOT NULL OR [a-z]+\."personalOwnerUserId" IS NOT NULL/g;
    expect(statements.match(owned)).toHaveLength(2);
    expect(statements).toMatch(/SET "organizationId" = NULL/);
  });

  it('changes no schema and deletes nothing', () => {
    expect(statements).not.toMatch(/ALTER TABLE|DROP |DELETE |CREATE TABLE|TRUNCATE/i);
  });

  it('is idempotent: a second run finds no tie to record or clear', () => {
    expect(statements.match(/"organizationId" IS NOT NULL/g)?.length).toBe(2);
  });
});
