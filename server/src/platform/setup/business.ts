import { createHash } from 'node:crypto';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../../auth/middleware.js';
import { applyBrandPatch } from '../../business-brand/update.js';
import { ISSUER_LOGO_MAX_BYTES, logoTooLarge, saveBusinessLogo } from '../../business-brand/logo.js';
import { brandImageOf } from '../../business-brand/partner.js';
import { businessBrandView } from '../../business-brand/read.js';
import { defaultBusinessBrand } from '../../business-brand/defaults.js';
import { UpdateBusinessBrandRequestSchema } from '../../business-brand/schemas.js';
import { identityBlockOf } from '../../business-identity/read.js';
import { writeBusinessIdentity } from '../../business-identity/write.js';
import { PAPER_KINDS } from '../../business-papers/papers.js';
import { mainOwnerOf } from '../../co-owners.js';
import { isMalafatFirm } from '../../personal-profile.js';
import { ApiError } from '../../errors.js';
import { brandImportPending, managedByOf, managedInMalafat } from '../../issuing/managed-by.js';
import type { SealedIdVault } from '../../pii/sealed-id.js';
import type { IssuerDetailsInput, Organization } from '../../repositories/ports.js';
import { IssuerDetailsRequestSchema } from '../../schemas.js';
import { PRINTED_FIELDS, writeTaxIdentity } from '../../tax-identity/service.js';
import type { TaxIdentityPatch } from '../../tax-identity/plan-write.js';
import * as R from './declare.js';
import { assertConfirmed, assertMay, assertStillNamesAdmin, assertWritable, notAllowed, setupCaller, type SetupCaller, type SetupDoorOptions } from './door.js';
import { assertVersion, setupVersion, setupWrite } from './writes.js';
import { rulesOf } from '../../jurisdictions/index.js';
import { SETUP_PAGE_PROVIDER } from './rights.js';

export interface SetupBusinessOptions extends SetupDoorOptions {
  pepper: string;
  /** Business details' own vault (CLIENT_IDENTITY's, or the pepper's stand-in). */
  identityVault: SealedIdVault;
  /** Whether the PDF engine can draw the file; null where documents aren't printed. */
  logoPrints: ((bytes: Uint8Array) => Promise<boolean>) | null;
}

const blank = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

/**
 * MUT-2506: the business's own details on the setup page. Every change goes through MTB3A's own write path, with the
 * rules its screens apply re-applied here: the Malafat lock, the pending brand import, the plan.
 */
export function setupBusinessRoutes(app: OpenAPIHono<AppEnv>, options: SetupBusinessOptions): void {
  const { store, pepper, identityVault, logoPrints } = options;

  /** What the page shows, and each group's values as its version is computed from them. */
  async function read(organizationId: string) {
    const organization = (await store.organizations.getById(organizationId))!;
    const [identity, issuer, held, setup, brand, pack, rules] = await Promise.all([
      store.taxIdentities.get(organizationId),
      store.issuing.getIssuer(organizationId),
      store.issuing.getHeldContacts(organizationId),
      store.issuing.getSetup(organizationId),
      store.businessBrand.get(organizationId),
      store.brandPacks.get(organizationId),
      rulesOf(store, organizationId),
    ]);
    const printed = businessBrandView({ rules, organization, issuer, held, setup, identity, brand, pack, oneIdentity: true });
    const block = identityBlockOf(identity, organization, rules);
    const nameIn = (locale: 'ar' | 'en' | 'he') => brand?.locales.find((l) => l.locale === locale)?.firmName ?? null;
    const social = brand?.socialLinks;
    const name = {
      name: organization.name,
      names: { ar: nameIn('ar'), en: nameIn('en'), he: nameIn('he') },
      colour: brand?.brandColor ?? null,
      social: { linkedin: social?.linkedin ?? null, instagram: social?.instagram ?? null, facebook: social?.facebook ?? null, x: social?.x ?? null },
    };
    const legal = {
      legalName: identity?.legalName ?? issuer?.legalName ?? null,
      tradeName: identity?.tradeName ?? null,
      businessType: block.businessType,
      companyNumber: identity?.companyNumber ?? null,
      vatFileNumber: identity?.vatFileNumber ?? null,
      withholdingFileNumber: identity?.withholdingFileNumber ?? null,
    };
    const address = block.address ? { ...block.address, postalCode: organization.postalCode ?? null, country: organization.addressCountry ?? null } : null;
    const contact = { phone: printed.contacts.phone, email: printed.contacts.email, website: printed.contacts.website };
    const ownerIdLast4 = identity?.idNumberLast4 ?? null;
    // Each upload is its own record, so its id is the version: the bytes are only read to show them.
    const logo = { logoId: setup?.logoId ?? null };
    return { organization, identity, issuer, brand, pack, name, legal, address, contact, logo, ownerIdLast4 };
  }
  type Current = Awaited<ReturnType<typeof read>>;
  const versionsOf = (current: Current) => ({
    name: setupVersion(pepper, current.name),
    legal: setupVersion(pepper, current.legal),
    address: setupVersion(pepper, current.address),
    contact: setupVersion(pepper, current.contact),
    logo: setupVersion(pepper, current.logo),
    // The last 4 alone would call two numbers the same; the record's version moves with the number.
    ownerId: setupVersion(pepper, { last4: current.ownerIdLast4, record: current.identity?.version ?? 0 }),
  });

  const image = async (organizationId: string, slot: 'logo') => {
    const found = await brandImageOf(store, organizationId, slot);
    return found ? { sha256: found.sha256, contentType: found.contentType } : null;
  };

  async function papersOf(caller: SetupCaller) {
    const user = caller.person.userId ? await store.users.getById(caller.person.userId) : null;
    const locale = user?.locale ?? 'en';
    const [current, types] = await Promise.all([store.businessPapers.current(caller.organization.id), store.businessPapers.types(caller.organization.id)]);
    const nameOf = (kind: string) => PAPER_KINDS.find((k) => k.kind === kind)?.labels[locale] ?? types.find((t) => t.kind === kind)?.name ?? kind;
    return current.map((p) => ({ id: p.id, name: nameOf(p.kind), validUntil: p.expiresOn }));
  }

  app.openapi(R.businessRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const caller = await setupCaller(c, options, provider, profileId);
    assertMay(caller, 'business', 'read');
    const rights = caller.rights.business;
    const current = await read(profileId);
    const { companyNumber, vatFileNumber, withholdingFileNumber, ...legal } = current.legal;
    const versions = versionsOf(current);
    return c.json({
      ...current.name,
      ...(isMalafatFirm(current.organization) ? { nameManagedInMalafat: true } : {}),
      ...legal,
      ...(rights.taxNumbers ? { companyNumber, vatFileNumber, withholdingFileNumber } : {}),
      address: current.address,
      ...current.contact,
      logo: await image(profileId, 'logo'),
      ...(rights.ownerId ? { ownerId: { last4: current.ownerIdLast4 } } : {}),
      ...(rights.papers ? { papers: await papersOf(caller) } : {}),
      rights,
      versions: { name: versions.name, legal: versions.legal, address: versions.address, contact: versions.contact, logo: versions.logo, ...(rights.ownerId ? { ownerId: versions.ownerId } : {}) },
    }, 200);
  });

  app.openapi(R.imageRoute, async (c) => {
    const { provider, profileId, slot } = c.req.valid('param');
    const caller = await setupCaller(c, options, provider, profileId);
    assertMay(caller, slot === 'logo' ? 'business' : 'money', slot === 'logo' ? 'read' : 'signatureAndStamp');
    const found = await brandImageOf(store, profileId, slot);
    if (!found) throw new ApiError('NOT_FOUND', 'Not found');
    return c.body(found.bytes as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': found.contentType, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff', ETag: `"${found.sha256}"` });
  });

  // ---- Changes ------------------------------------------------------------------------------------------------------

  type Group = 'name' | 'legal' | 'address' | 'contact' | 'logo' | 'ownerId';

  /** The shape of every change: rights, confirmation and plan first, then once per key, under the lease, on the version. */
  async function change(
    c: Context<AppEnv>,
    input: {
      provider: Parameters<typeof setupCaller>[2];
      profileId: string;
      group: Group;
      headers: { 'idempotency-key': string; 'if-match': string };
      body: unknown;
      confirm?: boolean;
      write: (caller: SetupCaller, current: Current, now: Date) => Promise<void>;
    },
  ) {
    const caller = await setupCaller(c, options, input.provider, input.profileId);
    // MUT-2891: a Team Admin who is no owner here changes the names per language and the logo, and nothing else.
    const namesAlone = !caller.rights.business.edit && caller.rights.business.editNames
      && (input.group === 'logo' || (input.group === 'name' && Object.keys(input.body as object).every((k) => k === 'names')));
    if (namesAlone) await assertStillNamesAdmin(options, caller);
    else if (!caller.rights.business.edit && caller.rights.business.editNames) throw notAllowed('business', 'edit');
    else assertMay(caller, 'business', input.group === 'ownerId' ? 'ownerId' : 'edit');
    const now = options.now();
    if (input.confirm) assertConfirmed(caller, now);
    await assertWritable(c, store, caller.organization, now);
    const { profileId, group, headers } = input;
    return setupWrite(
      c,
      { store, pepper, organizationId: profileId, uid: caller.person.claims.uid, operation: `setup.business.${group}`, key: headers['idempotency-key'], request: { version: headers['if-match'], body: input.body }, now },
      async () => {
        const before = await read(profileId);
        const values = group === 'ownerId' ? { last4: before.ownerIdLast4 } : group === 'logo' ? { logo: await image(profileId, 'logo') } : before[group];
        assertVersion(headers['if-match'], versionsOf(before)[group], values);
        await input.write(caller, before, now);
        const after = await read(profileId);
        const changed = group === 'ownerId' || group === 'logo'
          ? (versionsOf(after)[group] === versionsOf(before)[group] ? [] : [group === 'logo' ? 'logo' : 'idNumber'])
          : Object.entries(after[group] ?? {}).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((before[group] as Record<string, unknown> | null)?.[k])).map(([k]) => k).sort();
        if (changed.length > 0) {
          await store.audit.append({ organizationId: profileId, actorType: 'USER', actorId: caller.person.userId, action: 'setup.business.changed', entityType: 'organization', entityId: profileId, metadata: { section: 'business', group, fields: changed, via: caller.provider, uid: caller.person.claims.uid }, requestId: c.get('requestId') ?? null });
        }
        return { status: 200, body: { version: versionsOf(after)[group], changed } };
      },
    );
  }

  /** A firm Malafat manages keeps its old brand pack until the import: no branding write until then. */
  const assertNoPendingImport = (c: Context<AppEnv>, current: Current) => {
    if (current.pack && managedByOf(current.organization, c.get('malafatFirmIssuing'))) throw brandImportPending();
  };

  /**
   * MUT-2857 (amends ADR-798): on a managed firm every owner changes what documents print of the registration from the shared
   * setup page: Malafat shows it read-only and sends them here. Who owns it is the door's answer (`rights.business.edit`), never
   * the team's Admin. Through an app, only the firm's creator (or named owner) still does (MUT-2647).
   */
  async function writeRegistration(c: Context<AppEnv>, caller: SetupCaller, organization: Organization, patch: TaxIdentityPatch, now: Date) {
    const userId = caller.person.userId!;
    const locked = caller.provider !== SETUP_PAGE_PROVIDER && managedByOf(organization, c.get('malafatFirmIssuing')) !== null && userId !== mainOwnerOf(organization);
    const record = await store.taxIdentities.get(organization.id);
    await writeTaxIdentity(store, identityVault, {
      organization,
      userId,
      by: 'OWNER',
      patch,
      expectedVersion: record?.version ?? null,
      now,
      ...(locked ? { guard: (changed) => { const field = changed.find((f) => PRINTED_FIELDS.has(f)); if (field) throw managedInMalafat(field); } } : {}),
      // The person was confirmed on the Barmajiyat page where the change needs it; no second MTB3A step.
      ...(c.get('oneBusinessIdentity') ? { copy: {} } : {}),
    });
  }

  app.openapi(R.changeNameRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const body = c.req.valid('json');
    const { status, body: answer } = await change(c, {
      provider, profileId, group: 'name', headers: c.req.valid('header'), body,
      write: async (caller, current, now) => {
        const userId = caller.person.userId!;
        // MUT-2891: the lock PATCH /v1/profiles applies. Before the brand is saved, so a refusal changes nothing.
        if (body.name !== undefined && body.name !== current.organization.name && isMalafatFirm(current.organization)) throw managedInMalafat('name');
        const locales = Object.fromEntries(Object.entries(body.names ?? {}).map(([locale, firmName]) => [locale, { firmName: blank(firmName) }]));
        const patch = {
          ...(body.colour !== undefined ? { brandColor: body.colour } : {}),
          ...(body.social ? { socialLinks: Object.fromEntries(Object.entries(body.social).map(([k, v]) => [k, blank(v)])) } : {}),
          ...(body.names ? { locales } : {}),
        };
        if (Object.keys(patch).length > 0) {
          const parsed = UpdateBusinessBrandRequestSchema.safeParse(patch);
          if (!parsed.success) throw new ApiError('VALIDATION_FAILED', 'Request validation failed', { fields: parsed.error.issues.map((i) => i.path.join('.')), reasons: parsed.error.issues.map((i) => i.code) });
          assertNoPendingImport(c, current);
          const { brand, changed } = applyBrandPatch(current.brand ?? defaultBusinessBrand(profileId, current.issuer?.defaultLanguage ?? null), parsed.data);
          if (changed.length > 0) {
            const saved = await store.businessBrand.save({ brand, expectedVersion: current.brand?.version ?? 0, at: now, audit: [{ organizationId: profileId, actorType: 'USER', actorId: userId, action: 'business_brand.saved', entityType: 'business_brand', entityId: profileId, metadata: { fields: changed, via: caller.provider }, requestId: c.get('requestId') ?? null }] });
            if (saved.kind === 'stale') throw new ApiError('CONFLICT', 'This was changed since you read it', { reason: 'VERSION_MISMATCH' });
          }
        }
        if (body.name !== undefined && body.name !== current.organization.name) {
          const renamed = await store.organizations.updateOwned(profileId, userId, current.organization.version, { name: body.name }, null, now, { actorId: userId, requestId: c.get('requestId'), fields: ['name'], preset: null });
          if (renamed.kind === 'stale') throw new ApiError('CONFLICT', 'This was changed since you read it', { reason: 'VERSION_MISMATCH' });
          if (renamed.kind !== 'updated') throw new ApiError('NOT_FOUND', 'Not found');
        }
      },
    });
    return c.json(answer, status as 200);
  });

  // The issuer logo's cap: a file beyond it is 413 before it is read.
  app.use(R.changeLogoRoute.getRoutingPath(), bodyLimit({ maxSize: ISSUER_LOGO_MAX_BYTES, onError: (c) => c.json(logoTooLarge().toEnvelope(c.get('requestId')), logoTooLarge().status) }));
  app.openapi(R.changeLogoRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const { status, body: answer } = await change(c, {
      provider, profileId, group: 'logo', headers: c.req.valid('header'), body: { sha256: createHash('sha256').update(bytes).digest('hex') },
      write: async (caller, current, now) => {
        assertNoPendingImport(c, current);
        const logo = await saveBusinessLogo(store, { organizationId: profileId, bytes, at: now, logoPrints });
        await store.audit.append({ organizationId: profileId, actorType: 'USER', actorId: caller.person.userId, action: 'issuer_logo.saved', entityType: 'issuer_details', entityId: profileId, metadata: { logoId: logo.id, bytes: bytes.length, via: caller.provider }, requestId: c.get('requestId') ?? null });
      },
    });
    return c.json(answer, status as 200);
  });

  app.openapi(R.changeLegalRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const body = c.req.valid('json');
    const { status, body: answer } = await change(c, {
      provider, profileId, group: 'legal', headers: c.req.valid('header'), body, confirm: true,
      write: async (caller, current, now) => {
        const patch = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined).map(([k, v]) => [k, k === 'businessType' ? v : blank(v as string | null)])) as TaxIdentityPatch;
        await writeRegistration(c, caller, current.organization, patch, now);
      },
    });
    return c.json(answer, status as 200);
  });

  app.openapi(R.changeOwnerIdRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const body = c.req.valid('json');
    const { status, body: answer } = await change(c, {
      provider, profileId, group: 'ownerId', headers: c.req.valid('header'), body, confirm: true,
      write: async (caller, current, now) => writeRegistration(c, caller, current.organization, { idNumber: blank(body.idNumber) }, now),
    });
    const last4 = (await store.taxIdentities.get(profileId))?.idNumberLast4 ?? null;
    return c.json({ ...answer, last4 }, status as 200);
  });

  app.openapi(R.changeAddressRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const body = c.req.valid('json');
    const { status, body: answer } = await change(c, {
      provider, profileId, group: 'address', headers: c.req.valid('header'), body,
      write: async (caller, current, now) => {
        assertNoPendingImport(c, current);
        await writeBusinessIdentity(store, identityVault, {
          organization: current.organization,
          userId: caller.person.userId!,
          patch: { address: { line1: body.line1, city: body.city, postalCode: blank(body.postalCode), country: current.organization.addressCountry ?? current.issuer?.country ?? (await rulesOf(store, profileId)).country } },
          expectedVersion: await store.partnerEvents.businessIdentityVersion(profileId),
          now,
          secondStep: async () => {},
          via: caller.provider,
          requestId: c.get('requestId') ?? null,
        });
      },
    });
    return c.json(answer, status as 200);
  });

  app.openapi(R.changeContactRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const body = c.req.valid('json');
    const { status, body: answer } = await change(c, {
      provider, profileId, group: 'contact', headers: c.req.valid('header'), body,
      write: async (_caller, current, now) => {
        assertNoPendingImport(c, current);
        const issuer = current.issuer;
        const sent = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined).map(([k, v]) => [k, blank(v)]));
        const parsed = IssuerDetailsRequestSchema.pick({ phone: true, email: true, website: true }).safeParse(sent);
        if (!parsed.success) throw new ApiError('VALIDATION_FAILED', 'This is not a valid phone, email or website', { reason: 'CONTACT_INVALID', fields: parsed.error.issues.map((i) => i.path.join('.')) });
        // MUT-2791: before the invoicing details exist the contacts are held on the profile; the details take them.
        if (!issuer) {
          const held = await store.issuing.holdContacts(profileId, parsed.data, now);
          if (held.kind === 'issuer_exists') throw new ApiError('CONFLICT', 'This was changed since you read it', { reason: 'VERSION_MISMATCH' });
          return;
        }
        const input: Record<string, unknown> = { ...issuer, ...parsed.data };
        for (const key of ['organizationId', 'version', 'createdAt', 'updatedAt']) delete input[key];
        const result = await store.issuing.putIssuer(profileId, input as unknown as IssuerDetailsInput, issuer.version, now);
        if (result.kind !== 'updated') throw new ApiError('CONFLICT', 'This was changed since you read it', { reason: 'VERSION_MISMATCH' });
        await store.businessBrand.changed(profileId, now);
      },
    });
    return c.json(answer, status as 200);
  });
}
