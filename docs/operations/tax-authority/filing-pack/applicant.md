# The shared applicant record (MUT-1885, epic MUT-1884)

The one place the applicant's facts live. All four forms in `forms/` repeat the same block: they copy it from here. Change a value **here first**, then in every form (the list of keys is the checklist).

- **Applicant:** Narabnd Studio Ltd (נאראבנד סטודיו בע"מ), the software house that operates MTB3A (MUT-567, Basel 2026-11-22). Barmajiyat Ltd (UK) owns the IP and licenses it to Narabnd (ADR-286).
- **⚠[name]** in a form means the value is **not in the repo and Basel supplies it**. Nothing marked ⚠ was guessed. Find what is left with:

```bash
grep -rno '⚠\[[a-z_0-9]*\]' docs/operations/tax-authority/filing-pack/forms | sort -t: -k3 | head -100
```

- **Check** (MUT-1885): `npx tsx scripts/tax-filing-pack-check.ts` fails when a form's applicant row differs from this file and lists the ⚠ keys left; add `--complete` to fail while any ⚠ is left. When Basel's values arrive: fill them in this file first, then in every form (the draft letter `forms/02a-late-acceptance-request-2027.md` too); the check passes with zero ⚠ and `--complete` is the last gate before signing. `letter_date`, `late_reason` and `attachments_per_accountant_answer_7` belong to the letter only.
- Status: **known** (from the repo, with its source), **confirm** (a value the repo implies but Basel must confirm before signing), **needed** (Basel supplies).

## The applicant

| Key | Field on the forms | Value | Status | Source |
|---|---|---|---|---|
| `applicant_name_he` | שם מגיש הבקשה / שם המבקשים / שם בית התוכנה | נאראבנד סטודיו בע"מ | known | MUT-567 |
| `applicant_name_en` | the same, Latin | Narabnd Studio Ltd | known | MUT-567 |
| `company_number` | ח.פ. | 517108775 | known | MUT-567; privacy policy (MUT-644) |
| `applicant_kind` | מגיש הבקשה (Form 101 only) | ☑ בית תוכנה (not an employer who built its own) | known | MUT-1888 |
| `vat_number` | מספר העוסק לצורך מע"מ | ⚠[vat_number] | **confirm** | Form 511 draft writes `517108775` (a company's osek number is normally its ח.פ.); Basel confirms before signing |
| `income_tax_file_number` | מספר התיק במס הכנסה | ⚠[income_tax_file_number] | **needed** | Basel |
| `deductions_file_number` | מספר תיק ניכויים (starts with 9) | ⚠[deductions_file_number] | **needed** | Basel |
| `address_street_he` | רחוב | א-זהרא | confirm (Hebrew spelling) | `Az-Zahra St.` in the repo; Form 511 draft writes א-זהרא |
| `address_number` | מספר בית | 18 | known | repo (come-back mail footer, MUT-644) |
| `address_city_he` | עיר | ירושלים | known | repo |
| `address_postcode` | מיקוד | ⚠[address_postcode] | **needed** | the repo's `9100000` is a test value; do not file it |
| `address_line_he` | כתובת (one line) | רחוב א-זהרא 18, ירושלים | confirm | the three rows above |
| `applicant_email` | כתובת דואר אלקטרוני מגיש הבקשה | ⚠[applicant_email] | **needed** | Form 511 draft suggests INFO@MTB3A.COM; a Narabnd address is the alternative |
| `website` | אתר | WWW.MTB3A.COM | confirm | Form 511 draft |

## The software

| Key | Field | Value | Status | Source |
|---|---|---|---|---|
| `software_name_he` | שם התוכנה בעברית | מתאבעה | known | ADR-459 (Hebrew letters only on the forms) |
| `software_name_en` | שם התוכנה בלועזית | MTB3A | known | ADR-173 |
| `software_version` | מהדורה | 1.0.0 | confirm | Form 511 draft: the issuing core's version, as in A000 1008. Each filing records the version actually registered in `register.md` |
| `users_count` | מספר המשתמשים במערכת (Forms 101 and 125) | ⚠[users_count] | **needed** | Basel: the number on the filing date |
| `customers_count` | מספר לקוחות (Form 6/2002) | ⚠[customers_count] | **needed** | Basel: the Form 511 draft counts businesses issuing documents on the filing date |

## The contacts

Every form lists two: the **responsible person at the software house** (אחראי מטעם בית התוכנה) and **one more contact** (איש קשר נוסף). The Tax Authority's confirmation goes to the e-mail addresses written here, so use addresses that are read. The signatory is a third role: ADR (entity structure, 2026-12-03) names Basel as Narabnd's named signatory on the Tax Authority forms; whether he is also its sole director is not confirmed.

| Key | Field | Responsible person | Additional contact | Signatory |
|---|---|---|---|---|
| name | שם | ⚠[contact1_name] | ⚠[contact2_name] | ⚠[signatory_name] |
| role | תפקיד | ⚠[contact1_role] | ⚠[contact2_role] | ⚠[signatory_role] |
| phone | מספר טלפון | ⚠[contact1_phone] | ⚠[contact2_phone] | n/a |
| phone2 | מספר טלפון נוסף | ⚠[contact1_phone2] (optional: write "אין" if none) | ⚠[contact2_phone2] (optional) | n/a |
| email | דוא"ל לתקשורת מול בית התוכנה (**capital letters**, as the form asks) | ⚠[contact1_email] | ⚠[contact2_email] | n/a |

Key names in the forms are `contact1_*`, `contact2_*` and `signatory_*`.

## Not applicant facts (filled by their own stories)

`annual_reports_tax_year` and `annual_reports_list` (Form 6/2002, sections 4 and the title) come from the annual-reports story, not from Basel. The Form 101 tax year (2028 proposed) is Basel's decision in MUT-1888.

## Before signing

1. Every ⚠ above is filled and the same value is in all four forms.
2. The signature block carries the signatory's name, role, date and signature, and the company stamp (MUT-710 item 7).
3. Basel has read each declaration and commitment: they are the Tax Authority's own wording and stay unchanged.
