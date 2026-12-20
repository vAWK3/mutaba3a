import { describe, expect, it } from 'vitest';
import { assertSchemaName, collectMalafat, usersQuery } from '../census/malafat.js';

const row = (o: Record<string, unknown> = {}) => ({ id: 'u1', email: ' Lawyer@Firm.PS ', role: 'PARTNER', isActive: true, isReadOnly: false, hasFirebaseUid: true, mfaEnabled: true, totp: true, emailOtp: false, hybrid: false, passkeys: 2n, ...o });

describe('collectMalafat', () => {
  it('reads every firm, in sorted order, and normalises what join needs', async () => {
    const seen: string[] = [];
    const census = await collectMalafat({ rows: async (sql) => { seen.push(sql); return sql.includes('"tenant_b"') ? [row({ id: 'u2', email: 'b@x.ps', passkeys: 0, hybrid: 't' })] : [row()]; } },
      [{ tenantId: 'b', schema: 'tenant_b' }, { tenantId: 'a', schema: 'tenant_a' }], new Date('2026-12-20T10:00:00Z'));
    expect(census.tenants).toEqual(['a', 'b']);
    expect(census.users.map((u) => u.tenantId)).toEqual(['a', 'b']);
    expect(census.users[0]).toMatchObject({ email: 'lawyer@firm.ps', role: 'PARTNER', passkeys: 2, mfaEnabled: true, totp: true, emailOtp: false, hybrid: false });
    expect(census.users[1]).toMatchObject({ passkeys: 0, hybrid: true });
    expect(seen).toHaveLength(2);
  });
  it('sends only SELECTs, and the query counts only unrevoked passkeys', async () => {
    const sent: string[] = [];
    await collectMalafat({ rows: async (sql) => { sent.push(sql); return []; } }, [{ tenantId: 'a', schema: 'tenant_a' }], new Date());
    expect(sent.every((s) => /^select/i.test(s))).toBe(true);
    expect(sent[0]).toContain('"revoked_at" IS NULL');
  });
  it('refuses a schema name outside the shape Malafat generates', () => {
    expect(() => assertSchemaName('tenant_ok_1')).not.toThrow();
    expect(() => assertSchemaName('public')).toThrow();
    expect(() => assertSchemaName('tenant_a"; drop table x; --')).toThrow();
    expect(() => usersQuery('x')).toThrow();
  });
  it('a write reaching the reader is refused before the database sees it', async () => {
    let calls = 0;
    const { guarded } = await import('../census/core.js');
    const g = guarded({ rows: async () => { calls += 1; return []; } });
    await expect(g.rows('UPDATE "tenant_a"."User" SET "email" = 1')).rejects.toThrow();
    expect(calls).toBe(0);
  });
});
