# MUT-1948 + MUT-1949 (UI): Business details form and Invoicing step 1

Status: **option B picked and built** (Basel, 2026-12-14; portal in MUT-1948 + MUT-1964; phone MUT-1965 follows). Earlier: wireframes for Basel's pick, 2026-12-13. One pick covers both tickets, so `TaxIdentityForm` is rewritten once (MUT-1949 plan D9).
Wireframes: `.claude/designs/mut-1948-1949-wireframes/` (`index.html` with the A/B/C switch; `option-a.html`, `option-b.html`, `option-c.html` fixed to one option). Desktop portal beside the Flutter phone, Arabic RTL first, ar/en/he, light/dark, five business types, six steps.
Inputs: MUT-1948 (description and AC), the MUT-1949 plan `.claude/designs/mut-1949-one-business-identity.md` (accepted 2026-12-13, D1–D9), `DESIGN.md`, `TaxIdentityForm.tsx`, `BusinessDetailsDrawer.tsx`, `ClientDetailsPage.tsx`, `MissingTaxDetailsCard.tsx`, `InvoicingSteps.tsx` `DetailsStep`, phone `business_details_screen.dart`, `tax_identity_section.dart`, `invoicing_setup_screen.dart` `_DetailsStep`.

## 1. What changes and what stays

Changes (MUT-1948): the form is grouped, the business type is one compact control, number fields are short, only the chosen type's numbers show, and one summary replaces the per-field «مطلوب للفوترة» marks. Labels get clearer, with no explainer text.
Changes (MUT-1949 UI): the form gains the profile address (street, city; D1, D2). Invoicing step 1 shows name, type, number and address as done rows, with one Edit or one Complete that opens this drawer (D6). The step asks only phone or email, website and country (D3).
Stays: what is stored, validation, the API (except MUT-1949's server work); the ID-number reveal (audited); accountant-changed marks; conflict + Reload; offline; the remind-owner flow on the bookkeeper's issue card (`MissingTaxDetailsCard`, unchanged); the transfer group (`TransferGroup`) under the form.

## 2. Information architecture

Objects and their owners after MUT-1949:

| Group (ar / en / he) | Fields | Owner | Shown when |
|---|---|---|---|
| الاسم / Name / שם | legal name, trade name | tax identity | always |
| نوع المصلحة / Business type / סוג העסק | type (5), income-tax track, line of business | tax identity | track only for licensed and exempt |
| الأرقام / Numbers / מספרים | company number, ID number, withholding file, VAT file | tax identity | company no.: company, partnership, nonprofit. ID: licensed, exempt, partnership. Withholding: all. VAT file: behind «إضافة ملف ضريبة القيمة المضافة» until it has a value |
| العنوان / Address / כתובת | street and number, city | profile (`organizations` address) | business profiles |
| التحويل البنكي (existing) | transfer answer and printed account | `payment_accounts` | `businessDetailsOn` |
| Invoicing step 1 | country (locked after first document), phone, email, website | issuer | always |

Entry points (unchanged plus one): profile chip sheet › Business details (`?businessDetails=<id>`); the profile settings page section (`BusinessDetailsPane`, same form); the accountant's Full details page (`/client-books/$profileId/details`, same form); **new**: Invoicing step 1's Edit and Complete open the drawer over Invoicing (portal) or push the Business details screen (phone), and closing returns to step 1.

The printed number (MUT-1949 §3.2) appears in Invoicing as «الرقم على المستندات»: company number for a company, partnership or nonprofit; VAT file, else ID, for a dealer.

## 3. The three alternatives

All three share §1, the copy deck (§6) and Invoicing's behaviour. They differ in how the form is organised and edited.

### A · One calm form
Today's drawer, regrouped into four titled sections. The type is wrapping chips (one row on desktop, two on the phone); track and line of business are chips too. Number fields are 220 px, two to a row on desktop. One summary line at the top when issuing is blocked; each named field is a link that moves focus to it; the empty field gets a dashed edge. Invoicing step 1 shows the identity as a block that reads like the letterhead (name; type · number; street, city) with Edit.
- Best at: smallest change from today; every field visible; one Save.
- Costs: still a long form (14 to 17 controls) even when the person only wants to read or copy a number.
- Learns from: Stripe and Wix business-information forms.

### B · Read first, edit a group (recommended)
The drawer opens as facts in four row groups (`RowGroup` look: label and value, numbers LTR mono, ID masked with Show). Each group has its own Edit; only that group becomes a form, and the footer shows Cancel and Save while a group is open. A group with a gap opens by itself, so a new profile lands on empty forms, not on a wall of «—». The type is one menu row (`Select` on the portal, a pull-down on iOS; `AdaptiveChoice` radio list at large text). Invoicing step 1 uses the same fact rows with Edit, and the accountant's Full details read view already has this shape (`ReadView`).
- Best at: reading and copying numbers (the common visit); calm; one fact-row component for three places (Business details, Invoicing step 1, Full details).
- Costs: a group edit state to build and test; a person who wants to change three groups opens three.
- Learns from: iOS Settings › Apple ID, Shopify store details, Green Invoice business profile; and the phone's own read-then-Edit tax section (MUT-1437).

### C · Type card, missing first
Fields are grouped by dependence: one card holds the type (segmented, 2×3 on the phone), its track and the type's own number, so it is clear which number belongs to which type. When issuing is blocked, a butter card at the top holds the missing fields themselves (the MUT-1856 `TaxDetailsFields` pattern), and those fields are not repeated below. Invoicing step 1 puts the missing line first.
- Best at: fixing a gap in seconds; showing the type-to-number link.
- Costs: two layouts (gap and no gap); five segments in a 480 px drawer is tight (13 px labels).
- Learns from: the MUT-1856 issue-drawer card; Revolut Business onboarding.

### Judged against /apple-design

| Principle | A | B | C |
|---|---|---|---|
| Focus: one task, obvious next step | one Save, all fields | read or edit one group | the gap first |
| Progressive disclosure | none | per group; empty groups open | type-dependent fields inside the type card |
| Spatial consistency | numbers section grows and shrinks | read and edit share one row order | the card grows in place |
| Feedback only for problems | summary + dashed edge | summary; empty groups open | card of the missing fields |
| Familiarity in MTB3A | today's drawer | phone section, Full details read view, Invoicing rows | MUT-1856 card |
| Phone, largest Dynamic Type | long scroll | settings rows, one menu row | 2×3 grid becomes a radio list |
| Size (portal · phone) | M · M | M+ · M | M · M |

Motion (all): a type change redraws the numbers group in place with a 200 ms height and fade (`--ease-spring`); under reduced motion, fade only. Opening a B group expands from its rows, same timing.

**Recommendation: B.** People come to Business details to read a number far more often than to change one. B shows the facts, opens only what is being changed, and gives MUT-1949's Invoicing step 1 its done rows from the same component. Pick A for the smallest build, C if most visits are to fix a gap.

## 4. States (each option)

| Screen | States shown in the wireframes |
|---|---|
| Business details (drawer, pane, phone screen) | complete; each of the 5 types; missing number + city (summary); accountant-changed mark; ID masked with Show; offline (Save off, «غير متصل»); conflict + Reload (phone step 4) |
| Full details (accountant) | the same form in a 680 px column, numbers two to a row, «غيّره العميل» mark, Save/Cancel under the card |
| Invoicing step 1 | identity done + contacts + letterhead preview; identity missing → one line + Complete, Next off |
| Complete from Invoicing | drawer over Invoicing (phone: pushed screen with back «الفوترة»), focus on the first gap |

Not drawn, unchanged: loading (`QueryView`), the bookkeeper's remind-owner card, signed-out local mode (no tax identity; Invoicing as today).

## 5. Behaviour rules for the builder

1. Type change keeps every typed value in the draft; the patch sends only the fields the final type takes (`patchOf`, `takesCompanyNumber`, `takesIdNumber`).
2. The summary lists the setup's `taxIdentityFields` plus `addressMissing` (MUT-1949 §4.5), in form order; each item focuses its field (B: opens its group first).
3. Per-field error text shows after a Save attempt, as today. No «مطلوب للفوترة» mark per field.
4. Keyboard and screen-reader order follow the visual order; the summary is `role="status"`; a B group's Edit has the name «تعديل الأرقام» etc.
5. Widths: the drawer is 480 px; on the settings pane and Full details the form column is at most 680 px; number fields 220 px; street 340 px.
6. Phone: B uses `ProfileFieldGroup` rows; the group form replaces its rows in place; Save sits in the bottom bar while a group is open.

## 6. Copy deck (APPROVED by Basel as written, 2026-12-14)

| Key | ar | en | he | Status |
|---|---|---|---|---|
| group.name | الاسم | Name | שם | new |
| group.type | نوع المصلحة | Business type | סוג העסק | existing (`taxIdentity.type`) |
| group.numbers | الأرقام | Numbers | מספרים | new |
| group.address | العنوان | Address | כתובת | new |
| withholdingFile | رقم ملف الخصومات | Withholding file number | מספר תיק ניכויים | changed (was «ملف الخصومات») |
| vatFile | رقم ملف ضريبة القيمة المضافة | VAT file number | מספר תיק מע״מ | changed |
| addVat | إضافة ملف ضريبة القيمة المضافة | Add a VAT file number | הוספת תיק מע״מ | changed (was «ملف ضريبة مختلف») |
| street | الشارع والرقم | Street and number | רחוב ומספר | new |
| city | المدينة | City | עיר | existing (`invoicing.details.city`) |
| missingSummary | لإصدار المستندات، أكمِل: {items} | To issue documents, add: {items} | כדי להפיק מסמכים, יש להשלים: {items} | new |
| complete | إكمال | Complete | השלמה | new |
| printedNumber | الرقم على المستندات | Number on documents | המספר במסמכים | new |
| invoicing step 1 name | التواصل | Contact details | פרטי התקשרות | approved (Q2) |

Approved as written; the DRAFT marks are removed. Arabic pass (before approval): `arabic_deslop.py --digits western` on the new strings: 14 strings, 8/8 categories clean. Every sentence has a verb («أكمِل»). The second-model pass (`slopmonster/tools/cleanse.sh`) did not run: no codex or gemini CLI on this Mac, so the script only printed its prompt. One note for the reviewer: `addVat` in Arabic says «ملف» without «رقم» to stay short, while the English says "number".

## 7. Icons

From the custom set: MissingMark, AddIcon, LockIcon, CloseIcon, EditIcon, ChevronIcon, OfficeWroteMark. Nothing missing. No per-type glyphs are proposed; if Basel wants them on the type control, that is a Claude Design brief (moments pass).

## 8. QA scenarios (release-qa)

Portal, `qa/features/portal/business-details.yaml` and `invoicing.yaml`:
1. `business-details-layout`: open Business details on desktop → groups and the one-row type control are visible → fill a licensed dealer (name, ID, street, city) → Save → the values read back.
2. `business-details-type-switch`: switch to Company → company number appears in place, track hides → switch back → the ID typed earlier is still there.
3. `business-details-missing-summary`: a profile with no number and no city → one summary names both → fill the number → it leaves the summary.
4. `business-details-narrow`: 375 px → no horizontal scroll, every control reachable.
5. `setup-identity-from-profile` (core, MUT-1949 §11): Business details complete → Invoicing step 1 shows the four done rows, asks phone or email only → finish → the issued PDF prints the same name, number and address.
6. `setup-identity-missing`: Complete opens Business details over Invoicing → save → back on step 1, rows done, Next on.
7. `accountant-full-details`: accountant edits the withholding file on Full details → owner opens Business details → «غيّره المحاسب» on that field.

iOS (QA iPhone), `qa/features/ios/`:
8. `business-details-type-switch` and `business-details-missing-summary` as 2 and 3.
9. `setup-identity-from-profile` and `setup-identity-missing` as 5 and 6, with the pushed screen and back to step 1.

Unit and component tests: the existing `BusinessType`, `IssueTaxDetails` and `ProfilePageMissingMark` tests pass. New tests cover each type's visible fields, the summary items, the B group state, and the done rows.

## 9. Open questions for Basel

1. **A, B or C?** Recommended **B**.
2. **Q1: the ID number in Invoicing step 1.** A licensed or exempt dealer's ID is the number printed on every document. Should the done row show it in full? *Recommended: no.* Show it masked (last 4), as Business details does. The letterhead preview beside it keeps showing the full number, as it prints today. This keeps ADR-474 d3 (sealed ID) for every row and puts the full number only where it prints.
3. **Q2: rename Invoicing step 1.** «بيانات المصلحة» would sit next to «تفاصيل المصلحة» and mean something else. *Recommended: rename the step to «التواصل» / Contact details / פרטי התקשרות*, because what the step now asks is the contacts. The identity rows inside it keep the title «تفاصيل المصلحة». The new string is DRAFT.
4. **Q3: the two explainer lines under the income-tax track choices** («ضريبة على الربح بعد المصاريف · تقرير سنوي كامل», «دخل صغير، بلا موظفين · بلا تقرير سنوي كامل»). *Recommended: remove them* (minimal-copy rule). The choice keeps its two labels, and a Guide button (`?guide=`) can explain the tracks for anyone who needs it. They are approved strings, so this needs your yes.

## 10. After the pick

The chosen option is refined with an /apple-design pass; any change from what Basel saw goes back to him once. Then the moments pass runs (probably no assets: no illustration is proposed). Build order (MUT-1949 plan §8): MUT-1949-S server first; then MUT-1948 + MUT-1949-P on one portal branch, one builder; then MUT-1949-F with the MUT-1948 phone follow-up.

## 11. Decisions and build notes (2026-12-14)

Basel's answers: **B** (read first, edit one group at a time); the §6 copy deck approved as written; **Q1** ID number masked to the last 4 on Invoicing step 1 (the letterhead keeps the full number); **Q2** step 1 renamed «التواصل» / Contact details / פרטי התקשרות; **Q3** the two track explainer lines removed, replaced by an (i) beside each choice that opens the Tax Authority's own page in a new tab.

Built (portal, MUT-1948 + MUT-1964, behind `ONE_BUSINESS_IDENTITY` for the address and step 1):
- Tax Authority pages (config constant `TRACK_INFO_URL`, `src/hosted/data/taxAuthorityLinks.ts`): REGULAR → `https://www.gov.il/he/departments/topics/annual-reports-1301/govil-landing-page` (individuals and business owners who are not a company: the annual report, Form 1301); SMALL_BUSINESS → `https://www.gov.il/he/departments/topics/income-tax-small-business-owner-24/govil-landing-page` (the small business owner reform). Both came from gov.il search results; gov.il answers automated fetches with 403, so they were not opened by the builder. Basel to click both once. The (i)'s name reuses existing strings (`hosted.invoicing.elsewhere.infoLabel`, `common.opensInNewTab`) with the track's name; no new string.
- §5.2 as built: the summary is one `role="status"` line; its items are not links, because a group with a gap is already open and its field is on screen. The summary shrinks as fields are filled.
- §5.4: a group's Edit is named from the existing «Edit» and the group's name («Edit Numbers»).
- The footer (Cancel, Save) shows only while a group is open. Cancel discards what was typed and redraws from what is saved; gap groups reopen. The accountant's Full details keeps its own Edit and opens every group.
- Address: street and city save with `PATCH /v1/profiles/{id}` before the identity's own save, country kept as the profile has it, else `IL`. Invoicing step 1 does not show the postal code. A ID number a dealer has is not on the Invoicing preview until the issuer row holds it (the setup carries only its last 4).
- Not done here: per-type glyphs (§7), the Hebrew and Arabic browser looks at 375 px and tablet (QA specs are written, not run).
