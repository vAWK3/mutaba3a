/** The verification link's fragment is `t=<token>` (server `senderVerifyUrl`, MUT-1072). */
export function senderTokenFromHash(hash: string): string | null {
  const value = hash.replace(/^#/, '').trim();
  const match = /^t=(.+)$/.exec(value);
  return match?.[1] ? match[1] : null;
}
