import { z } from '@hono/zod-openapi';
import { IdNumberTypeSchema } from '../../payroll/schemas.js';

/**
 * MUT-1882 (ADR-543, Mthool ADR 0001 d1): the directory's contract. One employment says only that a person works for a
 * business: no salary, hours, supervisor, documents, medical data or job title. The ID number is never returned, only
 * its last 4 characters.
 */

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).openapi({ example: '2026-12-01' });
const name = z.string().trim().min(1).max(80);
const idNumberInput = z.string().trim().min(1).max(40).openapi({ description: 'An Israeli ID (up to 9 digits, check digit tested) or a passport number (5–20 letters and digits). Sealed on arrival; never returned, logged or sent in an event.' });

export const DirectoryEmployeeSchema = z
  .object({
    id: z.string().uuid().openapi({ description: 'The employee id every app keys its own data by; the id payroll already uses.' }),
    businessId: z.string().uuid().openapi({ description: 'The MTB3A profile the person works for.' }),
    firstName: z.string(),
    lastName: z.string(),
    idNumberLast4: z.string().nullable(),
    startOn: isoDay,
    endOn: isoDay.nullable(),
    status: z.enum(['ACTIVE', 'ENDED']).openapi({ description: 'ENDED once the end day has passed on the business’s calendar.' }),
    linkedUserId: z.string().uuid().nullable().openapi({ description: 'The person’s MTB3A account, when they have one.' }),
    jurisdiction: z.string().openapi({ example: 'IL' }),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('DirectoryEmployee');

export const DirectoryEmployeePageSchema = z.object({ items: z.array(DirectoryEmployeeSchema), nextCursor: z.string().nullable() }).openapi('DirectoryEmployeePage');

export const DirectoryEmployeeParamSchema = z.object({ employeeId: z.string().uuid().openapi({ param: { name: 'employeeId', in: 'path' } }) });

export const DirectoryListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50).openapi({ description: 'Page size, 1–200.' }),
  cursor: z.string().uuid().optional().openapi({ description: 'The `nextCursor` of the previous page.' }),
});

export const CreateDirectoryEmployeeRequestSchema = z
  .object({
    firstName: name,
    lastName: name,
    idNumber: idNumberInput.nullable().optional(),
    idNumberType: IdNumberTypeSchema.optional(),
    startOn: isoDay,
    endOn: isoDay.nullable().optional(),
    jurisdiction: z.string().regex(/^[A-Z]{2}$/).optional().openapi({ description: 'The country whose payroll rules the employee is under; the business’s own when left out.' }),
    linkedUserId: z.string().uuid().nullable().optional().openapi({ description: 'Must be a member of the profile.' }),
  })
  .openapi('CreateDirectoryEmployeeRequest');

export const UpdateDirectoryEmployeeRequestSchema = z
  .object({
    firstName: name.optional(),
    lastName: name.optional(),
    /** null clears it. */
    idNumber: idNumberInput.nullable().optional(),
    idNumberType: IdNumberTypeSchema.optional(),
    startOn: isoDay.optional(),
    /** A day ends the employment (employee.ended); null reopens it (a re-hire). */
    endOn: isoDay.nullable().optional(),
    linkedUserId: z.string().uuid().nullable().optional(),
  })
  .openapi('UpdateDirectoryEmployeeRequest');

export const PeopleEventSchema = z
  .object({
    seq: z.number().int().openapi({ description: 'Orders the feed; pass the last one you handled as `after`.' }),
    type: z.enum(['employee.created', 'employee.updated', 'employee.ended']),
    employeeId: z.string().uuid(),
    businessId: z.string().uuid(),
    occurredAt: z.string().datetime(),
  })
  .openapi('PeopleEvent');

export const PeopleEventListQuerySchema = z.object({
  after: z.coerce.number().int().min(0).default(0).openapi({ description: 'The `seq` of the last event you handled; 0 from the start.' }),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const PeopleEventPageSchema = z.object({ items: z.array(PeopleEventSchema), next: z.number().int().openapi({ description: 'Pass as `after` to continue; equals `after` when nothing is new.' }) }).openapi('PeopleEventPage');
