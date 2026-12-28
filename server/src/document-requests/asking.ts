import { profileOwnerOf } from '../personal-profile.js';
import type { AuditEventInput, LedgerStore, Organization } from '../repositories/ports.js';
import type { NewRequest } from '../makhzan/contract.js';

/** What asking one client and asking many (MUT-2689) have in common. */

/** How the office looks to the client; null when it is gone. */
export async function officeLook(store: Pick<LedgerStore, 'organizations' | 'businessBrand'>, officeId: string, language: 'ar' | 'he' | 'en'): Promise<NewRequest['business'] | null> {
  const [office, brand] = await Promise.all([store.organizations.getById(officeId), store.businessBrand.get(officeId)]);
  if (!office) return null;
  const local = brand?.locales.find((l) => l.locale === language);
  const line = local?.tagline?.trim();
  const cut = (s: string) => [...s].slice(0, 120).join('');
  return { name: cut(local?.firmName?.trim() || office.name), ...(line ? { line: cut(line) } : {}), ...(brand?.brandColor && /^#[0-9a-f]{6}$/i.test(brand.brandColor) ? { colour: brand.brandColor } : {}) };
}

/** Who a client's request goes to: the profile's owner. */
export async function clientContact(store: Pick<LedgerStore, 'users'>, organization: Organization) {
  const ownerId = profileOwnerOf(organization);
  const owner = ownerId ? await store.users.getById(ownerId) : null;
  return { name: owner?.displayName ?? null, email: owner?.email ?? null, phone: owner?.phone ?? null, locale: owner?.locale ?? null };
}

/** A name as Makhzan takes it. */
export const nameFor = (name: string | null | undefined, otherwise: string): string => [...(name ?? '').trim()].slice(0, 120).join('') || otherwise;

/**
 * Written twice: the client's record names the office (as its other views, with offices on), the office's own names the person. Ids and codes only.
 * `once` (MUT-2700): a step that runs again leaves out each row that is there already.
 */
export async function auditAsk(
  log: LedgerStore['audit'],
  input: { organizationId: string; officeId: string; userId: string; officeOn: boolean; action: string; documentRequestId: string; metadata?: Record<string, string | number | boolean>; requestId: string | null; once?: boolean },
): Promise<void> {
  const { organizationId, officeId, userId, metadata = {} } = input;
  const common = { actorType: 'USER' as const, action: `document_request.${input.action}`, entityType: 'document_request', entityId: input.documentRequestId, requestId: input.requestId };
  const write = async (event: AuditEventInput) => {
    const { action, entityType, entityId } = common;
    if (input.once && (await log.list(event.organizationId, { action, entityType, entityId }, { limit: 1, cursor: null })).items.length > 0) return;
    await log.append(event);
  };
  await write({ ...common, organizationId, actorId: input.officeOn ? null : userId, metadata: { ...metadata, officeOrganizationId: officeId } });
  await write({ ...common, organizationId: officeId, actorId: userId, metadata: { ...metadata, clientId: organizationId } });
}
