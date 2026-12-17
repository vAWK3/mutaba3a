# MUT-2175 Linked documents: papers from outside MTB3A (epic-ops planner, 2026-12-17)

Read with `ux.md` and `wireframes.html` (ux-architect) in this folder. Basel's words and the epic's Shape are on MUT-2175.

## Why an epic of its own
It spans income (issued documents, MUT-2132's chain) and expenses (bills, expenses, supplier credits under MUT-1402), needs its own pick and data changes, and ships on its own flag (`linked_papers`) independent of ISSUE_FIRST and DOCUMENT_FLOW.

## What exists and is reused (survey 2026-12-17)
| Need | Existing piece | Used as |
|---|---|---|
| A file on an expense or bill | `ExpenseReceipt` (`expenseId` / `billId` / `supplierCreditId`, one of them; `documentKind`; reader MUT-1421) | expense-side papers; linking = the existing file/move/refile |
| A supplier credit note on a bill | `SupplierCredit` + `SupplierCreditApplication` (MUT-1800/1809/1810) | shown in the bill's list; linking a credit note goes to apply-credit |
| Bill → its payment receipts | `BillPayment` → `BillAllocation` → posted `Expense` → its files | derived into the bill's list |
| A generic file | `Attachment` (Documents library, scan ADR-381) | income-side papers; gains `issuedDocumentId` |
| Issued-elsewhere invoices | `ExternalInvoice` on Owed/Received | unchanged; out of v1 |
| Chain + Linked documents UI | MUT-2152 `chain[]`, MUT-2142/2156 list | extended with papers, not duplicated |
| Match suggestions | `supplier-credits/suggest.ts` | extracted into a shared matcher |

No generic document-link table: each paper keeps one link on the record it already has (the codebase's single-FK pattern), which avoids a second way to link the same file.

## Rules
1. A paper carries no money: never counted, never a VAT document, never clears Needs receipt (DELIVERY_NOTE, ORDER, OTHER), never a next step, never in `chain[]`.
2. Money links stay where they are (credit applications, bill payments, issued-document links).
3. Nothing links without a person's tap; suggestions only.
4. Unlink returns the file to where it came from (To review or the library), with Undo.

## Tickets
| Key | What | Repo | Build | Size | Depends on | Status |
|---|---|---|---|---|---|---|
| MUT-2176 | Server: outside paper ↔ issued document (`Attachment.issuedDocumentId`, `papers[]`, suggestions) | mini-crm | sonnet | M | MUT-2152 | Planned |
| MUT-2177 | Server: bill/expense `linked[]`, DELIVERY_NOTE/ORDER kinds, Needs receipt rule | mini-crm | sonnet | M | none | Planned |
| MUT-2178 | Portal: Linked documents on issued docs, bills, expenses; link/unlink | mini-crm | sonnet | M | 2176, 2177, 2142, pick | Backlog (pick) |
| MUT-2179 | Phone: the same | mutaba3a-flutter | sonnet | M | 2176, 2177, 2178, 2156, pick | Backlog (pick) |

Flag `LINKED_PAPERS` → feature `linked_papers` (default off). ADR planned ADR-640 (renumber at merge). Analytics: `paper_linked`, `paper_unlinked`, `linked_documents_opened` (one contract minor bump with whichever server ticket merges first).

## Technical notes for the builders
- MUT-2176: migration adds `attachments.issued_document_id` (FK, `ON DELETE` restrict; issued documents are never deleted), `linked_at`, `linked_by`; index `(organization_id, issued_document_id)`. Routes in `server/src/routes/attachments.ts` (or a new `issued-papers.ts`), schemas, OpenAPI; serializer adds `papers[]` in `serializers.ts` next to `chain`. Memory store twin. Tests: link/unlink, other client refused, read-only role, flag off.
- MUT-2177: `documentKind` lists in the reader (`receipts/reader` keyword tables, MUT-1421), the Needs receipt rule (`needs-receipt.ts`) and deductible VAT readers check the kind; `linked[]` built in `bills/` and `expenses` read paths from existing joins, bounded at 50. Tests per source of a link.
- Shared matcher: `server/src/matching/document-match.ts` (number → party+amount → recent), used by supplier credits and both new suggestion routes.

## Sprint mode (Basel 2026-12-17)
Builders run targeted checks, merge their own ticket (mini-crm before phone), and write the QA specs without running them. One QA pass before release.
