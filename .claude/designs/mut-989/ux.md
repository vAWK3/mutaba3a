# MUT-989 Payroll: IA, flows, states and copy

epic-ops planner plan-mut-989-mac2, 2026-12-03. No ux-architect subagent in this run (dispatch limit); the planner wrote
this. Layout is Basel's pick (A, B or C in `wireframes.html`); everything below holds for all three unless marked.

## 1. Who sees what

| Person | Where | Can |
|---|---|---|
| Owner, co-owner | Portal: profile › **Employees** (business profiles only). Phone: You › Employees. | Add, edit, end an employee; upload documents; create, copy, share, revoke an upload link; mark an item N/A or Confirmed; download and share payslips. Cannot upload or withdraw a payslip. |
| Accountant (ACTIVE grant) | Portal: Client books › client › **Payroll**; desk column "Payslips". | Everything the owner can on employees and documents, plus upload, replace, withdraw payslips; bulk upload. Every write shows "by {accountant}". |
| Accountant (revoked / left / lapsed past read) | — | Nothing; Payroll part and desk column gone at once. |
| Bookkeeper, submitter (firm roles) | — | Nothing in v1 (*pending Basel*, decision item Q5). |
| Employee with a link | Public page `/u#token` (phone first) | See their first name and the item names; upload; nothing read back. |

## 2. IA

- **Employee**: first name, last name, ID or passport number (optional, *pending Basel* Q4), position, start date,
  end date, status (Active, Left). Status Inactive in the ticket is dropped: an employee is active between start and end;
  "Left" is derived from an end date in the past. One fewer state to explain.
- **Checklist**: two groups, *Start of job* and *Leaving* (the leaving group appears once an end date is set). Each item:
  Pending → Uploaded → Confirmed, or Not needed. One file per item in v1 (a second upload replaces; the earlier file
  stays in the audit trail).
- **Payslips**: one per employee per month. Months listed newest first, only months the employee was active.
- **Month status** (accountant): for the current payroll month, "3/5" = employees with a payslip / employees active
  in that month. "Payroll month" = the previous calendar month until the 15th, then the current one (*technical
  choice*, the 9th is the IL pay deadline; 15th gives room for late runs).

## 3. Flows

1. **Owner adds an employee** → drawer: name, ID/passport, position, start date → Save → checklist appears (IL
   template) → "Send upload link" is the primary action on a new employee.
2. **Upload link** → creates a link valid 14 days → share sheet (phone) or copy (portal). Shows "Link sent · expires
   {date}" with Revoke. Creating a new link revokes the old one (one live link per employee).
3. **Employee uploads** → opens link → Arabic → "Hello {first name}" → items one at a time: name, camera / file,
   "Next" → done screen "Sent". Expired / revoked: one line, no data.
4. **Accountant receives** → client book › Payroll: employees with "2 of 5" progress; open employee → item → view
   (signed URL, audited) → Confirm or ask the owner (asking is through MUT-977 messages when that ships; not here).
5. **Accountant uploads one payslip** → Payroll › month selector › employee row › Upload → file → saved; desk count
   goes up.
6. **Bulk** (MUT-997) → Payroll › Upload payslips → choose month → drop files → device reads IDs (ADR-099), splits a
   combined PDF → match table (matched / to match) → Confirm saves all.
7. **Owner gets payslips** → Employees › employee › Payslips › month → Download / Share. Phone: share sheet.
8. **Employee leaves** → owner or accountant sets end date → leaving checklist appears (notice, Form 161, final
   payslip …) → after the retention period the record is deleted (*pending Basel* Q2).

## 4. States (every surface)

Empty (no employees: one line + Add), loading (skeleton rows), error (retry), offline on phone (list from cache,
uploads queued with "Waiting for connection"), file scanning (MUT-56: "Checking file" until CLEAN; INFECTED: "File
refused"), link expired / revoked, plan limit reached (MUT-733 pattern, limit shown as data), accountant ended
(Payroll gone), flag off (no entry anywhere).

## 5. Copy deck (ar first; minimal; Basel's rule: only what the person needs to act)

| key | ar | en | he |
|---|---|---|---|
| payroll.nav | الموظفون | Employees | עובדים |
| payroll.tab.accountant | الرواتب | Payroll | שכר |
| payroll.add | إضافة موظف | Add employee | הוספת עובד |
| payroll.field.idNumber | رقم الهوية أو جواز السفر | ID or passport number | מספר זהות או דרכון |
| payroll.field.start / end | تاريخ البدء / تاريخ الترك | Start date / End date | תאריך תחילה / תאריך עזיבה |
| payroll.group.start | بداية العمل | Start of job | תחילת עבודה |
| payroll.group.leaving | ترك العمل | Leaving | סיום עבודה |
| payroll.item.pending / uploaded / confirmed / na | ناقص / وصل / مؤكَّد / غير مطلوب | Missing / Received / Confirmed / Not needed | חסר / התקבל / אושר / לא נדרש |
| payroll.progress | {n} من {total} | {n} of {total} | {n} מתוך {total} |
| payroll.link.send | إرسال رابط رفع | Send upload link | שליחת קישור להעלאה |
| payroll.link.live | الرابط فعّال حتى {date} | Link active until {date} | הקישור פעיל עד {date} |
| payroll.link.revoke | إلغاء الرابط | Revoke link | ביטול הקישור |
| payroll.payslips | قسائم الرواتب | Payslips | תלושי שכר |
| payroll.payslip.upload | رفع قسيمة | Upload payslip | העלאת תלוש |
| payroll.payslip.bulk | رفع قسائم | Upload payslips | העלאת תלושים |
| payroll.by | أضافها {name} | Added by {name} | נוסף ע"י {name} |
| payroll.desk.col | قسائم {month} | Payslips {month} | תלושים {month} |
| payroll.bulk.toMatch | بانتظار المطابقة ({n}) | To match ({n}) | ממתינים להתאמה ({n}) |
| payroll.bulk.confirm | حفظ {n} قسيمة | Save {n} payslips | שמירת {n} תלושים |
| guest.hello | أهلاً {firstName} | Hi {firstName} | שלום {firstName} |
| guest.next / done | التالي / تم الإرسال | Next / Sent | הבא / נשלח |
| guest.dead | انتهت صلاحية الرابط | This link has expired | פג תוקף הקישור |
| payroll.scan.checking / refused | جارٍ فحص الملف / رُفض الملف | Checking file / File refused | בודק את הקובץ / הקובץ נדחה |

Hebrew strings are drafts for MUT-686/ADR-376's reviewer. No explainer lines anywhere.

## 6. Checklist draft, IL v1 (for MUT-991 sign-off; *pending Basel*)

Start of job: ID card with appendix (required) · Form 101 (required) · Bank account letter (required) · Employment
contract or terms notice (required) · Pension fund joining form (optional) · Study-fund form (optional) · Work permit
(foreign worker only; optional) · Disability / tax-credit certificates (optional).
Leaving: Notice of leaving or dismissal letter (required) · Form 161 (required) · Final payslip (required, filled
from the payslip of the last month automatically) · Pension release letter (optional) · Severance calculation
(optional).

## 7. Telemetry (portal and phone, through the telemetry gate, ADR-236; no names, IDs, file names or amounts)

`payroll_employee_added`, `payroll_employee_ended`, `payroll_document_uploaded {by: owner|accountant|link}`,
`payroll_link_created`, `payroll_link_revoked`, `payroll_payslip_uploaded {mode: single|bulk}`,
`payroll_bulk_confirmed {files_bucket: 1|2-5|6-20|21+, unmatched_bucket}`, `payroll_payslip_shared {surface}`.
Success: share of accountant clients with ≥1 employee; months where the desk count reaches n/n; links created →
uploads completed.

## 8. Three alternatives (wireframes.html)

- **A. Drawer from lists** (recommended): owner's Employees is a list; the employee opens in a drawer with three parts
  (Documents, Payslips, Details). Accountant's Payroll is a month header plus the same list with a payslip cell per
  row. Phone: You › Employees list → employee screen with segmented parts. Fits drawer-first, desk v2 and MUT-977 A.
- **B. Month grid**: employees × last 6 months as a grid; each cell is a payslip; documents progress is a column; a cell
  opens a drawer. Strong for the accountant, heavy for an owner with 2 employees; phone scrolls sideways.
- **C. Missing first**: one page that leads with what is missing ("3 documents missing, 2 payslips for Nov"), then the
  employee list. Good for owners; for the accountant it duplicates the desk.
