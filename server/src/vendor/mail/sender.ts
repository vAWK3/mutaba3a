import { cleaned } from './bidi.js';

const NAME_MAX = 60;
/** A business's own text as a display name: nothing in it can end the name or look like an address. Empty: there is no name. */
export function businessName(raw: string | undefined): string {
  // A Hebrew abbreviation (עו"ד) keeps its mark, as the real one.
  const n = cleaned(raw ?? '').replace(/(?<=\p{Script=Hebrew})"(?=\p{Script=Hebrew})/gu, '״').replace(/[\n<>"\\@]/g, ' ').replace(/\s+/g, ' ').trim();
  const letters = [...n];
  return letters.length > NAME_MAX ? `${letters.slice(0, NAME_MAX - 1).join('').trimEnd()}…` : n;
}

/** `Name <address>`; a name with signs in it is quoted, so it can't add an address. */
export function sender(name: string, address: string): string {
  const n = cleaned(name).replace(/[\n<>"\\]/g, ' ').replace(/\s+/g, ' ').trim();
  return n ? `${/^[\p{L}\p{M}\p{N} ·&'’-]+$/u.test(n) ? n : `"${n}"`} <${address}>` : address;
}
