import { z } from '@hono/zod-openapi';
import { IncomeTaxTrackSchema, IntegrationSchema, IssuingIdentitySchema, OrganizationAddressSchema, ProvisionPartnerProfileBaseSchema } from '../schemas.js';
import { UpdateTaxIdentityRequestSchema } from '../tax-identity/schemas.js';
import { PartnerBrandSchema } from '../business-brand/schemas.js';

/** MUT-1970 (ADR-557): the partner door's business identity bodies and answers. */
const SINCE = ' MUT-1970 (ADR-557), with `one_business_identity`. Since 1.430.0-mut1970.';

export const PartnerBusinessIdentitySchema = IssuingIdentitySchema.extend({
  profileId: z.string().uuid(),
  version: z.number().int().min(0).openapi({ description: 'Send it back as If-Match on PATCH. 0 until the first change. Moves on every change, from any app.' }),
  country: z.string().nullable().openapi({ description: 'The business’s country (ISO 3166-1 alpha-2), the one MTB3A’s own rules use. Null = not known: never read it as a default country. It can differ from `address.country`. Since 1.668.0-mut2438.' }),
  countryConfirmed: z.boolean().openapi({ description: 'True once the owner confirmed `country`; false while it is only assumed from the invoicing details, or not known. Since 1.668.0-mut2438.' }),
  number: z
    .object({
      kind: z.enum(['companyNumber', 'vatFileNumber', 'idNumber']).openapi({ description: 'Which number documents print: a company’s, nonprofit’s or partnership’s company number; a dealer’s VAT file, else their ID.' }),
      value: z.string().nullable().openapi({ description: 'The number documents print, whole (an ID included: every document prints it).' }),
      last4: z.string(),
    })
    .nullable()
    .openapi({ description: 'The number documents print; null while the type has none.' }),
  address: z
    .object({ line1: z.string(), city: z.string(), postalCode: z.string().nullable(), country: z.string().nullable() })
    .nullable()
    .openapi({ description: 'The profile’s address; null while it has none.' }),
  tradeName: z.string().nullable(),
  incomeTaxTrack: IncomeTaxTrackSchema.nullable(),
  companyNumber: z.string().nullable(),
  vatFileNumber: z.string().nullable(),
  withholdingFileNumber: z.string().nullable(),
  brand: PartnerBrandSchema.openapi({ description: 'MUT-1883 (ADR-542): the business’s branding. Since 1.457.0-mut1883.' }),
}).openapi('PartnerBusinessIdentity', { description: `A profile’s business identity as every app shows it: the setup read’s \`identity\` block, its version, and the rest of Business details an app prints.${SINCE}` });

/** The identity fields a partner may send (Business details' own), and the address. */
export const BusinessIdentityInputSchema = UpdateTaxIdentityRequestSchema.extend({
  country: z.string().regex(/^[A-Z]{2}$/).optional().openapi({ description: 'The business’s country (ISO 3166-1 alpha-2), confirmed by its owner. Needs an address: the one sent, or the one the business has (422 ADDRESS_REQUIRED). It does not change after the first issued document (409 COUNTRY_LOCKED). On PATCH, send it alone or with `address`. Since 1.668.0-mut2438.' }),
  address: OrganizationAddressSchema.optional().openapi({ description: 'The business address (the profile’s). Not cleared here.' }),
})
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Send at least one field' })
  .openapi('BusinessIdentityInput', { description: `Business details’ fields as PUT /v1/profiles/{id}/tax-identity takes them (a field left out keeps its value; null clears it), plus the address.${SINCE}` });

export const PartnerBusinessIdentityWrittenSchema = PartnerBusinessIdentitySchema.extend({
  warnings: z.array(z.enum(['WITHHOLDING_FILE_UNUSUAL'])),
}).openapi('PartnerBusinessIdentityWritten');

export const PartnerEventSchema = z
  .object({
    seq: z.number().int().openapi({ description: 'Orders the feed. Pass the last one you handled as `after`.' }),
    type: z.enum(['business_identity.changed', 'customer.changed', 'matter.created', 'entitlements.changed', 'ledger_event.posted', 'ledger_event.held', 'ledger_event.reversed', 'employee.created', 'employee.updated', 'employee.ended', 'payroll.payslip_filed', 'payroll.paid', 'payroll.reverted', 'money_setup.changed']).openapi({ description: 'MUT-1899: `customer.changed` (re-read GET /v1/customers/{entityId}) and `matter.created` (GET /v1/projects/{entityId}) go to Malafat only, for a profile whose money MTB3A owns. MUT-1783: `entitlements.changed` (re-read GET /partner/v1/{provider}/entitlements; `version` is that answer’s). MUT-1290: `ledger_event.*` is an event this app posted to the books; `entityId` is the `id` its answer gave. MUT-1822: `employee.*` (re-read GET /partner/v1/{provider}/people/employees/{entityId}) goes to apps that may read the people directory; `version` is the change’s `seq` in GET /partner/v1/{provider}/people/events. Since 1.602.0-mut1822. MUT-2431: `payroll.*` (re-read GET /partner/v1/{provider}/profiles/{profileId}/payroll/filings/{entityId}; `version` is that answer’s `stateVersion`) goes to apps that may file months of hours. Since 1.612.0-mut2431. MUT-2506: `money_setup.changed` (re-read GET /partner/v1/{provider}/profiles/{profileId}/setup/money; `version` is the change’s time in seconds) goes to apps that may read the Money setup, while BUSINESS_SETUP is on. Ignore a type you do not know.' }),
    profileId: z.string().uuid(),
    entityId: z.string().uuid().nullable().openapi({ description: 'The customer, project, ledger event, employee or payroll filing of an entity event; null for business_identity.changed. Since 1.480.0-mut1899.' }),
    version: z.number().int().openapi({ description: 'The version the change produced; re-read when yours is older.' }),
    occurredAt: z.string().datetime(),
  })
  .openapi('PartnerEvent', { description: `Ids and a version, never a value: re-read the business identity.${SINCE}` });

export const PartnerEventListQuerySchema = z.object({
  after: z.coerce.number().int().min(0).default(0).openapi({ description: 'The `seq` of the last event you handled; 0 from the start. Every event at or before it counts as delivered.' }),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const PartnerEventPageSchema = z.object({ items: z.array(PartnerEventSchema), next: z.number().int().openapi({ description: 'Pass as `after` to continue; equals `after` when nothing is new.' }) }).openapi('PartnerEventPage');

/** The provisioning body (MUT-1881) with the business identity a new profile starts with (MUT-1970). */
export const ProvisionPartnerProfileRequestSchema = ProvisionPartnerProfileBaseSchema.extend({
  organizationId: z.string().uuid().toLowerCase().optional().openapi({ description: 'BAR-131: the organization’s id in the Team service, when the business started in an app other than MTB3A. Its MTB3A record gets this id and the Team service’s name (`displayName` only when it has none). The person must be its owner. When MTB3A has the record already, it is connected to the tenant instead. Not with `profileId`. Since 1.693.0-bar131.' }),
  businessIdentity: BusinessIdentityInputSchema.optional().openapi({
    description: `The business details the owner entered in the app. Used only when this call creates the profile, through Business details’ validation (a refusal creates nothing); a tenant that already has a profile keeps its details (\`businessIdentityApplied\` false): read them instead.${SINCE} 422 FEATURE_OFF while it is off.`,
  }),
}).openapi('ProvisionPartnerProfileRequest');

export const ProvisionPartnerProfileResponseSchema = z
  .object({
    profileId: z.string().uuid().openapi({ description: 'The business id every app maps its tenant to (ADR-543 d1).' }),
    created: z.boolean().openapi({ description: 'True when this call made the profile; false when the tenant already had one (an operator connected it, or an earlier call made it).' }),
    integration: IntegrationSchema,
    owner: z.enum(['SET', 'KEPT', 'NONE']).openapi({ description: 'MUT-2554 (ADR-799): SET, the person whose token was sent owns the business (also on a repeated call); KEPT, someone else owns it, it is a firm whose owner did not make it in MTB3A, or no person was sent; NONE, nobody owns it (made before 1.637.0; only the operator gives it an owner). Since 1.638.0-mut2554.' }),
    teamRegistered: z.boolean().optional().openapi({ description: 'Only with owner SET: whether the Team service has the business with this owner now. False = MTB3A’s reconciler does it within minutes. Since 1.638.0-mut2554.' }),
    country: z.string().nullable().openapi({ description: 'As the business identity’s `country`. Since 1.668.0-mut2438.' }),
    countryConfirmed: z.boolean().openapi({ description: 'As the business identity’s `countryConfirmed`. Since 1.668.0-mut2438.' }),
    businessIdentityApplied: z.boolean().optional().openapi({ description: `Whether the sent \`businessIdentity\` became the new profile’s; false for a profile that existed (its details are kept). Present only when it was sent.${SINCE}` }),
  })
  .openapi('ProvisionPartnerProfileResponse');

/** MUT-2554 (ADR-799): "a business you already have". */
export const PartnerPersonBusinessesSchema = z
  .object({
    account: z.enum(['CONNECTED', 'NONE', 'CONNECT_FIRST']).openapi({ description: 'CONNECTED: the person has an MTB3A account; NONE: they have none (making a business makes it); CONNECT_FIRST: an MTB3A account has their verified address and is not connected yet, so they sign in to MTB3A with Barmajiyat once first.' }),
    items: z.array(
      z.object({
        profileId: z.string().uuid(),
        name: z.string(),
        connection: z.enum(['NONE', 'CONNECTED', 'DISCONNECTED']).openapi({ description: 'This app’s own connection to it. Only NONE can be picked.' }),
        externalTenantId: z.string().nullable().openapi({ description: 'This app’s own tenant id while CONNECTED; null otherwise.' }),
      }),
    ),
  })
  .openapi('PartnerPersonBusinesses');
