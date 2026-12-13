import { createHash } from 'node:crypto';

export { DECLARATION_HE_TEMPLATE, EMPLOYEE_COPY_LINE_HE, declarationText } from './declaration-text.js';

/** MUT-1902 / MUT-1904: the words live in declaration-text.ts (pure, shared with the portal); the hash needs node:crypto, so it stays here. */
/** SHA-256 (hex) of the exact text the employee agreed to: the archive proves what was signed. */
export function declarationHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
