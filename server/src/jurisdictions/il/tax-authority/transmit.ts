import type { UniformFileTransmissionRecord } from '../../../repositories/ports.js';
import type { FileStatusItem } from './client.js';
import { accessTokenFor, statusOf, type TaxAuthorityDeps } from './service.js';

/**
 * MUT-1321: sends a period's unified-structure files (INI and BKM) to the Tax Authority and follows their status. The
 * route builds the files; this runs the three calls (links, start, put) and keeps the metadata. A signed link is a bearer
 * secret: it lives only inside this function and is never stored, logged or returned.
 */

export interface TransmitInput {
  organizationId: string;
  userId: string;
  /** מספר תיק העוסק: the issuer's VAT id. */
  caseNumber: number;
  /** Only when an accountant acts for the business. */
  representatorCompanyId?: number | null;
  range: { from: string; to: string };
  ini: Uint8Array;
  bkm: Uint8Array;
  now: Date;
  id: string;
}

export type TransmitOutcome =
  | { kind: 'sent'; record: UniformFileTransmissionRecord }
  | { kind: 'not_connected' }
  | { kind: 'unauthorized' }
  | { kind: 'too_large' }
  | { kind: 'no_requirement' }
  | { kind: 'no_permission' }
  | { kind: 'refused'; message: string | null }
  | { kind: 'unavailable' }
  | { kind: 'failed' };

export async function transmitUniformFile(deps: TaxAuthorityDeps, input: TransmitInput): Promise<TransmitOutcome> {
  const token = await accessTokenFor(deps, input.organizationId, input.now);
  if (!token) {
    const connection = await deps.store.issuing.getTaxConnection(input.organizationId);
    return statusOf(connection, deps.client.environment, input.now).state === 'none' ? { kind: 'not_connected' } : { kind: 'unauthorized' };
  }
  const links = await deps.client.uploadLinks(token, {
    caseNumber: input.caseNumber,
    startPeriod: input.range.from,
    endPeriod: input.range.to,
    ...(input.representatorCompanyId ? { representatorCompanyId: input.representatorCompanyId } : {}),
  });
  if (links.kind !== 'links') return links.kind === 'refused' ? { kind: 'refused', message: links.message } : { kind: links.kind };
  // The guide: the first file is the INI, the second the BKM.
  const [iniLink, bkmLink] = links.files;
  if (links.files.length !== 2 || !iniLink || !bkmLink) return { kind: 'failed' };
  for (const [link, bytes] of [[iniLink, input.ini], [bkmLink, input.bkm]] as const) {
    const sent = await deps.client.uploadFile(link, bytes);
    if (sent.kind === 'too_large') return { kind: 'too_large' };
    if (sent.kind !== 'done') return { kind: 'failed' };
  }
  const record = await deps.store.issuing.addUniformFileTransmission({
    id: input.id,
    organizationId: input.organizationId,
    rangeFrom: input.range.from,
    rangeTo: input.range.to,
    uniqueId: links.uniqueId,
    iniFileUniqueId: iniLink.fileUniqueId,
    bkmFileUniqueId: bkmLink.fileUniqueId,
    iniStatus: 'Uploaded',
    bkmStatus: 'Uploaded',
    description: null,
    createdByUserId: input.userId,
    createdAt: input.now,
    updatedAt: input.now,
  });
  try {
    await deps.store.audit.append({
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.userId,
      action: 'uniform_file.sent',
      entityType: 'uniform_file_transmission',
      entityId: record.id,
      requestId: null,
      metadata: { rangeFrom: input.range.from, rangeTo: input.range.to, uniqueId: links.uniqueId },
    });
  } catch {
    // The send happened; the audit row is the second record and may not cost the person their answer.
  }
  return { kind: 'sent', record };
}

export type RefreshOutcome =
  | { kind: 'status'; record: UniformFileTransmissionRecord }
  | { kind: 'unauthorized'; record: UniformFileTransmissionRecord }
  | { kind: 'unavailable'; record: UniformFileTransmissionRecord };

/** An item the API answered 200 for but failed (errorCode set) is a rejection with its message, never a success (AC4). */
function stateOf(item: FileStatusItem | undefined): { status: string | null; reason: string | null } {
  if (!item) return { status: null, reason: null };
  if (item.errorCode !== null) return { status: 'Rejected', reason: item.errorMessage };
  return { status: item.status, reason: item.status === 'Rejected' ? item.description : null };
}

export async function refreshTransmission(deps: TaxAuthorityDeps, record: UniformFileTransmissionRecord, now: Date): Promise<RefreshOutcome> {
  const token = await accessTokenFor(deps, record.organizationId, now);
  if (!token) return { kind: 'unauthorized', record };
  const answer = await deps.client.fileStatus(token, [record.iniFileUniqueId, record.bkmFileUniqueId]);
  if (answer.kind !== 'statuses') return { kind: answer.kind, record };
  const ini = stateOf(answer.items.find((i) => i.fileUniqueId === record.iniFileUniqueId));
  const bkm = stateOf(answer.items.find((i) => i.fileUniqueId === record.bkmFileUniqueId));
  const next = await deps.store.issuing.updateUniformFileTransmission(record.organizationId, record.id, {
    iniStatus: ini.status ?? record.iniStatus,
    bkmStatus: bkm.status ?? record.bkmStatus,
    description: ini.reason ?? bkm.reason,
    updatedAt: now,
  });
  return { kind: 'status', record: next ?? record };
}
