import { vendorNameKey } from '../vendors/keys.js';
import type { CustomerRecord, LedgerStore } from '../repositories/ports.js';
import { parseCustomerRow, parseSupplierRow, type CustomerFields, type SupplierFields } from './rows.js';
import { COMMIT_BATCH, type Decision, type ImportKind, type ImportMapping, type ImportResult, type ImportRowResult, type PreviewRow } from './types.js';

/**
 * MUT-2009 (ADR-671): what each row of a file would do, and doing it. The same classification runs at preview and at
 * commit (the commit re-reads the profile, so a customer made meanwhile is a duplicate then). Nothing logs a row.
 */
export interface PlanDeps {
  store: LedgerStore;
  organizationId: string;
  kind: ImportKind;
  /** The jurisdiction's tax-ID rule (null = not valid) and its country. */
  normalizeTaxId: (raw: string) => string | null;
  homeCountry: string;
}

interface Classified {
  rowIndex: number;
  preview: PreviewRow;
  customer?: CustomerFields;
  supplier?: SupplierFields;
  /** The existing record a duplicate matched. */
  existing?: { id: string; customer?: CustomerRecord };
}

const PAGE = 200;

async function activeCustomers(store: LedgerStore, organizationId: string): Promise<CustomerRecord[]> {
  const out: CustomerRecord[] = [];
  let cursor = null as Awaited<ReturnType<LedgerStore['customers']['list']>>['nextCursor'];
  do {
    const page = await store.customers.list(organizationId, { status: 'ACTIVE' }, { limit: PAGE, cursor });
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

/** Every row of the file, classified. `rows` are the data rows (the header is not among them); `rowIndex` is the file's own (header = 0, first data row = 1). */
export async function classifyRows(deps: PlanDeps, rows: readonly (readonly string[])[], mapping: ImportMapping): Promise<Classified[]> {
  const { store, organizationId, kind } = deps;
  const customers = kind === 'customers' ? await activeCustomers(store, organizationId) : [];
  const byName = new Map<string, CustomerRecord>();
  for (const c of customers) {
    const key = vendorNameKey(c.name);
    if (key !== '' && !byName.has(key)) byName.set(key, c);
  }
  const seenTax = new Map<string, number>();
  const seenName = new Map<string, number>();
  const out: Classified[] = [];

  for (const [i, row] of rows.entries()) {
    const rowIndex = i + 1;
    const parsed = kind === 'customers' ? parseCustomerRow(row, mapping, deps.normalizeTaxId, deps.homeCountry) : parseSupplierRow(row, mapping);
    if (!parsed.ok) {
      out.push({ rowIndex, preview: { rowIndex, outcome: 'invalid', field: parsed.field, reason: parsed.reason } });
      continue;
    }
    const fields = parsed.fields;
    const name = fields.name;
    const nameKey = vendorNameKey(name);
    const taxKey = kind === 'customers' ? (fields as CustomerFields).taxId : (fields as SupplierFields).registrationNo;
    const base = { rowIndex, ...(kind === 'customers' ? { customer: fields as CustomerFields } : { supplier: fields as SupplierFields }) };

    const earlier = (taxKey ? seenTax.get(taxKey) : undefined) ?? (nameKey ? seenName.get(nameKey) : undefined);
    if (earlier !== undefined) {
      out.push({ ...base, preview: { rowIndex, outcome: 'duplicate_in_file', name, ofRow: earlier } });
      continue;
    }
    if (taxKey) seenTax.set(taxKey, rowIndex);
    if (nameKey) seenName.set(nameKey, rowIndex);

    let existing: Classified['existing'];
    let why: 'tax_id' | 'name' | undefined;
    if (kind === 'customers') {
      const byTax = taxKey ? await store.customers.findByTaxId(organizationId, taxKey) : null;
      const match = byTax ?? (nameKey ? (byName.get(nameKey) ?? null) : null);
      if (match) {
        existing = { id: match.id, customer: match };
        why = byTax ? 'tax_id' : 'name';
      }
    } else {
      const byReg = taxKey ? await store.vendors.findByRegistration(organizationId, taxKey) : null;
      const match = byReg ?? (await store.vendors.findByName(organizationId, name));
      if (match) {
        existing = { id: match.id };
        why = byReg ? 'tax_id' : 'name';
      }
    }
    out.push(existing && why ? { ...base, existing, preview: { rowIndex, outcome: 'duplicate', name, existingId: existing.id, why } } : { ...base, preview: { rowIndex, outcome: 'create', name } });
  }
  return out;
}

const refused = (rowIndex: number, reason: string): ImportRowResult => ({ rowIndex, result: 'refused', reason });

/** A customer's empty fields filled from the file, never overwriting one. null when nothing was empty. */
function emptyFieldsPatch(existing: CustomerRecord, f: CustomerFields) {
  const patch: { email?: string; phone?: string; address?: string; taxId?: string; contactName?: string } = {};
  if (!existing.email && f.email) patch.email = f.email;
  if (!existing.phone && f.phone) patch.phone = f.phone;
  if (!existing.address && f.address) patch.address = f.address;
  if (!existing.taxId && f.taxId) patch.taxId = f.taxId;
  if (!existing.contactName && f.contactName && existing.kind === 'BUSINESS') patch.contactName = f.contactName;
  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * Writes what the person confirmed, `COMMIT_BATCH` rows at a time. A duplicate is never created without `create`; for a
 * supplier a duplicate's `create` is a merge (a profile has one supplier per name). Never throws for a row: a row's failure is its `refused`.
 */
export async function commitRows(deps: PlanDeps, rows: readonly (readonly string[])[], mapping: ImportMapping, decisions: Readonly<Record<string, Decision>>, at: Date): Promise<ImportResult> {
  const { store, organizationId, kind } = deps;
  const classified = await classifyRows(deps, rows, mapping);
  const results: ImportRowResult[] = [];
  for (let start = 0; start < classified.length; start += COMMIT_BATCH) {
    for (const row of classified.slice(start, start + COMMIT_BATCH)) results.push(await commitOne(row));
  }
  const counts = { created: 0, skipped: 0, merged: 0, refused: 0 };
  for (const r of results) counts[r.result] += 1;
  return { rows: results, counts };

  async function commitOne(row: Classified): Promise<ImportRowResult> {
    const { rowIndex, preview } = row;
    const decision = decisions[String(rowIndex)];
    if (preview.outcome === 'invalid') return refused(rowIndex, `INVALID_${(preview.reason ?? 'ROW').toUpperCase()}`);
    if (decision === 'skip') return { rowIndex, result: 'skipped', reason: 'DECISION_SKIP' };
    if (preview.outcome === 'duplicate_in_file') return decision === 'create' ? create(row) : { rowIndex, result: 'skipped', reason: 'DUPLICATE_IN_FILE' };
    if (preview.outcome === 'duplicate') {
      if (decision === 'merge_empty_fields') return merge(row);
      if (decision === 'create') return kind === 'suppliers' ? merge(row) : create(row);
      return { rowIndex, result: 'skipped', reason: 'DUPLICATE' };
    }
    return create(row);
  }

  async function create(row: Classified): Promise<ImportRowResult> {
    try {
      if (kind === 'customers' && row.customer) {
        const f = row.customer;
        const made = await store.customers.create({ organizationId, name: f.name, email: f.email, phone: f.phone, notes: null, vatTreatment: null, taxId: f.taxId, address: f.address, country: f.country, kind: f.kind, contactName: f.contactName }, at);
        return { rowIndex: row.rowIndex, result: 'created', recordId: made.id };
      }
      if (row.supplier) return merge(row);
    } catch {
      return refused(row.rowIndex, 'WRITE_FAILED');
    }
    return refused(row.rowIndex, 'WRITE_FAILED');
  }

  async function merge(row: Classified): Promise<ImportRowResult> {
    try {
      if (kind === 'customers' && row.customer && row.existing?.customer) {
        const patch = emptyFieldsPatch(row.existing.customer, row.customer);
        if (!patch) return { rowIndex: row.rowIndex, result: 'skipped', reason: 'NOTHING_TO_MERGE', recordId: row.existing.id };
        const updated = await store.customers.update(organizationId, row.existing.id, row.existing.customer.version, patch, at);
        return updated.kind === 'updated' ? { rowIndex: row.rowIndex, result: 'merged', recordId: row.existing.id } : refused(row.rowIndex, 'STALE');
      }
      if (row.supplier) {
        const s = row.supplier;
        const vendor = await store.vendors.resolve({ organizationId, name: s.name, registrationNo: s.registrationNo, phone: s.phone, email: s.email }, at);
        if (!vendor) return refused(row.rowIndex, 'NAME_EMPTY');
        return { rowIndex: row.rowIndex, result: row.existing ? 'merged' : 'created', recordId: vendor.id };
      }
    } catch {
      return refused(row.rowIndex, 'WRITE_FAILED');
    }
    return refused(row.rowIndex, 'WRITE_FAILED');
  }
}
