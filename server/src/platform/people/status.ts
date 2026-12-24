import type { IsoDate } from '../../dates.js';
import type { DirectoryEmployeeRecord } from '../../repositories/ports.js';

export type DirectoryStatus = 'ACTIVE' | 'ENDED';

/** The directory stores no status: it is the end day, read in the business's time zone (ADR-547 d5). */
export const directoryStatusOf = (employee: Pick<DirectoryEmployeeRecord, 'endOn'>, today: IsoDate): DirectoryStatus => (employee.endOn !== null && employee.endOn < today ? 'ENDED' : 'ACTIVE');
