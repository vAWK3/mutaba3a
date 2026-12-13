/**
 * MUT-1409 (epic MUT-1400): the owner's tax identity routes as the server answers them (MUT-1406), in memory, for the
 * portal's recorded flows. FakeApi (qa/support/portalApi.ts) mounts it with `identity: {...}`: /v1/me then names
 * `client_identity` and each business profile's `taxIdentityState`, POST /v1/profiles keeps a setup answer, and every
 * /v1/profiles/{id}/tax-identity call comes here. The check digit is the server's (jurisdictions/il/tax-id.ts). Nothing
 * reaches a real server.
 */

type Answer = { status: number; contentType?: string; body: string };
const json = (body: unknown, status = 200): Answer => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const fail = (status: number, code: string, details: unknown): Answer => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

export type StubBusinessType = 'LICENSED' | 'EXEMPT' | 'COMPANY' | 'PARTNERSHIP' | 'NONPROFIT';
export interface StubIdentity {
  legalName: string | null;
  tradeName: string | null;
  businessType: StubBusinessType | null;
  incomeTaxTrack: 'REGULAR' | 'SMALL_BUSINESS' | 'COMPANY' | null;
  activity: 'SERVICES' | 'LIBERAL_PROFESSION';
  companyNumber: string | null;
  /** The full number; the wire carries its last 4 only. */
  idNumber: string | null;
  withholdingFileNumber: string | null;
  vatFileNumber: string | null;
  laterAt: string | null;
  /** Registration fields the accountant changed since the owner opened Business details. */
  changedByAccountant: string[];
  version: number;
}

export const BLANK_IDENTITY: StubIdentity = { legalName: null, tradeName: null, businessType: null, incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, idNumber: null, withholdingFileNumber: null, vatFileNumber: null, laterAt: null, changedByAccountant: [], version: 0 };

/** The server's `normalizeTaxId`: 9 digits, alternating weights 1 and 2, digit sums, divisible by 10. */
export function validTaxId(input: string): boolean {
  const digits = input.replace(/[\s-]/g, '');
  if (!/^\d{1,9}$/.test(digits)) return false;
  const padded = digits.padStart(9, '0');
  if (/^0+$/.test(padded)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    const product = Number(padded[i]) * ((i % 2) + 1);
    sum += product > 9 ? product - 9 : product;
  }
  return sum % 10 === 0;
}

export class IdentityStub {
  readonly revealed: string[] = [];
  readonly seen: string[] = [];
  private readonly byProfile = new Map<string, StubIdentity>();

  constructor(seed: Record<string, Partial<StubIdentity>> = {}) {
    for (const [profileId, identity] of Object.entries(seed)) this.byProfile.set(profileId, { ...BLANK_IDENTITY, ...identity });
  }

  private readonly reminded = new Map<string, string>();

  /** MUT-1856: what a business profile's tax identity lacks to issue, in the form's order (the pack's rule: the type and the legal name, then the number the type carries). */
  gapsOf(profileId: string): Array<'businessType' | 'legalName' | 'companyNumber' | 'idNumber'> {
    const i = this.identityOf(profileId);
    const gaps: Array<'businessType' | 'legalName' | 'companyNumber' | 'idNumber'> = [];
    if (!i.businessType) gaps.push('businessType');
    if (!i.legalName?.trim()) gaps.push('legalName');
    if (i.businessType === 'COMPANY' || i.businessType === 'NONPROFIT' || i.businessType === 'PARTNERSHIP') {
      if (!i.companyNumber) gaps.push('companyNumber');
    } else if (i.businessType && !i.idNumber && !i.vatFileNumber) gaps.push('idNumber');
    return gaps;
  }

  /** When a bookkeeper last reminded the owners (null never). */
  remindedAt(profileId: string): string | null {
    return this.reminded.get(profileId) ?? null;
  }

  identityOf(profileId: string): StubIdentity {
    return this.byProfile.get(profileId) ?? BLANK_IDENTITY;
  }

  /** /v1/me's `taxIdentityState`: ANSWERED once the type (and a dealer's track) is given, LATER after Later, else MISSING. */
  stateOf(profileId: string): 'MISSING' | 'LATER' | 'ANSWERED' {
    const i = this.identityOf(profileId);
    const dealer = i.businessType === 'LICENSED' || i.businessType === 'EXEMPT';
    if (i.businessType && (!dealer || i.incomeTaxTrack)) return 'ANSWERED';
    return i.laterAt ? 'LATER' : 'MISSING';
  }

  /** POST /v1/profiles with a setup answer (a company's track is COMPANY). */
  create(profileId: string, answer: { businessType: StubBusinessType; incomeTaxTrack?: StubIdentity['incomeTaxTrack'] } | undefined): void {
    if (!answer) return;
    this.byProfile.set(profileId, { ...BLANK_IDENTITY, businessType: answer.businessType, incomeTaxTrack: answer.businessType === 'COMPANY' ? 'COMPANY' : (answer.incomeTaxTrack ?? null), version: 1 });
  }

  private wire(i: StubIdentity) {
    return {
      legalName: i.legalName, tradeName: i.tradeName, businessType: i.businessType, incomeTaxTrack: i.incomeTaxTrack, activity: i.activity, companyNumber: i.companyNumber,
      idNumber: i.idNumber ? { last4: i.idNumber.slice(-4) } : null, withholdingFileNumber: i.withholdingFileNumber, vatFileNumber: i.vatFileNumber,
      answeredAt: null, laterAt: i.laterAt, fieldChanges: {}, changedByAccountant: i.changedByAccountant, version: i.version,
      warnings: i.withholdingFileNumber && !i.withholdingFileNumber.startsWith('9') ? ['WITHHOLDING_FILE_UNUSUAL'] : [],
    };
  }

  /** One /v1/profiles/{id}/tax-identity[/{sub}] call. */
  answer(e: { method: string; headers: Record<string, string>; body: unknown }, profileId: string, sub?: string): Answer {
    const current = this.identityOf(profileId);
    if (e.method === 'GET' && !sub) return json(this.wire(current));
    if (e.method === 'GET' && sub === 'id-number') {
      this.revealed.push(profileId);
      return json({ idNumber: current.idNumber });
    }
    if (e.method === 'POST' && sub === 'later') {
      this.byProfile.set(profileId, { ...current, laterAt: '2026-12-08T10:00:00.000Z', version: current.version + 1 });
      return json(this.wire(this.identityOf(profileId)));
    }
    if (e.method === 'POST' && sub === 'seen') {
      this.seen.push(profileId);
      this.byProfile.set(profileId, { ...current, changedByAccountant: [] });
      return { status: 204, body: '' };
    }
    if (e.method === 'POST' && sub === 'remind') {
      const at = this.reminded.get(profileId);
      if (at && Date.now() - Date.parse(at) < 86_400_000) return json({ remindedAt: at, sent: false });
      const now = new Date().toISOString();
      this.reminded.set(profileId, now);
      return json({ remindedAt: now, sent: true });
    }
    if (e.method === 'PUT' && !sub) return this.put(profileId, current, e);
    return fail(404, 'NOT_FOUND', null);
  }

  private put(profileId: string, current: StubIdentity, e: { headers: Record<string, string>; body: unknown }): Answer {
    const sent = e.headers['if-match'];
    if (current.version > 0 && sent !== String(current.version)) return fail(409, 'CONFLICT', { reason: 'VERSION_MISMATCH', currentVersion: current.version });
    const patch = (e.body ?? {}) as Record<string, string | null>;
    for (const field of ['companyNumber', 'vatFileNumber'] as const) {
      const value = patch[field];
      if (typeof value === 'string' && !validTaxId(value)) return fail(422, 'VALIDATION_FAILED', { reason: 'TAX_ID_INVALID', field });
    }
    if (typeof patch.idNumber === 'string' && !validTaxId(patch.idNumber)) return fail(422, 'VALIDATION_FAILED', { reason: 'ID_NUMBER_INVALID', field: 'idNumber' });
    if (typeof patch.withholdingFileNumber === 'string' && !/^\d{9}$/.test(patch.withholdingFileNumber.replace(/[\s-]/g, ''))) return fail(422, 'VALIDATION_FAILED', { reason: 'WITHHOLDING_FILE_INVALID', field: 'withholdingFileNumber' });
    const next = { ...current, ...patch, version: current.version + 1 } as StubIdentity;
    if (next.businessType === 'COMPANY') next.incomeTaxTrack = 'COMPANY';
    this.byProfile.set(profileId, next);
    return json(this.wire(next));
  }
}
