# Research 667: foreign-currency tax documents + export of services (Israel)
Date: 2026-12-12. Legend: V = verified on URL; U = from memory/unverified (not found in official text during this pass).

## 1. Israeli rules
- U: Which rate/date for the ILS equivalent. No official text found. Vendor sources (not official): Invoice4u says income is converted at the BOI representative rate on invoice issue date or on payment receipt date, citing Income Tax Ordinance s.2(1) (https://www.invoice4u.co.il/blog/%D7%94%D7%A9%D7%9C%D7%9B%D7%95%D7%AA-%D7%9E%D7%99%D7%A1%D7%95%D7%99-%D7%9C%D7%A2%D7%95%D7%A1%D7%A7-%D7%9E%D7%95%D7%A8%D7%A9%D7%94/, search snippet only). Morning: general rule is rate on day money reached bank (https://www.greeninvoice.co.il/magazine/foreign-exchange/). Working rule in all apps: rate of the document date. Needs accountant/lawyer confirmation.
- V (partial): BOI definition used elsewhere: rate "on a date" = BOI representative rate that day, else the last one set before it (foreign-investment bookkeeping rules, https://www.efraty.com/?p=1217, search snippet). Different context.
- V: VAT Regulations 1976 (btl.gov.il 02_0022_100000/100006) searched for "מטבע/שער": no provision on foreign-currency tax invoices found. Regulation 9a lists required invoice content (name, address, "חשבונית מס", "עוסק מורשה", registration number, price per unit excl. VAT). https://www.btl.gov.il/Laws1/02_0022_100006.pdf
- U: whether shekel VAT amount / ILS total must be printed. Not found officially. All major apps print ILS total + rate. Treat as required practice.
- V (vendor): Morning says the Hebrew original must be Hebrew/Arabic (Income Tax bookkeeping directions s.21(b)); English is a copy. https://www.greeninvoice.co.il/help-center/english-invoice-2/
- Export of services s.30(a)(5): V (court rulings via gov.il search snippets): zero rate allows input VAT deduction; denied where the service is really consumed by an Israeli resident; case law narrowed it (ע"מ 1506-08 גמיש). Sources: https://www.gov.il/BlobFolder/legalinfo/law15803-02-18/he/LegalInformation_kesher_15803-02-18.pdf , https://www.bizportal.co.il/general/news/article/244251 (not opened). Statutory wording on invoice ("מע"מ 0% לפי סעיף 30(א)(5)"): U, no official required text found; apps use "no VAT (Eilat and abroad)" label.
- Allocation number and 0% invoices: V on https://www.lookuptax.com/docs/einvoicing/israel-einvoicing (secondary): invoice with only zero-rated transactions needs no number and ITA will not issue one (VAT Law s.47(a2)(1) excludes them); exempt-only likewise; number needed only when customer is a licensed dealer (and asks); mixed invoice not addressed. Thresholds (before VAT, "exceeds"): 2024 25,000; 2025 20,000; 1.1.2026 10,000; from 1.6.2026 5,000. Gov page (https://www.gov.il/he/service/request-assignment-number-for-tax-invoice, 403 on fetch, search snippet) confirms 5,000 for 2026. Invoice4u blog says same for zero-rate to non-resident (vendor, https://www.invoice4u.co.il/blog/%D7%9E%D7%AA%D7%99-%D7%97%D7%A9%D7%91%D7%95%D7%A0%D7%99%D7%AA-%D7%97%D7%99%D7%99%D7%91%D7%AA-%D7%91%D7%9E%D7%A1%D7%A4%D7%A8-%D7%94%D7%A7%D7%A6%D7%90%D7%94/).
- Note: one search snippet gave a different (older) schedule (15,000 for 2026, 5,000 from 2028); lookuptax says it is a replaced calendar. Re-check on gov.il before shipping.

## 2. Israel Invoices API
- V (secondary, lookuptax, ITA Open API v1.0, July 2023): request fields = invoice ID, doc type (305 tax invoice, 320 invoice-receipt, 330 credit), issuer VAT no., invoice date, issuance date, software registration cert no. (99999999 if none), amount before discount, discount, amount excl. VAT, VAT amount, amount incl. VAT, customer VAT no. (only if customer is licensed dealer), line items optional. No currency or rate field listed. Amounts therefore ILS (inference, U). Official spec "Israel Invoice Model - Description of API's" ed. 7.2023 on gov.il not read; ed. 12.2025 software-houses doc exists (IncomeTax_IncomeTaxSoftwareHousesInfo_software-houses-181225-1.pdf) but covers donations (s.46) receipts, which carry amount in ILS + FX amount + FX code (V, local PDF).
- Foreign customers: no VAT number to send; for 0% invoices no allocation request at all.

## 3. Uniform file (מבנה אחיד) 1.31
- V: Version 1.31 only; records C100 document header, D110 document lines, D120 receipts; simulator needs a sample with all doc types (https://www.gov.il/BlobFolder/generalpage/construction-single-format-generation-module/he/Guides_IncomeTax_Construction-single-format-generation-module-2019.pdf via search).
- U: exact field numbers/positions for currency code, FX amount, rate in C100/D110/D120 NOT verified (I recalled 1222/1223 but could not confirm; do not use). From memory, C100 has fields for currency code and rate and the ILS amount fields hold shekel values, and D110 has a foreign-currency unit price; verify in the official spec PDF on gov.il (הוראות מבנה אחיד 1.31) or the simulator.
- Planning rule: shekel fields = ILS (converted at document rate); FX fields carry original amount + ISO code.

## 4. Bank of Israel rates (V live test 2026-12-12)
- SDMX: https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/?c[DATA_TYPE]=OF00&c[COUNTER_CURRENCY]=ILS&c[BASE_CURRENCY]=USD&lastNObservations=2&format=sdmx-json (brackets URL-encoded). Doc: https://boi.org.il/information/bank-paymnts/guide/api-guide/ . Formats: csv, csv-ts, excel, sdmx-json, sdmx-compact-2.1, etc. Params startPeriod/endPeriod (YYYY-MM-DD), lastNObservations.
- Verified JSON (sdmx-json): data.dataSets[0].series["0:0:0:0:0:0"].observations = {"0":["3.285",0],"1":["3.326",0]}; time periods are in structure.dimensions.observation (TIME_PERIOD); reportingBegin 2026-12-10, reportingEnd 2026-12-11. CSV row: RER_USD_ILS,D,USD,ILS,ILS,OF00,,2026-12-11,3.326,YP (columns SERIES_CODE,FREQ,BASE_CURRENCY,COUNTER_CURRENCY,UNIT_MEASURE,DATA_TYPE,COMMENTS,TIME_PERIOD,OBS_VALUE,RELEASE_STATUS). CSV is simplest to parse.
- Legacy PublicApi: https://boi.org.il/PublicApi/GetExchangeRates?asXml=false returns JSON {"exchangeRates":[{"key":"USD","currentExchangeRate":3.326,"currentChange":1.248,"unit":1,"lastUpdate":"2026-12-11T10:22:05Z"}...]} (latest only; has "unit", JPY=100, LBP=10). Not for history.
- Currencies (V, 14): USD, GBP, JPY(100), EUR, AUD, CAD, DKK, NOK, ZAR, SEK, CHF, JOD, LBP(10), EGP. No ILS-vs-AED, TRY, RUB, etc.: pick from this list only. Note LBP rate 0.0004 (rounding trap; store 4+ decimals, honor unit).
- Publication (V https://boi.org.il/en/economic-roles/financial-markets/explanatory-notes-to-the-representative-exchange-rates/): sampling 13:15-15:15, published soon after 15:15; Fridays/holiday eves ~10:15-12:15 sampling, publish after 12:15; time not fixed. No rates Sat, Sun, Israeli holidays, Christmas, New Year, Easter; none guaranteed on other days. Rule for gaps: use last published before the date (consistent with the BOI definition above; U for tax use). Today's rate does not exist until ~15:30: a document issued in the morning must use the previous day's rate (or let user edit).

## 5. How apps handle it
- Morning (Green Invoice): V https://www.greeninvoice.co.il/help-center/english-invoice-2/ . Document settings: Currency, Language (English), VAT type "ללא מע״מ (אילת וחו״ל)". Rate auto = representative rate for document date; changing the date changes the rate; no manual edit documented. Rate note printed on both the Hebrew original and English copy; reports show ILS totals. Defaults can be set in settings. Original always Hebrew, English is a copy. https://www.greeninvoice.co.il/magazine/foreign-exchange/ (rate by invoice date). Open API: https://developers.morning.co/api (not rendered).
- iCount: V https://help.icount.co.il/creating-documents/english-invoices/ . Choose currency in document settings (doc-level and per line); rate pulled from BOI, editable manually; changing date refreshes to that day's rate, future date has no rate; ILS converted at end. Options: send original (Hebrew), EN copy, or "English in FX, no shekel translation". English original needs accountant approval + setting. VAT exemption is a per-item "פטור ממע"מ" checkbox (not tied to customer). Complaint (forum, 2019, https://forum.icount.co.il/viewtopic.php?f=8&t=8190): receipt from a USD invoice re-fetches rate so ILS totals differ; fix = edit rate on receipt to match invoice.
- Rivhit (Online): V (via search snippet, PDF not readable) https://www.rivhit.co.il/uploaded_files/documents/online_english_doc_u5929.pdf : set currency, language, change sort code to "VAT-exempt sales" for foreign customer, and manually enter the exchange rate for the ILS value.
- Invoice4u: V https://www.invoice4u.co.il/blog/%D7%94%D7%95%D7%A6%D7%90%D7%AA-%D7%97%D7%A9%D7%91%D7%95%D7%A0%D7%99%D7%AA-%D7%9C%D7%9C%D7%A7%D7%95%D7%97-%D7%91%D7%97%D7%95%D7%9C/ : currency + English language, VAT zero, recommends storing foreign customers in the system, preview before issuing; says total equals subtotal; no exact wording, no country field described.
- EZcount, Sumit, Priority/Hashavshevet: not found in this pass (U). Do not claim anything.

## 6. Steal / avoid
Steal:
1. Currency, language and VAT type as three document settings with customer-level defaults (Morning).
2. Auto-fetch BOI rate for the document date, editable, refresh on date change (iCount); show rate + its date.
3. Per-currency original amount always visible with ILS total at end (iCount/Morning).
4. Receipt inherits invoice rate by default (fixes the iCount forum complaint); ILS difference shown as FX gain/loss instead.
5. Skip allocation request automatically when the document has only 0% lines (lookuptax).
6. Block future dates (no rate) and offer last published rate on weekends/holidays/before 15:30.
Avoid:
1. Rate editable without trail (store source, date, edited flag).
2. VAT exemption as a loose per-line checkbox (iCount) or a vague label "Eilat and abroad" mixing Eilat and export; use explicit "export of services s.30(a)(5)" reason + country.
3. Re-fetching a new rate on the receipt silently.
4. English-only original (Hebrew/Arabic original is the rule per Morning; U legally).
5. Ignoring BOI "unit" (JPY 100, LBP 10) and rounding LBP/EGP to 4 decimals.
6. Offering currencies BOI does not publish without a manual-rate flow.

## Open items to confirm with accountant/official spec
- Exact legal text for rate date and ILS VAT on foreign-currency invoices.
- Exact wording required for 0% export line.
- Uniform file 1.31 field numbers for currency/rate; Israel Invoices API foreign-currency handling (read ITA PDF ed. 7.2023+).

## 0. The person's life (planner, from tickets and memory; no usage data yet)
- Who: an Israeli freelancer or small studio (licensed dealer) who bills a client abroad in USD or EUR (software, design, translation, consulting), and the Arab-Israeli freelancer who bills a Jordanian client in JOD. Also an Israeli client billed in USD by contract.
- When: at month end or when a milestone is paid; often on the phone right after the client says "send the invoice", or at the desk on the portal with the contract open.
- What they do today: record the income in USD in MTB3A (it already keeps currencies), then issue the tax document elsewhere (Morning, iCount) or skip it; the item sits in To issue with "Issuing is in ₪ only for now" (MUT-660 reason CURRENCY_NOT_ILS). Cost: a second app, retyping the client, and an accountant chasing the shekel figures at VAT time.
- Usage: production PostHog has no event that separates foreign-currency income from issuing today; `document_issue_refused` never fires for currency because the clients never send non-ILS. No numbers claimed. Basel is the only real user (memory: no payers yet); the pilot accountant's clients are the first audience.
- What they must not have to do: look up a rate, compute VAT in shekels, or know section 30(a)(5) by number. The client's country is the one new fact, asked once on the client.

## 7. Assumptions after Basel's answers (2026-12-12 21:53)
- Gulf currencies (AED, SAR, QAR, BHD, OMR): out of v1 (Basel, 2026-12-12 ~22:15; ADR-166 stands, they are not recordable). Later option: bring them back (ADR-166 d1: a list and peg edit) and issue with a rate derived from the BoI USD rate ÷ the currency's fixed USD peg, source shown as derived; its acceptability would be an accountant question.
- The person's own rate: Israeli practice and every app read (§5) take the representative rate; iCount lets the person edit it, Morning does not (§5). Assumption: a document that prints its rate's source ("rate set by the issuer") and keeps the proposed rate in its record is acceptable. The Tax Authority expects the representative rate for the shekel equivalent (vendor sources, §1). Basel decided to allow overrides; the legal question is the accountant's (Q-A5), not a blocker.
- The overridden shekel figure is the document's legal figure everywhere (allocation threshold and payload, uniform file, journal, PCN874). Nothing recomputes it from the BoI rate later.
