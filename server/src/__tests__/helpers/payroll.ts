import { MemoryAttachmentStorage } from '../../attachments/storage.js';
import type { AppDependencies } from '../../app.js';
import { IdNumberVault } from '../../payroll/id-number.js';
import { ADMIN, accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Person } from './accountants.js';
import { reroleMember } from './roles.js';

/**
 * MUT-992 (epic MUT-989): an app with PAYROLL on (a test vault), a memory bucket and the malware scan on, and the people
 * payroll's access matrix names: the owner of a business, a co-owner, a firm's bookkeeper and submitter, an accountant
 * with an ACTIVE grant, and a stranger.
 */
export const PEPPER = 'session-pepper-with-at-least-32-chars!!';
export const TEST_VAULT = new IdNumberVault('payroll-test-key-with-at-least-32-characters', PEPPER);
/** Valid Israeli IDs (check digit). */
export const IL_ID_1 = '123456782';
export const IL_ID_2 = '000000018';

export function payrollHarness(overrides: Partial<AppDependencies> = {}) {
  const storage = new MemoryAttachmentStorage();
  const h = accountantHarness({ payroll: { vault: TEST_VAULT }, attachments: storage, attachmentScan: true, ...overrides });
  return { ...h, storage };
}
export type PayrollHarness = ReturnType<typeof payrollHarness>;

export const ownerBase = (profileId: string) => `/v1/profiles/${profileId}/payroll`;
export const clientBase = (profileId: string) => `/v1/clients/${profileId}/payroll`;

export const call = (h: AccountantHarness, method: string, path: string, headers: Record<string, string>, body?: unknown) =>
  h.app.request(path, body === undefined ? { method, headers } : json(body, headers, method));

/** The owner, their business profile, and an accountant with an ACTIVE grant on it. */
export async function payrollSetup(h: PayrollHarness) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  const accountant = await shared(h, owner, profileId);
  return { owner, profileId, accountant };
}

/** A co-owner of the profile (an OWNER member besides its creator). */
export async function coOwnerOf(h: PayrollHarness, profileId: string): Promise<Person> {
  const p = await person(h, { displayName: 'Rana Partner' });
  const result = await h.store.memberships.grantOwner(p.userId, profileId, h.now(), 5, { organizationId: profileId, actorType: 'ADMIN', actorId: 'test', action: 'membership.granted', entityType: 'membership', entityId: null, metadata: { role: 'OWNER' }, requestId: null });
  if (result.kind !== 'granted') throw new Error(`co-owner grant failed: ${result.kind}`);
  return p;
}

/** A member of the profile seated as a firm role. */
export async function memberAs(h: PayrollHarness, profileId: string, role: 'BOOKKEEPER' | 'SUBMITTER'): Promise<Person> {
  const p = await person(h, { displayName: `A ${role.toLowerCase()}` });
  await h.store.memberships.grant(p.userId, profileId, h.now());
  await reroleMember(h.store, p.userId, profileId, role);
  return p;
}

/**
 * An API key (Malafat's kind of credential). A profile a person owns can't hold one, so it is a firm's the operator made:
 * payroll refuses the credential itself, whichever profile the path names.
 */
export async function apiKeyOn(h: PayrollHarness): Promise<Record<string, string>> {
  const org = await h.app.request('/admin/v1/organizations', json({ name: 'Sader Law Office', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN));
  if (org.status !== 201) throw new Error(`firm failed: ${org.status} ${await org.text()}`);
  const res = await h.app.request(`/admin/v1/organizations/${(await read(org)).id as string}/api-keys`, json({ name: 'Key', scopes: ['integration:read', 'attachments:read', 'attachments:write'] }, ADMIN));
  if (res.status !== 201) throw new Error(`api key failed: ${res.status} ${await res.text()}`);
  return { authorization: `Bearer ${(await read(res)).secret as string}` };
}

export async function addEmployee(h: PayrollHarness, headers: Record<string, string>, base: string, body: Record<string, unknown> = {}) {
  const res = await call(h, 'POST', `${base}/employees`, headers, { firstName: 'Lina', lastName: 'Khoury', startOn: '2026-11-01', ...body });
  if (res.status !== 201) throw new Error(`add employee failed: ${res.status} ${await res.text()}`);
  return read(res);
}

/** Starts, "uploads" (puts the object in the memory bucket) and completes a file on an item. */
export async function uploadItem(h: PayrollHarness, headers: Record<string, string>, base: string, employeeId: string, itemKey: string, file: { filename?: string; mimeType?: string; sizeBytes?: number } = {}) {
  const declared = { filename: file.filename ?? 'teudat-zehut-lina.pdf', mimeType: file.mimeType ?? 'application/pdf', sizeBytes: file.sizeBytes ?? 2048 };
  const started = await call(h, 'POST', `${base}/employees/${employeeId}/items/${itemKey}/uploads`, headers, declared);
  if (started.status !== 201) throw new Error(`upload start failed: ${started.status} ${await started.text()}`);
  const { fileId } = await read(started);
  const row = await h.store.payroll.getFile(profileOf(base), fileId);
  h.storage.put(row!.storageKey, { sizeBytes: declared.sizeBytes, contentType: declared.mimeType });
  const done = await call(h, 'POST', `${base}/employees/${employeeId}/items/${itemKey}/uploads/${fileId}/complete`, headers, {});
  return { fileId: fileId as string, res: done };
}

const profileOf = (base: string) => base.split('/')[3]!;
