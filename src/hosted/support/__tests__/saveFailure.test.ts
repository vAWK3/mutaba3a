import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import { isUnexplainedSaveFailure } from '../saveFailure';

describe('which save failures offer Ask for help (MUT-1384 AC10c)', () => {
  it.each([
    ['offline', new ApiError(0, 'NETWORK', 'x'), true],
    ['a server error', new ApiError(503, 'UNKNOWN', 'x'), true],
    ['an unknown answer', new ApiError(418, 'UNKNOWN', 'x'), true],
    ['a thrown non-API error', new TypeError('x'), true],
    ['a field the person can fix', new ApiError(422, 'VALIDATION_FAILED', 'x'), false],
    ['a stale version', new ApiError(409, 'CONFLICT', 'x'), false],
    ['a lapsed plan', new ApiError(402, 'SUBSCRIPTION_LAPSED', 'x'), false],
    ['a role refusal', new ApiError(403, 'ROLE_NOT_PERMITTED', 'x'), false],
  ])('%s → %s', (_name, error, offered) => expect(isUnexplainedSaveFailure(error)).toBe(offered));
});
