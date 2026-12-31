import type { DocumentNumber } from '../expenses/identifiers.js';
import { dataFingerprint } from './fingerprint.js';
import { ExpenseIndex } from './match.js';
import type { DraftFinding } from './rules/draft.js';
import { findCopies } from './rules/r1-copies.js';
import { r2Findings, samePaymentGroups, type PaymentGroup } from './rules/r2-same-payment.js';
import { ledgerFindings } from './rules/ledger-rules.js';
import { r3Findings } from './rules/r3-unfiled.js';
import { r4Findings } from './rules/r4-no-receipt.js';
import { matchProbes, probeOf, r5Findings, salaryTransferFindings, type ProbeInput, type ProbeResult } from './rules/r5-receipt-expense.js';
import { r6Findings } from './rules/r6-duplicate-expenses.js';
import { r7Findings } from './rules/r7-quality.js';
import { r8Findings } from './rules/r8-cross-profile.js';
import { r9Findings } from './rules/r9-tax-identity.js';
import { r10Findings } from './rules/r10-paid-with.js';
import { r11Findings } from './rules/r11-bill-past-due.js';
import { r12Findings } from './rules/r12-bill-no-receipt.js';
import { r13Findings } from './rules/r13-cheque-no-image.js';
import { r14Findings } from './rules/r14-written-off-invoiced.js';
import { r15Findings } from './rules/r15-form101-missing.js';
import { r16Findings } from './rules/r16-salary-no-payslip.js';
import { r17Findings } from './rules/r17-vat-at-risk.js';
import { r18Findings, r19Findings, r20Findings, r21Findings } from './rules/reconcile-rules.js';
import { r27Findings } from './rules/r27-same-payment.js';
import { reconcile } from './reconcile.js';
import { RULES, type EngineResult, type Finding, type RunCounts, type SnapExpense, type Snapshot } from './types.js';

/**
 * MUT-1060 (epic MUT-1055, ADR-432, plan D1): the books check. Pure and deterministic: the same snapshot gives the same
 * findings in the same order (by rule, then subjectKey), whatever order its rows came in. No I/O, no clock, no LLM, no
 * third-party call: FX rates arrive in the snapshot (fetched before, snapshot.ts).
 *
 * Order: copies (R1) leave the search; receipts of one payment (R2) search as one; each remaining To-review receipt
 * searches the expenses that have no receipt (R5); what nothing covers is R3; expenses no receipt may belong to are R4;
 * then duplicate expenses (R6) and data quality (R7), copies across the person's own profiles (R8, MUT-1364), and R9
 * (MUT-1409) when the business type is missing.
 */
export function runBooksCheck(snapshot: Snapshot): EngineResult {
  const receipts = [...snapshot.receipts].sort((a, b) => a.id.localeCompare(b.id));
  const expenses = [...snapshot.expenses].sort((a, b) => a.id.localeCompare(b.id));
  const receiptById = new Map(receipts.map((r) => [r.id, r]));
  const expenseById = new Map(expenses.map((e) => [e.id, e]));
  const vendorById = new Map(snapshot.vendors.map((v) => [v.id, v]));

  const copies = findCopies(receipts);
  // A receipt filed to a bill (MUT-308) stays with its bill: never grouped, never a probe.
  const groups = samePaymentGroups(receipts.filter((r) => !copies.copyIds.has(r.id) && r.billId === null));
  const grouped = new Set(groups.flatMap((g) => g.receipts.map((r) => r.id)));

  // Candidates: live expenses with no receipt that no bill posted (a receipt files to the bill, not its expense).
  const open = expenses.filter((e) => e.receiptIds.length === 0 && !e.billPosted);
  const conversions = [...snapshot.conversions].sort((a, b) => a.id.localeCompare(b.id));
  const filed = expenses.filter((e) => e.receiptIds.length > 0);
  const index = new ExpenseIndex(open, conversions, vendorById, snapshot.fxRates, filed);

  const inputs: ProbeInput[] = [];
  const groupOf = new Map<ProbeInput, PaymentGroup>();
  for (const r of receipts) {
    if (r.filingStatus !== 'TO_REVIEW' || r.billId !== null || copies.copyIds.has(r.id) || grouped.has(r.id)) continue;
    const probe = probeOf([r]);
    if (probe) inputs.push({ receipts: [r], probe });
  }
  for (const g of groups) {
    if (g.receipts.some((r) => r.filingStatus === 'FILED')) continue;
    const probe = probeOf(g.receipts);
    if (!probe) continue;
    const input = { receipts: g.receipts, probe };
    inputs.push(input);
    groupOf.set(input, g);
  }
  const results = matchProbes(inputs, index);
  const byGroup = new Map<PaymentGroup, ProbeResult>();
  for (const result of results) {
    const g = groupOf.get(result.input);
    if (g) byGroup.set(g, result);
  }

  const r1 = copies.findings;
  const r2 = r2Findings(groups, byGroup);
  const r5 = [...r5Findings(results), ...salaryTransferFindings(results, open, snapshot.salaryExpenseIds ?? new Set())];
  const covered = new Set<string>([...copies.copyIds, ...grouped, ...r5.flatMap((f) => f.refs.receiptIds)]);
  const r3 = r3Findings(receipts, covered);
  const candidateIds = new Set(results.flatMap((r) => r.candidates.map((c) => c.expenseId)));
  const r4 = snapshot.business ? r4Findings(expenses, snapshot.needsReceiptIds, new Set([...candidateIds, ...(snapshot.salaryNoPayslipIds ?? [])])) : [];
  // MUT-2764: an expense's numbers are those of the documents on it.
  const numbers = new Map<string, DocumentNumber[]>();
  for (const r of receipts) if (r.expenseId) numbers.set(r.expenseId, [...(numbers.get(r.expenseId) ?? []), ...(r.numbers ?? [])]);
  const r6 = r6Findings(expenses, numbers);
  const r7 = r7Findings(expenses, receiptById, vendorById, snapshot.business);
  // MUT-1364: R1's copies stay out (one pair is never raised twice); the other side's records join the fingerprint.
  const r8 = r8Findings(receipts, expenses, copies.copyIds, snapshot.siblings, numbers);
  const others = new Map<string, { id: string; version: number }>();
  for (const s of snapshot.siblings) for (const row of [...s.receipts, ...s.expenses]) others.set(row.id, row);
  const r9 = r9Findings(snapshot);
  // MUT-1422: the expenses a person skipped or left open, and bills past due or paid with no proof.
  const bills = [...snapshot.bills].sort((a, b) => a.id.localeCompare(b.id));
  const r10 = r10Findings(expenses, snapshot.business, snapshot.paidWithSince);
  const r11 = r11Findings(bills, snapshot.business, snapshot.today);
  const r12 = r12Findings(bills, snapshot.business, snapshot.today);
  // MUT-1804: R13 reads the cheques whatever BOOKS_RECONCILE_ENABLED says.
  const r13 = r13Findings(snapshot.cheques ?? []);
  // MUT-1662: written off with a tax invoice still standing.
  const r14 = r14Findings([...snapshot.writtenOff].sort((a, b) => a.id.localeCompare(b.id)));
  // MUT-1903: employees with no accepted Form 101 for this tax year (FORM_101 on).
  const r15 = r15Findings(snapshot.form101Missing ?? []);
  // MUT-1575: Salaries expenses with no payslip (PAYROLL on).
  const r16 = r16Findings(expenses, snapshot.salaryNoPayslipIds ?? new Set());
  // MUT-1795: the VAT at risk in the period whose return is next due (VAT_AT_RISK_ENABLED on).
  const r17 = r17Findings(snapshot);
  // MUT-1804 (BOOKS_RECONCILE_ENABLED on): statements against expenses and cheques, the pairs built once.
  const reconciled = snapshot.reconcile ? reconcileOf(snapshot, expenses) : [];

  // MUT-1284: the records against the books (GENERAL_LEDGER, open books).
  const ledger = ledgerFindings(snapshot.ledger, snapshot.today);

  let suppressed = 0;
  const findings: Finding[] = [];
  for (const draft of [...r1, ...r2, ...r3, ...r4, ...r5, ...r6, ...r7, ...r8, ...r9, ...r10, ...r11, ...r12, ...r13, ...r14, ...r15, ...r16, ...r17, ...reconciled, ...ledger, ...r27Findings(snapshot.paymentPairs ?? [])]) {
    const finding = withFingerprint(draft, receiptById, expenseById, others);
    if (snapshot.dismissals.get(finding.subjectKey) === finding.dataFingerprint) {
      suppressed += 1;
      continue;
    }
    findings.push(finding);
  }
  findings.sort((a, b) => a.rule.localeCompare(b.rule) || a.subjectKey.localeCompare(b.subjectKey));
  return { findings, suppressed };
}

function reconcileOf(snapshot: Snapshot, expenses: readonly SnapExpense[]): DraftFinding[] {
  const rows = [...(snapshot.statementRows ?? [])].sort((a, b) => a.id.localeCompare(b.id));
  const cheques = [...(snapshot.cheques ?? [])].sort((a, b) => a.id.localeCompare(b.id));
  const coverage = snapshot.coverage ?? [];
  const rec = reconcile(rows, expenses, cheques);
  return [...r18Findings(rows, rec), ...r19Findings(expenses, coverage, rec), ...r20Findings(expenses, rec), ...r21Findings(cheques, coverage, rec, snapshot.today)];
}

/**
 * The fingerprint covers every record the finding names: its receipts, its expenses and its candidates, and for R8 the
 * other profile's record (`otherRecordIds`), so a change on either side re-opens a dismissed pair.
 */
function withFingerprint({ fingerprintParts, ...draft }: DraftFinding, receipts: ReadonlyMap<string, { id: string; version: number }>, expenses: ReadonlyMap<string, { id: string; version: number }>, others: ReadonlyMap<string, { id: string; version: number }>): Finding {
  // MUT-1795 (R17): a finding that names its own parts is fingerprinted by them alone (no versions).
  if (fingerprintParts) return { ...draft, dataFingerprint: dataFingerprint(fingerprintParts.map((id) => ({ id, version: 0 }))) };
  const ids = [
    ...draft.refs.receiptIds.map((id) => receipts.get(id)),
    ...[...draft.refs.expenseIds, ...draft.refs.candidates.map((c) => c.expenseId)].map((id) => expenses.get(id)),
    ...Object.values(otherRecordIds(draft.actionArgs)).flat().map((id) => others.get(id)),
  ];
  return { ...draft, dataFingerprint: dataFingerprint(ids.filter((r): r is { id: string; version: number } => r !== undefined)) };
}

/** MUT-1364 (R8): the other profile's receipt or expense a finding pairs with, from its args; none for every other rule. */
export function otherRecordIds(args: Finding['actionArgs']): { receiptIds: string[]; expenseIds: string[] } {
  return { receiptIds: typeof args.otherReceiptId === 'string' ? [args.otherReceiptId] : [], expenseIds: typeof args.otherExpenseId === 'string' ? [args.otherExpenseId] : [] };
}

/** A run's counts: per rule, and how many are EXACT or SUGGESTED. Numbers only. */
export function countsOf(findings: readonly Pick<Finding, 'rule' | 'confidence'>[], fxSkipped = 0): RunCounts {
  const byRule = Object.fromEntries(RULES.map((r) => [r, 0])) as RunCounts['byRule'];
  let exact = 0;
  for (const f of findings) {
    byRule[f.rule] += 1;
    if (f.confidence === 'EXACT') exact += 1;
  }
  return { byRule, exact, suggested: findings.length - exact, fxSkipped };
}
