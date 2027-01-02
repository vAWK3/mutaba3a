import { createRoute, z } from '@hono/zod-openapi';
import * as S from './schemas.js';

/** MUT-2505 / MUT-2506: every setup route, declared in one place; the handlers are one file per section. */
export const SETUP_BASE = '/partner/v1/{provider}/profiles/{profileId}/setup';
/** The paths whose credentials these routes check themselves (app.ts keeps the plain service-token door off them). */
export const PARTNER_SETUP_PATTERN = /^\/partner\/v1\/[^/]+\/profiles\/[^/]+\/setup(\/.*)?$/;

const tags = ['Business setup'];
/** The person, proved by their Barmajiyat token, beside the caller's service token. */
const PERSON = [{ serviceToken: [], identityToken: [] }];
const json = <T>(schema: T, description: string) => ({ description, content: { 'application/json': { schema } } });
const body = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const imageContent = { 'image/png': { schema: z.string().openapi({ format: 'binary' }) }, 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) } };
const SINCE = ' 404 while BUSINESS_SETUP is off.';

export const rightsRoute = createRoute({
  method: 'get', path: SETUP_BASE, tags, security: PERSON,
  summary: 'What this person may see and change on the business’s setup, per section (MUT-2505)',
  description: `The person’s rights (owners and co-owners everything; team Admins the employees; bookkeepers read; submitters read Business; people a connected app names as managing employees, the employees) narrowed by the caller’s permissions. The server refuses whatever this does not allow, whatever a screen shows.${SINCE}`,
  request: { params: S.SetupParamsSchema },
  responses: { 200: json(S.SetupRightsAnswerSchema, 'The rights'), ...S.readRefusals },
});

export const employeesRoute = createRoute({
  method: 'get', path: `${SETUP_BASE}/employees`, tags, security: PERSON,
  summary: 'The business’s employees, as this person may see them (MUT-2505)',
  description: `Only the last 4 of an ID number.${SINCE}`,
  request: { params: S.SetupParamsSchema, query: S.SetupEmployeeListQuerySchema },
  responses: { 200: json(S.SetupEmployeeListSchema, 'A page'), ...S.readRefusals },
});
export const addEmployeeRoute = createRoute({
  method: 'post', path: `${SETUP_BASE}/employees`, tags, security: PERSON,
  summary: 'Add an employee (MUT-2505)', description: `No If-Match.${SINCE}`,
  request: { params: S.SetupParamsSchema, headers: S.SetupKeyHeaderSchema, body: body(S.SetupAddEmployeeSchema) },
  responses: { 201: json(S.SetupCreatedSchema, 'Added'), ...S.changeRefusals() },
});
export const changeEmployeeRoute = createRoute({
  method: 'patch', path: `${SETUP_BASE}/employees/{employeeId}`, tags, security: PERSON,
  summary: 'Change, end or reopen an employee (MUT-2505)', description: `If-Match: the employee’s \`version\`.${SINCE}`,
  request: { params: S.SetupEmployeeParamsSchema, headers: S.SetupChangeHeaderSchema, body: body(S.SetupChangeEmployeeSchema) },
  responses: { 200: json(S.SetupChangedSchema, 'Saved'), ...S.changeRefusals() },
});
export const employeeIdNumberRoute = createRoute({
  method: 'get', path: `${SETUP_BASE}/employees/{employeeId}/id-number`, tags, security: PERSON,
  summary: 'One employee’s full ID number (MUT-2506)',
  description: `Owners and co-owners, confirmed with a passkey or an emailed code. One person per call, at most 10 per 10 minutes per reader; every read is audited without the number; \`no-store\`.${SINCE}`,
  request: { params: S.SetupEmployeeParamsSchema },
  responses: { 200: json(S.SetupIdNumberSchema, 'The number, or null when none is kept'), ...S.readRefusals, 401: S.changeRefusals({ confirm: true })[401] },
});

export const businessRoute = createRoute({
  method: 'get', path: `${SETUP_BASE}/business`, tags, security: PERSON,
  summary: 'The business’s details (MUT-2506)', description: `What this person may see; the owner’s own ID number never, its last 4 for the main owner.${SINCE}`,
  request: { params: S.SetupParamsSchema },
  responses: { 200: json(S.SetupBusinessSchema, 'The details'), ...S.readRefusals },
});
export const imageRoute = createRoute({
  method: 'get', path: `${SETUP_BASE}/images/{slot}`, tags, security: PERSON,
  summary: 'The logo, signature or stamp (MUT-2506)', description: `Signature and stamp: owners only. 404 when the slot is empty.${SINCE}`,
  request: { params: S.SetupImageParamsSchema },
  responses: {
    200: { description: 'The image', content: imageContent },
    ...S.readRefusals,
  },
});

export const changeLogoRoute = createRoute({
  method: 'put', path: `${SETUP_BASE}/images/logo`, tags, security: PERSON,
  summary: 'Set the logo (MUT-2731)',
  description: `The raw PNG or JPEG file, at most 256 KB (413 beyond): the cap, checks and storage of PUT /v1/issuer/logo. The type is read from the file itself. Owners and co-owners; no passkey or emailed code. Each upload is kept unchanged, so documents already issued go on printing the logo they were issued with. If-Match: \`versions.logo\` of the business read. \`changed\` is \`["logo"]\`; read the business again for its new \`sha256\`. Every connected app gets \`business_identity.changed\`. Since 1.651.0-mut2731.${SINCE}`,
  request: { params: S.SetupParamsSchema, headers: S.SetupChangeHeaderSchema, body: { required: true as const, content: imageContent } },
  responses: {
    200: json(S.SetupChangedSchema, 'Saved'),
    ...S.changeRefusals({ conflicts: 'BRAND_IMPORT_PENDING' }),
    413: S.refusal('PAYLOAD_TOO_LARGE: over 256 KB'),
    422: S.refusal('VALIDATION_FAILED, details { fields, reasons }, or { field: body, reason: LOGO_NOT_AN_IMAGE } for a file that is not a PNG or a JPEG; IDEMPOTENCY_KEY_REUSED'),
  },
});

const IMAGE_422 = S.refusal('VALIDATION_FAILED, details { fields, reasons }, or { field: body, reason: NOT_AN_IMAGE } for a file that is not a PNG or a JPEG; IDEMPOTENCY_KEY_REUSED');
const SIGN_IMAGE = 'Owners and co-owners, confirmed with a passkey or an emailed code. If-Match: `versions.signature` or `versions.stamp` of the money read. Documents already issued keep the one they were issued with. Since 1.690.0-mut2790.';
export const changeSignImageRoute = createRoute({
  method: 'put', path: `${SETUP_BASE}/images/{slot}`, tags, security: PERSON,
  summary: 'Set the signature or the stamp (MUT-2790)',
  description: `The raw PNG or JPEG file, at most 256 KB (413 beyond): the cap, checks and storage of PUT /v1/issuer/signature and /v1/issuer/stamp. ${SIGN_IMAGE}${SINCE}`,
  request: { params: S.SetupSignImageParamsSchema, headers: S.SetupChangeHeaderSchema, body: { required: true as const, content: imageContent } },
  responses: { 200: json(S.SetupChangedSchema, 'Saved'), ...S.changeRefusals({ confirm: true, conflicts: 'BRAND_IMPORT_PENDING' }), 413: S.refusal('PAYLOAD_TOO_LARGE: over 256 KB'), 422: IMAGE_422 },
});
export const removeSignImageRoute = createRoute({
  method: 'delete', path: `${SETUP_BASE}/images/{slot}`, tags, security: PERSON,
  summary: 'Remove the signature or the stamp (MUT-2790)',
  description: `New documents print without it. ${SIGN_IMAGE}${SINCE}`,
  request: { params: S.SetupSignImageParamsSchema, headers: S.SetupChangeHeaderSchema },
  responses: { 200: json(S.SetupChangedSchema, 'Removed'), ...S.changeRefusals({ confirm: true, conflicts: 'BRAND_IMPORT_PENDING' }) },
});

const PAPERS_SINCE = ' Since 1.690.0-mut2790. 404 while BUSINESS_SETUP or BUSINESS_PAPERS is off.';
export const papersRoute = createRoute({
  method: 'get', path: `${SETUP_BASE}/papers`, tags, security: PERSON,
  summary: 'The business’s papers, one row per kind (MUT-2790)',
  description: `Every kind of the business’s country in its order, then the custom ones it uses, each with its file or none. Owners and co-owners: the papers include the owner’s ID.${PAPERS_SINCE}`,
  request: { params: S.SetupParamsSchema },
  responses: { 200: json(S.SetupPapersSchema, 'The papers'), ...S.readRefusals },
});
export const savePaperRoute = createRoute({
  method: 'put', path: `${SETUP_BASE}/papers/{kind}`, tags, security: PERSON,
  summary: 'Add or replace a paper (MUT-2790)',
  description: `The file with its dates, in one call: a PDF, JPEG, PNG or HEIC of at most 15 MB (413 beyond), checked and scanned as MTB3A’s own. It opens once the scan is clean (\`ready\`). The one before is kept 30 days. Owners and co-owners. If-Match: the kind’s \`version\`, also while it has no file.${PAPERS_SINCE}`,
  request: { params: S.SetupPaperParamsSchema, headers: S.SetupChangeHeaderSchema, body: { required: true as const, content: { 'multipart/form-data': { schema: S.SetupPaperUploadSchema } } } },
  responses: {
    200: json(S.SetupChangedSchema, 'Saved'),
    ...S.changeRefusals(),
    413: S.refusal('PAYLOAD_TOO_LARGE: over 15 MB'),
    422: S.refusal('VALIDATION_FAILED, details { fields, reasons }, or details.reason FILE_REQUIRED, MIME_TYPE_UNSUPPORTED, FILE_TOO_LARGE, FILENAME_INVALID, UPLOAD_MISMATCH (the file is not what it says) or EXPIRES_BEFORE_ISSUED; IDEMPOTENCY_KEY_REUSED'),
    503: S.refusal('ATTACHMENTS_NOT_CONFIGURED; PARTNER_SERVICE_NOT_CONFIGURED; SERVICE_UNAVAILABLE'),
  },
});
export const removePaperRoute = createRoute({
  method: 'delete', path: `${SETUP_BASE}/papers/{kind}`, tags, security: PERSON,
  summary: 'Remove a paper (MUT-2790)',
  description: `Kept 30 days in MTB3A for the undo. 404 when the kind has no paper. Owners and co-owners. If-Match: the kind’s \`version\`.${PAPERS_SINCE}`,
  request: { params: S.SetupPaperParamsSchema, headers: S.SetupChangeHeaderSchema },
  responses: { 200: json(S.SetupChangedSchema, 'Removed'), ...S.changeRefusals() },
});
export const openPaperRoute = createRoute({
  method: 'get', path: `${SETUP_BASE}/papers/{kind}/file`, tags, security: PERSON,
  summary: 'Open a paper (MUT-2790)',
  description: `A signed link to the file, working 120 seconds. 409 CONFLICT reason FILE_NOT_READY before its scan is clean. Owners and co-owners.${PAPERS_SINCE}`,
  request: { params: S.SetupPaperParamsSchema },
  responses: { 200: json(S.SetupPaperLinkSchema, 'The link'), ...S.readRefusals, 409: S.refusal('CONFLICT, details.reason FILE_NOT_READY, ACCOUNT_NOT_CONNECTED or ACCOUNT_UNAVAILABLE'), 503: S.refusal('ATTACHMENTS_NOT_CONFIGURED; PARTNER_SERVICE_NOT_CONFIGURED; SERVICE_UNAVAILABLE') },
});

const businessChange = <P extends string, Z extends z.ZodType>(path: P, summary: string, description: string, schema: Z, options: { confirm?: boolean; conflicts?: string } = {}) =>
  createRoute({
    method: 'patch', path, tags, security: PERSON, summary, description: `${description} If-Match: the group’s \`version\`.${SINCE}`,
    request: { params: S.SetupParamsSchema, headers: S.SetupChangeHeaderSchema, body: body(schema) },
    responses: { 200: json(S.SetupChangedSchema, 'Saved'), ...S.changeRefusals(options) },
  });
export const changeNameRoute = businessChange(`${SETUP_BASE}/business/name`, 'Change the name, names per language, colour or social links (MUT-2506)', 'Owners and co-owners. A Malafat firm’s main name is changed in Malafat (MANAGED_IN_MALAFAT, field `name`; MUT-2891); the names per language, colour and links still change here.', S.SetupChangeNameSchema, { conflicts: 'BRAND_IMPORT_PENDING, MANAGED_IN_MALAFAT' });
export const changeLegalRoute = businessChange(`${SETUP_BASE}/business/legal`, 'Change the legal name, trade name, type or tax numbers (MUT-2506)', 'Owners and co-owners, confirmed with a passkey or an emailed code.', S.SetupChangeLegalSchema, { confirm: true, conflicts: 'MANAGED_IN_MALAFAT' });
export const changeAddressRoute = businessChange(`${SETUP_BASE}/business/address`, 'Change the address (MUT-2506)', 'Owners and co-owners.', S.SetupChangeAddressSchema, { conflicts: 'MANAGED_IN_MALAFAT' });
export const changeContactRoute = businessChange(`${SETUP_BASE}/business/contact`, 'Change the phone, email or website (MUT-2506)', 'Owners and co-owners. Before the invoicing details exist they are held on the profile and the details take them (MUT-2791, since 1.666.0-mut2791).', S.SetupChangeContactSchema, { conflicts: 'BRAND_IMPORT_PENDING, MANAGED_IN_MALAFAT' });
export const changeOwnerIdRoute = createRoute({
  method: 'put', path: `${SETUP_BASE}/business/owner-id`, tags, security: PERSON,
  summary: 'Change the owner’s own ID number (MUT-2506)',
  description: `The main owner alone, confirmed with a passkey or an emailed code. Answers the last 4 only. If-Match: \`versions.ownerId\`.${SINCE}`,
  request: { params: S.SetupParamsSchema, headers: S.SetupChangeHeaderSchema, body: body(S.SetupChangeOwnerIdSchema) },
  responses: { 200: json(S.SetupOwnerIdChangedSchema, 'Saved'), ...S.changeRefusals({ confirm: true, conflicts: 'MANAGED_IN_MALAFAT' }) },
});

export const moneyRoute = createRoute({
  method: 'get', path: `${SETUP_BASE}/money`, tags, security: [...PERSON, { serviceToken: [] }],
  summary: 'The business’s Money setup (MUT-2506)',
  description: `With the person’s token: what that person may see. A connected app may read with its service token alone (\`money:read\`): the bank account’s last 4 only, unless it holds \`money:bank_details\`, and nothing is changed. An app not connected to the business is 404. \`SETUP\` without a person is 401. Re-read on \`money_setup.changed\`.${SINCE}`,
  request: { params: S.SetupParamsSchema },
  responses: { 200: json(S.SetupMoneySchema, 'Money setup'), ...S.readRefusals },
});
export const changeBankRoute = createRoute({
  method: 'put', path: `${SETUP_BASE}/money/bank-account`, tags, security: PERSON,
  summary: 'Set the bank account printed on invoices (MUT-2506)',
  description: `Owners and co-owners, confirmed with a passkey or an emailed code. Removing it stays in MTB3A. If-Match: \`versions.bank\`.${SINCE}`,
  request: { params: S.SetupParamsSchema, headers: S.SetupChangeHeaderSchema, body: body(S.SetupChangeBankSchema) },
  responses: { 200: json(S.SetupChangedSchema, 'Saved'), ...S.changeRefusals({ confirm: true, conflicts: 'DUPLICATE_ACCOUNT' }) },
});
export const changeTermsRoute = businessChange(`${SETUP_BASE}/money/terms`, 'Change payment terms, prices with VAT or the footer (MUT-2506)', 'Owners and co-owners.', S.SetupChangeTermsSchema, { conflicts: 'ISSUER_DETAILS_REQUIRED, BRAND_IMPORT_PENDING' });
export const addAccountantRoute = createRoute({
  method: 'post', path: `${SETUP_BASE}/money/accountants`, tags, security: PERSON,
  summary: 'Invite an accountant (MUT-2506)', description: `Owners and co-owners, confirmed with a passkey or an emailed code. No If-Match.${SINCE}`,
  request: { params: S.SetupParamsSchema, headers: S.SetupKeyHeaderSchema, body: body(S.SetupAddAccountantSchema) },
  responses: { 201: json(S.SetupCreatedSchema, 'Invited'), ...S.changeRefusals({ confirm: true, conflicts: 'ACCOUNTANT_LIMIT, ALREADY_INVITED' }) },
});
export const removeAccountantRoute = createRoute({
  method: 'delete', path: `${SETUP_BASE}/money/accountants/{grantId}`, tags, security: PERSON,
  summary: 'Remove an accountant (MUT-2506)', description: `Owners and co-owners, confirmed. If-Match: \`versions.accountants\`.${SINCE}`,
  request: { params: S.SetupGrantParamsSchema, headers: S.SetupChangeHeaderSchema },
  responses: { 200: json(S.SetupChangedSchema, 'Removed'), ...S.changeRefusals({ confirm: true }) },
});
export const accountantAccessRoute = createRoute({
  method: 'put', path: `${SETUP_BASE}/money/accountants/{grantId}/access`, tags, security: PERSON,
  summary: 'Change what an accountant may do (MUT-2506)', description: `Owners and co-owners, confirmed. If-Match: \`versions.accountants\`.${SINCE}`,
  request: { params: S.SetupGrantParamsSchema, headers: S.SetupChangeHeaderSchema, body: body(S.SetupAccountantAccessSchema) },
  responses: { 200: json(S.SetupChangedSchema, 'Saved'), ...S.changeRefusals({ confirm: true }) },
});

// ---- A connected app names who manages employees (Basel, 2026-12-28: Mthool's HR managers) --------------------------
const APP = [{ serviceToken: [] }];
const APP_REFUSALS = {
  401: S.readRefusals[401],
  403: S.readRefusals[403],
  404: S.readRefusals[404],
  503: S.readRefusals[503],
};
const EDITORS = 'A connected app that writes the people directory (`people:write`: Mthool) names who manages employees there (its HR managers), by Barmajiyat Identity uid. On the setup page that person may then read and change the employees, and nothing else.';
export const peopleEditorsRoute = createRoute({
  method: 'get', path: `${SETUP_BASE}/people-editors`, tags, security: APP,
  summary: 'Who this app named as managing employees (MUT-2505)', description: `${EDITORS}${SINCE}`,
  request: { params: S.SetupParamsSchema },
  responses: { 200: json(S.SetupEditorListSchema, 'Their uids'), ...APP_REFUSALS },
});
export const addPeopleEditorRoute = createRoute({
  method: 'put', path: `${SETUP_BASE}/people-editors/{uid}`, tags, security: APP,
  summary: 'Name a person as managing employees (MUT-2505)', description: `${EDITORS} Safe to repeat.${SINCE}`,
  request: { params: S.SetupEditorParamsSchema },
  responses: { 204: { description: 'Named' }, ...APP_REFUSALS },
});
export const removePeopleEditorRoute = createRoute({
  method: 'delete', path: `${SETUP_BASE}/people-editors/{uid}`, tags, security: APP,
  summary: 'Take that away (MUT-2505)', description: `${EDITORS} Safe to repeat.${SINCE}`,
  request: { params: S.SetupEditorParamsSchema },
  responses: { 204: { description: 'Removed' }, ...APP_REFUSALS },
});
