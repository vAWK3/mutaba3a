import { describe, expect, it } from 'vitest';
import { displayNameOf, fromHeaderOf, senderNameOf } from '../sender.js';

/** MUT-893: the From header the mailer sends, in every language. */
describe('sender (MUT-893)', () => {
  it('names the product in the mail’s language', () => {
    expect(senderNameOf('ar')).toBe('متابعة');
    expect(senderNameOf('en')).toBe('MTB3A');
    expect(senderNameOf('he')).toBe('MTB3A');
  });

  it('MAIL_SENDER_NAME_AR overrides only the Arabic name', () => {
    expect(senderNameOf('ar', 'MTB3A')).toBe('MTB3A');
    expect(senderNameOf('en', 'Other')).toBe('MTB3A');
  });

  it('an ASCII name is quoted', () => {
    expect(fromHeaderOf('MTB3A', 'no-reply@mail.example.test')).toBe('"MTB3A" <no-reply@mail.example.test>');
  });

  it('a quote, a backslash and a comma stay inside the quoted name', () => {
    expect(displayNameOf('Acme, "Inc" \\ Co')).toBe('"Acme, \\"Inc\\" \\\\ Co"');
  });

  it('a non-ASCII name is an RFC 2047 UTF-8 base64 encoded word', () => {
    expect(fromHeaderOf('متابعة', 'no-reply@mail.example.test')).toBe('=?UTF-8?B?2YXYqtin2KjYudip?= <no-reply@mail.example.test>');
    const decoded = Buffer.from('2YXYqtin2KjYudip', 'base64').toString('utf8');
    expect(decoded).toBe('متابعة');
  });

  it('a non-ASCII name with a quote or comma is encoded whole, never quoted', () => {
    const header = displayNameOf('متابعة, "x"');
    expect(header.startsWith('=?UTF-8?B?')).toBe(true);
    expect(header).not.toContain('"');
    expect(Buffer.from(header.slice('=?UTF-8?B?'.length, -2), 'base64').toString('utf8')).toBe('متابعة, "x"');
  });

  it('a long name splits into encoded words of at most 75 characters, never inside a character', () => {
    const name = 'متابعة '.repeat(12).trim();
    const words = displayNameOf(name).split(' ');
    expect(words.every((w) => w.length <= 75)).toBe(true);
    const joined = words.map((w) => Buffer.from(w.slice('=?UTF-8?B?'.length, -2), 'base64').toString('utf8')).join('');
    expect(joined).toBe(name);
  });
});
