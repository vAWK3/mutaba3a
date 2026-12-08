import { describe, expect, it } from 'vitest';
import { sha256Of } from '../fileHash';

describe('sha256Of (MUT-509)', () => {
  it('is the lowercase hex SHA-256 of the bytes', async () => {
    expect(await sha256Of(new Blob(['abc']))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
