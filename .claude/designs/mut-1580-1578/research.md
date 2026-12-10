# Research: the business's details (MUT-1580 + MUT-1578)

Scope: the business's bank details for transfers, and the sign-up toggle "We issue invoices in another system". Founder decision: ask at profile setup, ask again (optional) on each new invoice, never in the invoice template's setup; payment terms leave the template, due date chosen per document.

Evidence tags: **[live]** = page fetched this session; **[search]** = web-search summary of a help page, not opened; **[memory]** = from general knowledge, not re-checked. Nothing here was tried inside a product account (no logins).

## 1. The person's life

- **Who:** an Israeli Arab freelancer or small-business owner (osek patur or osek murshe): tutor, tradesperson, designer, small shop, clinic. Works from the phone, bills a handful to a few dozen customers a month. Bank details are a thing they hand out, not a thing they configure. [memory]
- **When asked:** a customer (often a business or an office) says on WhatsApp "ابعتلي رقم حسابك" / "תשלח לי פרטי חשבון" right before paying by transfer. It also comes after an invoice is sent: the customer's bookkeeper needs the details to pay. [memory]
- **What they do today:** retype bank, branch and account from memory or a banking app; forward an old WhatsApp message; send a photo of a cheque (it carries bank, branch, account in one line); send the bank's account-confirmation letter (אישור ניהול חשבון) as an image or PDF; or write it on a paper invoice. Each time they risk a typo in a 6 to 9 digit number. [memory]
- **Device:** mostly phone, in the chat. The portal is where the invoice is checked and printed, so the phone setup step has to hold up on its own.
- **Israeli format** [memory, standard]:
  - Bank code, 2 digits: Leumi 10, Discount 11, Hapoalim 12, Mercantile 17, Mizrahi-Tefahot 20, Beinleumi (First International) 31, Bank of Jerusalem 54. Branch: 3 digits. Account number: usually 6 to 9 digits. Account holder name as the bank holds it.
  - IBAN for Israel: `IL` + 21 characters (23 in all): 2 check digits, 3-digit bank, 3-digit branch, 13-digit account. Rarely asked inside Israel; asked by foreign customers. Verify the length against the ISO registry before the validator is built.
  - Invoices usually print a block headed "פרטי העברה בנקאית" or "פרטי חשבון בנק": bank name (and code), branch, account number, account holder. Some add "ע"ש" (in the name of).
- **Palestine** [memory]: banks such as Bank of Palestine, Palestine Islamic Bank; IBAN prefix `PS` (29 characters). Customers outside Israel usually ask for IBAN and SWIFT. West Bank accounts do not use the Israeli 2-digit bank list, so bank must be a free-text-capable choice, not only a dropdown of Israeli banks.

## 2. Similar apps

| App | Where the business's bank details live | Per-invoice override | Printed | Payment terms / due date | "I invoice elsewhere" at sign-up | Evidence |
|---|---|---|---|---|---|---|
| **Morning (Green Invoice)** | Business settings: אזור אישי > העסק שלי > "פרטי חשבון הבנק"; tick "add to documents sent to customers in Hebrew"; separate toggle for English docs | None mentioned; account-wide checkbox | On customer-facing documents issued before payment (invoice, tax invoice, order, delivery note) | Not covered by the page | Sign-up asks business type; one option is "כרגע במערכת אחרת" (currently in another system) | [live] [bank page](https://www.greeninvoice.co.il/help-center/add-bank-account-details/); sign-up line [search] [home](https://greeninvoice.co.il/) |
| **Stripe Invoicing** | No bank-transfer field in settings; payment methods are configured under invoice settings; memo and footer are free text | Yes: memo and footer can differ per draft invoice | Memo/footer text on PDF | Default payment terms in Invoice settings; due date per invoice in editor | n/a | [live] [docs](https://docs.stripe.com/invoicing/customize) |
| **QuickBooks Online** | Invoice template: Custom form styles > Edit > "Add your EFT details" (one template only) | No: template-level | On the PDF from the template | Not stated on that page | n/a | [live] [help](https://quickbooks.intuit.com/learn-support/en-global/help-article/customise-invoices/adding-bank-details-invoices/L4wX3TMOS_ROW_en) |
| **Zoho Invoice / Books** | PDF template editor: Other Details > Add Bank Details; workaround is Terms and Conditions text | Not a field; text only | Block on the PDF per template | Terms per customer/default; due date per invoice [memory] | n/a | [search] [Zoho](https://www.zoho.com/invoice/kb/invoices/add-bank-details-to-invoices.html) |
| **Xero** | "Terms & Payment Advice" text in the branding theme (typed, not structured); Stripe/PayPal as payment services | Template-level text only; users complain it never updates and there is no default bank account on payments | Free text on the PDF | Default due-date settings exist [memory]; not found in this search | n/a | [search] [Xero idea](https://productideas.xero.com/forums/939198-for-small-businesses/suggestions/49457393-invoice-templates-automatically-update-bank-acco) |
| **Wrapp** | Settings > Document Settings > "Payment Details" with a + to add several accounts | Not stated | On documents | Not stated | n/a | [live] [help](https://wrapp.ai/en/resources/add-bank-account-details) |
| **Qoyod (Arabic, KSA)** | Two ways: Sales Invoice Settings notes (same on all), or typed in the Invoice Designer | **Yes**: a "dynamic notes" code lets the IBAN be entered per invoice in its notes field | Where the designer places it | Not covered | n/a | [live] [Qoyod](https://www.qoyod.com/en/knowledge-base/how-to-add-bank-details-to-invoices-for-printing-and-export/) |
| **Wave** | No dedicated bank-details field found; customers pay via Wave payment link (ACH/EFT, 1%); free-text notes | Notes per invoice; defaults for notes, footer and payment terms in invoice defaults | Notes/footer | Payment terms are an invoice default, changed per invoice | n/a | [search] [Wave](https://support.waveapps.com/hc/en-us/articles/208621686) |

Not checked: iCount, EZcount, Rivhit, Invoice4U, Sumit, FreshBooks, Daftra, Wafeq (no usable page found; one search returned only Wafeq's own account details and a payout flow). Do not infer anything about them. A pass in a live trial account is the missing step.

Pattern across the set: bank details are a business-level setting (6 of 7), usually reached through settings or the template, never during sign-up. Only Qoyod, and Stripe for free text, offer a per-invoice entry. No competitor found asks for bank details during onboarding. Only Morning asks about the other system at sign-up, as a business-type choice.

## 3. Content (words)

Hebrew labels in the Israeli apps [live for Morning, rest memory]: פרטי חשבון בנק, פרטי העברה בנקאית, שם הבנק, סניף, מספר חשבון, שם בעל החשבון (or על שם), IBAN, תנאי תשלום, תאריך לתשלום / לתשלום עד.

| Concept | Arabic (first choice, Levantine-leaning MSA) | Alternatives / notes | Hebrew | English |
|---|---|---|---|---|
| bank details | بيانات الحساب البنكي | تفاصيل الحساب البنكي; "معلومات الحساب" is vaguer | פרטי חשבון בנק | Bank details |
| payment details (on an invoice) | بيانات التحويل البنكي | matches "פרטי העברה בנקאית" | פרטי העברה בנקאית | Transfer details |
| bank | البنك | | בנק | Bank |
| branch | الفرع | "رقم الفرع" for the number | סניף | Branch |
| account number | رقم الحساب | | מספר חשבון | Account number |
| account holder | اسم صاحب الحساب | "اسم المستفيد" is Gulf/banking-form wording and reads formal; "باسم" short | שם בעל החשבון | Account holder |
| IBAN | رقم الآيبان (IBAN) | keep Latin letters beside it | IBAN | IBAN |
| due date | تاريخ الاستحقاق | "آخر موعد للدفع" is plainer | לתשלום עד | Due date |
| payment terms | شروط الدفع | being removed from the template | תנאי תשלום | Payment terms |
| issue elsewhere | "أُصدر فواتيري من نظام آخر" | | "אני מפיק חשבוניות במערכת אחרת" | We issue invoices in another system |

**The (i) line for the toggle** (the watched user did not understand it). Likely cause: "نظام آخر" is abstract. Name the thing: another invoicing program or an accountant. Draft for the Arabic pass, not final: «أستخدم برنامجًا آخر أو محاسبًا لإصدار الفواتير، وأريد هنا تسجيلها فقط». One line, no policy talk. All Arabic above is a draft until `arabic-copy-pass` and a native reviewer approve it.

## 4. Steal / avoid

1. **Steal: structured bank fields, set once, a checkbox to print them (Morning).** Bank, branch, account, holder as separate inputs with one "show on documents" choice. Hebrew/English variants are a toggle there; ours needs the same per-language print. Avoid their account-wide-only scope: no per-invoice change exists.
2. **Steal: per-invoice entry in the invoice itself (Qoyod "dynamic notes", Stripe per-invoice memo).** This supports the founder's "ask again on each invoice". Prefill from the profile's saved details and let the person change or clear them for that document only.
3. **Avoid: bank details in the template (QuickBooks, Zoho, Xero).** They are template-level, so changing banks means editing every template, and Xero users report details going stale. This confirms keeping them out of the invoice template's setup.
4. **Avoid: free text for something with a shape (Xero "Terms & Payment Advice", Zoho Terms workaround, Wave notes).** Typos in account numbers cannot be validated. Use fields with the right length and digit checks (bank 2 digits, branch 3, IBAN checksum) and keep a free-text bank name for non-Israeli banks.
5. **Steal: ask "which system do you use now" as a business-type choice at sign-up (Morning "כרגע במערכת אחרת").** It frames the choice as a situation, not a feature switch; our toggle needs that framing plus the one-line (i). Avoid a toggle label that names a policy rather than the person's situation.
6. **Steal: due date and terms as a default that each document can change (Stripe default payment terms, Wave invoice defaults).** Supports moving terms out of the template with a per-document due date. Trap: a per-document due date with no default makes every invoice one more field; offer a quiet default (not stored in the template) such as the last one used.
7. **Avoid: sign-up questions that gate the app.** None of the checked apps ask for bank details at sign-up; the profile setup step should be skippable, and a skipped step must still let an invoice be issued with the optional per-invoice ask.

## Open questions for the planner

- Is IBAN offered for Israeli profiles, or only when the customer is abroad / Palestinian profile?
- Does "issues elsewhere" hide bank details (nothing is printed by us) or only skip invoice setup? Not answered by any app checked.
- One account per profile or several (Wrapp allows several)? Sources do not say what small Israeli businesses need.
