import { REGISTRATION_FIELDS, type BusinessType, type FieldChanges, type ProfileActivity, type RegistrationField } from '../tax-identity/business-type.js';
import type { TaxIdentityRecord } from '../tax-identity/records.js';
import { categoryOf, numberOutOfRange, type NumberingRanges } from './numbering.js';
import type { ClientRecord } from './records.js';

/**
 * MUT-1407 (epic MUT-1400): what a desk row (GET /v1/clients) adds when CLIENT_IDENTITY is on. Pure; the client list
 * reads the records and identities of all rows in one query each and calls this per row.
 */
export interface ClientIdentityView {
  legalName: string | null;
  tradeName: string | null;
  businessType: BusinessType | null;
  /** MUT-1416: the line of business. */
  activity: ProfileActivity;
  companyNumber: string | null;
  idLast4: string | null;
  withholdingFileNumber: string | null;
  /** Registration fields the client (the owner) changed after the accountant last opened the client; before that, after they took the client on. */
  changedByClient: RegistrationField[];
}

export interface ClientRecordFields {
  clientNumber: number | null;
  /** The accountant's own private notes. */
  notes: string | null;
  /** The number lies outside the range of the client's current category (the card offers a new proposal; the number stays until saved). */
  numberOutOfRange: boolean;
  /** If-Match for PUT /v1/clients/{profileId}/record; 0 = nothing saved yet. */
  recordVersion: number;
  /** MUT-1410 stamps it: when the accountant last opened this client's identity. */
  identitySeenAt: string | null;
  /** Null while the profile has no tax identity row. */
  identity: ClientIdentityView | null;
}

/** An owner's change counts for the accountant when it is newer than the last time they opened the client, else than the day they took the client on. */
export function changedByClientOf(fieldChanges: FieldChanges, identitySeenAt: Date | null, acceptedAt: Date | null): RegistrationField[] {
  const since = (identitySeenAt ?? acceptedAt)?.getTime() ?? -Infinity;
  return REGISTRATION_FIELDS.filter((f) => {
    const change = fieldChanges[f];
    return change?.by === 'OWNER' && Date.parse(change.at) > since;
  });
}

export function clientRecordFieldsOf(record: ClientRecord | undefined, identity: TaxIdentityRecord | undefined, ranges: NumberingRanges, acceptedAt: Date | null): ClientRecordFields {
  const clientNumber = record?.clientNumber ?? null;
  return {
    clientNumber,
    notes: record?.notes ?? null,
    numberOutOfRange: numberOutOfRange(clientNumber, categoryOf(identity?.businessType ?? null), ranges),
    recordVersion: record?.version ?? 0,
    identitySeenAt: record?.identitySeenAt?.toISOString() ?? null,
    identity: identity
      ? {
          legalName: identity.legalName,
          tradeName: identity.tradeName,
          businessType: identity.businessType,
          activity: identity.activity,
          companyNumber: identity.companyNumber,
          idLast4: identity.idNumberLast4,
          withholdingFileNumber: identity.withholdingFileNumber,
          changedByClient: changedByClientOf(identity.fieldChanges, record?.identitySeenAt ?? null, acceptedAt),
        }
      : null,
  };
}
