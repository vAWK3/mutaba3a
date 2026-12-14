import { describe, expect, it } from 'vitest';
import { PURGE_PROFILE_TABLES, PURGE_PROFILE_TABLES_EXEMPT, PURGE_USER_COLUMNS, RETAINED_ISSUING_DOCUMENT_TABLES, RETAINED_ISSUING_PROFILE_TABLES, RETAINED_ISSUING_TABLES } from '../prisma-purge-tables.js';

describe('MUT-644: the retention sweep’s tables (ADR-277 D4)', () => {
  it('are exactly the tables the purge keeps 7 years', () => {
    const kept = Object.entries(PURGE_PROFILE_TABLES_EXEMPT).filter(([, why]) => why.startsWith('kept 7 years')).map(([table]) => table);
    expect([...RETAINED_ISSUING_TABLES].sort()).toEqual(kept.sort());
  });

  it('none of them is deleted by the purge, and the sweep’s log outlives it', () => {
    for (const table of RETAINED_ISSUING_TABLES) expect(PURGE_PROFILE_TABLES as readonly string[]).not.toContain(table);
    expect(PURGE_PROFILE_TABLES_EXEMPT).toHaveProperty('issuing_retention_events');
  });

  it('split into what goes one document at a time (the document last) and the profile’s own rows (amended 2026-11-25)', () => {
    const perDocument = RETAINED_ISSUING_DOCUMENT_TABLES.map(([table]) => table);
    expect(perDocument.at(-1)).toBe('issued_documents');
    for (const table of perDocument) expect(PURGE_PROFILE_TABLES_EXEMPT[table]).toMatch(/^kept 7 years from each document/);
    for (const table of RETAINED_ISSUING_PROFILE_TABLES) expect(PURGE_PROFILE_TABLES_EXEMPT[table]).toMatch(/^kept 7 years, until its last document goes/);
    expect(new Set(RETAINED_ISSUING_TABLES).size).toBe(perDocument.length + RETAINED_ISSUING_PROFILE_TABLES.length);
  });
});

describe('MUT-924: the clearance record is a retained issuing table', () => {
  it('goes with its document in the sweep, before the document itself, and the purge keeps it 7 years', () => {
    const perDocument = RETAINED_ISSUING_DOCUMENT_TABLES.map(([table]) => table) as string[];
    expect(perDocument).toContain('issued_document_clearances');
    expect(perDocument.indexOf('issued_document_clearances')).toBeLessThan(perDocument.indexOf('issued_documents'));
    expect(RETAINED_ISSUING_DOCUMENT_TABLES.find(([table]) => table === 'issued_document_clearances')?.[1]).toBe('documentId');
    expect(PURGE_PROFILE_TABLES_EXEMPT['issued_document_clearances']).toMatch(/^kept 7 years from each document/);
    expect(PURGE_PROFILE_TABLES as readonly string[]).not.toContain('issued_document_clearances');
  });
});

describe('MUT-333 catalog: tables and user columns added since', () => {
  it('statement links (MUT-665) go with their profile, before the customers they name', () => {
    const tables = PURGE_PROFILE_TABLES as readonly string[];
    expect(tables).toContain('statement_links');
    expect(tables.indexOf('statement_links')).toBeLessThan(tables.indexOf('customers'));
  });

  it('MUT-507: invoice-inbox items go with their profile and lose their people on profiles that survive', () => {
    expect(PURGE_PROFILE_TABLES as readonly string[]).toContain('income_invoices');
    expect(PURGE_USER_COLUMNS).toMatchObject({ 'income_invoices.uploadedByUserId': 'anonymize', 'income_invoices.approvedByUserId': 'anonymize' });
  });

  it('MUT-507: the walk-in-customers marker goes with its profile, before the customer it names', () => {
    const tables = PURGE_PROFILE_TABLES as readonly string[];
    expect(tables.indexOf('walk_in_customers')).toBeGreaterThanOrEqual(0);
    expect(tables.indexOf('walk_in_customers')).toBeLessThan(tables.indexOf('customers'));
  });

  it('knows what each user reference does', () => {
    expect(PURGE_USER_COLUMNS).toMatchObject({
      'statement_links.createdByUserId': 'anonymize',
      'billing_plan_changes.userId': 'delete',
      'pilot_end_notices.userId': 'delete',
      'entitlement_grants.referredByUserId': 'anonymize',
      'entitlement_grants.givenByUserId': 'anonymize',
      'users.provisionedByUserId': 'anonymize',
    });
  });
});
