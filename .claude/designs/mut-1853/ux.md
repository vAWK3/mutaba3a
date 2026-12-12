# MUT-1853 · Tax details required, both ways (UX)

Epic MUT-1401 · ux-architect · status: **A picked by Basel 2026-12-12, refined** (this file and `wireframes.html`).
Wireframes: `wireframes.html`, A only. Toggles: ar / en / he, auto / light / dark, Owner / Bookkeeper, Online / Offline / Conflict. Seven clickable flows, the desktop portal (page + drawer) beside the phone at 390×844. B and C are kept as a collapsed "History" note at the bottom.

Arabic here is a **draft** for `arabic-copy-pass`; English needs a `/slopmonster` pass.

---

## 1. The rules (as decided)

1. **A business client needs its number to receive a tax document.** Tax invoice, invoice-receipt and credit note to a business client whose country is Israel (`taxIdCountry` = IL, the default) need «رقم المشتغل أو رقم الشركة» (9 digits, check digit). Receipts and payment requests never ask. If a number is saved, they show it beside the client and print it. Person clients are unaffected.
2. **A business client abroad** (`taxIdCountry` ≠ IL) needs its country. Its own tax number is optional and free-form. The Israeli check-digit rule doesn't apply.
3. **A new business client can't be saved without its number** (or a country when abroad). The same applies when a person client is switched to Business. **Existing business clients are caught only when invoiced.** Editing one's phone saves as before (Basel, Q6).
4. **A business profile issues nothing without its tax details**: business type, the registration number for that type, legal name, plus what issuing already needs (address, city, phone or email). The source of truth is `PUT /v1/profiles/{id}/tax-identity`. Personal profiles are unaffected.
5. **The income-tax track is not required to issue. Never block on it.** It is still asked in the one-time prompt and in Business details, as today.
6. **Who fixes what.** Owners and co-owners fix both. Bookkeepers fix client numbers but not the profile's tax identity; they get «تذكير المالك» (push + mail). Accountant offices with a write grant edit clients under the same rule and never issue.

## 2. What A looks like now

**The missing number is filled the way a new client is added while issuing** (Basel: "same UX as issuing a document to a new customer"). Both cases share one inline client panel, under the client field of the issue drawer (portal) and inside the Client fold card of the issue screen (phone):

- Person | Business, then «رقم المشتغل أو رقم الشركة» first, «مصلحة خارج البلاد» under it, then the name. The registry fills the name from a valid number.
- One button, «حفظ ومتابعة» («Save and continue», the phone's existing label). It saves the client, then the panel folds back into the client field showing the name and the number.
- **New client:** typing a name that isn't in the list offers «إضافة زبون «…»» (portal) / «إضافة زبون جديد» (phone). The panel opens with the typed name.
- **Existing business client with no number, on a tax document:** picking it opens the same panel, titled with the client's name and filled with what it has. Focus goes to the number. Nothing marks such clients in the list beforehand.
- **Switching the document to a receipt or payment request** while the panel is open for a missing number closes it. Nothing is asked.

**Profile details missing:** a card at the top of the issue drawer body (the banner slot), and as the first fold card on the phone, holding only the missing fields: type chips, the number for that type, legal name, and address/city/contact if missing. Issue saves them through `PUT …/tax-identity`, then issues. Bookkeepers see the card read-only: «ناقص: …», «يُكملها مالك الملف: {names}», «تذكير المالك».

**Issue all (portal To issue page only; the phone has no batch):** a client group missing the number carries «ينقصه الرقم». Its Issue all in-place confirm holds the number field, and the issue button issues the group after saving the number.

## 3. Changed from what Basel saw

Items marked **→ Basel** alter his pick and go back to him. The rest follow his answers.

1. **→ Basel. The portal's new-client-while-issuing path changes.** Today the portal's «إضافة زبون «…»» in the issue picker creates the client **by name only, at once** (`ClientPicker` → `useCreateCustomer`), with no details. Only the phone has an inline add form (`CustomerCard._addForm`: name, optional number, Save and continue). To make "same UX as a new customer" true on both, the portal gets the inline panel too, so a new client added while issuing now shows kind, number and name before it is created. Recommendation: yes. It's what he described, and the phone already works this way.
2. The number is saved by «حفظ ومتابعة» in the panel, **before** Issue, not by Issue as first drawn. This follows from (1): it's the new-client behaviour.
3. The phone's inline add form gains **Person | Business** (today it has none), so the business rule can apply there.
4. Business abroad is drawn: country, plus an optional tax number. Earlier it was only a dashed proposal.
5. Receipts and payment requests show a saved number and never ask.
6. Remind the owner: the sent state shows the time and holds for the day (once a day per profile); the button returns the next day.
7. Issue all is portal-only and the fix sits in the group's in-place confirm. The first draw had a results list with fields.
8. Existing clients: no next-save block anywhere (Q6). The Clients list and the client's Details card only enforce the rule for a new business or a switch to Business.
9. Phone and portal label: «رقم المشتغل أو رقم الشركة» everywhere (Q7). The phone's «الرقم الضريبي» and «… (اختياري)» go.

## 4. Information architecture

| Object | ar | en | he | Where |
|---|---|---|---|---|
| Client | زبون | Client | לקוח | Clients; the issue drawer/screen client field |
| Client panel (inline) | — (title = «زبون جديد» or the client's name) | New client / {name} | לקוח חדש / {name} | under the client field (portal), the Client fold card (phone) |
| Client number (IL) | رقم المشتغل أو رقم الشركة | VAT file or company number | מספר עוסק או ח.פ. | panel, Add client drawer, Details card, phone edit sheet |
| Business abroad | مصلحة خارج البلاد · الدولة | Business abroad · Country | עסק בחו״ל · מדינה | the panel and client forms (`taxIdCountry`) |
| Business details | تفاصيل المصلحة | Business details | פרטי העסק | profile chip › settings › Business details (`/p/$id/profiles/$id/business`); phone Business details screen; the issue card |
| Reminder | تذكير المالك | Remind the owner | תזכורת לבעלים | the bookkeeper's card; push and mail to owners |

## 5. Flows (as drawn)

1. **New business client while issuing.** Income › Issue › type a name › «إضافة زبون «…»» › panel (Business, number focused) › Save and continue with no number → «أدخل الرقم.» › wrong check digit → existing invalid line › valid → registry line › Save and continue → folded (name · number) › Issue → issued. The last step shows the same rule in the Add client drawer and the phone sheet.
2. **Existing business client, no number.** Pick «مطبعة الجليل» › the panel opens titled with its name, number focused › error › valid › Save and continue › Issue › issued.
3. **Business abroad.** Panel › «مصلحة خارج البلاد» › Country «ألمانيا» + optional «DE811234567» › Save and continue › folded (name · Germany) › Issue.
4. **Receipt.** A receipt to Carmel shows 515234565 beside the name. A receipt to Galilee (no number) asks nothing › issued.
5. **Business details missing.** Owner: card › Issue → flagged «مطلوب للفوترة» › filled › Issue saves and issues. Bookkeeper: read-only card › Remind › «أُرسل التذكير · 09:41» › the owner's push (lock screen) and mail › Business details with the missing fields flagged › Save.
6. **Issue all.** To issue › the Galilee group «ينقصه الرقم» › Issue all › confirm with the number field › valid › «إصدار اثنين» › issued. Phone: the To issue item opens the issue screen with the panel.
7. **Offline.** The panel keeps what was typed; Save and continue and Issue are disabled under «غير متصل»; back online the registry confirms and it carries on.

Other people:
- **Co-owner:** as owner.
- **Accountant office with a write grant:** editing a client's customer follows rule 3. It never issues, so the panels never reach it.
- **Individual accountant (MUT-1410):** edits the client's tax identity in Full details, where the same fields are flagged «مطلوب للفوترة».
- **Malafat-managed firm:** clients are added in Malafat (the picker can't create them), but an existing firm client with no number still gets the fix-mode panel; adding a number is an edit, not a creation (planner to confirm Malafat allows it). Address and contact come from Malafat: the card lists those as today's Malafat rows with their fix link, while type, number and legal name are MTB3A fields.
- **Signed-out portal:** same rules; no registry, so only the check digit validates.
- **Second device:** if the number is added elsewhere, the panel closes on refetch. Two different values: 409 → «تغيّر في مكان آخر.» with the latest loaded (existing). For Business details, the If-Match clash shows the existing changed-elsewhere line.
- **Old phone builds:** the server refuses a tax document to a business client without a number with the new reason `CUSTOMER_TAX_ID_REQUIRED`, which old builds show as their generic issue failure. Profile gaps stay under `ISSUING_SETUP_INCOMPLETE`, which old builds already route to the setup. No minimum-build bump.
- **Exempt dealer chosen in the card while drafting a tax invoice:** the type switches to Receipt (existing `EXEMPT_DEALER_TAX_INVOICE` rule); nothing more is needed.

## 6. /apple-design pass on A (each finding names its principle)

1. **Familiarity (consistency): things that look the same behave the same.** One panel, one button label («حفظ ومتابعة»), one place, for both a new client and a missing number, on the portal and the phone. This is Basel's note. It also removes the portal/phone difference that exists today.
2. **Spatial consistency: anchored origin, same path in and out.** The panel grows from the client field it belongs to and folds back into it, showing what was saved (name · number). The profile card sits in the banner slot and collapses after a successful Issue; it never moves elsewhere. The panel opens with the drawer's spring (`--ease-spring`, critically damped); under reduced motion, opacity only.
3. **Feedback: validate inline, not on submit.** The check digit is tested as the 9th digit lands. Errors sit on the field and take focus. Save and continue stays pressable (a disabled button doesn't say why). The phone's `_canSave` disabling changes to match.
4. **Simplicity: show the common path first.** Number first (the registry fills the name). Only the missing fields appear. Abroad is one small link below the field, not a third kind.
5. **Purpose: ask only when it pays off.** No marks on the Clients list, no next-save block, no prompt on opening. Asked only at the tax document.
6. **Agency and forgiveness.** Cancel on the panel keeps the draft. Switching to a receipt removes the requirement. A bookkeeper keeps Preview the PDF and the kept draft; the card gives one action, not a dead end.
7. **Wayfinding: never trap the user.** The card names who fills the details. The owner's push and mail open Business details directly.
8. **Responsibility: privacy.** The push carries the profile name only (no person's name on the lock screen). The owner's ID number is masked once saved (existing Show). Reminders are capped at once a day per profile.
9. **Response: on press, not on release.** Save and continue and Issue press (`press`) and show busy without losing their label (`keepLabelWhileLoading`). The registry line appears as the lookup returns, never blocking typing.
10. **Flexibility and accessibility.** Number fields are LTR inside RTL with a numeric keyboard. Errors are `role="alert"`. Targets are at least 44 px. Card chips wrap at large text sizes. VoiceOver order runs panel title → kind → number → abroad → name → buttons.
11. **Multimodal feedback (for the moments-designer).** A light error haptic on the same frame as the field error on the phone. The firm refusal's heavy haptic stays as it is. No sound.

## 7. State inventory

**Inline client panel** (portal issue drawer, phone Client fold card)
- New, Person: name, optional ID or VAT number (existing rules).
- New / fix, Business IL: number empty and focused · «أدخل الرقم.» on Save and continue · invalid check digit · looking up · found (registry line, name filled when empty) · not in registry / registry down (existing lines; the number is still accepted if the check digit passes).
- Business abroad: Country (required, a list) · tax number (optional) · «مصلحة في البلاد» returns to the IL number.
- Saving (busy) · saved → folds to name · number (or name · country) · conflict (409 line, latest loaded) · offline (fields editable, button disabled, «غير متصل»).
- Fix mode only on tax documents. Receipt or payment request: closed, never shown.

**Client field when folded**
- Number saved: «{name} · {number}» on every document type.
- Abroad: «{name} · {country}».
- No number, receipt or payment request: name only.

**Profile card** (issue drawer top / phone first fold card)
- Owner or co-owner: only the missing fields · after Issue with gaps: «مطلوب للفوترة» on each · filled → Issue saves (`PUT tax-identity`), then issues · Malafat firm: plus the Malafat rows · offline: fields editable, Issue disabled.
- Bookkeeper: read-only «ناقص: …» · «يُكملها مالك الملف: {names}» · «تذكير المالك» · sent «أُرسل التذكير · HH:mm» (24 h) for the rest of the day, for every bookkeeper of that profile · sending failed: the existing generic line, and the button stays.
- Complete: not shown.

**Business details** (settings section / phone screen): missing fields flagged «مطلوب للفوترة»; the section row shows `[D1 icon: missing]` while anything is missing; complete shows no mark.

**Add client drawer, Details card, phone edit sheet**: Business new or a switch to Business needs the number (or a country). Existing business clients save without it. Abroad as in the panel.

**To issue (portal)**: a group without a number shows the «ينقصه الرقم» chip, and its Issue all confirm carries the number field. The other groups are unchanged. Result toast: the existing `issuedN` line.

**Push / mail to owners**: «{profile}: أكمِل تفاصيل المصلحة للإصدار» → Business details. The mail has one button, «فتح تفاصيل المصلحة».

## 8. Copy deck

### New keys (13)

| # | Portal key (phone ARB key) | ar (draft) | en | he |
|---|---|---|---|---|
| 1 | `hosted.client.business.taxIdRequired` (`customerTaxIdRequired`) | أدخل الرقم. | Enter the number. | הזינו את המספר. |
| 2 | `hosted.issue.refusals.CUSTOMER_TAX_ID_REQUIRED` (`issueRefusalCustomerTaxId`) | أدخل رقم الزبون. | Enter the client’s number. | הזינו את מספר הלקוח. |
| 3 | `hosted.issue.customerSave` (portal only; the phone has `issueCustomerSave`) | حفظ ومتابعة | Save and continue | שמירה והמשך |
| 4 | `hosted.documentsDue.needsNumber` (portal only) | ينقصه الرقم | Needs the number | חסר מספר |
| 5 | `hosted.client.business.abroad` (`customerBusinessAbroad`) | مصلحة خارج البلاد | Business abroad | עסק בחו״ל |
| 6 | `hosted.client.business.inIsrael` (`customerBusinessInIsrael`) | مصلحة في البلاد | Business in Israel | עסק בישראל |
| 7 | `hosted.client.business.country` (`customerCountry`) | الدولة | Country | מדינה |
| 8 | `hosted.client.business.foreignTaxId` (`customerForeignTaxId`) | الرقم الضريبي (اختياري) | Tax number (optional) | מספר מס (לא חובה) |
| 9 | `hosted.taxIdentity.missing` (`taxIdentityMissing`) | ناقص: {items} | Missing: {items} | חסר: {items} |
| 10 | `hosted.taxIdentity.ownerFills` (`taxIdentityOwnerFills`) | يُكملها مالك الملف: {names} | An owner fills these: {names} | הבעלים ממלאים: {names} |
| 11 | `hosted.taxIdentity.remind` (`taxIdentityRemind`) | تذكير المالك | Remind the owner | תזכורת לבעלים |
| 12 | `hosted.taxIdentity.remindedAt` (`taxIdentityRemindedAt`) | أُرسل التذكير · {time} | Reminder sent · {time} | התזכורת נשלחה · {time} |
| 13 | server `notifications.taxDetailsReminder.{title,cta}` (push + mail) | title: {profile}: أكمِل تفاصيل المصلحة للإصدار · cta: فتح تفاصيل المصلحة | {profile}: complete the business details to issue · Open business details | {profile}: השלימו את פרטי העסק כדי להפיק · פתיחת פרטי העסק |

Notes for arabic-copy-pass:
- «البلاد» is the colloquial word for the country people live in; check that «خارج البلاد / في البلاد» reads naturally to the audience.
- #8 keeps «الرقم الضريبي» only for a foreign number. The Israeli one is always «رقم المشتغل أو رقم الشركة».
- Countries come from `Intl.DisplayNames` (ar/en/he), not new strings.

### Changed keys (phone, Q7)

| ARB key | today ar | new ar | new en | new he |
|---|---|---|---|---|
| `issueCustomerTaxId` | رقم الشركة أو المشتغل (اختياري) | رقم المشتغل أو رقم الشركة | VAT file or company number | מספר עוסק או ח.פ. |
| `customerTaxId` | الرقم الضريبي | رقم المشتغل أو رقم الشركة | VAT file or company number | מספר עוסק או ח.פ. |
| `customerTaxIdInvalid` | تحقق من الرقم الضريبي | هذا الرقم غير صحيح. يُرجى التحقق من الأرقام. (= portal) | This number is not valid. Check the digits. | המספר אינו תקין. בדקו את הספרות. |

Person clients on the phone keep the optional ID-or-VAT label, the same as the portal's `idOrVat`.

### Reused, no change

`hosted.client.business.taxId/.taxHint/.invalid/.foundCompany/.registryDown/.changedElsewhere/.person/.business/.businessName`, `hosted.clients.add` («إضافة زبون»), phone `issueCustomerAdd/issueCustomerSave/customerKindPerson/customerKindBusiness`, `hosted.taxIdentity.title/.type/.types.*/.legalName/.idNumber/.companyNumber/.vatOrCompany/.errors.ISSUER_FIELD_REQUIRED/.offline/.changedElsewhere/.saved`, `hosted.documentsDue.issueAll/.issueAllConfirm/.issueN/.issuedN`, `common.save/cancel`.

### Dropped since the first draft

`issue.before.title`, `issue.backToDocument`, `clients.noTaxId`, `clients.addTaxId`, `taxIdentity.completePrompt` (B/C only), `issue.batch.needsNumber` (renamed to #4), `taxIdentity.reminded` (became #12 with the time).

## 9. Analytics (into `docs/analytics/events.json` first; never a number, name, address or country value)

| Event | Change | Properties |
|---|---|---|
| `customer_saved` (existing) | new properties | kind, created, **tax_id_added** (bool), **abroad** (bool), **where**: `issue_panel` \| `add_client` \| `details` \| `edit_sheet` \| `issue_all` |
| `customer_tax_id_required_shown` (new) | the panel opens in fix mode, or the field error shows | surface: `issue_panel` \| `add_client` \| `details` \| `edit_sheet` \| `issue_all`, reason: `new` \| `kind_switch` \| `tax_document` |
| `document_issue_refused` (existing) | new code values (minor) | + `customer_tax_id_required`, `profile_tax_details_required` |
| `tax_details_required_shown` (new) | the profile card shows | role: `owner` \| `co_owner` \| `bookkeeper`, missing_count, malafat (bool) |
| `tax_identity_answered` (existing) | new `at` value | `at: issue` |
| `tax_details_owner_reminded` (new) | Remind pressed and accepted | missing_count |
| `tax_details_reminder_opened` (new) | the owner opens the push or the mail link | via: `push` \| `mail` |

Emitters: portal, ios, android (except `issue_all`, portal only).

## 10. Decisions

| # | Decision | Principle |
|---|---|---|
| D1 | One inline client panel for a new client and a missing number, on portal and phone. | Familiarity; Basel's note |
| D2 | Number before name; the registry fills the name. | Human-usable 2 (infer, don't ask) |
| D3 | Save and continue stays pressable; errors on the field. | Feedback: validate inline |
| D4 | Only tax documents ask; receipts show a saved number. | Purpose; Basel Q2 |
| D5 | Existing clients are asked only at a tax document. | Purpose; Basel Q6 |
| D6 | Abroad = country (required) + optional free-form number; the IL rule only for IL. | Simplicity; Basel Q5 |
| D7 | The profile card holds only missing fields and writes `PUT /v1/profiles/{id}/tax-identity`. | Simplicity; technical answer |
| D8 | Bookkeeper: read-only card, Remind once a day per profile, push + mail with the profile name only. | Wayfinding; Responsibility; Basel Q4 |
| D9 | Income-tax track never blocks issuing; it stays in the prompt and Business details. | Basel's decision |
| D10 | Server enforces; new refusal reason for the client number; profile gaps stay `ISSUING_SETUP_INCOMPLETE`. | Responsibility; old builds |

## 11. Per ticket: files and widgets

**MUT-1855 · portal, client number**
- `src/hosted/components/IssueDocumentDrawer.tsx`: mount the inline panel under `ClientPicker`. Open it in fix mode when the picked client is a Business with `taxIdCountry` IL (or unset), has no `taxId`, and the doc type is TAX_INVOICE / TAX_INVOICE_RECEIPT / CREDIT_NOTE. Close it on a switch to RECEIPT / PAYMENT_REQUEST. Show the folded "name · number/country" and the saved number on receipts. Disable Issue while the panel is open. Map `CUSTOMER_TAX_ID_REQUIRED` in `refusalMessage`.
- `src/hosted/components/ClientPicker.tsx`: «إضافة زبون «…»» stops creating at once (`useCreateCustomer`) and hands the name back through `onCreateDeferred`, which opens the panel. Check `InvoiceReviewDrawer` (MUT-509), which already uses `onCreateDeferred`.
- `src/hosted/components/CustomerForm.tsx`: a `place="inline"` variant (kind, number, abroad/country, name; title; Save and continue), number before name for Business, the required rule for new / kind-switch (prop `requireTaxId`), abroad + country, the `taxIdRequired` error.
- `src/hosted/components/customerFormValues.ts`: `taxIdCountry`, foreign number.
- `src/hosted/components/AddClientDrawer.tsx`, `src/hosted/components/ClientBusinessDetails.tsx` (Details card: kind switch, abroad display).
- `src/hosted/data/customerQueries.ts`: create/update with `taxIdCountry`; update from the panel.
- `src/hosted/pages/views/DocumentsDuePage.tsx`: the group chip and the number field inside Issue all's `InPlaceConfirm`.
- `src/hosted/hosted.css` (`.hp-issue-customer-panel`), `src/hosted/i18n/{ar,en,he}.json`, `docs/analytics/events.json`, `qa/features/portal/*.yaml`, `qa/specs/portal/*.spec.ts`.

**MUT-1856 · portal, profile tax details**
- `src/hosted/components/IssueDocumentDrawer.tsx`: for a DETAILS gap (not Malafat), replace the `closed` body with the card at the top of the form. Issue writes tax identity first. Bookkeeper read-only variant with Remind; Issue disabled; Preview stays.
- A new `MissingTaxDetailsCard.tsx` built from `TaxIdentityForm.tsx` (an `only: fields[]` prop) and `BusinessTypeChoice.tsx`. No second form.
- `src/hosted/components/MalafatMissing.tsx`: its rows inside the card for managed firms.
- `src/hosted/pages/profile/profileSections.ts` + the Business details section: the missing mark and the flagged fields.
- Data: the tax-identity PUT hook (If-Match), a remind mutation, the setup query's missing-field list.
- i18n, events.json, QA.

**MUT-1857 · phone, client number**
- `lib/presentation/screens/invoicing/issue_cards.dart` `CustomerCard`: `_addForm` gains Person | Business, number first, abroad + country, and a required number on tax documents. A fix mode opens the same form for a picked business client without a number (update, not create). The folded summary shows name · number/country.
- `lib/presentation/screens/invoicing/issue_document_screen.dart`: pass the doc type to `CustomerCard`, map `CUSTOMER_TAX_ID_REQUIRED` in `issueFailureOf`, offline state.
- `lib/presentation/screens/customer/customer_edit_sheet.dart`: `_canSave` → pressable with field errors; required rule for new / kind switch; abroad.
- `lib/presentation/screens/customer/customer_details_tab.dart`: country display.
- The customers repository + model (`taxIdCountry`), `completeTaxNumber` users.
- `lib/presentation/l10n/app_{ar,en,he}.arb`: new and changed keys (Q7).
- `lib/domain/services/analytics/analytics_contract.dart`, `product_analytics.dart`.

**MUT-1858 · phone, profile tax details**
- `issue_document_screen.dart`: the tax-details fold card first (owner editable, bookkeeper read-only + Remind); Issue disabled for a bookkeeper; the setup re-read on refusal (exists).
- `lib/presentation/screens/settings/tax_identity_section.dart`: an "only missing fields" mode reused by the fold card; flagged fields on `business_details_screen.dart`.
- `lib/data/repositories/tax_identity_repository.dart` (PUT), the remind call (profiles or tax-identity repository).
- Push routing to Business details (the notification router / `lib/presentation/moments/moment_host.dart` if that's where taps route; planner to confirm).
- ARB, analytics.

Server work (rules, `taxIdCountry`, the new refusal, the remind endpoint with its once-a-day cap, push + mail) sits outside these four tickets; the planner places it.

## 12. Still undrawn

- The full reminder mail body (only the subject line and button are drawn).
- A Malafat-managed firm's card with Malafat rows.
- The accountant's Full details with flagged fields.
- The signed-out portal (no registry).
- The phone customer details tab showing a country.
- The credit note path: same panel as a tax invoice, not drawn separately.

## 13. Art and motion placeholders (for the moments-designer)

- `[D1 icon: missing]` on the card heading and the Business details section row, from our own set.
- `[app icon]` in the push mock.
- Moments: the panel opening from and folding into the client field; the card collapsing after Issue; the phone's error haptic.
