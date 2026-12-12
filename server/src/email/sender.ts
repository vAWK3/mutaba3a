import type { UserLocale } from '../repositories/ports.js';
import { BRAND_NAME } from './templates/layout.js';

/**
 * MUT-893: the From header of every mail, decided in the mailer (not per template). The display name is the product's in
 * the mail's language: «متابعة» for Arabic, "MTB3A" for English and Hebrew (ADR-173). `MAIL_SENDER_NAME_AR` overrides the
 * Arabic one (`MTB3A` brings back the Latin name if a client shows the Arabic one badly).
 */
export function senderNameOf(locale: UserLocale, arabicOverride?: string): string {
  return locale === 'ar' && arabicOverride ? arabicOverride : BRAND_NAME[locale];
}

const ENCODED_WORD_MAX_BYTES = 45; // base64 of 45 bytes = 60 chars; "=?UTF-8?B?" + "?=" keeps a word at 72, under RFC 2047's 75.

/** An ASCII name as a quoted string (a quote or backslash escaped); anything else as RFC 2047 UTF-8 base64 encoded words. */
export function displayNameOf(name: string): string {
  if (/^[\x20-\x7e]*$/.test(name)) return `"${name.replace(/[\\"]/g, '\\$&')}"`;
  const words: string[] = [];
  let chunk = '';
  for (const char of name) {
    if (Buffer.byteLength(chunk + char, 'utf8') > ENCODED_WORD_MAX_BYTES) {
      words.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join(' ');
}

export const fromHeaderOf = (name: string, address: string): string => `${displayNameOf(name)} <${address}>`;
