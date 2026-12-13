import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1599 AC4 (epic MUT-1586): internal notes never reach the customer. Only these modules may name the notes port
 * (`documentNotes`) or import its routes and repositories; a PDF, send, SMS, share, zip, uniform-file or records-file
 * module that did would fail here. A new reader must be added on purpose, with a reason.
 */
const SRC = join(import.meta.dirname, '..');
const ALLOWED = new Set([
  'routes/issued-document-notes.ts', // the notes routes: the only reader
  'routes/portal-routes.ts', // mounts them
  'repositories/ports.ts', // the port
  'repositories/memory.ts', // wires the memory store (and drops notes with their document)
  'repositories/memory-document-notes.ts',
  'repositories/prisma.ts', // wires the Postgres store
  'repositories/prisma-document-notes.ts',
  'auth/store-guard.ts', // classifies the methods
]);
const NAMES = /\bdocumentNotes\b|issued-document-notes|document-notes\.js|IssuedDocumentNote(?:Repository|Record)\b|issuedDocumentNote\b/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : sources(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('internal notes never leave MTB3A (MUT-1599 AC4)', () => {
  it('only the notes routes, the stores and the store guard name the notes port', () => {
    const readers = sources(SRC).filter((file) => NAMES.test(readFileSync(file, 'utf8'))).map((file) => relative(SRC, file).split('\\').join('/'));
    expect(readers.filter((file) => !ALLOWED.has(file))).toEqual([]);
  });

  it('none of the modules that make what a customer gets reads it', () => {
    const outward = ['issuing/pdf', 'issuing/send.ts', 'issuing/send-action.ts', 'issuing/send-batch.ts', 'issuing/sms-text.ts', 'issuing/selection.ts', 'issuing/export.ts', 'routes/issuing.ts', 'routes/share-links.ts', 'routes/shared.ts', 'routes/records-export.ts', 'records-file'];
    const files = outward.flatMap((p) => {
      const path = join(SRC, p);
      return statSync(path).isDirectory() ? sources(path) : [path];
    });
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) expect(NAMES.test(readFileSync(file, 'utf8')), relative(SRC, file)).toBe(false);
  });
});
