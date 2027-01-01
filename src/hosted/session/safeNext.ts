/**
 * `next` after sign-in (mut-43-auth-states.md §3): only a same-origin relative
 * path is followed. Anything that could leave the origin (`//host`, `/\host`, a
 * scheme), a control character, or a loop back to sign-in
 * or to the Barmajiyat return page (it answers once) becomes `/`.
 */
const HOME = '/';
const LOOPS = ['/sign-in', '/identity/return'];
const FIRST_PRINTABLE = 0x20;
const DELETE = 0x7f;

function isControl(char: string): boolean {
  const code = char.charCodeAt(0);
  return code < FIRST_PRINTABLE || code === DELETE;
}

export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/')) return HOME;
  if (next.startsWith('//') || next.startsWith('/\\')) return HOME;
  if ([...next].some(isControl)) return HOME;
  const path = next.split(/[?#]/, 1)[0];
  if (LOOPS.some((loop) => path === loop || path.startsWith(`${loop}/`))) return HOME;
  return next;
}

/** MUT-460 (2A): the operator console's paths. */
export function isOperatorPath(next: string): boolean {
  const path = next.split(/[?#]/, 1)[0];
  return path === '/operator' || path.startsWith('/operator/');
}
