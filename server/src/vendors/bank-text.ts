import { KNOWN_BILLING_NAMES, NOT_A_VENDOR, PROCESSORS, TRAILING_PLACES } from './bank-names.js';
import { vendorNameKey } from './keys.js';

/**
 * MUT-2768 (ADR-825): what a bank or card line says about who was paid. Pure; the line itself is never changed (a row's
 * key is made from it).
 */
export interface BankText {
  /** The comparison key (keys.ts); '' when the line names no vendor. */
  vendorKey: string;
  /** The vendor without processor and reference, as printed; a known billing name's clean one. Null: no vendor. */
  vendorName: string | null;
  /** The first reference token, without its `#` or `*`: what a document's number may match. */
  reference: string | null;
  processor: string | null;
  /** The name is a known public billing name, so it is certain. */
  known: boolean;
}

const DOMAIN = /^(?:[\p{L}\p{N}-]+\.)+(?:com|net|info|io|co|il|org|us|ai|app|me)(?:\/\S*)?$/iu;
const isReference = (token: string) => /\p{N}/u.test(token) && [...token].length >= 5;

export function readBankText(text: string): BankText {
  let rest = text.normalize('NFKC').trim();
  let processor: string | null = null;
  const known = KNOWN_BILLING_NAMES.find(([pattern]) => pattern.test(rest))?.[1] ?? null;
  for (const [prefix, name] of PROCESSORS) {
    if (!prefix.test(rest)) continue;
    processor = name;
    rest = rest.replace(prefix, '');
    break;
  }
  let reference: string | null = null;
  // `#` or `*` starts a reference: what follows, up to the next space.
  rest = rest.replace(/[#*]\s*([^\s#*]*)/gu, (_, token: string) => {
    if (/\p{N}/u.test(token)) reference ??= token;
    return /\p{N}/u.test(token) ? ' ' : ` ${token}`;
  });
  const words = rest.split(/\s+/u).filter((token) => {
    if (!isReference(token) || DOMAIN.test(token)) return token !== '';
    reference ??= token;
    return false;
  });
  const named = words.filter((w) => !DOMAIN.test(w));
  const trim = (s: string) => s.replace(/^[\s\-–:,./]+|[\s\-–:,./]+$/gu, '');
  let name = trim((named.length > 0 ? named : words).join(' '));
  for (const place of TRAILING_PLACES) name = trim(name.replace(place, ''));
  if (known) return { vendorKey: vendorNameKey(known), vendorName: known, reference, processor, known: true };
  const key = vendorNameKey(name);
  const nothing = !key || !/\p{L}/u.test(key) || (!processor && key.split(' ').every((w) => NOT_A_VENDOR.has(w) || /^\p{N}+$/u.test(w))) || NOT_A_VENDOR.has(key);
  return nothing ? { vendorKey: '', vendorName: null, reference, processor, known: false } : { vendorKey: key, vendorName: name, reference, processor, known: false };
}
