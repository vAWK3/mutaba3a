/**
 * MUT-2239: the file's real type, from its first bytes. Signed-URL uploads declare a type the uploader chose; `complete`
 * compares it with what the object actually starts with. A declared type this table does not know is not checked here.
 */
export const SNIFF_BYTES = 16;

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0): boolean => signature.every((value, i) => bytes[offset + i] === value);

const SIGNATURES: Record<string, (bytes: Uint8Array) => boolean> = {
  'application/pdf': (b) => startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d]),
  'image/jpeg': (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  'image/png': (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/heic': (b) => startsWith(b, [0x66, 0x74, 0x79, 0x70], 4),
};

/** True when the bytes match the declared type, or the type is not one this table checks. */
export function matchesDeclaredType(bytes: Uint8Array, mimeType: string): boolean {
  const check = SIGNATURES[mimeType];
  return check ? check(bytes) : true;
}

/** True when `mimeType` is one this table can check. */
export const isSniffable = (mimeType: string): boolean => mimeType in SIGNATURES;
