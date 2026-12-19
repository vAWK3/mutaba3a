import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../storage.js';
import { verifyUploadedObject } from '../verify.js';
import { matchesDeclaredType } from '../magic-bytes.js';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const HTML = new TextEncoder().encode('<html><script>alert(1)</script>');
const EXE = Uint8Array.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);

describe('verifyUploadedObject magic bytes (MUT-2239)', () => {
  const declared = (mimeType: string, size: number) => ({ storageKey: 'org/o/a', sizeBytes: size, mimeType });

  it('passes a real PNG declared as PNG', async () => {
    const storage = new MemoryAttachmentStorage();
    storage.strictHeads = true;
    storage.put('org/o/a', { sizeBytes: PNG.length, contentType: 'image/png' }, PNG);
    await expect(verifyUploadedObject(storage, declared('image/png', PNG.length))).resolves.toMatchObject({ generation: expect.any(String) });
  });

  it.each([
    ['HTML as PNG', HTML, 'image/png'],
    ['an executable as PDF', EXE, 'application/pdf'],
    ['a PNG as PDF', PNG, 'application/pdf'],
    ['HTML as JPEG', HTML, 'image/jpeg'],
  ])('rejects and quarantines %s', async (_name, bytes, mimeType) => {
    const storage = new MemoryAttachmentStorage();
    storage.strictHeads = true;
    storage.put('org/o/a', { sizeBytes: bytes.length, contentType: mimeType }, bytes);
    await expect(verifyUploadedObject(storage, declared(mimeType, bytes.length))).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'UPLOAD_MISMATCH' } });
    expect(storage.quarantined.has('org/o/a')).toBe(true);
    expect(storage.objects.has('org/o/a')).toBe(false);
  });

  it('checks the signatures of the allowed types and leaves unknown types alone', () => {
    expect(matchesDeclaredType(new TextEncoder().encode('%PDF-1.7'), 'application/pdf')).toBe(true);
    expect(matchesDeclaredType(Uint8Array.from([0xff, 0xd8, 0xff, 0xdb]), 'image/jpeg')).toBe(true);
    expect(matchesDeclaredType(new Uint8Array(), 'image/png')).toBe(false);
    expect(matchesDeclaredType(HTML, 'text/csv')).toBe(true);
  });
});
