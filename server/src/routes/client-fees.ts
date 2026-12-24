import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { addCharge, billingOf, readFee, setFee, type ClientFees } from '../client-fees/fees.js';
import { formatMoney, type Currency } from '../money.js';
import { MAX_BILLING_DAY } from '../retainers/schedule.js';
import { AmountSchema, CurrencySchema, ErrorEnvelopeSchema, IsoDateSchema, IsoMonthSchema } from '../schemas.js';

/**
 * MUT-1727 (epic MUT-1368, ADR-512, design §17.2): an accountant office bills its clients on its own books. Session only,
 * no X-Mutaba3a-Profile; a member of the office who opens the client. Owed income only, never a document.
 *
 *   GET|PUT /v1/clients/{profileId}/fee      the client's fee: amount, cadence (monthly, every two months, yearly), start
 *   POST    /v1/clients/{profileId}/charges  a one-off service the client owes
 *   GET     /v1/clients/billing              every client on the desk: fee, next billing, owed to the office
 *
 * CLIENT_FEES off (or ACCOUNTANT_OFFICE off): 404 before authentication (the dark-launch gate, app.ts).
 */
export const CLIENT_FEE_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/clients/:profileId/fee',
  'PUT /v1/clients/:profileId/fee',
  'POST /v1/clients/:profileId/charges',
  'GET /v1/clients/billing',
]);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SINCE = ' MUT-1727 (ADR-512, design §17.2). Additive since 1.390.0-mut1727.';
const ProfileParam = z.object({ profileId: z.string().uuid().openapi({ param: { name: 'profileId', in: 'path' } }) });

const FeeCadenceSchema = z.enum(['MONTHLY', 'BIMONTHLY', 'YEARLY']).openapi('ClientFeeCadence');
const PricingBasisSchema = z.enum(['VAT_EXCLUSIVE', 'VAT_INCLUSIVE']);

export const ClientFeeInputSchema = z
  .object({
    amount: AmountSchema,
    currency: CurrencySchema.optional(),
    cadence: FeeCadenceSchema,
    startMonth: IsoMonthSchema,
    billingDay: z.number().int().min(1).max(MAX_BILLING_DAY),
    pricingBasis: PricingBasisSchema.optional(),
  })
  .strict()
  .openapi('ClientFeeInput');
export const SetClientFeeRequestSchema = z.object({ fee: ClientFeeInputSchema.nullable() }).strict().openapi('SetClientFeeRequest');
export const ClientFeeSchema = z
  .object({
    agreementId: z.string().uuid(),
    amount: z.string(),
    currency: CurrencySchema,
    cadence: FeeCadenceSchema,
    startMonth: z.string(),
    billingDay: z.number().int(),
    pricingBasis: PricingBasisSchema,
    nextBillingDate: z.string().nullable(),
  })
  .openapi('ClientFee');
export const ClientFeeViewSchema = z.object({ profileId: z.string().uuid(), fee: ClientFeeSchema.nullable() }).openapi('ClientFeeView');
export const AddClientChargeRequestSchema = z
  .object({ amount: AmountSchema, currency: CurrencySchema.optional(), label: z.string().trim().min(1).max(120), date: IsoDateSchema.optional(), pricingBasis: PricingBasisSchema.optional() })
  .strict()
  .openapi('AddClientChargeRequest');
export const ClientChargeSchema = z
  .object({ receivableId: z.string().uuid(), profileId: z.string().uuid(), amount: z.string(), currency: CurrencySchema, label: z.string(), date: z.string() })
  .openapi('ClientCharge');
const OwedSchema = z.object({ currency: CurrencySchema, balance: z.string() });
export const ClientBillingSchema = z
  .object({
    clients: z.array(
      z.object({ profileId: z.string().uuid(), name: z.string(), customerId: z.string().uuid().nullable(), fee: ClientFeeSchema.nullable(), owed: z.array(OwedSchema).nullable() }),
    ),
  })
  .openapi('ClientBilling');

const NOT_FOUND = errorResponse('Not one of the office’s clients you open, or off on this server (CLIENT_FEES)');
const NOT_LINKED = 'A client not linked to a customer is 422 VALIDATION_FAILED, details.reason CLIENT_NOT_LINKED.';

export function clientFeeRoutes(fees: ClientFees): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/{profileId}/fee',
      tags: ['Accountants'],
      summary: 'A client’s fee',
      description: `The fee the office charges this client, with charges that came due posted first; null when none. ${NOT_LINKED}${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileParam },
      responses: { 200: { description: 'The fee', content: { 'application/json': { schema: ClientFeeViewSchema } } }, 404: NOT_FOUND, 422: errorResponse('VALIDATION_FAILED: CLIENT_NOT_LINKED') },
    }),
    async (c) => {
      const { profileId } = c.req.valid('param');
      const fee = await readFee(fees, c.get('identity').user.id, profileId, c.get('now')(), c.get('requestId'));
      return c.json({ profileId, fee }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/clients/{profileId}/fee',
      tags: ['Accountants'],
      summary: 'Set a client’s fee',
      description: `Charged to the client’s customer on the office’s books from \`startMonth\` on \`billingDay\`, every month, every two months or once a year, as owed income (no document). Months already due post at once. The same fee again changes nothing. Another amount, billing day or pricing basis, with the same cadence, start month and currency, is a new version of the same fee from its next uncharged period (same agreementId; amount, billingDay and pricingBasis answer the latest terms). Another cadence, start month or currency stops the current fee after its last charged month and must start after what that fee covered (422 VALIDATION_FAILED, details.reason START_MONTH_COVERED with details.from). null stops the fee; charges already posted stay. ${NOT_LINKED}${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileParam, body: { required: true, content: { 'application/json': { schema: SetClientFeeRequestSchema } } } },
      responses: {
        409: errorResponse('CONFLICT: the fee changed meanwhile; try again'),
        200: { description: 'The fee now', content: { 'application/json': { schema: ClientFeeViewSchema } } },
        404: NOT_FOUND,
        422: errorResponse('VALIDATION_FAILED: CLIENT_NOT_LINKED, START_MONTH_COVERED, AMOUNT_INVALID, CURRENCY_MISMATCH'),
      },
    }),
    async (c) => {
      const { profileId } = c.req.valid('param');
      const { fee: input } = c.req.valid('json');
      const fee = await setFee(fees, c.get('identity').user.id, profileId, input, c.get('now')(), c.get('requestId'));
      return c.json({ profileId, fee }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/charges',
      tags: ['Accountants'],
      summary: 'Charge a client for a service',
      description: `A one-off service the client owes the office, as owed income on the client’s customer (no document), dated \`date\` (today when absent). ${NOT_LINKED}${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileParam, body: { required: true, content: { 'application/json': { schema: AddClientChargeRequestSchema } } } },
      responses: { 201: { description: 'Charged', content: { 'application/json': { schema: ClientChargeSchema } } }, 404: NOT_FOUND, 422: errorResponse('VALIDATION_FAILED: CLIENT_NOT_LINKED, AMOUNT_INVALID') },
    }),
    async (c) => {
      const { profileId } = c.req.valid('param');
      const body = c.req.valid('json');
      const r = await addCharge(fees, c.get('identity').user.id, profileId, body, c.get('now')(), c.get('requestId'));
      return c.json({ receivableId: r.id, profileId, amount: formatMoney({ minor: r.grossMinor, currency: r.currency as Currency }), currency: r.currency as Currency, label: body.label, date: r.postingDate }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/billing',
      tags: ['Accountants'],
      summary: 'Billing across the office’s clients',
      description: `Every client on your office desk: its customer, its fee with the next billing date, and what it owes the office per currency (null when not linked). Fees that came due are posted first.${SINCE}`,
      security: SESSION_ONLY,
      responses: { 200: { description: 'The clients', content: { 'application/json': { schema: ClientBillingSchema } } }, 404: errorResponse('No office, or off on this server (CLIENT_FEES)') },
    }),
    async (c) => {
      const clients = await billingOf(fees, c.get('identity').user.id, c.get('now')(), c.get('requestId'));
      return c.json({ clients }, 200);
    },
  );

  return app;
}
