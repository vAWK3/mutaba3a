import { z } from '@hono/zod-openapi';
import { ProfileIdParamSchema } from '../schemas.js';
import { ID_NUMBER_TYPES } from './id-number.js';
import { PAYROLL_MAX_FILE_BYTES, PAYROLL_MIME_TYPES } from './files.js';

/**
 * MUT-992 (epic MUT-989, ADR-395, ADR-396): the payroll contract. One shape through both doors (the owner's
 * /v1/profiles/{id}/payroll and the accountant's /v1/clients/{id}/payroll). Least data: no salary, bank or tax field.
 */

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).openapi({ example: '2026-12-01' });
const name = z.string().trim().min(1).max(80);

export const EmployeeIdParamSchema = ProfileIdParamSchema.extend({ employeeId: z.string().uuid().openapi({ param: { name: 'employeeId', in: 'path' } }) });
export const ItemKeyParamSchema = EmployeeIdParamSchema.extend({
  itemKey: z
    .string()
    .regex(/^[a-z]{2}\.[a-z0-9_]{1,50}$/)
    .openapi({ param: { name: 'itemKey', in: 'path' }, example: 'il.form101' }),
});
export const ItemFileParamSchema = ItemKeyParamSchema.extend({ fileId: z.string().uuid().openapi({ param: { name: 'fileId', in: 'path' } }) });

export const EmployeeDocumentStatusSchema = z.enum(['PENDING', 'UPLOADED', 'CONFIRMED', 'NOT_APPLICABLE']).openapi('EmployeeDocumentStatus');
export const ChecklistGroupSchema = z.enum(['START', 'LEAVING']).openapi('ChecklistGroup');
export const IdNumberTypeSchema = z.enum(ID_NUMBER_TYPES).openapi('IdNumberType');
/** Derived, never stored: LEFT once the end day has passed (the profile's calendar), else ACTIVE. */
export const EmployeeStatusSchema = z.enum(['ACTIVE', 'LEFT']).openapi('EmployeeStatus');
export const PayrollScanStatusSchema = z.enum(['PENDING', 'CLEAN', 'INFECTED', 'FAILED']);

export const ChecklistItemSchema = z
  .object({
    key: z.string().openapi({ example: 'il.form101' }),
    group: ChecklistGroupSchema,
    required: z.boolean(),
    /** The item's name in Arabic, English and Hebrew, from the checklist template the item was copied from. */
    names: z.object({ ar: z.string(), en: z.string(), he: z.string() }),
    status: EmployeeDocumentStatusSchema,
    /** The current file, or null. */
    file: z
      .object({
        id: z.string().uuid(),
        filename: z.string(),
        mimeType: z.string(),
        sizeBytes: z.number().int(),
        /** MUT-56: downloadable only once CLEAN ("Checking file" until then; INFECTED is refused). */
        scanStatus: PayrollScanStatusSchema,
        uploadedAt: z.string().datetime().nullable(),
      })
      .nullable(),
    /** Who last set the status (an owner's or the accountant's user id), and when. */
    statusByUserId: z.string().uuid().nullable(),
    statusAt: z.string().datetime().nullable(),
  })
  .openapi('PayrollChecklistItem');

const employeeShape = {
  id: z.string().uuid(),
  firstName: z.string(),
  lastName: z.string(),
  /** The last 4 characters of the ID or passport number; null when none was given. */
  idNumberLast4: z.string().nullable(),
  position: z.string().nullable(),
  startOn: isoDay,
  endOn: isoDay.nullable(),
  status: EmployeeStatusSchema,
  jurisdiction: z.string().openapi({ example: 'IL' }),
  createdByUserId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
};

export const EmployeeSummarySchema = z
  .object({
    ...employeeShape,
    /** Required items done (UPLOADED, CONFIRMED or NOT_APPLICABLE) out of the required items in the groups it has. */
    checklist: z.object({ required: z.number().int(), done: z.number().int() }),
  })
  .openapi('EmployeeSummary');

export const EmployeeListSchema = z.object({ items: z.array(EmployeeSummarySchema) }).openapi('EmployeeList');

export const EmployeeSchema = z
  .object({
    ...employeeShape,
    /**
     * The full number, only on GET of one employee (audited once per person, employee and day: ADR-396 d2); null on
     * every write's answer and when none was given.
     */
    idNumber: z.object({ type: IdNumberTypeSchema, value: z.string() }).nullable(),
    items: z.array(ChecklistItemSchema),
    /** MUT-993: the employee's live upload link (never its token), or null. `expired` once its 14 days are over. */
    uploadLink: z
      .object({
        createdAt: z.string().datetime(),
        expiresAt: z.string().datetime(),
        expired: z.boolean(),
        uploadsCount: z.number().int(),
        lastUsedAt: z.string().datetime().nullable(),
        createdByUserId: z.string().uuid().nullable(),
      })
      .nullable(),
  })
  .openapi('Employee');

const idNumberInput = z.string().trim().min(1).max(40).openapi({ description: 'An Israeli ID (up to 9 digits, check digit tested) or a passport number (5–20 letters and digits). Never logged.' });

export const CreateEmployeeRequestSchema = z
  .object({
    firstName: name,
    lastName: name,
    idNumber: idNumberInput.nullable().optional(),
    /** Default: IL_ID when the number is digits only, else PASSPORT. */
    idNumberType: IdNumberTypeSchema.optional(),
    position: z.string().trim().max(120).nullable().optional(),
    startOn: isoDay,
    endOn: isoDay.nullable().optional(),
  })
  .openapi('CreateEmployeeRequest');

export const UpdateEmployeeRequestSchema = z
  .object({
    firstName: name.optional(),
    lastName: name.optional(),
    /** null clears it. */
    idNumber: idNumberInput.nullable().optional(),
    idNumberType: IdNumberTypeSchema.optional(),
    position: z.string().trim().max(120).nullable().optional(),
    startOn: isoDay.optional(),
    /** A day ends the employee (the Leaving items are added the first time); null reopens them (a re-hire). */
    endOn: isoDay.nullable().optional(),
  })
  .openapi('UpdateEmployeeRequest');

export const SetItemStatusRequestSchema = z
  .object({
    /** PENDING reopens the item: back to UPLOADED when it has a file, else PENDING. CONFIRMED needs a file. */
    status: z.enum(['CONFIRMED', 'NOT_APPLICABLE', 'PENDING']),
  })
  .openapi('SetChecklistItemStatusRequest');

export const StartPayrollUploadRequestSchema = z
  .object({
    filename: z.string().min(1).max(200),
    mimeType: z.enum(PAYROLL_MIME_TYPES),
    sizeBytes: z.number().int().min(1).max(PAYROLL_MAX_FILE_BYTES),
  })
  .openapi('StartPayrollUploadRequest');

export const StartPayrollUploadResponseSchema = z
  .object({
    fileId: z.string().uuid(),
    upload: z.object({ url: z.string().url(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()), expiresAt: z.string().datetime() }),
  })
  .openapi('StartPayrollUploadResponse');

export const PayrollDownloadQuerySchema = z.object({
  /** `inline` shows it (audited as viewed); `attachment` (the default) saves it (audited as downloaded). */
  disposition: z.enum(['attachment', 'inline']).optional(),
});

export const PayrollDownloadSchema = z
  .object({ url: z.string().url(), expiresAt: z.string().datetime(), filename: z.string(), mimeType: z.string() })
  .openapi('PayrollDownload');

// ---- MUT-993: upload links ----------------------------------------------------------------------------------------

export const UploadLinkCreatedSchema = z
  .object({
    /** Shown once: the store keeps only its digest. The page puts it in the link's fragment, never a path or query. */
    token: z.string(),
    expiresAt: z.string().datetime(),
  })
  .openapi('UploadLinkCreated');

const token = z.string().min(20).max(100).openapi({ description: 'The upload link’s token, from the link’s fragment. Only ever in a request body.' });

export const UploadLinkTokenRequestSchema = z.object({ token }).openapi('UploadLinkTokenRequest');

export const UploadLinkCheckSchema = z
  .object({
    firstName: z.string(),
    /** The page opens in Arabic (ADR-077) until the employee picks another language. */
    locale: z.literal('ar'),
    items: z.array(
      z.object({
        key: z.string(),
        group: ChecklistGroupSchema,
        required: z.boolean(),
        names: z.object({ ar: z.string(), en: z.string(), he: z.string() }),
        /** DONE once uploaded, confirmed or not needed; nothing else of the item is shown. */
        status: z.enum(['PENDING', 'DONE']),
      }),
    ),
  })
  .openapi('UploadLinkCheck');

export const UploadLinkStartRequestSchema = z
  .object({
    token,
    itemKey: z.string().regex(/^[a-z]{2}\.[a-z0-9_]{1,50}$/),
    filename: z.string().min(1).max(200),
    mimeType: z.enum(PAYROLL_MIME_TYPES),
    sizeBytes: z.number().int().min(1).max(PAYROLL_MAX_FILE_BYTES),
  })
  .openapi('UploadLinkStartRequest');

export const UploadLinkCompleteRequestSchema = z
  .object({
    token,
    itemKey: z.string().regex(/^[a-z]{2}\.[a-z0-9_]{1,50}$/),
    fileId: z.string().uuid(),
  })
  .openapi('UploadLinkCompleteRequest');

export const UploadLinkCompleteSchema = z.object({ key: z.string(), status: z.literal('DONE') }).openapi('UploadLinkComplete');

// ---- MUT-994: payslips ---------------------------------------------------------------------------------------------

/** A payslip is a PDF (ADR-396): at most 5 MB. */
export const PAYSLIP_MAX_BYTES = 5 * 1024 * 1024;
export const MATCH_IDS_MAX = 500;

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).openapi({ example: '2026-11', description: 'A payroll month, YYYY-MM.' });

export const PayslipIdParamSchema = EmployeeIdParamSchema.extend({ payslipId: z.string().uuid().openapi({ param: { name: 'payslipId', in: 'path' } }) });

export const PayslipSchema = z
  .object({
    /** The payslip's file id: what start-upload answered as `fileId`. */
    id: z.string().uuid(),
    employeeId: z.string().uuid(),
    month,
    filename: z.string(),
    sizeBytes: z.number().int(),
    /** MUT-56: downloadable only once CLEAN. */
    scanStatus: PayrollScanStatusSchema,
    uploadedAt: z.string().datetime(),
    /** Who filed it (the owner or the accountant). */
    uploadedByUserId: z.string().uuid().nullable(),
    /** MUT-1575 (ADR-562): the salary expense it proves, and whether that expense says how it was paid; null = none yet. */
    salary: z.object({ expenseId: z.string().uuid(), paid: z.boolean() }).nullable(),
  })
  .openapi('Payslip');

export const PayslipListSchema = z.object({ items: z.array(PayslipSchema) }).openapi('PayslipList');

export const StartPayslipUploadRequestSchema = z
  .object({
    month,
    filename: z.string().min(1).max(200),
    mimeType: z.literal('application/pdf'),
    sizeBytes: z.number().int().min(1).max(PAYSLIP_MAX_BYTES),
  })
  .openapi('StartPayslipUploadRequest');

export const CompletePayslipRequestSchema = z
  .object({
    /** The month the upload was started for. */
    month,
    /** MUT-997: `BULK` for a file that is one of a bulk upload (metering only). Default SINGLE. */
    batch: z.enum(['SINGLE', 'BULK']).optional(),
  })
  .openapi('CompletePayslipRequest');

export const PayslipReadingSchema = z
  .object({
    status: z.enum(['READ', 'UNSURE', 'NONE']).openapi({ description: 'READ: one net pay found. UNSURE: several different figures, none proposed. NONE: no text layer or no net pay line (type it).' }),
    netMinor: z.string().regex(/^\d{1,15}$/).nullable().openapi({ description: 'Net pay in minor units of `currency`; only when READ.' }),
    currency: z.string().length(3),
    readMonth: month.nullable().openapi({ description: 'The one month the text names, if it names exactly one.' }),
    monthAgrees: z.boolean().nullable().openapi({ description: 'The text names the payslip’s month (true), another month (false) or none (null).' }),
    employeeAgrees: z.boolean().nullable().openapi({ description: 'The employee’s name or the last 4 digits of their ID are in the text. Never the text itself.' }),
    candidates: z.array(z.object({ expenseId: z.string().uuid(), occurredOn: z.string() })).max(5).openapi({ description: 'Live Salaries expenses of the same amount and currency in the payslip month or the next, not yet proved by a payslip.' }),
  })
  .openapi('PayslipReading');

export const LinkPayslipExpenseRequestSchema = z.object({ expenseId: z.string().uuid() }).openapi('LinkPayslipExpenseRequest');

export const MatchIdsRequestSchema = z
  .object({
    /** ID numbers found on the device in the payslip files: at most 500, each at most 20 characters. Never logged. */
    candidates: z.array(z.string().min(1).max(20)).min(1).max(MATCH_IDS_MAX),
  })
  .openapi('MatchIdsRequest');

export const MatchIdsResponseSchema = z
  .object({ matches: z.array(z.object({ candidate: z.string(), employeeId: z.string().uuid() })) })
  .openapi('MatchIdsResponse');

export const PayrollMonthStatusQuerySchema = z.object({ month: month.optional() });

export const PayrollMonthStatusSchema = z
  .object({
    month,
    items: z.array(
      z.object({
        profileId: z.string().uuid(),
        /** Employees active in the month. */
        active: z.number().int(),
        /** Of those, how many have a live payslip for the month. */
        withPayslip: z.number().int(),
        /** MUT-1575: of those payslips, how many link a salary expense that says how it was paid. */
        paid: z.number().int(),
      }),
    ),
  })
  .openapi('PayrollMonthStatus');
