# MUT-1887: Electronic Form 101 (טופס 101 אלקטרוני), employees fill and sign it in MTB3A to the 2026 Tax Authority rules

Design brief. Planning only, no code. Written 2026-12-13 under epic MUT-1884 (Tax Authority approvals), by an /eng-ticket pass. **Draft: awaits Basel's approval before any build** (CLAUDE.md, feature lifecycle phase 1). The plan-eng-review pass was done by hand (section 13), not by the gstack skill.

Tracker: Jira · barmajiyat.atlassian.net · MUT via `atlassian-barmajiyat`. MUT-1887 is in **Backlog** (not committed); this brief does not start it.

Sources read: MUT-1887, 1888, 1884, 1429, 989 (and its plan `.claude/designs/mut-989/plan.md`), the Tax Authority's *Rules and instructions for electronic Form 101 for 2026* (12 Jan 2026, ref 2026-000058, 23 pages: rules pp. 1–3, approved-software list p. 4, Appendix A field tables pp. 5–13+, explanatory notes pp. 22–23), and form 0101/130 א. Section references «ב.2.x» below are the rules' own numbering.

## 1. Neighbourhood

- **Epic MUT-1884.** Order: Form 101 system first (ties to payroll), then remote signing, then annual reports. This story is the first.
- **MUT-1888** (file the registration) is *blocked by this story*; it also carries Basel's open decision: target tax year 2028 (file by 2027-08-31) or ask for late acceptance for 2027. Not decided here.
- **MUT-1885** (filing pack, this session's other half): the form 0101/130 א is filled in `docs/operations/tax-authority/filing-pack/forms/02-…`; the register tracks it.
- **MUT-1429** (Backlog): "adding an employee comes with Form 101, at least its main contents", filled by the accountant or by the employee through a link, "legally signed Form 101" explicitly out. **Overlap is near total on the data model**: this story *is* the signed, rules-conformant version of what 1429 proposes. Recommendation: **fold MUT-1429 into this story** (one Form 101 model, not a light one and a signed one). Basel decides; until then 1429 is not built.
- **MUT-989 (payroll, In Progress):** employees exist (`Employee`, upload links, payslips, sealed ID: ADR-395, ADR-396, MUT-1406). Payroll is open to every user behind `PAYROLL`; "employees receiving their own payslips" is phase 2 (MUT-1001), so **today an employee has no sign-in anywhere in MTB3A**. This story needs one (section 5).
- **No other open ticket** covers employee sign-in or the employer's signature. Note: the epic says Form 101 "ties to payroll", but payroll's scope says Tax Authority reports 102/106/126 and pay calculation are out; this story is the first Tax Authority form inside payroll.
- Decisions to respect: ADR-396 (personal data: sealed ID, digest, last 4, no names in logs, retention 7 years after the end day), ADR-395 (accountant access to payroll), ADR-265 (PAdES B-T signing of issued PDFs, certificate: the software house's, whose name is open, MUT-700), ADR-236 (telemetry gate), ADR-354 (ar/en/he), ADR-459 (Hebrew product name מתאבעה).

## 2. Problem and who it is for

An employer who uses payroll software may collect Form 101 electronically only through a system the Tax Authority has registered (rules A, B.1). Without registration, MTB3A payroll cannot replace the yearly paper Form 101, and the owner or accountant keeps chasing PDFs by WhatsApp (the MUT-989 problem). Users: the **employee** (phone first, no account, Arabic first, often Hebrew-reading too), the **employer** (a business profile's owner) and the **accountant** acting for the employer.

The Tax Authority's rules fix the flow; the product only chooses how to do it well. A software house (Basel Sader, personally) applies; the employer need not file anything (rule ב.1: "no employer declaration to the Tax Authority is required").

## 3. What the 2026 rules require (checklist the build and the spec document must trace)

| Rule | Requirement | Where it lands |
|---|---|---|
| ב.2.א | Employee enters the system with a **personal password** that identifies one person uniquely | §5 identity |
| ב.2.ב | Employee updates their details on screen. **Optional** yearly carry-over of parts ב, ג, ו: ב = all fields; ג = only children under 19 in the tax year, name, ID and birth date only; ו = spouse ID, family name, first name, birth date, aliyah date only | §6 carry-over |
| ב.2.ב | System shows the carried-over details and requires an **active confirmation per part (ב, ג, ו)** before the next step; edits allowed | §6 |
| ב.2.ג | **Completeness check of mandatory fields** per Appendix A; completing needs all mandatory fields | §7 rules engine |
| ב.2.ד | **Enforce attaching documents** per Appendix A before completing; documents are scanned into the system and kept as files in a computerized archive | §8 attachments |
| ב.2.ה | The form is shown visually; employee confirms the **declaration, verbatim** (text in §9) | §9 |
| ב.2.ו | After the declaration and before sending, the employee **re-enters the sign-in password**; then the form is **locked**; the employee can get it at once, with its production date and the line «מסמך זה יהא תקף רק לאחר חתימתו בחתימה אלקטרונית של המעסיק» | §9 |
| ב.2.ז | The **employer checks the form, including validation of the attachments, and accepts or rejects it**; that completes the process | §10 employer review |
| ב.2.ח | After the employer completes it, the form is **locked as a PDF and signed by the employer with an approved electronic signature** (Electronic Signature Law); **signing date shown visually on the form** | §10 signing |
| ב.2.ט | Employee is **told of acceptance or rejection**; the signed form is available to view and download | §11 |
| ב.2.י | Every change is a **new form** by the same process; the new one is the current version and **all earlier versions are kept** | §4 versions |
| ב.2.יא | Forms, attachments and the employee's confirmation are kept in a computerized archive, accessible and retrievable, **all versions included** | §4, §12 |
| ב.3.א | If the process is not completed, the form counts as **defective: maximum tax deduction** for the employee | §11 states, §12 payroll effect |
| ב.3.ב | The process changes none of the checks the employer must do to grant reliefs | out of scope, noted in the spec |
| ב.3.ג/ד/ה/ו | The Tax Authority may revoke approval at any time; approval is no confirmation the rules are met; rules valid until updated | register (MUT-1885); a rules-version field (§4) |
| Appendix A, part ז | A new electronic form is needed at the start of work with the employer, at the start of every year and at every change; each form is a **separate record**, so a list of an employee's forms **per tax year** can be pulled | §4 |

**Three places where the ticket and the rules are not the same thing** (settle in section 14):

1. The ticket says "employee sign-in with a personal passcode **and a two-step check**". The rules require only the personal password and a re-entry at the end. The two-step check is *extra* (the product's own security standard), not a rule. Keep it, but it must not add a step the rules forbid.
2. The ticket says the finished PDF is "signed with an electronic signature". The rules say **the employer** signs, with an *approved* electronic signature as defined by law. ADR-265's signing is **the software house's certificate on the PDF**, on behalf of a business. Whether the Tax Authority accepts the software house's certificate "on behalf of the employer" is **not settled by anything read** (open question Q1). It decides the architecture of §10.
3. The ticket says "employer does not file a declaration" (true) but the rules also make the **employer's accept or reject step** mandatory (ב.2.ז). The ticket's "employee is told accepted or rejected" depends on it, so it is in scope by implication.

## 4. Data model (additive; no migration here, plan only)

Keep it on the existing payroll employee; reuse the sealed-ID machinery (MUT-1406, `server/src/pii/sealed-id.ts`).

- **`Form101Version`** (new, one row per form): `id`, `organizationId`, `employeeId`, `taxYear`, `versionNo` (per employee and year, 1-based), `supersedesId`, `status` (see below), `rulesVersion` (`2026-000058`: the Tax Authority's rules reference, so a later rules update is visible), `data` (the Appendix A fields as a typed JSON blob, **sealed field by field** where sensitive: ID, passport, spouse ID, children IDs, address, phones, e-mail; name and birth date count as personal data too), `declarationText` + `declarationLocale` + `declarationHash` (the exact words and a digest, so the archive proves what was agreed), `employeeConfirmedAt`, `lockedAt`, `acceptedAt`/`rejectedAt` + `rejectedReason` + `reviewedByUserId` (a plain id, PURGE_UNKEYED_USER_COLUMNS), `signedPdfAttachmentId`, `signedAt`, `signatureValidationAt`, `createdAt`.
- **Status:** `DRAFT` → `EMPLOYEE_SIGNED` (locked, waits for employer) → `ACCEPTED` (PDF signed, current) / `REJECTED` (employee told, a new version needed). `SUPERSEDED` is derived (a newer `ACCEPTED` exists), never a stored flag that can drift. A `DRAFT` that is never completed stays a draft; **a year with no `ACCEPTED` version is a defective form** (ב.3.א), shown as such.
- **Attachments:** `Form101Attachment` (version id, appendix-A kind, `attachmentId` of kind `EMPLOYEE_DOCUMENT`-like file under `org/{profileId}/payroll/{fileId}`, so the existing retention purge takes them). Never listed through the generic attachments repository (as payroll already does).
- **Children:** a row per child (name, ID, birth date, custody flag, child-benefit flag): children under 19 only on carry-over; counts for the age-band fields in part ח are derived, not typed, and compared with the part-ג rows (the rules tell the employer to compare).
- **Current form:** `currentForm101(employee, taxYear)` is a query (latest `ACCEPTED`), not a column.
- **Retention:** same as payroll (7 years after the end day; MUT-1147 sweep extended to the new tables). The rules require *all versions* kept for retrieval; the sweep must purge versions with the employee, never one by one.
- **Indexes:** `(employeeId, taxYear, versionNo)` unique; `(organizationId, status)` for the employer's review queue.
- Reuse: `Employee` stays the identity; fields MUT-1429 would add to the employee are **not added there**; they live in the version row.

## 5. Employee identity and the two-step check

Facts: employees have no account; payroll's only employee surface is a 14-day private upload link with an HMAC-digested token (`server/src/payroll/guest.ts`, `links.ts`). The rules need a **personal password that identifies exactly one person**, and **re-entry at the end**.

Proposal (not final; Q2):

- The employer (or accountant) sends the employee a **Form 101 invitation** (link, one live per employee and year, like `EmployeeUploadLink`: digest only, 14-day expiry, revocable, counts uses).
- First use: the employee **sets a personal passcode** (min length and a breached-password check as the rest of the product) bound to *this employee on this business*, plus the **second step**: a six-digit code to the phone or e-mail the employer holds for them. Later visits (a new year, a change) use passcode + code, no new link.
- The rules' re-entry (ב.2.ו) re-prompts the passcode (not the code) before locking.
- Rate limits and lockout as the sign-in's (MUT-710); audit rows for invitation, set-passcode, sign-in, lock. **No names, IDs or form content in logs or analytics** (ADR-396 d5, MUT-989 guardrails).
- **Not** an MTB3A account: ADR-543 makes MTB3A the core with Barmajiyat Identity as the one sign-in (ADR-541). An employee identity here is a payroll-scoped credential, **not** a Barmajiyat Identity user; if employees later get accounts (MUT-1001), the passcode folds into it. Flag to the identity owner; decide in Q2.
- Surfaces: the **portal** (public page, like `/share`, `/owner-invite`: a new route outside any profile) and the **phone app** (Flutter, in `mutaba3a-flutter`; the employee opens the same link in the app or the browser). The ticket wants both: the phone app scope is a sibling ticket in the Flutter repo; this brief covers the API and the portal and states the phone's contract.

## 6. Carry-over (optional by rule, in the ticket)

From the employee's last `ACCEPTED` version into a new draft:

| Part | Carried | Not carried |
|---|---|---|
| ב (employee details) | every field | — |
| ג (children) | only children **under 19 in the new tax year**: name, ID, birth date | custody and child-benefit flags (the employee re-states them) |
| ו (spouse) | spouse ID, family name, first name, birth date, aliyah date | spouse income choice (re-stated) |

The screen shows what was carried and the employee must **actively confirm each of ב, ג, ו** to move on; every field stays editable. Carry-over is a pure function `carryOver(previousData, newTaxYear) → draftData` (age filter on children by `taxYear − birthYear`), unit-tested, and the confirmations are stored per part (`confirmedParts`), because the Tax Authority's rule is per part. Parts ד, ה, ז, ח, ט, י are never carried.

## 7. Rules engine (Appendix A made executable)

One pure module, shared by server (authoritative) and portal (instant feedback), **driven by a data table** of fields so the spec document can be generated from it and a rules update is a data change. Do not hand-code it as scattered `if`s.

Field table entries: `part`, `key`, `mandatory | optional | conditional(predicate)`, `values`, `forbidden-when` (the rule's "אין לאפשר": the field must not be fillable or must be hidden), `attachmentRequired-when`, `derived-from`. Appendix A's logic read so far, which the table must carry:

- **Part א (employer)**: name, address, phone, deductions file number: all mandatory, **filled automatically** from the business profile; the tax year too (part כללי).
- **Part ב**: employee has an Israeli ID? yes/no, exactly one. Yes → ID number mandatory, attach ID photo with the supplement page (only if details changed since last attached); No → **passport number** mandatory, attach passport and stay-permit photos from the Population and Immigration Authority **at every fill**; the ID/passport field of the other kind is hidden. Family and first name as on the ID or passport; birth date mandatory; aliyah date optional; address: street, number, city mandatory, postcode optional; phone and mobile (the rules mark both mandatory in the table; to confirm against the printed Appendix, Q4); e-mail optional; sex 1 of 2; marital status 1 of 5 (single, married, divorced, widowed, separated). **Separated requires attaching a tax assessor's approval** (not selectable without it). Israeli resident yes/no (mandatory for a holder of an ID). Kibbutz/moshav member: 1 of 3 (no / yes, income passes to the kibbutz / yes, it does not); "yes" auto-ticks part ח item 1. Health fund member: optional yes/no; "yes" requires the fund's name; "no" forbids it.
- **Part ג (children under 19 in the tax year)**: available only to an employee **with an Israeli ID**, hidden otherwise. Optional section; per row name and ID, birth date, custody ("is the child in your custody"), child allowance from the National Insurance (flag), the latter two only when name, ID and birth date are filled (and the second only when custody is filled). A row with any data needs name + ID + birth date.
- **Part ד (income from this employer)**: start date mandatory; type of income: one of four (monthly salary, additional-position salary, partial salary, daily wage) **and/or** one or both of (pension, scholarship), with at least one ticked.
- **Part ה (other income)**: conditional on part ד. For an employee with no ID: "I have other income" is forced. Else exactly one of "I have other income" / "I have no other income from salary, pension or scholarship"; "have" → tick at least one income type and exactly one of "request credit points and tax brackets against this income" / "I receive them in other income"; two optional lines about provident-fund and pension/insurance contributions from the other income. "None" forbids every one of those ticks. **Not ticking "no other income" sends the employee to the tax assessor for a tax coordination** (part ט) rather than letting them proceed to reliefs (part ח note).
- **Part ו (spouse)**: only when marital status = married, forbidden otherwise. Spouse has an ID? yes/no (exactly one), then ID or passport, family name, first name and birth date mandatory, aliyah date optional; spouse income: none, or from (work/pension/business) and/or other income (one or more, none forbidden when "no income").
- **Part ז**: a new form at start of work, each year start, and each change; each form a separate record (§4).
- **Part ח (reliefs)**, 16 items, **only for an employee with an Israeli ID** (hidden otherwise): item 1 resident (auto from part ב, not selectable if part ב says no); 2 100%-disabled or permanently blind (attach Ministry of Defense/Finance/assessor/blind certificate issued after 1.1.94); 2b monthly compensation under the disability law (only if 2a; attach the proof); 3 qualifying locality resident (date and locality mandatory when ticked, forbidden otherwise; the authority's form 1312א attached); 4 new immigrant (from-date mandatory; optional "no income in Israel since the start of the tax year until…"; attach the immigrant certificate); 5 spouse living with me with no income (only if married and part ו filled; attach a disabled/blind proof when applicable, limited to retirement age or disability); 6 single-parent household (conditions), 7 for my children in my custody (conditions; **forces** age-band counts), 8 for my children (conditions; forces counts), 9 single parent for children in my custody (forces 7 and/or 8), 10 for children not in my custody I help support (attach divorce judgment or assessor's approval and the maintenance judgment; a new judgment only if changed), 11 children with disabilities under 19 (attach the National Insurance child-disability allowance for the current year; spouse does not receive the points; children have no income), 12 alimony to a former spouse (for someone who remarried; attach the judgment), 13 I or my spouse turned 16 and not yet 18 in the tax year (the employer verifies the birth year), 14 released soldier / national service (start and end dates mandatory; attach the discharge certificate), 15 completed degree, internship or profession studies (attach form 119), 16 reserve combat service (total reserve days mandatory; attach the army's eligibility). *The part-ח table's numbering and the wording of items 12 to 14 were read from a flattened table; the build must check them against the PDF's printed page before encoding (Q4).*
- **Part ט (tax coordination)**: at most one of three (no income since the start of the year until starting here; other salary income as listed; the assessor approved coordination, attach it). "No income" → attach proof (border-police certificate, sick certificate, etc.; no proof → refer to the assessor). "Other salary income" → every line needs name, address, deductions file number, income type (work/pension/scholarship/other), monthly income, tax withheld, and **a payslip photo for each line**. "Assessor approved" → attach the approval.
- **Part י (declaration)**: date auto-filled; a checkbox next to the declaration, ticked by the employee, **mandatory before the system signs** (ב.2.ה/ח).

This is the field list for the QA scenarios in section 15 and for the spec document (one table, generated).

## 8. Attachments

- Required per the table above (ID photo, passport and stay permit, separated approval, certificates, judgments, payslips...). The system **refuses to complete** the form while any required attachment is missing (ב.2.ד). Stored as files in the archive, under the payroll key prefix.
- Upload path: reuse the existing **uniform file upload** (MUT-1321) and payroll's `files.ts`, so MIME and size limits, virus handling and audit stay one thing. A thing that does not exist yet: an attachment "validation" step by the employer (ב.2.ז: "validation of the attachments"). That is the employer's human check in §10, not an automated one.
- "Attach once unless changed" cases (ID photo, a judgment): the system shows the file already on the employee and asks "unchanged?", so a new upload is only taken on a change. The rules explicitly allow this.

## 9. Declaration, lock, the employee's PDF

- Declaration text, **verbatim** (rules ב.2.ה), with the employer's name in place of «שם המעסיק»: «אני מצהיר/ה בזאת כי הפרטים שמסרתי בטופס זה הינם מלאים ונכונים. ידוע לי כי נכונות ואמיתות המידע שמולא בטופס הינן באחריותי האישית והמלאה בלבד. ידוע לי שהשמטה או מסירת פרטים לא נכונים הינה עבירה על פקודת מס הכנסה, ואני מתחייב/ת להודיע ל‑(שם המעסיק) על כל שינוי שיחול בפרטי האישיים ובפרטים שמולאו על ידי בטופס לא יאוחר משבוע ימים מתאריך השינוי». It is shown **in Hebrew as worded, in every UI language**, with a translation beside it for Arabic and English *as an aid*, never in place of it (the epic guardrail: "the signed declaration text stays as the Tax Authority words it"). The translations are **draft Arabic copy** and go through `arabic-copy-pass` and Basel's approval before any release; the Hebrew is not to be altered by anyone.
- The employee sees the finished form visually (the same render as the PDF) before ticking the checkbox. Ticking, then re-entering the passcode, then "Send": the server **locks** (`EMPLOYEE_SIGNED`), stores the declaration text and its hash, `employeeConfirmedAt`, and produces the employee's copy with the production date and the line «מסמך זה יהא תקף רק לאחר חתימתו בחתימה אלקטרונית של המעסיק».
- The form's PDF is rendered from the version row by a **pure template** (Hebrew, RTL, A4), using the repo's existing PDF pipeline (`server/src/issuing/pdf/`); it follows the shape of the paper form 0101 but is MTB3A's own layout. No new PDF library.

## 10. Employer review and signing (the open architecture question)

1. **Review queue:** the employer (owner, or an accountant with payroll access per ADR-395) sees forms in `EMPLOYEE_SIGNED`, opens one (read audited; sensitive fields behind the same reveal as payroll's ID), checks attachments, and **accepts or rejects with a reason**. Drawer over the page (drawer-first rule), in the employee's profile's Payroll view.
2. **Accept → sign:** the system produces the final PDF, signs it, shows the **signing date as visual output on the form** (rule ב.2.ח), stores it, marks `ACCEPTED`, and notifies the employee. The PDF shows its validation date as the ticket asks.
3. **Who signs.** Rule: «ייחתם על ידו [המעסיק] בחתימה אלקטרונית מאושרת». Options:
   - **A (recommended to test first):** the software house's existing PAdES B-T signature (ADR-265, the software house's certificate; the reason line says "signed by MTB3A on behalf of {business}"), plus the employer's explicit "I approve and sign" action stored with its audit row. Cheapest and reuses the built signer. **Unknown** whether the Tax Authority treats this as the employer's "approved electronic signature". The Israeli Electronic Signature Law's *approved* signature needs a certificate issued to a *natural person or a legal entity* by a licensed certification authority; ADR-265's certificate is issued to the software house (whose name is open, MUT-700). This must be answered by the Tax Authority or the accountant **before the spec document is written** (Q1).
   - **B:** each employer holds its own approved certificate and signs in the browser (a signing component and integration per employer). Expensive and a bad fit for small employers; only if A is refused.
   - **C:** the Tax Authority accepts a "software-house-signs-for-employer" arrangement through its relaxations clause (rules ב.3.ה: it is willing to examine easing the manner of locking and signing, subject to proving the reliability of the system and the form). A written confirmation is needed; do not assume.
   - **Build order:** everything except the signing step is independent of Q1; the signer sits behind a port (`Form101Signer`) with the A implementation and a test double, so B or C swap in without touching the flow.
4. **Reject:** reason recorded, employee notified, version `REJECTED`, a new version can be started (carry-over is of the last `ACCEPTED`, not the rejected one; the rejected data can be re-opened as the base of the next draft).
5. **Notification:** e-mail or push (the phone app registration, if any) saying only "your form was accepted/rejected" (no content, no names beyond the employer's, as the lock-screen rule ADR on names); minimal copy, no explainer lines.

## 11. States the employee and the employer see (minimal UI copy)

Employee: *Draft* → *Sent* (waiting) → *Accepted* (download) / *Rejected* (reason, start again). A year with no accepted form: *Defective* (their employer will deduct at the maximum rate: ב.3.א) shown **as a status only when it is wrong** (the "status only when wrong" rule), one short line. Employer: queue count and per-employee chip *Needs review* / *Missing form* / *Defective*; "Missing" shows in Books check, as MUT-1429's acceptance criteria wanted.

## 12. Payroll effect, personal data and cost

- **Payroll effect:** this story **stores and signs** Form 101; it does not calculate pay (MUT-989 out of scope). The accepted form is the source for the accountant's payroll software and, in MTB3A, for payslip fields; a *defective* state surfaces "maximum rate" as information, not as a computation.
- **Personal data:** the whole form is sensitive (ID, spouse, children, income, health-related reliefs such as disability, aliyah, army service). Sealed fields (§4), reads audited, **never in logs, Sentry, PostHog or audit payloads** (a test that greps the log output for a known ID in a full-flow run), request bodies never reach Sentry (existing scrub), 60-second signed links for downloads (as payroll), retention with the employee (ADR-396). The document gets a **data protection review before the flag turns on** (a legal item for Basel's lawyer: Israeli Privacy Protection Law, Amendment 13, the processing of health-related fields and children's data, and the Tax Authority's own information-security expectations for approved systems).
- **Analytics:** events carry no personal data: `form101_invited`, `form101_started`, `form101_sent`, `form101_accepted`, `form101_rejected` with `{taxYear, carryOver: bool}` only. Events ship with the story.
- **Cost:** no new vendor. Storage: the form is small; attachments are photos (bounded by the existing upload limits); one PDF render and one signature per accepted form (a TSA call per signature, already budgeted by ADR-265; **one time-stamp per accepted form**, not per view). Carry-over is one read. Review queue is paginated and indexed.
- **Feature flag:** `FORM_101` (off until the registration is approved and the legal review is done), under `PAYROLL`; plan-limit field and usage meter through MUT-949's mechanism if the product later wants it as an add-on (default: open).

## 13. Adversarial review (by hand, standing in for the gstack run)

- **What if the registration is not approved by the year's start?** The feature stays off in production (`FORM_101`); marketing may not name the system until the Tax Authority lists it (MUT-1888). Build can still ship dark.
- **Rules change.** `rulesVersion` is on every row; the field table is data; the spec document is generated from the table, so a rules update is a diff in one file plus a new version of the spec (and the register row).
- **Employee loses the passcode / second step.** Recovery goes *through the employer* (re-invite), never by the employee alone; prevents a stranger with a stolen link claiming an employee's form.
- **Link forwarded.** The link alone is not enough (passcode and the second step).
- **Same person, two employers.** Passcode is per (employee, business); carry-over never crosses businesses (it reads only this employee's own previous version).
- **Accountant acts for the employer.** Their review and signing action is audited with their id; the form's PDF names the employer, not the accountant. Needs ADR-395 access to include the Form 101 review (an amendment, noted below).
- **Mid-year change.** New version by the same flow; the previous `ACCEPTED` stays current until the new one is accepted (rule ב.2.י).
- **Locked means locked:** no update path on `EMPLOYEE_SIGNED`/`ACCEPTED`/`REJECTED` rows; a repository-level test.
- **Hidden/forbidden fields are enforced on the server**, not only hidden in the UI (a crafted request filling a forbidden field must be refused).
- **Cost multipliers:** none found; the one to watch is the time-stamp call at acceptance (retry with backoff, accept stays pending if the TSA is down).
- **Largest risk:** Q1 (who signs). **Second:** the field table mis-transcribing Appendix A (mitigation: the generated spec is compared field by field against the PDF in the QA scenario for the table).

## 14. Open questions for Basel (each with my recommendation)

| # | Question | Recommendation |
|---|---|---|
| Q1 | May the software house's certificate sign **for** the employer, or must the employer's own approved signature be used (rules ב.2.ח)? Ask the Tax Authority's software-registration desk (`Rishumtochnot@taxes.gov.il`) or Basel's accountant. | Ask before writing the spec document; build behind the `Form101Signer` port with option A |
| Q2 | Employee identity: payroll-scoped passcode + code to phone or e-mail (this brief), or wait for employee accounts in Barmajiyat Identity (MUT-1001 and the identity epic)? | Payroll-scoped now, folded into Identity later |
| Q3 | Fold MUT-1429 into this story? | Yes; close 1429 as a duplicate once this is planned in Jira |
| Q4 | Appendix A pages 13 to 21 (parts ח item wording and numbering; mandatory flags of phone and mobile; item 13 wording) were read from a flattened table. Basel to confirm against the printed pages, or approve a field-by-field comparison in QA. | Comparison in QA, scenario F101-TABLE |
| Q5 | Tax year target and late acceptance for 2027: **MUT-1888, not decided here.** The build does not depend on it; only the filing date does. | — |
| Q6 | Does the Form 101 review join payroll access for every active accountant grant (an amendment to ADR-395 d3)? | Yes, same grant, audited |
| Q7 | Retention for Form 101 versions = employee's 7 years. Unverified (same status as ADR-396 d7). | Confirm with the accountant with the existing question |

## 15. QA scenarios (release-QA, web, then phone)

Catalog target: `qa/features/portal/form-101.yaml`, specs `qa/specs/portal/form-101.spec.ts`, tags `@portal.form-101.<id>`; the employer part in `portal-live` where the API is real; each user-visible step in `step(...)`; Arabic first, Hebrew too. The phone app's scenarios go in the Flutter repo's `qa/features/ios/` per its CLAUDE.md. Telemetry off in every run.

| Id | Scenario (as the user would say it) | Outcome promised |
|---|---|---|
| `F101-INVITE` | The owner opens an employee and sends them a Form 101 invitation | The employee row shows *Invited*; a link exists; a second invitation replaces the first |
| `F101-SIGNIN` | The employee opens the link, sets a passcode, enters the code sent to them | They reach the form; a wrong code three times locks them out for a while; the link alone shows no data |
| `F101-FILL` | The employee fills part ב as a holder of an ID, with children, spouse and income | Mandatory fields block *Continue* until filled; part ג and ח show only for ID holders; part ו only when married; forbidden fields are not fillable |
| `F101-PASSPORT` | An employee without an Israeli ID fills the form | ID-only parts are hidden; passport and stay-permit attachments are required every time |
| `F101-ATTACH` | The employee ticks "separated" | The form refuses it without the assessor's approval attached; with it, it continues |
| `F101-CARRY` | A returning employee starts the new year's form | Parts ב, ג, ו arrive filled; children aged 19 or more are missing; the employee must confirm each part before moving on; an edit is possible |
| `F101-DECLARE` | The employee reaches the end | The Hebrew declaration shows as the Tax Authority words it with the employer's name; sending needs the tick and the passcode again; then the form is locked and downloadable with its date and the "valid only after the employer's signature" line |
| `F101-REVIEW` | The owner opens the queue, checks one form's attachments and accepts it | The signed PDF carries the signing date; the employee is told; the previous accepted form stays available |
| `F101-REJECT` | The owner rejects a form with a reason | The employee sees the reason and can start a new version; the rejected one stays in the archive |
| `F101-VERSIONS` | The employee changes their address mid-year | A new version is created and accepted; the list shows both, the new one current |
| `F101-DEFECT` | A tax year passes with no accepted form | The employee shows *Defective* once the year is open; Books check shows the missing form; nothing is invented |
| `F101-ACCOUNTANT` | An accountant reviews a client's employee form | Their action is audited with their own id; the PDF names the employer |
| `F101-PRIVACY` | A full flow with a recognisable ID number | The ID appears in no log line, no analytics event and no audit payload; the downloaded PDF link expires in a minute |
| `F101-TABLE` | The generated field table is compared with Appendix A | Every field, mandatory flag and condition matches the Tax Authority's table (a manual check recorded with the table version) |
| `F101-I18N` | The whole flow in Arabic, Hebrew and English | Layout RTL where needed; the declaration's Hebrew is identical in all three; translations marked as aids |

## 16. Build outline (for the tickets that follow approval)

Server: `server/src/payroll/form101/` (`fields.ts` the table, `rules.ts` pure validation, `carry-over.ts`, `service.ts`, `pdf.ts` template, `signer.ts` port + PAdES adapter reusing `issuing/pdf/sign/`), Prisma migration (additive), routes in `server/src/routes/payroll.ts` plus a public `form-101` router for the employee (OpenAPI regenerated; `openapi:check` clean), config flag `FORM_101`, retention sweep extension. Portal: `src/hosted/pages/…` (employee public route, employer review drawer, employee chip in Payroll), i18n keys in ar, en, he; icons only from the custom set. Docs: `DECISIONS.md` ADR (new: Form 101 electronic flow, Q1, Q2, ADR-395 amendment), `COMPONENT_REGISTRY.md`, `PATTERNS.md` (field-table-driven rules engine), `TEST_PLAN.md`, `CHANGELOG.md`; the **system spec document** (required by MUT-1887's last acceptance criterion and by the form 0101/130 א) is generated from the field table and written from the built system. Order: model + rules engine (TDD, pure) → server flow + signer port → employee page → review drawer → PDF → phone contract → QA specs → spec document. Tech debt found goes to Jira (epic MUT-804), not here.

Test discipline (TDD, red first): unit tests for every Appendix A condition (one case per "forbidden when", "mandatory when" and attachment-required rule; carry-over age boundaries 18/19; versioning; locked-row immutability), integration tests for the flow over the memory store, privacy test (log grep), then `npm run lint`, `typecheck`, `test:run`, `build`, and the server's four checks, under Node 22, through the heavy-gate queue.

## 17. Scope check against MUT-1887

| Acceptance criterion | Covered by |
|---|---|
| Employee completes and signs in the portal and phone app, Arabic first, Hebrew too | §5, §9, F101-FILL/DECLARE/I18N (phone: Flutter sibling ticket) |
| Carry-over of ב, ג, ו needs confirmation | §6, F101-CARRY |
| Signed PDF stored, archived, downloadable with validation date | §9, §10, F101-REVIEW |
| Sensitive fields stored as personal data | §4, §12, F101-PRIVACY |
| A release-QA scenario covers the full flow | §15 |
| System spec document written from the built system | §16 (last step), generated from the field table |

**Scope notes.** In the ticket's scope list, everything is covered. Added by implication, flagged: the employer's accept/reject step and the review queue (ב.2.ז; without it "accepted or rejected" does not exist). Not added: the registration filing (MUT-1888), pay calculation, forms 102/106/126, a Malafat link.

## 18. Business / product impact

- Employers on MTB3A payroll can collect Form 101 once a year without WhatsApp and paper, and the accountant sees which employees are missing; without the Tax Authority's registration none of this may be offered as the replacement of the paper form.
- First of the four Tax Authority approvals in epic MUT-1884 (Basel's top priority, 2026-12-13); it unblocks MUT-1888 (the filing) and, with payroll, MUT-1001 (employees receiving their own payslips). The filing target (tax year 2028, due 2027-08-31) gives the build about eight months.
- Risk: the signing question (Q1) and the personal-data load are the two things that can slow it; both are cheap to settle now and expensive to settle after the build. Cost is low (no new vendor).
