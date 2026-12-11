import { describe, it, expect } from 'vitest';
import { ApiError } from '../../api/client';
import { addFailureKey } from '../addPickerErrors';

const validation = (details: unknown) => new ApiError(422, 'VALIDATION_FAILED', 'm', details);

describe('addFailureKey (MUT-851)', () => {
  it('names an archived client for a matter', () => {
    expect(addFailureKey(validation({ field: 'customerId', reason: 'CUSTOMER_ARCHIVED' }), 'matters')).toBe('hosted.matters.archivedClient');
  });

  it('names an over-long name for a matter and a client', () => {
    const issues = [{ path: ['name'], code: 'too_big' }];
    expect(addFailureKey(validation(issues), 'matters')).toBe('hosted.matters.nameTooLong');
    expect(addFailureKey(validation(issues), 'clients')).toBe('hosted.clients.nameTooLong');
  });

  it('keeps the generic message for anything else', () => {
    expect(addFailureKey(validation(null), 'matters')).toBe('hosted.matters.addFailed');
    expect(addFailureKey(new ApiError(500, 'INTERNAL', 'm', null), 'clients')).toBe('hosted.clients.addFailed');
    expect(addFailureKey(new Error('x'), 'clients')).toBe('hosted.clients.addFailed');
    expect(addFailureKey(validation({ reason: 'CUSTOMER_ARCHIVED' }), 'clients')).toBe('hosted.clients.addFailed');
  });
});
