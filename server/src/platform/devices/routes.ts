import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv, SessionSettings } from '../../auth/middleware.js';
import { requestClientIp } from '../../auth/sessions.js';
import { requireTwoFactor } from '../../auth/two-factor-flow.js';
import { ApiError } from '../../errors.js';
import { authLog, type AuthLogSink } from '../../observability/auth-log.js';
import { ownedProfileOf } from '../../personal-profile.js';
import type { RateLimiter } from '../../rate-limit.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { DEVICE_ONLY, PERSON } from '../../routes/security.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../../schemas.js';
import { CREDENTIAL_KINDS, INTEGRATION_PROVIDERS, PARTNER_APPS } from '../partner-apps.js';
import { deviceOf } from './auth.js';
import type { PartnerDeviceRecord } from './records.js';
import { completePairing, revokeDevice, startPairing, type PartnerDeviceDeps } from './service.js';

/**
 * MUT-1176: a partner app's devices (a Sondok point of sale).
 *
 *   Owner (session; owns the profile):
 *     POST   /v1/profiles/{profileId}/devices              a pairing code, shown once (needs the owner's two-step)
 *     GET    /v1/profiles/{profileId}/devices              the devices
 *     DELETE /v1/profiles/{profileId}/devices/{deviceId}   end one, or its open code, at once (never asks for two-step)
 *   Device:
 *     POST   /v1/issuing-device/pair                       public: the code → the device's token
 *     GET    /v1/issuing-device/me                         who it is and where it works
 *   and routes/issuing.ts: POST and GET /v1/issuing-device/issued-documents;
 *   routes/day-closes.ts: the day close and its X (MUT-1274).
 */
export const DEVICE_OWNER_ROUTES: ReadonlySet<string> = new Set(['POST /v1/profiles/:profileId/devices', 'GET /v1/profiles/:profileId/devices', 'DELETE /v1/profiles/:profileId/devices/:deviceId']);
export const DEVICE_ISSUING_ROUTES: ReadonlySet<string> = new Set(['POST /v1/issuing-device/issued-documents', 'GET /v1/issuing-device/issued-documents/:documentId', 'POST /v1/issuing-device/day-closes', 'GET /v1/issuing-device/day-closes/current', 'GET /v1/issuing-device/day-closes/:id']);
/** Every endpoint this ticket adds: 404 while ISSUING_DEVICES is off. */
export const DEVICE_ENDPOINTS: ReadonlySet<string> = new Set([...DEVICE_OWNER_ROUTES, ...DEVICE_ISSUING_ROUTES, 'POST /v1/issuing-device/pair', 'GET /v1/issuing-device/me']);
const DEVICE_PATH = '/v1/issuing-device/';

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ProfileParam = z.object({ profileId: z.string().uuid().openapi({ param: { name: 'profileId', in: 'path' } }) });
const DeviceParam = ProfileParam.extend({ deviceId: z.string().uuid().openapi({ param: { name: 'deviceId', in: 'path' } }) });
const deviceScopes = [...new Set(INTEGRATION_PROVIDERS.flatMap((p) => PARTNER_APPS[p].grants[CREDENTIAL_KINDS[3]]))] as [string, ...string[]];
const DeviceScopeSchema = z.enum(deviceScopes).openapi('DeviceScope');

const PartnerDeviceSchema = z
  .object({
    id: z.string().uuid(),
    number: z.number().int().openapi({ description: 'Per profile, never reused' }),
    app: IntegrationProviderSchema,
    name: z.string(),
    scopes: z.array(DeviceScopeSchema),
    status: z.enum(['PENDING', 'ACTIVE', 'EXPIRED', 'REVOKED']).openapi({ description: 'PENDING: its code is out. EXPIRED: the code or the device ran out; pair again. An ACTIVE device with no `lastUsedAt` never called: its pairing answer may have been lost.' }),
    createdAt: z.string().datetime(),
    lastUsedAt: z.string().datetime().nullable(),
    revokedAt: z.string().datetime().nullable(),
  })
  .openapi('PartnerDevice');

const PairingSchema = z
  .object({
    device: PartnerDeviceSchema,
    code: z.string().openapi({ description: 'XXXX-XXXX: typed on the device within 10 minutes, used once. Shown only here.' }),
    expiresAt: z.string().datetime(),
  })
  .openapi('PartnerDevicePairing');

const StartPairingSchema = z
  .object({
    app: IntegrationProviderSchema,
    name: z.string().trim().min(1).max(60).regex(/^[^\p{Cc}]*$/u, 'no control characters'),
    scopes: z.array(z.string().max(64)).min(1).max(10).optional().openapi({ description: 'Left out: issue documents and read what the profile has switched on. A scope outside the app’s `device` set (`x-partner-scopes`) refuses the request.' }),
  })
  .strict()
  .openapi('StartDevicePairingRequest');

const PairRequestSchema = z.object({ code: z.string().max(32), platform: z.string().trim().max(40).optional(), appVersion: z.string().trim().max(40).optional() }).strict().openapi('PairDeviceRequest');
const DeviceSelfSchema = z.object({ id: z.string().uuid(), number: z.number().int(), name: z.string(), app: IntegrationProviderSchema, scopes: z.array(DeviceScopeSchema) }).openapi('DeviceSelf');
const ProfileRefSchema = z.object({ id: z.string().uuid(), name: z.string() });
const PairedDeviceSchema = z.object({ token: z.string().openapi({ description: 'mid_…: the device’s credential, sent as `Authorization: Bearer`. Shown only here.' }), device: DeviceSelfSchema, profile: ProfileRefSchema }).openapi('PairedDevice');
const DeviceMeSchema = z
  .object({
    device: DeviceSelfSchema,
    profile: ProfileRefSchema,
    dealerType: z.string().nullable().openapi({ description: 'The business’s dealer type, which decides the document it gives (320 or 400); null until invoicing is set up' }),
    invoicingReady: z.boolean().openapi({ description: 'Whether the invoicing setup is saved, so a document can be issued' }),
  })
  .openapi('DeviceMe');

function statusAt(d: PartnerDeviceRecord, now: Date): 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'REVOKED' {
  if (d.status === 'PENDING') return d.codeExpiresAt > now ? 'PENDING' : 'EXPIRED';
  return d.status === 'ACTIVE' && d.expiresAt !== null && d.expiresAt <= now ? 'EXPIRED' : d.status;
}

const serializeDevice = (d: PartnerDeviceRecord, now: Date) => ({
  id: d.id,
  number: d.number,
  app: d.app,
  name: d.name,
  scopes: d.scopes,
  status: statusAt(d, now),
  createdAt: d.createdAt.toISOString(),
  lastUsedAt: d.lastUsedAt?.toISOString() ?? null,
  revokedAt: d.revokedAt?.toISOString() ?? null,
});

export interface PartnerDeviceRouteOptions extends PartnerDeviceDeps {
  /** The request-scoped store, for the owner's routes and the device's own reads. */
  store: LedgerStore;
  /** Beneath the guard: the code's lookup, before anyone is authenticated. */
  baseStore: LedgerStore;
  settings: SessionSettings;
  /** Pairing attempts per address. */
  pairLimiter: RateLimiter;
  authLog: AuthLogSink;
  /** MUT-1151: a wrong code counts toward the attack bursts, like a wrong password. */
  onWrongCode: (c: Context<AppEnv>) => Promise<void>;
}

/**
 * Sondok's web app calls the device routes from its own origin. Mounted before maintenance, the dark-launch gate and
 * authentication, so a refusal is readable there too. No cookies: the token travels in the Authorization header.
 */
export function deviceCors(origins: readonly string[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const origin = c.req.header('origin');
    if (origin && origins.includes(origin)) {
      c.header('Access-Control-Allow-Origin', origin);
      c.header('Access-Control-Expose-Headers', 'Idempotent-Replayed, Retry-After');
    }
    c.header('Vary', 'Origin', { append: true });
    if (c.req.method === 'OPTIONS') {
      c.header('Access-Control-Allow-Methods', 'GET, POST');
      c.header('Access-Control-Allow-Headers', 'authorization, content-type, idempotency-key');
      c.header('Access-Control-Max-Age', '600');
      return c.body(null, 204);
    }
    await next();
  };
}

export function partnerDeviceRoutes(options: PartnerDeviceRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore } = options;
  const app = new OpenAPIHono<AppEnv>();
  const tags = ['Partner devices'];
  const ownerErrors = { 401: errorResponse('Not signed in'), 403: errorResponse('READ_ONLY_PROFILE reason NOT_OWNER; PRINCIPAL_NOT_ACCEPTED'), 404: errorResponse('No such profile or device, or ISSUING_DEVICES is off') } as const;
  const logged = (c: Context<AppEnv>, kind: 'device.paired' | 'device.revoked' | 'device.pair_failed', entry: { userId: string | null; organizationId?: string; outcome?: string }) =>
    authLog(options.authLog, { kind, ...entry, ip: requestClientIp((name) => c.req.header(name), options.settings), requestId: c.get('requestId') ?? null });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/profiles/{profileId}/devices',
      tags,
      summary: 'A pairing code for a partner app’s device (MUT-1176)',
      description: 'The profile’s owner or co-owner, with two-step sign-in where issuing needs it. The profile must be connected to the app. 404 while ISSUING_DEVICES is off, or for an app that is not open here.',
      security: PERSON,
      middleware: [requireTwoFactor(store)] as const,
      request: { params: ProfileParam, body: { required: true, content: { 'application/json': { schema: StartPairingSchema } } } },
      responses: {
        201: { description: 'The code', content: { 'application/json': { schema: PairingSchema } } },
        400: errorResponse('SCOPE_NOT_ALLOWED_FOR_APP'),
        409: errorResponse('CONFLICT reason NOT_CONNECTED or DEVICE_LIMIT'),
        422: errorResponse('Validation failed'),
        ...ownerErrors,
        403: errorResponse('READ_ONLY_PROFILE reason NOT_OWNER; CAPABILITY_NOT_ALLOWED (an app without devices); TWO_FACTOR_SETUP_REQUIRED'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId } = c.req.valid('param');
      const body = c.req.valid('json');
      const now = c.get('now')();
      const organization = await ownedProfileOf(store, user.id, profileId);
      const { device, code } = await startPairing(options, { organizationId: organization.id, app: body.app, name: body.name, scopes: body.scopes, pairedByUserId: user.id, actor: { actorType: 'USER', actorId: user.id, requestId: c.get('requestId') }, at: now });
      return c.json({ device: serializeDevice(device, now), code, expiresAt: device.codeExpiresAt.toISOString() }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/profiles/{profileId}/devices',
      tags,
      summary: 'The profile’s partner devices, newest first (MUT-1176)',
      security: PERSON,
      request: { params: ProfileParam },
      responses: { 200: { description: 'The devices', content: { 'application/json': { schema: z.object({ items: z.array(PartnerDeviceSchema) }).openapi('PartnerDeviceList') } } }, 422: errorResponse('Validation failed'), ...ownerErrors },
    }),
    async (c) => {
      const organization = await ownedProfileOf(store, c.get('identity').user.id, c.req.valid('param').profileId);
      const now = c.get('now')();
      return c.json({ items: (await store.partnerDevices.list(organization.id)).map((d) => serializeDevice(d, now)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/profiles/{profileId}/devices/{deviceId}',
      tags,
      summary: 'End a partner device, or its open pairing code, at once (MUT-1176)',
      description: 'Its next call is 401 DEVICE_REVOKED. Idempotent. Never asks for two-step.',
      security: PERSON,
      request: { params: DeviceParam },
      responses: { 200: { description: 'Ended', content: { 'application/json': { schema: PartnerDeviceSchema } } }, 422: errorResponse('Validation failed'), ...ownerErrors },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, deviceId } = c.req.valid('param');
      const now = c.get('now')();
      const organization = await ownedProfileOf(store, user.id, profileId);
      const { device, changed } = await revokeDevice({ store }, { organizationId: organization.id, deviceId, byUserId: user.id, actor: { actorType: 'USER', actorId: user.id, requestId: c.get('requestId') }, at: now });
      if (changed) logged(c, 'device.revoked', { userId: user.id, organizationId: organization.id });
      return c.json(serializeDevice(device, now), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issuing-device/pair',
      tags,
      summary: 'Use a pairing code: the device’s token, shown once (MUT-1176)',
      description: 'Public: the code is the credential. A code that is wrong, used, revoked or older than 10 minutes gets the same answer. An answer lost on the way leaves a device the owner sees as never used and can end.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: PairRequestSchema } } } },
      responses: {
        201: { description: 'Paired', content: { 'application/json': { schema: PairedDeviceSchema } } },
        401: errorResponse('PAIRING_CODE_INVALID'),
        404: errorResponse('ISSUING_DEVICES is off'),
        422: errorResponse('Validation failed'),
        429: errorResponse('RATE_LIMITED: too many tries from this address'),
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const budget = await options.pairLimiter.check(`device-pair:${requestClientIp((name) => c.req.header(name), options.settings)}`, now);
      if (!budget.allowed) {
        c.header('Retry-After', String(budget.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many tries; wait a minute', { retryAfterSeconds: budget.retryAfterSeconds });
      }
      const body = c.req.valid('json');
      const paired = await completePairing({ ...options, store: baseStore }, { code: body.code, platform: body.platform || null, appVersion: body.appVersion || null, requestId: c.get('requestId') ?? null, at: now });
      if (!paired) {
        logged(c, 'device.pair_failed', { userId: null });
        await options.onWrongCode(c);
        throw new ApiError('PAIRING_CODE_INVALID', 'This code does not work; ask for a new one');
      }
      const { device, token } = paired;
      logged(c, 'device.paired', { userId: device.pairedByUserId, organizationId: device.organizationId });
      const organization = (await baseStore.organizations.getById(device.organizationId))!;
      return c.json({ token, device: { id: device.id, number: device.number, name: device.name, app: device.app, scopes: device.scopes }, profile: { id: organization.id, name: organization.name } }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing-device/me',
      tags,
      summary: 'The device, its profile and what it can issue (MUT-1176)',
      security: DEVICE_ONLY,
      responses: { 200: { description: 'The device', content: { 'application/json': { schema: DeviceMeSchema } } }, 401: errorResponse('DEVICE_REVOKED or DEVICE_EXPIRED: pair again'), 403: errorResponse('PRINCIPAL_NOT_ACCEPTED; TWO_FACTOR_SETUP_REQUIRED (the owner turned two-step off)') },
    }),
    async (c) => {
      const { id, number, name, app: provider, scopes } = deviceOf(c);
      const { organization } = c.get('auth');
      const [issuer, setup] = await Promise.all([store.issuing.getIssuer(organization.id), store.issuing.getSetup(organization.id)]);
      return c.json({ device: { id, number, name, app: provider, scopes: [...scopes] }, profile: { id: organization.id, name: organization.name }, dealerType: issuer?.dealerType ?? null, invoicingReady: issuer !== null && setup?.numberingAnsweredAt != null }, 200);
    },
  );

  return app;
}

export const DEVICE_CORS_PATH = `${DEVICE_PATH}*`;
