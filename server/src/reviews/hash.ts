import { createHash } from 'node:crypto';
import { REVIEW_LOCALES, type LocalizedText, type ReviewVersionFile } from './records.js';

/**
 * MUT-2257 (ADR-661 §3): what an approval binds to. SHA-256 over a canonical JSON of the version's body (locales in a
 * fixed order, absent ones left out) and its files' own SHA-256, sorted, so the same text and files always hash the same
 * and any change in either gives a new hash.
 */
export function contentHash(body: LocalizedText, files: ReadonlyArray<Pick<ReviewVersionFile, 'sha256'>>): string {
  const canonical = JSON.stringify({
    body: REVIEW_LOCALES.filter((l) => typeof body[l] === 'string').map((l) => [l, body[l]]),
    files: files.map((f) => f.sha256.toLowerCase()).sort(),
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
