import type { IsoDate } from '../../dates.js';
import { ApiError } from '../../errors.js';
import type { DirectoryEmployeeRecord } from '../../repositories/ports.js';
import { directoryStatusOf } from './status.js';

/**
 * MUT-1822: the one answer for a taken ID number, on the directory's doors and on payroll's. It names the employee who has
 * it, in this business only, so two apps adding one person meet on one row; `ENDED` says to reopen that one (endOn null).
 */
export function idNumberTaken(message: string, existing: DirectoryEmployeeRecord | null, today: IsoDate): ApiError {
  return new ApiError('CONFLICT', message, { reason: 'ID_NUMBER_TAKEN', ...(existing ? { employeeId: existing.id, status: directoryStatusOf(existing, today) } : {}) });
}
