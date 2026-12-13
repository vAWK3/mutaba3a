# Register of the four Tax Authority applications (MUT-1885, epic MUT-1884)

One row per application. Update the row the day something happens; never delete a row. States: **not started · form ready · filed · approved · rejected**. "Form ready" means the form in `forms/` is filled and waits only on the ⚠ values in `applicant.md` and on its blockers.

Last updated: 2026-12-13. Applicant is Basel personally (not Narabnd); pack rewritten 2026-12-13 (MUT-1885).

| # | Application | Form | Form file | Tax year target | State | Date filed | Spec document and version | Certificate / approval number | Registered software version | Blockers |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Computerized bookkeeping software (Instruction 36, Appendix E; unified file 1.31) | טופס 511 + תוספת 1 | `forms/01-bookkeeping-registration.md`; answers in `../registration/form-511-draft.md` | n/a (the registration has no tax year) | form ready; bookkeeping module declared (MUT-1886: A000 1013 = 2, 1014 = 1; B100/B110/M100) (MUT-567 In Progress) | — | the unified-file spec; simulator summary 2026-12-04 (`../uniform-file/`) | — | 1.0.0 proposed | ⚠ ID number and deductions file number (Basel, later); filing-day user count; accountant answers 1–5 (MUT-567); re-run the simulator after MUT-1156; Form 511 draft rows marked ⚠ |
| 2 | Electronic Form 101 system | 0101/130 א | `forms/02-form-101-registration-0101-130a.md`; draft late-acceptance letter for 2027: `forms/02a-late-acceptance-request-2027.md` (not sent; waits on question Q7 and Basel) | **2027 by late acceptance** (Basel, 2026-12-13, MUT-1888; 2027's deadline 2026-08-31 has passed); fallback **2028**, deadline **2027-08-31** | not started | — | draft written (MUT-1906): `spec/form-101-system-spec.md`, Hebrew, system version ⚠ filled at filing; the field table section is generated (`npm run form101:spec`, a test keeps it current); `.claude/designs/mut-1887-electronic-form-101.md` | — | — | MUT-1887 built (slices MUT-1901..1906; MUT-1905 portal screens pending); F101-TABLE check against the printed Appendix A (Q4) owed: result and table version go in the Q4 row; accountant answers 6 (who signs) and 7 (late-application procedure); ⚠ ID number and deductions file number (Basel, later); filing-day user count |
| 3 | Remote signing of the client's annual report (client with their representative) | 125 | `forms/03-remote-signing-form-125.md` | none stated on the form | not started | — | not written yet | — | — | MUT-1889: the remote-signing rules are not supplied yet; ⚠ ID number and deductions file number (Basel, later); filing-day user count |
| 4 | Helper software for annual reports and appendices (Instruction 6/2002) | בקשה לאישור תוכנה חיצונית | `forms/04-annual-reports-software-6-2002.md` | per tax year, ⚠[annual_reports_tax_year] | not started | — | not written yet | — | — | the annual-reports story (needs the ledger, MUT-1277); section 4's list of reports; ⚠ ID number and deductions file number (Basel, later); filing-day user count |

## Rules this register keeps

- A spec document's version is the version of the system it describes, and is recorded here when the form is sent (the sent copy is kept next to the form, never edited after).
- After an approval, name the system in MTB3A's marketing **only once it is listed** by the Tax Authority.
- The Tax Authority may withdraw an approval at any time (Form 101 rules, ב.3.ג). An approval is not a confirmation that the rules are met (ב.3.ד).
- The approvals cover form structure and rules, not the correctness of tax calculations (epic MUT-1884, out of scope).
- A changed version of the software may need a notice or re-registration: the accountant's answer 1 on MUT-567 decides; record it in the row when it arrives.

## Open questions for the Tax Authority or the pilot accountant

Checklist with Hebrew draft inquiries: the artifact "Tax Authority questions for the pilot accountant" (https://claude.ai/artifact/3XXLpWnww57onFSyvQurTE). Answers are recorded here with the date and who answered.

| # | Application | Question | Why it matters | Asked | Answer | Answered by / date |
|---|---|---|---|---|---|---|
| Q1 | 2 (Form 101) | May the applicant's (Basel's own) certificate sign the Form 101 PDF for the employer, or must the employer's own approved electronic signature be used (rule ב.2.ח; relaxations in ב.3.ה)? | Decides the signing design (MUT-1887 brief §10, options A/B/C) and must be answered before the system spec document is written | not yet (draft Hebrew inquiry ready, needs the signatory's name) | — | — |
| Q4 | 2 (Form 101) | F101-TABLE (manual check, `qa/features/portal/form-101.yaml`): do the rows of the generated table (spec document, section 2; the rows marked "לבדיקה מול הנספח המודפס" first) match the printed Appendix A pages? | The table was read from a flattened source (brief §7); the spec document is generated from it | not yet | — | — (record result and table version here) |

## Dates

| Date | What |
|---|---|
| 2026-12-13 | Epic MUT-1884 made the top priority; shared record, four forms and this register created (MUT-1885) |
| 2026-12-04 | Uniform file passed the simulator, B100 journal included (application 1) |
| 2026-12-13 | Basel: ask for late acceptance of application 2 for tax year 2027; 2028 is the fallback |
| 2027-08-31 | Last day to file application 2 for tax year 2028 (the fallback) |
