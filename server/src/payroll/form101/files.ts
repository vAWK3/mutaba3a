import { randomUUID } from 'node:crypto';
import type { AttachmentStorage } from '../../attachments/storage.js';
import { ApiError } from '../../errors.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { payrollStorageKey } from '../files.js';

/**
 * MUT-1902/1903: a PDF the server made for an employee's Form 101 (the copy, the to-sign file, the signed form), kept as a
 * payroll file (EMPLOYEE_DOCUMENT under the profile's payroll prefix), so the retention sweep and the profile purge
 * take it with the employee. Ready at once: the bytes are the server's own.
 */
export async function keepPdf(store: LedgerStore, storage: AttachmentStorage, owner: { organizationId: string; employeeId: string }, bytes: Uint8Array, filename: string, now: Date, requestId: string | null): Promise<string> {
  const id = randomUUID();
  const file = await store.payroll.startFile({ id, organizationId: owner.organizationId, employeeId: owner.employeeId, kind: 'EMPLOYEE_DOCUMENT', filename, mimeType: 'application/pdf', sizeBytes: bytes.byteLength, storageKey: payrollStorageKey(owner.organizationId, id), requestId, at: now });
  await storage.write(file.storageKey, bytes, 'application/pdf');
  const head = await storage.head(file.storageKey);
  await store.form101.completeFiles({ organizationId: owner.organizationId, employeeId: owner.employeeId, files: [{ id: file.id, generation: head?.generation ?? null }], at: now });
  return file.id;
}

/** A kept file's bytes (the to-sign PDF the upload is checked against). */
export async function readFileBytes(storage: AttachmentStorage, key: string, generation: string | null): Promise<Uint8Array> {
  const stream = await storage.read(key, generation);
  if (!stream) throw new ApiError('NOT_FOUND', 'Not found');
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}
