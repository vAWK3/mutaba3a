import { describe, expect, it } from 'vitest';
import { NewPasswordSchema } from '../../schemas.js';
import { isCommonPassword } from '../common-passwords.js';

describe('common passwords (MUT-2244)', () => {
  it.each(['Password1234', 'QWERTYUIOP12', '123456789012', 'aaaaaaaaaaaa', 'abcdefghijkl', '12345678901234', 'ab ab ab ab ab', 'I-Love-You-1234', 'letmeinletmein'])('refuses %s', (password) => {
    expect(isCommonPassword(password)).toBe(true);
  });

  it.each(['correct horse battery staple', 'tr0ub4dor&3-purple', 'كلمة سر طويلة جدا 2026', 'k7#Vq2!mZp9x'])('lets %s through', (password) => {
    expect(isCommonPassword(password)).toBe(false);
  });

  it('is part of the new-password schema, beside the length rule', () => {
    expect(NewPasswordSchema.safeParse('Password1234').success).toBe(false);
    expect(NewPasswordSchema.safeParse('short').success).toBe(false);
    expect(NewPasswordSchema.safeParse('k7#Vq2!mZp9x').success).toBe(true);
  });
});
