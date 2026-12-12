import { ApiError, apiErrorFields, apiErrorReason } from '../api/client';

/** The longest client or matter name the API takes (its schema's max(200)). */
export const NAME_MAX_LENGTH = 200;

/**
 * MUT-851: why an "Add «name»" was refused, in the picker's own words: an archived client (matters only) and a name
 * over the cap each get a message; anything else is the generic "couldn't add".
 */
export function addFailureKey(error: unknown, kind: 'matters' | 'clients'): string {
  if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
    if (kind === 'matters' && apiErrorReason(error) === 'CUSTOMER_ARCHIVED') return 'hosted.matters.archivedClient';
    if (apiErrorFields(error).includes('name')) return `hosted.${kind}.nameTooLong`;
  }
  return `hosted.${kind}.addFailed`;
}
