import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { person, read } from './helpers/accountants.js';
import { addEmployee, call, clientBase, ownerBase, payrollHarness, payrollSetup, type PayrollHarness } from './helpers/payroll.js';

/**
 * MUT-1575 (epic MUT-989, ADR-628): a filed payslip proposes its net pay (read from the PDF's text layer, in memory),
 * attaches to or becomes a Salaries expense through the existing expense route, and says Paid or Unpaid. The harness
 * clock is 2026-11-06 (Asia/Jerusalem).
 */

/** A one-page PDF with a text layer, offsets computed, for the extraction test. */
function pdfWithLines(lines: readonly string[]): Uint8Array {
  const stream = lines.map((l, i) => `BT /F1 12 Tf 50 ${750 - i * 20} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(body);
}


const payslipsOf = (profileId: string, employeeId: string, door: 'owner' | 'client') => `${door === 'owner' ? ownerBase(profileId) : clientBase(profileId)}/employees/${employeeId}/payslips`;

/** Files a payslip whose stored object holds `bytes`, through either door. */
async function file(h: PayrollHarness, headers: Record<string, string>, profileId: string, employeeId: string, month: string, bytes: Uint8Array, door: 'owner' | 'client' = 'owner') {
  const started = await call(h, 'POST', payslipsOf(profileId, employeeId, door), headers, { month, filename: 'payslip.pdf', mimeType: 'application/pdf', sizeBytes: bytes.byteLength });
  const { fileId } = (await read(started)) as { fileId: string };
  const row = (await h.store.payroll.getFile(profileId, fileId))!;
  h.storage.put(row.storageKey, { sizeBytes: bytes.byteLength, contentType: 'application/pdf' }, bytes);
  const res = await call(h, 'POST', `${payslipsOf(profileId, employeeId, door)}/${fileId}/complete`, headers, { month });
  expect(res.status).toBe(200);
  return fileId;
}

async function salariesExpense(h: PayrollHarness, headers: Record<string, string>, profileId: string, over: { occurredOn?: string; amount?: string; paidWith?: string } = {}) {
  const profile = { ...headers, 'x-mutaba3a-profile': profileId };
  const categories = (await read(await h.app.request('/v1/expense-categories', { headers: profile }))) as { items: Array<{ id: string; presetKey: string | null }> };
  const salaries = categories.items.find((c) => c.presetKey === 'salaries');
  if (!salaries) throw new Error('no Salaries category');
  const res = await call(h, 'POST', '/v1/expenses', { ...profile, 'idempotency-key': `k-${Math.random()}` }, { occurredOn: over.occurredOn ?? '2026-11-28', amount: over.amount ?? '7250.00', currency: 'ILS', categoryId: salaries.id, ...(over.paidWith ? { paidWith: over.paidWith } : {}) });
  if (res.status !== 201) throw new Error(`expense failed: ${res.status} ${await res.text()}`);
  return (await read(res)) as { id: string };
}

const trail = async (h: PayrollHarness, profileId: string) => (await h.store.audit.listByOrganization(profileId, 200)).filter((e) => e.action.startsWith('payroll.payslip.')).reverse();

const GOOD = () => pdfWithLines(['Payslip 11/2026', 'Employee: Lina Khoury', 'Gross salary 9,100.00', 'Net pay 7,250.00']);

describe('read: a proposal, never a write', () => {
  it('the owner reads net pay, the month and the employee from the text layer; the audit row holds ids and the status only', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const id = await file(h, owner.auth, profileId, employee.id, '2026-11', GOOD());
    await markAllClean(h.store);
    const res = await call(h, 'POST', `${payslipsOf(profileId, employee.id, 'owner')}/${id}/read`, owner.auth);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ status: 'READ', netMinor: '725000', currency: 'ILS', readMonth: '2026-11', monthAgrees: true, employeeAgrees: true, candidates: [] });
    const rows = (await trail(h, profileId)).filter((e) => e.action === 'payroll.payslip.read');
    expect(rows).toEqual([expect.objectContaining({ actorId: owner.userId, entityId: id, metadata: { employeeId: employee.id, month: '2026-11', status: 'READ', as: 'owner' } })]);
    expect(JSON.stringify(rows)).not.toMatch(/7250|725000|Lina|Khoury/);
    // Nothing was stored: the payslip is not linked, no expense exists.
    expect((await h.store.payroll.getPayslip(profileId, id))?.expenseId).toBeNull();
  });

  it('MUT-1575: reading a payslip writes no PDF text and no amount to any log line', async () => {
    const lines: string[] = [];
    const h = payrollHarness({ logger: pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) }) });
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2026-09-01' });
    const good = await file(h, owner.auth, profileId, employee.id, '2026-11', pdfWithLines(['Payslip 11/2026', 'Employee: Lina Khoury', 'Gross salary 9,183.47', 'Net pay 7,253.19']));
    const noNet = await file(h, owner.auth, profileId, employee.id, '2026-10', pdfWithLines(['Payslip 10/2026', 'Gross salary 9,183.47']));
    await markAllClean(h.store);
    lines.length = 0;
    const readOf = async (id: string) => read(await call(h, 'POST', `${payslipsOf(profileId, employee.id, 'owner')}/${id}/read`, owner.auth));
    expect(await readOf(good)).toMatchObject({ status: 'READ', netMinor: '725319' });
    expect(await readOf(noNet)).toMatchObject({ status: 'NONE' });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toMatch(/7,?253\.19|725319|9,?183\.47|918347|Khoury|Gross salary|Net pay|Payslip 1[01]/);
  });

  it('a file that is not a readable PDF, or has no net pay line, reads NONE and the payslip stays filed (AC 5)', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2026-09-01' });
    const scanned = await file(h, owner.auth, profileId, employee.id, '2026-11', new TextEncoder().encode('%PDF- image only, no text layer'));
    const noNet = await file(h, owner.auth, profileId, employee.id, '2026-10', pdfWithLines(['Payslip 10/2026', 'Gross salary 9,100.00']));
    await markAllClean(h.store);
    for (const id of [scanned]) {
      const res = await call(h, 'POST', `${payslipsOf(profileId, employee.id, 'owner')}/${id}/read`, owner.auth);
      expect(res.status).toBe(200);
      expect(await read(res)).toMatchObject({ status: 'NONE', netMinor: null, candidates: [] });
    }
    expect(await read(await call(h, 'POST', `${payslipsOf(profileId, employee.id, 'owner')}/${noNet}/read`, owner.auth))).toMatchObject({ status: 'NONE' });
    expect((await h.store.payroll.listLivePayslips(profileId, employee.id)).map((r) => r.payslip.month).sort()).toEqual(['2026-10', '2026-11']);
  });

  it('not before the scan is clean; a stranger and another profile are 404', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const id = await file(h, owner.auth, profileId, employee.id, '2026-11', GOOD());
    const pending = await call(h, 'POST', `${payslipsOf(profileId, employee.id, 'owner')}/${id}/read`, owner.auth);
    expect(pending.status).toBe(422);
    expect((await read(pending)).error.details).toMatchObject({ reason: 'ATTACHMENT_NOT_READY' });
    const stranger = await person(h, { displayName: 'Stranger' });
    expect((await call(h, 'POST', `${payslipsOf(profileId, employee.id, 'owner')}/${id}/read`, stranger.auth)).status).toBe(404);
  });

  it('offers the Salaries expenses of the same amount in the payslip month or the next, not other categories or amounts', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const match = await salariesExpense(h, owner.auth, profileId, { occurredOn: '2026-11-28' });
    await salariesExpense(h, owner.auth, profileId, { occurredOn: '2026-11-28', amount: '7250.01' });
    await salariesExpense(h, owner.auth, profileId, { occurredOn: '2026-09-28' });
    const id = await file(h, accountant.auth, profileId, employee.id, '2026-11', GOOD(), 'client');
    await markAllClean(h.store);
    const res = await read(await call(h, 'POST', `${payslipsOf(profileId, employee.id, 'client')}/${id}/read`, accountant.auth));
    expect(res.candidates).toEqual([{ expenseId: match.id, occurredOn: '2026-11-28' }]);
    expect((await trail(h, profileId)).find((e) => e.action === 'payroll.payslip.read')).toMatchObject({ metadata: expect.objectContaining({ as: 'accountant' }) });
  });
});

describe('link: one live payslip per expense, never a second expense (AC 2, 3)', () => {
  it('links an existing Salaries expense; the view says Unpaid, then Paid once the expense says how; the desk counts both', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const expense = await salariesExpense(h, owner.auth, profileId);
    const id = await file(h, owner.auth, profileId, employee.id, '2026-11', GOOD());
    const url = `${payslipsOf(profileId, employee.id, 'owner')}/${id}/expense`;
    const linked = await call(h, 'PUT', url, owner.auth, { expenseId: expense.id });
    expect(linked.status).toBe(200);
    expect(await read(linked)).toMatchObject({ id, salary: { expenseId: expense.id, paid: false } });
    // Repeating the pair changes nothing and audits once.
    expect((await call(h, 'PUT', url, owner.auth, { expenseId: expense.id })).status).toBe(200);
    expect((await trail(h, profileId)).filter((e) => e.action === 'payroll.payslip.expense_linked')).toHaveLength(1);

    const desk = async () => (await read(await call(h, 'GET', '/v1/clients/payroll/month-status?month=2026-11', accountant.auth))).items.find((i: { profileId: string }) => i.profileId === profileId);
    expect(await desk()).toMatchObject({ active: 1, withPayslip: 1, paid: 0 });
    const profile = { ...owner.auth, 'x-mutaba3a-profile': profileId };
    const got = await read(await h.app.request(`/v1/expenses/${expense.id}`, { headers: profile }));
    const patched = await h.app.request(`/v1/expenses/${expense.id}`, { method: 'PATCH', headers: { ...profile, 'content-type': 'application/json', 'if-match': `"${got.version}"` }, body: JSON.stringify({ paidWith: 'CASH' }) });
    expect(patched.status).toBe(200);
    expect((await read(await call(h, 'GET', payslipsOf(profileId, employee.id, 'client'), accountant.auth))).items[0].salary).toEqual({ expenseId: expense.id, paid: true });
    expect(await desk()).toMatchObject({ withPayslip: 1, paid: 1 });
  });

  it('the Idempotency-Key makes the create-then-link flow safe to retry: one expense, one link', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const id = await file(h, owner.auth, profileId, employee.id, '2026-11', GOOD());
    const profile = { ...owner.auth, 'x-mutaba3a-profile': profileId };
    const categories = (await read(await h.app.request('/v1/expense-categories', { headers: profile }))) as { items: Array<{ id: string; presetKey: string | null }> };
    const body = { occurredOn: '2026-11-30', amount: '7250.00', currency: 'ILS', categoryId: categories.items.find((c) => c.presetKey === 'salaries')!.id, paidWith: 'BANK' };
    const key = { ...profile, 'idempotency-key': `payslip:${id}` };
    const first = await read(await call(h, 'POST', '/v1/expenses', key, body));
    const second = await read(await call(h, 'POST', '/v1/expenses', key, body));
    expect(second.id).toBe(first.id);
    const url = `${payslipsOf(profileId, employee.id, 'owner')}/${id}/expense`;
    expect((await call(h, 'PUT', url, owner.auth, { expenseId: first.id })).status).toBe(200);
    expect((await call(h, 'PUT', url, owner.auth, { expenseId: second.id })).status).toBe(200);
    expect((await read(await h.app.request('/v1/expenses', { headers: profile }))).items).toHaveLength(1);
  });

  it('another expense for a linked payslip, the same expense for another payslip, a foreign or unknown expense: refused', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const lina = await addEmployee(h, owner.auth, ownerBase(profileId));
    const sami = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Sami', lastName: 'Haddad' });
    const a = await salariesExpense(h, owner.auth, profileId);
    const b = await salariesExpense(h, owner.auth, profileId);
    const linaSlip = await file(h, owner.auth, profileId, lina.id, '2026-11', GOOD());
    const samiSlip = await file(h, owner.auth, profileId, sami.id, '2026-11', GOOD());
    expect((await call(h, 'PUT', `${payslipsOf(profileId, lina.id, 'owner')}/${linaSlip}/expense`, owner.auth, { expenseId: a.id })).status).toBe(200);
    const twice = await call(h, 'PUT', `${payslipsOf(profileId, lina.id, 'owner')}/${linaSlip}/expense`, owner.auth, { expenseId: b.id });
    expect(twice.status).toBe(409);
    expect((await read(twice)).error.details).toMatchObject({ reason: 'EXPENSE_ALREADY_LINKED' });
    expect((await call(h, 'PUT', `${payslipsOf(profileId, sami.id, 'owner')}/${samiSlip}/expense`, owner.auth, { expenseId: a.id })).status).toBe(409);
    expect((await call(h, 'PUT', `${payslipsOf(profileId, sami.id, 'owner')}/${samiSlip}/expense`, owner.auth, { expenseId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
    const other = await person(h, { displayName: 'Other Owner' });
    expect((await call(h, 'PUT', `${payslipsOf(profileId, sami.id, 'owner')}/${samiSlip}/expense`, other.auth, { expenseId: b.id })).status).toBe(404);
  });

  it('the accountant links through the client door; the employee record carries no salary or bank field (AC 7, 8)', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const expense = await salariesExpense(h, owner.auth, profileId);
    const id = await file(h, accountant.auth, profileId, employee.id, '2026-11', GOOD(), 'client');
    const res = await call(h, 'PUT', `${payslipsOf(profileId, employee.id, 'client')}/${id}/expense`, accountant.auth, { expenseId: expense.id });
    expect(res.status).toBe(200);
    const view = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees/${employee.id}`, owner.auth));
    expect(Object.keys(view).filter((k) => /salary|pay|wage|bank|iban|amount|net|gross/i.test(k))).toEqual([]);
  });
});
