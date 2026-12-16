# The shared applicant record (MUT-1885, epic MUT-1884)

The one place the applicant's facts live. All four forms in `forms/` repeat the same block: they copy it from here. Change a value **here first**, then in every form (the list of keys is the checklist).

- **Applicant:** Basel Sader (באסל סאדר), personally, as an individual software house (Basel, decision 2026-12-08, repeated 2026-12-13 in the MUT-1885 comment). Not Narabnd Studio Ltd; the earlier Narabnd/ADR-286 wording is gone from this pack. Barmajiyat Ltd (UK) owns the IP; that is not an applicant fact on these forms.
- **⚠[name]** in a form means the value is **not in the repo and Basel supplies it**. Nothing marked ⚠ was guessed. Find what is left with:

```bash
grep -rno '⚠\[[a-z_0-9]*\]' docs/operations/tax-authority/filing-pack/forms | sort -t: -k3 | head -100
```

- **Check** (MUT-1885): `npx tsx scripts/tax-filing-pack-check.ts` fails when a form's applicant row differs from this file and lists the ⚠ keys left; add `--complete` to fail while any ⚠ is left. When Basel's values arrive: fill them in this file first, then in every form (the draft letter `forms/02a-late-acceptance-request-2027.md` too); the check passes with zero ⚠ and `--complete` is the last gate before signing. `letter_date`, `late_reason` and `attachments_per_accountant_answer_7` belong to the letter only.
- Status: **known** (from the repo, with its source), **confirm** (a value the repo implies but Basel must confirm before signing), **needed** (Basel supplies).

## The applicant

| Key | Field on the forms | Value | Status | Source |
|---|---|---|---|---|
| `applicant_name_he` | שם מגיש הבקשה / שם המבקשים / שם בית התוכנה | באסל סאדר | known | Basel 2026-12-13 (spelling approved) |
| `applicant_name_en` | the same, Latin | Basel Sader | known | Basel 2026-12-13 |
| `applicant_kind` | מגיש הבקשה (Form 101 only) | ☑ בית תוכנה (an individual; not an employer who built its own) | known | MUT-1888; Basel 2026-12-13 |
| `id_number` | ת.ז. (his national ID; it is also `vat_number` and `income_tax_file_number`) | ⚠[id_number] | **needed (later)** | Basel, inbox item mut-1885-1213121806 |
| `vat_number` | מספר העוסק לצורך מע"מ | ⚠[id_number] | **needed (later)** | = his ID number (Basel 2026-12-13); the 517108775 of earlier drafts is gone |
| `income_tax_file_number` | מספר התיק במס הכנסה | ⚠[id_number] | **needed (later)** | = his ID number (Basel 2026-12-13) |
| `deductions_file_number` | מספר תיק ניכויים (starts with 9) | ⚠[deductions_file_number] | **needed (later)** | Basel has one; number comes from him |
| `address_street_he` | רחוב | הארון אל-רשיד | known | Basel 2026-12-13 (replaces א-זהרא) |
| `address_number` | מספר בית | 10 | known | Basel 2026-12-13 |
| `address_city_he` | עיר | ירושלים | known | Basel 2026-12-13 |
| `address_postcode` | מיקוד | 9591310 | known | Basel 2026-12-13 |
| `address_line_he` | כתובת (one line) | רחוב הארון אל-רשיד 10, ירושלים | known | the rows above |
| `applicant_email` | כתובת דואר אלקטרוני מגיש הבקשה | INFO@MTB3A.COM | known | Basel 2026-12-13 |
| `website` | אתר | WWW.MTB3A.COM | confirm | Form 511 draft |

## The software

| Key | Field | Value | Status | Source |
|---|---|---|---|---|
| `software_name_he` | שם התוכנה בעברית | מתאבעה | known | ADR-459 (Hebrew letters only on the forms) |
| `software_name_en` | שם התוכנה בלועזית | MTB3A | known | ADR-173 |
| `software_version` | מהדורה | 1.0.0 | confirm | Form 511 draft: the issuing core's version, as in A000 1008. Each filing records the version actually registered in `register.md` |
| `users_count` | מספר המשתמשים במערכת (Forms 101 and 125) | לפי הנתון ביום ההגשה | filing day | Basel 2026-12-13: read from production on the filing day, then write the number in all forms |
| `customers_count` | מספר לקוחות (Form 6/2002) | לפי הנתון ביום ההגשה | filing day | Basel 2026-12-13: read from production on the filing day (the Form 511 draft counts businesses issuing documents), then write the number in all forms |

## The contacts

Every form lists two: the **responsible person at the software house** (אחראי מטעם בית התוכנה) and **one more contact** (איש קשר נוסף). The Tax Authority's confirmation goes to the e-mail addresses written here, so use addresses that are read. The signatory is Basel himself, as owner (בעלים). Contact 2 is his accountant, Haitham Jarrar. Role wording in Hebrew (בעלים ומפתח, רואה חשבון) is draft for Basel / native review.

| Key | Field | Responsible person | Additional contact | Signatory |
|---|---|---|---|---|
| name | שם | באסל סאדר | הית'ם ג'ראר | באסל סאדר |
| role | תפקיד | בעלים ומפתח | רואה חשבון | בעלים |
| phone | מספר טלפון | 054-7979595 | 054-6269981 | n/a |
| phone2 | מספר טלפון נוסף | אין | אין | n/a |
| email | דוא"ל לתקשורת מול בית התוכנה (**capital letters**, as the form asks) | SALAM@BRMAJIYAT.COM | HAITHAM.J@JJ-CPA.COM | n/a |

Key names in the forms are `contact1_*`, `contact2_*` and `signatory_*`.

## Not applicant facts (filled by their own stories)

`annual_reports_tax_year` and `annual_reports_list` (Form 6/2002, sections 4 and the title) come from the annual-reports story, not from Basel. The Form 101 tax year (2028 proposed) is Basel's decision in MUT-1888.

## Before signing

1. Every ⚠ above (`id_number`, `deductions_file_number`) and the filing-day counts are filled and the same value is in all four forms.
2. The signature block carries the signatory's name, role, date and signature, and no company stamp (an individual signs).
3. Basel has read each declaration and commitment: they are the Tax Authority's own wording and stay unchanged.
