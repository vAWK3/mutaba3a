# MUT-315 — What issuing e-invoices would take: Israel, Saudi Arabia (ZATCA phase 2), Jordan (JoFotara)

Epic MUT-298 · Research only, no build, no product copy (D5) · Written 2026-12-03 by epic-ops builder build-mut-298-sonnet-mac2.
Every source below was read on **2026-12-03**. Official gov.il pages answered 403 to the fetch tool, so their content is taken from the search summary and from secondary pages that quote them; each such claim is marked *(secondary)*. The authority's own text wins over this page: re-check a figure before building on it.

## Summary

| | Obligation today | Certification | API | Smallest first step | Call |
|---|---|---|---|---|---|
| **Israel** | Allocation number on a B2B tax invoice above 5,000 ILS before VAT, from 2026-06-01 | Software registration (free), then Open API organisation approval | REST, JSON, OAuth2; sandbox open | Finish the production gates already queued (MUT-567, MUT-638); settle two rule questions below | **Go: already built, sandbox only** |
| **Saudi Arabia** | Phase 2 clearance (B2B) and reporting (B2C) by wave; wave 24 (revenue above 375,000 SAR in 2022 to 2024) hard date 2026-06-30 | Per-device CSID certificates; compliance checks before production | Fatoora REST, signed UBL XML | Read the QR and UUID of received invoices (D5) | **No-go for issuing in the next version** |
| **Jordan** | Registered taxpayers issue through JoFotara since the 2025-04-01 phase | Taxpayer joins through ISTD e-services; three credentials | REST, encrypted JSON of an XML invoice, API guide 1.5 (2026) | Read the QR of received invoices | **No-go for issuing in the next version** |

Cost lines are marked **(source)** when a source states them and **(estimate)** when they are mine. No source gave a price for a ZATCA or JoFotara solution provider, so none is invented.

---

## 1. Israel (first)

### What already exists in Mutaba3a (read from the repo, not the web)
- **Issuing exists.** `server/src/jurisdictions/il/tax-authority/` is the Tax Authority's Open API (SHAAM) client: OAuth 2.0 authorisation code, then the Invoices v2 Approval call for an allocation number and the Invoice Decision call for a held one (ADR-264, MUT-571 and MUT-572). `israel/allocation-number.ts` holds the dated thresholds (ADR-246). A profile connects once and the consent lasts 90 days, with a reminder 10 days before. Uniform-file, signed PDF and manual-number fallback (ADR-273) sit beside it.
- **Sandbox only.** `TAX_AUTHORITY_ENV` is off in production. The software number defaults to the spec's test value 987654321. The decisions name what is missing: software registration (MUT-567, Instruction 36), the Open API organisation and the SHAAM security appendix (MUT-638, MUT-710), and the production signing certificate (MUT-641). The software house for all three is Narabnd Studio Ltd, under a licence from Barmajiyat (DECISIONS, entity line).
- So the question "issue in Mutaba3a (reverses MUT-145) or leave it to Morning / iCount (MAL-1429)" is already answered in code. The remaining question is only whether to finish production. See the call below.

### Obligation and thresholds *(lookuptax; KPMG; Sovos; ecosio)*
- A supplier asks the Tax Authority for an allocation number before issuing a B2B tax invoice and prints it. The buyer needs it to deduct input VAT. From 2025-08-01, a missing number that was required also makes the expense non-deductible for income tax *(Sovos)*.
- Threshold, before VAT: more than 25,000 ILS from 2024-05-05, 20,000 from 2025-01-01, 10,000 from 2026-01-01, **5,000 from 2026-06-01** *(lookuptax, updated 2026-10-22; KPMG; Sovos)*. The earlier schedule (5,000 only in 2028) was replaced. No lower step is legislated.
- Scope: authorised dealers (עוסק מורשה), invoices that carry VAT, a buyer who is an authorised dealer who asks for the number. A dealer may ask for any amount. B2C and invoices of exempt or zero-rated supplies only get none *(lookuptax)*. Credit tax invoices (document type 330) are among the types that take one *(lookuptax)*. From 2026-07-01, transactions between dealers in the same VAT union are also in scope *(search summary, one source: treat as unconfirmed)*.
- Allocation number: 9 digits. The API answers with a `Confirmation_number`; the issuer keeps all of it and prints the right-most 9 digits *(lookuptax)*. One older Infor page says 25 digits; treat as outdated. No validity period is stated for the number itself; the buyer must deduct within six months of the invoice date; the API refuses an invoice dated more than two weeks back (code 434) *(lookuptax)*.
- A number can also be requested after the invoice is issued, from 2026-01-01 (VAT Law s.47(a2)(4)) *(lookuptax)*. Our design asks inside the issue, after the counter lock (ADR-264); this later route is a possible simplification, not a need.

### Registering Mutaba3a as invoicing software *(search summary of gov.il; secondary)*
- The Tax Authority runs an online application to register accounting software (new software or a new version). **The service is free.** It recommends a CPA or advisor and an information-systems expert confirm the software meets the legal requirements first, and the application states which modules the software includes. A separate lookup shows whether a given software holds a valid registration certificate.
- Each API request carries the registration-certificate number of the accounting software; `99999999` is used when there is none *(lookuptax)*. Our config field is `TAX_AUTHORITY_SOFTWARE_NUMBER`.
- **Timeline: not published.** No source gave a processing time. The repo's MUT-567 comments are the better record of the real one.
- Software that produces annual tax returns needs a separate approval *(search summary)*. Not relevant to issuing.

### How a business authorises the software, sandbox, per-invoice flow *(lookuptax)*
- OAuth2, user-restricted. The software organisation registers in the Tax Authority developer portal with ADMIN, VIEWER and DEVELOPER roles, defines apps and receives a Client ID and Secret plus a redirect URI. A JWT access token and a refresh token follow. This is the flow `HttpTaxAuthorityClient` implements.
- On the dealer's side, a company must (an individual may) delegate request rights through the Tax Authority's delegation service; the delegate approves by SMS or email; a delegation lasts at most one year *(lookuptax)*. The consent-and-delegation experience for our users is therefore: connect once, re-confirm at most yearly, re-consent every 90 days (our own reading of the token life; matches the repo).
- Per invoice: POST the invoice data (not the legal document) as JSON; HTTP 200 with "Invoice approved" and a confirmation number, or a confirmation number of 0 and an error code (432 customer VAT number wrong, 434 date too old). Types: 305 tax invoice, 310 periodic, 320 tax invoice/receipt, 330 credit, 332 pro forma *(lookuptax)*. The repo issues 305 and 320 today.
- Sandbox: `https://openapi.taxes.gov.il/shaam/tsandbox/Invoices/v1/Approval` (the repo uses v2). Developer-portal login needs an identity number registered with the Tax Authority; smart-card login is not accepted. **Production needs Tax Authority approval**: an authorised signatory registers the organisation and attaches signed documents; the Authority emails its decision *(lookuptax)*. A manual web application exists for low volume *(KPMG: "not suitable for high-volume invoicing")*.
- Cost: **no fee found for the allocation service or the sandbox (source silence, not a statement of free)**. Registration of the software is free *(secondary)*.

### Can a received allocation number be checked?
- **Not confirmed.** The Tax Authority has a web service where an authorised dealer (or someone acting for them) enters the invoice details and the supplier's number and gets a match *(gov.il summary; ecosio, secondary)*. Avalara says a separate API call validates numbers *(unverified)*. No public endpoint or spec was found. **No follow-up ticket to MUT-557 is filed** (the brief says file one only if yes). The question to put to the software house (Narabnd): is the invoice-details verification exposed on the Open API, with which scope? If yes, file the MUT-557 follow-up then.

### Two rules in our code that these sources contradict or leave open
1. **At or above, or above?** `aboveAllocationThreshold` counts a net exactly at the threshold (R1, ADR-246). lookuptax says an invoice of exactly 5,000 ILS is **not** caught ("exceeds"). Check against the statute; if "exceeds" is right, the comparison is `>` and the receipt hint over-flags exactly-5,000 invoices.
2. **Who needs a number.** lookuptax: the buyer must be an authorised dealer **and ask for it**; ADR-264 requests one for any customer with a VAT number at or over the threshold. Asking for one is always allowed, so this errs safe; it only matters if a customer without the request is refused later.

### Call: **GO, because it is built.** Finish production; build nothing new.
- Smallest first step: close MUT-567 (registration) and MUT-638 (Open API organisation and security appendix), set `TAX_AUTHORITY_ENV=production` with the real software number, and settle the two rule questions above.
- Cost: engineering is spent (MUT-568 to 574). Remaining: the registration and organisation approvals (no fee found), the production signing certificate (MUT-641), and a few days to resolve the two rules and run the sandbox's held and refused cases (**estimate: under one engineer-week**).
- Risk: the Authority can refuse a number for a suspect invoice, which opens a hearing *(KPMG; lookuptax)*. The four-choice held flow (ADR-264) already exists.

---

## 2. Saudi Arabia: ZATCA phase 2 (integration)

### Obligation
- Phase 2 is "integration": **clearance** for standard (B2B) invoices (sent to ZATCA's Fatoora platform in real time and stamped before they reach the buyer) and **reporting** for simplified (B2C) invoices (within 24 hours, with a QR code) *(Wafeq; Microsoft)*.
- Waves by revenue. Wave 24: taxable revenue above 375,000 SAR in any of 2022, 2023 or 2024; announced 2025-09-26, window from 2026-04-01, **hard deadline 2026-06-30**, after which the penalty waiver ends and standard fines apply *(Wafeq, a vendor: treat dates as indicative)*. Phase-1 tools that make XML without clearance connectivity and CSID stamping are not phase-2 compliant; manual or PDF workflows do not meet it *(Wafeq)*.

### Certification and onboarding *(Microsoft Learn, updated 2026-09-01; ZATCA developer-portal manual)*
1. The taxpayer must be VAT-registered and have access to the Fatoora portal.
2. Generate a one-time password in the Onboarding and Management Portal (valid one hour; one per device or solution unit).
3. Build a certificate signing request (EC secp256k1; fields include the 15-digit VAT number, the solution's serial, the document types the unit issues, branch and industry).
4. Obtain a **Compliance CSID** (X.509 certificate plus secret) from `…/e-invoicing/simulation/compliance` or `…/core/compliance`.
5. Submit sample documents for every type the CSR declared (standard: invoice, debit note, credit note; simplified likewise; six for both). Requesting the production CSID before this answers "Missing-ComplianceSteps" *(a community report)*.
6. Obtain the **Production CSID** (`…/production/csids`). One per device. The CSID is typically valid one year *(Wafeq, secondary)*: renewal is a recurring job.
- Environments: sandbox (developer portal), simulation, production, with separate endpoints *(Microsoft script)*.
- Each document: UBL XML, UUID, previous-invoice hash, cryptographic stamp, QR *(Wafeq)*.

### What it would take for Mutaba3a
- **Per-customer onboarding.** Each Saudi business generates OTPs in its own Fatoora portal and each unit needs its own CSID pair; our server would hold those certificates the way it holds the Israeli tokens (sealed, rotated). That is a different trust model from Israel's OAuth: private keys and certificates, not delegated tokens.
- **Software side:** UBL 2.1 builder with the Saudi extensions, ECDSA signing, hash chain, QR TLV, clearance and reporting clients, retry and offline rules (reporting within 24 hours), credit and debit notes, Arabic invoice rendering, retention. **Estimate: 2 to 3 engineer-months for a first compliant issuer, plus a Saudi accountant's review.** Wafeq's "10 to 14 weeks for an unprepared business" is the same order, from a vendor.
- **Provider route:** ZATCA publishes solution-provider integrations; **no price found.** Buying a provider's API instead of building is the cheaper first step, with Mutaba3a as the app and the provider as the issuer. Costs need a quote.
- The authority also publishes an SDK and a compliance toolbox *(ZATCA guideline)*; their licence and language were not read.
- **No Saudi customers, no Arabic-Saudi tax content, no SAR money flows exist in Mutaba3a today** (currencies are ILS, USD, EUR, JOD).

### Call: **NO-GO for issuing in the next version.**
- Smallest first step that stays inside D5: read what a received Saudi invoice already carries (the QR code decodes to seller, VAT number, time, total and VAT; the UUID and stamp), and flag a missing one.
- Revisit when a real Saudi customer asks. Then start with the provider route and a quote, not a build.

---

## 3. Jordan: JoFotara (ISTD)

### Obligation *(Edicom; Cygnet; ClearTax: vendors, ISTD text not read)*
- JoFotara is the national e-invoicing system of the Income and Sales Tax Department (ISTD) and the Ministry of Digital Economy and Entrepreneurship, launched December 2022. It is a **clearance** model: an invoice is valid only after JoFotara validates it and returns a QR code, which the issuer prints.
- **Phase 2 from 2025-04-01** makes B2B, B2G and B2C e-invoicing mandatory for registered taxpayers; invoices outside the system are not fiscally valid *(Edicom)*. Invoice copies are kept four years (Regulation 34 of 2019) *(Edicom)*.
- Who: VAT-registered taxpayers *(Cygnet)*. A planned extension below the 30,000 JOD registration threshold has **no confirmed date** *(Cygnet)*. Thresholds and exempt categories were not confirmed from ISTD.

### Joining, API, credentials *(Qoyod; Odoo; Edicom: secondary)*
- ISTD publishes a 2026 procedures guide with six steps from the ISTD e-services to the National Invoicing System, and an **API guide, version 1.5** (approved May 2026; the day is 12 or 14 May in two sources). The taxpayer coordinates with their programmer or technical solutions provider for the technical link.
- The ISTD portal account generates **three values** that software needs to act for the taxpayer: the activity number (income-source sequence), a secret key and a client id *(Qoyod, Odoo)*.
- Transport: the invoice is built as XML, converted to compressed, encrypted JSON, and posted to the JoFotara API *(Edicom)*. UBL as the XML dialect was not confirmed.
- Sandbox, fees and the certification of software providers: **not found**. The portal is `portal.jofotara.gov.jo` *(search summary)*.

### What it would take
- Closer to Israel than Saudi: delegated credentials per taxpayer (three values), no per-device certificates. **Estimate: 1 to 1.5 engineer-months** once the API guide 1.5 is in hand, plus an ISTD-side check that software must be certified or whether the taxpayer's credentials suffice (open).
- Jordan has JOD in our currency list but no Jordanian customer-facing content.

### Call: **NO-GO for issuing in the next version.**
- Smallest first step: read the JoFotara QR and identifier on received invoices (D5), and read the ISTD API guide 1.5 itself for fees and software certification before any estimate firms up.

---

## What to decide, and what is open

- **Decided by the sources:** Israel proceeds on the path already built. Saudi and Jordan stay read-only until a customer in that country asks.
- **For the owner (Basel):** none new. The Israeli production gates are already his open decisions (MUT-567 Q3, MUT-641 certificate).
- **Open, none blocking:**
  1. Is an invoice of exactly the threshold in scope? (`>` or `>=`; MUT-557 and MUT-572 hold the rule.)
  2. Is the received-number check exposed on the Open API? Ask Narabnd; file the MUT-557 follow-up only if yes.
  3. Jordan: ISTD fees and any software-certification step; Saudi: provider pricing. Both need a direct read of the authority or a quote.
  4. Registration processing time: not published in any source read.

## Sources (all read 2026-12-03)

Israel
- lookuptax, Israel e-invoicing (thresholds, API, OAuth, sandbox, 9 digits, delegation; page updated 2026-10-22): https://www.lookuptax.com/docs/einvoicing/israel-einvoicing
- KPMG TaxNewsFlash, 2025-12-12 (regulation of 2025-12-07; thresholds; software and API): https://kpmg.com/us/en/taxnewsflash/news/2025/12/tnf-israel-expansion-of-mandatory-e-invoicing-model.html
- Sovos (accelerated timeline; income-tax link): https://sovos.com/regulatory-updates/vat/israel-new-accelerated-timeline-for-ctc-invoice-allocation-number/
- gov.il, request an allocation number (403 to the fetch tool; summary only): https://www.gov.il/en/service/request-assignment-number-for-tax-invoice
- gov.il, register accounting software (403; summary only): https://www.gov.il/en/service/registration-software-designed-managing-computerized-accounting-system
- gov.il, verify a supplier invoice by allocation number (403; summary only): https://www.gov.il/en/service/verify-vendor-invoice-information
- Repo: ADR-246, ADR-264, ADR-273, `.claude/designs/MUT-571-572-tax-authority.md`, `server/src/jurisdictions/il/`

Saudi Arabia
- Microsoft Learn, onboarding for e-invoicing in Saudi Arabia (CSID steps, endpoints; 2026-09-01): https://learn.microsoft.com/en-us/dynamics365/finance/localizations/e-invoicing-sa-onboarding
- Wafeq, Wave 24 (dates, thresholds, clearance and reporting; a vendor): https://www.wafeq.com/en-sa/tax-and-reporting/zatca-wave-24%3A-who-must-comply-by-june-30-2026-and-exactly-what-you-need-to-do
- ZATCA developer portal manual (listed, not read): https://zatca.gov.sa:443/en/E-Invoicing/Introduction/Guidelines/Documents/DEVELOPER-PORTAL-MANUAL.pdf

Jordan
- Edicom, electronic invoicing in Jordan (phases, clearance, QR; a vendor): https://edicomgroup.com/electronic-invoicing/jordan
- Qoyod, ISTD and JoFotara (join steps, API guide 1.5, credentials; a vendor; from search, not fetched): https://www.qoyod.com/en/learn/istd-jofotara/
- Odoo, Jordan localisation (credential names; from search, not fetched): https://www.odoo.com/documentation/19.0/applications/finance/fiscal_localizations/jordan.html
- Cygnet, Jordan e-invoicing guide (who must issue; from search, not fetched): https://www.cygnet.one/topic/jordan-e-invoicing-guide/
