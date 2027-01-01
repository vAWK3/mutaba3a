import { createHash } from 'node:crypto';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { inviteAccountant, type InviteAccountantDeps } from '../../accountants/invite.js';
import { assertNotYou, grantAudit, grantStatusView } from '../../accountants/grants.js';
import { agentWriteGate } from '../../auth/billing-gate.js';
import type { AppEnv } from '../../auth/middleware.js';
import { ISSUER_LOGO_MAX_BYTES } from '../../business-brand/logo.js';
import { brandImageOf } from '../../business-brand/partner.js';
import { removeSignImage, saveSignImage, signImageTooLarge } from '../../business-brand/sign-image.js';
import { ApiError } from '../../errors.js';
import { hasFeature } from '../../features.js';
import { hasClearance } from '../../jurisdictions/offered.js';
import { brandImportPending, managedByOf } from '../../issuing/managed-by.js';
import { SIGN_IMAGE_KINDS, SIGN_IMAGE_SLOT, type SignImageKind } from '../../issuing/types.js';
import { checkedBankCode } from '../../payment-accounts/rules.js';
import { assertBusinessDetailsOn, checkedNewTransfer } from '../../payment-accounts/transfer.js';
import { UniqueViolation } from '../../repositories/memory.js';
import type { AccountantGrantRecord, IssuerDetailsInput, PaymentAccountRecord } from '../../repositories/ports.js';
import { customersPayByTransferOf } from '../../serializers.js';
import * as R from './declare.js';
import { assertConfirmed, assertMay, assertWritable, setupCaller, setupMoneyReader, type SetupCaller, type SetupDoorOptions } from './door.js';
import type { SetupRights } from './rights.js';
import { assertVersion, setupVersion, setupWrite } from './writes.js';

export interface SetupMoneyOptions extends SetupDoorOptions {
  pepper: string;
  /** MTB3A's own invite (ACCOUNTANT_ACCESS); null while accountant access is off. */
  accountants: Omit<InviteAccountantDeps, 'store'> | null;
  /** Whether the PDF engine can draw the file; null where documents aren't printed. */
  logoPrints: ((bytes: Uint8Array) => Promise<boolean>) | null;
}

const blank = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

/** What an accountant's row is compared on (the list's version). */
const accountantValues = (grants: readonly AccountantGrantRecord[], now: Date, writeOn: boolean) =>
  grants.map((g) => ({ id: g.id, status: grantStatusView(g, now), ...(writeOn ? { canWrite: g.canWrite } : {}) })).sort((a, b) => a.id.localeCompare(b.id));

/**
 * MUT-2506: the business's Money setup. Bank details leave this file only as far as the caller's rights reach (full,
 * last 4 or nothing); they are in no log, event or audit row, which carry field names.
 */
export function setupMoneyRoutes(app: OpenAPIHono<AppEnv>, options: SetupMoneyOptions): void {
  const { store, pepper } = options;

  async function read(c: Context<AppEnv>, organizationId: string) {
    const now = options.now();
    const [organization, issuer, setup, accounts, grants] = await Promise.all([
      store.organizations.getById(organizationId),
      store.issuing.getIssuer(organizationId),
      store.issuing.getSetup(organizationId),
      store.paymentAccounts.list(organizationId, { includeArchived: false }),
      options.accountants ? store.accountantGrants.listByOrganization(organizationId) : Promise.resolve([] as AccountantGrantRecord[]),
    ]);
    const banks = accounts.filter((a) => a.kind === 'BANK');
    const printed = banks.find((a) => a.onDocuments) ?? null;
    const terms = { paymentTermsDays: issuer?.paymentTermsDays ?? null, pricesIncludeVat: issuer?.pricesIncludeVat ?? null, footer: issuer?.footerNote ?? null };
    const writeOn = c.get('accountantWrite') === true;
    const versions = {
      bank: setupVersion(pepper, printed ? { id: printed.id, bankCode: printed.bankCode, bankName: printed.bankName, branch: printed.branchCode, accountNumber: printed.accountNumber, holder: printed.holderName } : null),
      terms: setupVersion(pepper, terms),
      accountants: setupVersion(pepper, accountantValues(grants, now, writeOn)),
    };
    // Each upload is its own record, so its id is the version, as the logo's.
    const imageVersions = { signature: setupVersion(pepper, { signature: setup?.signatureId ?? null }), stamp: setupVersion(pepper, { stamp: setup?.stampId ?? null }) };
    return { organization: organization!, issuer, setup, banks, printed, terms, grants, versions, imageVersions, writeOn, now };
  }

  const accountView = (account: PaymentAccountRecord, details: SetupRights['money']['bankDetails']) => ({
    id: account.id,
    bankCode: account.bankCode,
    bankName: account.bankName,
    accountLast4: account.tail,
    ...(details === 'full' && account.onDocuments ? { accountNumber: account.accountNumber, branch: account.branchCode, holder: account.holderName } : {}),
  });

  const image = async (organizationId: string, slot: SignImageKind) => {
    const found = await brandImageOf(store, organizationId, slot);
    return found ? { sha256: found.sha256, contentType: found.contentType } : null;
  };

  async function accountantsView(grants: readonly AccountantGrantRecord[], now: Date, writeOn: boolean) {
    return Promise.all(grants.map(async (g) => {
      const status = grantStatusView(g, now);
      const accepted = status === 'active' && g.accountantUserId ? await store.users.getById(g.accountantUserId) : null;
      return { id: g.id, name: accepted?.displayName ?? null, email: accepted?.email ?? g.inviteEmail, status, ...(writeOn ? { canWrite: g.canWrite } : {}) };
    }));
  }

  app.openapi(R.moneyRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const caller = await setupMoneyReader(c, options, provider, profileId);
    const rights = caller.rights.money;
    if (!rights.read) assertMay(caller as SetupCaller, 'money', 'read');
    const current = await read(c, profileId);
    const details = rights.bankDetails;
    const listed = (rights.edit || caller.person === null) && options.accountants !== null;
    // MAL-1840: documents print the account only for a business whose customers pay by transfer.
    const prints = customersPayByTransferOf(current.organization) === true;
    const taxConnection = await store.issuing.getTaxConnection(profileId);
    c.header('Cache-Control', 'no-store');
    return c.json({
      bankAccount: details !== 'none' && current.printed && prints ? accountView(current.printed, details) : null,
      otherBankAccounts: details === 'none' ? [] : current.banks.filter((a) => !a.onDocuments || !prints).map((a) => accountView(a, details)),
      ...current.terms,
      invoicingReady: current.issuer !== null && current.setup?.numberingAnsweredAt != null,
      taxAuthorityConnected: taxConnection !== null && (await hasClearance(store, profileId)),
      ...(rights.signatureAndStamp ? { signature: await image(profileId, 'signature'), stamp: await image(profileId, 'stamp') } : {}),
      ...(listed ? { accountants: await accountantsView(current.grants, current.now, current.writeOn) } : {}),
      rights,
      versions: { ...current.versions, ...(rights.signatureAndStamp ? current.imageVersions : {}) },
    }, 200);
  });

  // ---- Changes ------------------------------------------------------------------------------------------------------

  /** Rights, then the confirmation, then once per key under the lease. */
  async function change<T extends { status: 200 | 201; body: unknown }>(
    c: Context<AppEnv>,
    input: { provider: Parameters<typeof setupCaller>[2]; profileId: string; operation: string; key: string; request: unknown; confirm: boolean; writable?: boolean; /** A right the change needs beside `edit`. */ need?: 'signatureAndStamp' },
    write: (caller: SetupCaller, now: Date) => Promise<T>,
  ): Promise<T> {
    const caller = await setupCaller(c, options, input.provider, input.profileId);
    assertMay(caller, 'money', 'edit');
    if (input.need) assertMay(caller, 'money', input.need);
    const now = options.now();
    if (input.confirm) assertConfirmed(caller, now);
    if (input.writable !== false) await assertWritable(c, store, caller.organization, now);
    return (await setupWrite(
      c,
      { store, pepper, organizationId: input.profileId, uid: caller.person.claims.uid, operation: input.operation, key: input.key, request: input.request, now },
      () => write(caller, now),
    )) as T;
  }

  const audit = (c: Context<AppEnv>, caller: SetupCaller, organizationId: string, group: string, fields: string[]) =>
    store.audit.append({ organizationId, actorType: 'USER', actorId: caller.person.userId, action: 'setup.money.changed', entityType: 'organization', entityId: organizationId, metadata: { section: 'money', group, fields, via: caller.provider, uid: caller.person.claims.uid }, requestId: c.get('requestId') ?? null });

  app.openapi(R.changeBankRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const headers = c.req.valid('header');
    const body = c.req.valid('json');
    const { status, body: answer } = await change(c, { provider, profileId, operation: 'setup.money.bank', key: headers['idempotency-key'], request: { version: headers['if-match'], body }, confirm: true }, async (caller, now) => {
      assertBusinessDetailsOn(c, true, 'accountNumber');
      const before = await read(c, profileId);
      assertVersion(headers['if-match'], before.versions.bank, { last4: before.printed?.tail ?? null });
      const bankCode = checkedBankCode('BANK', blank(body.bankCode));
      const { tail, transfer } = checkedNewTransfer('BANK', bankCode, undefined, { bankName: blank(body.bankName), branchCode: blank(body.branch), accountNumber: blank(body.accountNumber), holderName: blank(body.holder), onDocuments: true });
      // An account MTB3A already holds (changing back) is marked printed again; a new one would be DUPLICATE_ACCOUNT.
      const existing = before.banks.find((a) => a.bankCode === bankCode && a.tail === tail);
      try {
        if (existing) {
          const result = await store.paymentAccounts.update(profileId, existing.id, existing.version, { bankCode, transfer: transfer!, onDocuments: true }, now);
          if (result.kind !== 'updated') throw new ApiError('CONFLICT', 'This was changed since you read it', { reason: 'VERSION_MISMATCH' });
        } else {
          const isDefault = (await store.paymentAccounts.defaultFor(profileId, 'BANK')) === null;
          await store.paymentAccounts.create({ organizationId: profileId, kind: 'BANK', tail, label: null, issuer: null, bankCode, currency: null, isDefault, createdByUserId: caller.person.userId, transfer: transfer!, onDocuments: true }, now);
        }
      } catch (err) {
        if (err instanceof UniqueViolation) throw new ApiError('CONFLICT', 'This business already has that bank account', { reason: 'DUPLICATE_ACCOUNT' });
        throw err;
      }
      // MAL-1840: the account saved here is the one to print. Only an owner's answer turns printing on; without it the read says nothing is printed.
      const { userId } = caller.person;
      if (userId !== null && customersPayByTransferOf(before.organization) !== true) {
        // Read again: the account is saved, so another change since must not leave it unprinted.
        const version = (await store.organizations.getById(profileId))?.version ?? before.organization.version;
        const turned = await store.organizations.updateOwned(profileId, userId, version, { customersPayByTransfer: true }, null, now, { actorId: userId, requestId: c.get('requestId') ?? null, fields: ['customersPayByTransfer'], preset: null });
        if (turned.kind === 'stale') throw new ApiError('CONFLICT', 'This was changed since you read it', { reason: 'VERSION_MISMATCH' });
      }
      const after = await read(c, profileId);
      const changed = after.versions.bank === before.versions.bank && customersPayByTransferOf(after.organization) === customersPayByTransferOf(before.organization) ? [] : ['bankAccount'];
      if (changed.length > 0) await audit(c, caller, profileId, 'bank', changed);
      return { status: 200 as const, body: { version: after.versions.bank, changed } };
    });
    return c.json(answer, status);
  });

  app.openapi(R.changeTermsRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const headers = c.req.valid('header');
    const body = c.req.valid('json');
    const { status, body: answer } = await change(c, { provider, profileId, operation: 'setup.money.terms', key: headers['idempotency-key'], request: { version: headers['if-match'], body }, confirm: false }, async (caller, now) => {
      const before = await read(c, profileId);
      assertVersion(headers['if-match'], before.versions.terms, before.terms);
      const issuer = before.issuer;
      if (!issuer) throw new ApiError('CONFLICT', 'Save the invoicing business details in MTB3A first', { reason: 'ISSUER_DETAILS_REQUIRED' });
      const sent = {
        ...(body.paymentTermsDays !== undefined ? { paymentTermsDays: body.paymentTermsDays } : {}),
        ...(body.pricesIncludeVat !== undefined ? { pricesIncludeVat: body.pricesIncludeVat } : {}),
        ...(body.footer !== undefined ? { footerNote: blank(body.footer) } : {}),
      };
      // MUT-2735 (ADR-513 d5): a firm Malafat manages changes its terms and VAT here too; Malafat's Edit opens this page.
      // The footer is branding, so it still waits for the old brand pack's import (MUT-1883).
      if (body.footer !== undefined && managedByOf(before.organization, c.get('malafatFirmIssuing')) && (await store.brandPacks.get(profileId))) throw brandImportPending();
      const input: Record<string, unknown> = { ...issuer, ...sent };
      for (const key of ['organizationId', 'version', 'createdAt', 'updatedAt']) delete input[key];
      const result = await store.issuing.putIssuer(profileId, input as unknown as IssuerDetailsInput, issuer.version, now);
      if (result.kind !== 'updated') throw new ApiError('CONFLICT', 'This was changed since you read it', { reason: 'VERSION_MISMATCH' });
      await store.issuing.markSetup(profileId, 'defaultsSavedAt', now);
      const after = await read(c, profileId);
      const changed = (['paymentTermsDays', 'pricesIncludeVat', 'footer'] as const).filter((k) => after.terms[k] !== before.terms[k]);
      if (changed.includes('footer')) await store.businessBrand.changed(profileId, now);
      if (changed.length > 0) await audit(c, caller, profileId, 'terms', [...changed]);
      return { status: 200 as const, body: { version: after.versions.terms, changed: [...changed] } };
    });
    return c.json(answer, status);
  });

  // ---- Signature and stamp (MUT-2790) --------------------------------------------------------------------------------

  async function changeImage(
    c: Context<AppEnv>,
    input: { provider: Parameters<typeof setupCaller>[2]; profileId: string; slot: SignImageKind; headers: { 'idempotency-key': string; 'if-match': string }; bytes: Uint8Array | null },
  ) {
    const { provider, profileId, slot, headers, bytes } = input;
    const request = { version: headers['if-match'], slot, sha256: bytes && createHash('sha256').update(bytes).digest('hex') };
    return change(c, { provider, profileId, operation: `setup.money.${slot}.${bytes ? 'save' : 'remove'}`, key: headers['idempotency-key'], request, confirm: true, need: 'signatureAndStamp' }, async (caller, now) => {
      const before = await read(c, profileId);
      assertVersion(headers['if-match'], before.imageVersions[slot], { [slot]: await image(profileId, slot) });
      // Branding, as the logo: a firm Malafat manages keeps its old brand pack until the import (MUT-1883).
      if (managedByOf(before.organization, c.get('malafatFirmIssuing')) && (await store.brandPacks.get(profileId))) throw brandImportPending(slot);
      const had = before.setup?.[SIGN_IMAGE_SLOT[slot]] ?? null;
      if (bytes || had) {
        const saved = bytes ? await saveSignImage(store, { organizationId: profileId, kind: slot, bytes, at: now, prints: options.logoPrints }) : null;
        if (!saved) await removeSignImage(store, { organizationId: profileId, kind: slot, at: now });
        await store.audit.append({ organizationId: profileId, actorType: 'USER', actorId: caller.person.userId, action: `issuer_${slot}.${saved ? 'saved' : 'removed'}`, entityType: 'issuer_details', entityId: profileId, metadata: { ...(saved ? { [`${slot}Id`]: saved.id, bytes: bytes!.length } : {}), via: caller.provider }, requestId: c.get('requestId') ?? null });
        await audit(c, caller, profileId, slot, [slot]);
      }
      return { status: 200 as const, body: { version: (await read(c, profileId)).imageVersions[slot], changed: bytes || had ? [slot] : [] } };
    });
  }

  // The cap answers 413 before the file is read.
  for (const slot of SIGN_IMAGE_KINDS) {
    const path = R.changeSignImageRoute.getRoutingPath().replace(':slot', slot);
    app.use(path, bodyLimit({ maxSize: ISSUER_LOGO_MAX_BYTES, onError: (c) => c.json(signImageTooLarge(slot).toEnvelope(c.get('requestId')), signImageTooLarge(slot).status) }));
  }
  app.openapi(R.changeSignImageRoute, async (c) => {
    const { provider, profileId, slot } = c.req.valid('param');
    const { status, body } = await changeImage(c, { provider, profileId, slot, headers: c.req.valid('header'), bytes: new Uint8Array(await c.req.arrayBuffer()) });
    return c.json(body, status);
  });
  app.openapi(R.removeSignImageRoute, async (c) => {
    const { provider, profileId, slot } = c.req.valid('param');
    const { status, body } = await changeImage(c, { provider, profileId, slot, headers: c.req.valid('header'), bytes: null });
    return c.json(body, status);
  });

  // ---- Accountants --------------------------------------------------------------------------------------------------

  /** MTB3A's own gates on accountants: the server's switch and, to invite, the person's feature. */
  const accountantsOn = () => {
    if (!options.accountants) throw new ApiError('NOT_FOUND', 'Not found');
    return options.accountants;
  };

  app.openapi(R.addAccountantRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const headers = c.req.valid('header');
    const body = c.req.valid('json');
    const { status, body: answer } = await change(c, { provider, profileId, operation: 'setup.money.accountant.add', key: headers['idempotency-key'], request: body, confirm: true }, async (caller, now) => {
      const deps = accountantsOn();
      const owner = await store.users.getById(caller.person.userId!);
      if (!owner || !(await hasFeature(store, owner.id, 'accountant_access'))) throw new ApiError('NOT_FOUND', 'Not found');
      assertNotYou(c.get('personalYou'), caller.organization);
      const grant = await inviteAccountant(c, { store, ...deps }, { owner, organization: caller.organization, email: body.email, locale: body.locale, canWrite: body.canWrite, now });
      await audit(c, caller, profileId, 'accountants', ['accountants']);
      return { status: 201 as const, body: { id: grant.id, version: (await read(c, profileId)).versions.accountants, changed: ['accountants'] } };
    });
    return c.json(answer, status);
  });

  app.openapi(R.removeAccountantRoute, async (c) => {
    const { provider, profileId, grantId } = c.req.valid('param');
    const headers = c.req.valid('header');
    // Removing access is allowed on a lapsed plan, as in MTB3A.
    const { status, body: answer } = await change(c, { provider, profileId, operation: 'setup.money.accountant.remove', key: headers['idempotency-key'], request: { grantId, version: headers['if-match'] }, confirm: true, writable: false }, async (caller, now) => {
      accountantsOn();
      const before = await read(c, profileId);
      assertVersion(headers['if-match'], before.versions.accountants, accountantValues(before.grants, now, before.writeOn));
      const revoked = await store.accountantGrants.revoke({ organizationId: profileId, grantId, at: now, auditFor: (g) => [grantAudit(g, 'accountant.revoked', caller.person.userId, c.get('requestId') ?? null)] });
      if (!revoked) throw new ApiError('NOT_FOUND', 'Accountant not found');
      await audit(c, caller, profileId, 'accountants', ['accountants']);
      return { status: 200 as const, body: { version: (await read(c, profileId)).versions.accountants, changed: ['accountants'] } };
    });
    return c.json(answer, status);
  });

  app.openapi(R.accountantAccessRoute, async (c) => {
    const { provider, profileId, grantId } = c.req.valid('param');
    const headers = c.req.valid('header');
    const body = c.req.valid('json');
    const { status, body: answer } = await change(c, { provider, profileId, operation: 'setup.money.accountant.access', key: headers['idempotency-key'], request: { grantId, version: headers['if-match'], body }, confirm: true, writable: false }, async (caller, now) => {
      accountantsOn();
      if (!c.get('accountantWrite')) throw new ApiError('NOT_FOUND', 'Not found');
      const before = await read(c, profileId);
      assertVersion(headers['if-match'], before.versions.accountants, accountantValues(before.grants, now, before.writeOn));
      if (body.canWrite) await agentWriteGate(store, before.organization, now, c.get('billingGate') === true);
      const changed = before.grants.some((g) => g.id === grantId && g.canWrite !== body.canWrite) ? ['canWrite'] : [];
      const grant = await store.accountantGrants.setCanWrite({ organizationId: profileId, grantId, canWrite: body.canWrite, at: now, auditFor: (g) => [grantAudit(g, body.canWrite ? 'accountant.write_on' : 'accountant.write_off', caller.person.userId, c.get('requestId') ?? null)] });
      if (!grant) throw new ApiError('NOT_FOUND', 'Accountant not found');
      if (changed.length > 0) await audit(c, caller, profileId, 'accountants', changed);
      return { status: 200 as const, body: { version: (await read(c, profileId)).versions.accountants, changed } };
    });
    return c.json(answer, status);
  });
}
