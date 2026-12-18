# MUT-1325: which Tax Authority document types MTB3A could issue (epic-ops builder, 2026-12-18)

Basel's pick was option A (2026-12-15): one row per type of the uniform-file spec 1.31 Appendix 1, plus the three extra codes the allocation API guide v2.0 names. Sources: spec 1.31 (`Service_Pages_Income_tax_horaot-131.pdf`) and the allocation API guide (`vat_software-houses-180724.pdf`), as read in the ticket's 2026-12-15 research comment; the flow map is `.claude/designs/mut-2132/flow-map.md`; the registration answers are `docs/operations/tax-authority/registration/online-form-answers.md`.

**How to read the table.** *Records*: the uniform-file records the type uses (C100 document header, D110 line, D120 payment; every issued type writes C100 and D110, a type that takes money also D120). *Alloc.*: whether the allocation number (מספר הקצאה) applies, today only to the tax documents 305, 320 and 330 above the threshold; the other rows are marked "no" because the API guide lists no allocation for them (check again before building any). *Size*: S (a type switch on the existing model, PDF title and numbering series), M (new fields or a new settlement rule), L (new data model and screens). *Competitors*: from the products' public feature lists as the ticket recorded them; **secondary, not re-verified here** (no web access in this pass). *Registration*: whether the registration's documents popup needs the row ticked (a registration update, MUT-567). A new code outside spec 1.31 needs a request to the computerised-audit unit; none is proposed.

## Built or decided

| Code | Hebrew | What it is, who uses it | Records / alloc. | MTB3A | Competitors | Ticket | Call | Registration |
|---|---|---|---|---|---|---|---|---|
| 300 | חשבונית עסקה | Transaction invoice: asks for money, not a tax document. Everyone who bills before payment | C100, D110 / no | Built (payment request, PR series) | all four | MUT-662 | Built | Ticked |
| 305 | חשבונית מס | Tax invoice; licensed dealers | C100, D110 / yes | Built | all | | Built | Ticked |
| 320 | חשבונית מס/קבלה | Tax invoice and receipt in one | C100, D110, D120 / yes | Built | all | | Built | Ticked |
| 330 | חשבונית מס זיכוי | Credit note against a tax invoice | C100, D110 / yes | Built | all | | Built | Ticked |
| 400 | קבלה | Receipt for money received | C100, D110, D120 / no | Built | all | | Built | Ticked |
| 200 | תעודת משלוח | Delivery note: goods leave, no money. Small trade, farms (the pilot) | C100, D110 (units, no prices needed) / no | Built dark behind `DELIVERY_NOTES` (MUT-2143, ADR-639) | Morning, iCount, Rivhit, EZcount (secondary) | MUT-2143, MUT-670 | Built | **Yes: tick 200 when `DELIVERY_NOTES` goes on, and update the answers table** |
| none | הצעת מחיר | Quote: an offer, not a tax document; the uniform file has no quote type | none (kept out of every statutory output) | Built (`QUOTES`, MUT-1975, ADR-627) | all (secondary) | MUT-1975 | Built | No row exists |

## Not built

| Code | Hebrew | What it is, who uses it | Records / alloc. | What MTB3A would build | Size | Competitors (secondary) | Ticket | Call | Registration |
|---|---|---|---|---|---|---|---|---|---|
| 100 | הזמנה | Order from a customer. Small trade | C100, D110 / no | Spike MUT-1976: a separate order document is not worth building; the customer's order number on quotes and documents covers it (MUT-2056) | S | iCount, Rivhit | MUT-1976, MUT-2056 | Not for now (covered) | No |
| 205 | תעודת משלוח סוכן | Delivery note issued by an agent for the principal | C100, D110 / no | Agent relationship, two parties on one note | M | Rivhit (secondary) | none | Not for now | Yes if built |
| 210 | תעודת החזרה | Return note: goods come back; the mirror of 200 | C100, D110 / no | Return note linked to a delivery note or invoice, stock-free | S after 200 | Morning, iCount (secondary) | MUT-670 | Later (first after 200 proves itself) | Yes |
| 310 | חשבונית ריכוז | Summary invoice over several delivery notes in a period | C100, D110 / yes (tax document) | Invoice from several delivery notes | M | Rivhit, iCount (secondary) | MUT-2173 | Covered by MUT-2173 (invoice from delivery notes), not a separate type unless the accountant asks | Yes if issued as 310 |
| 332 | חשבונית פרופורמה | Pre-approval invoice for cash-basis dealers (API guide only, not in 1.31) | C100, D110 / API guide | Needs the computerised-audit unit's rules first | M | none known | none | Later | Yes, and a Tax Authority request |
| 331 / "I" | (Palestinian customers) | API guide only | n/a | Out of the uniform file; allocation rule differs | M | none | none | Not for now | Yes |
| 340 | חשבונית שריון | Reservation invoice (hotels, reservations) | C100, D110 / yes | Reservation then final invoice | L | Rivhit (secondary) | none | Not for now | Yes |
| 345 | חשבונית סוכן | Invoice issued by an agent for the principal | C100, D110 / yes | Agent on behalf of a business | L | Rivhit (secondary) | none | Not for now | Yes |
| 348 | פקודת יומן | Journal entry (API guide only) | none | Accountant ledger entry, not a customer document; the ledger epic covers it | L | n/a | MUT-1277 | Not for now | No |
| 405 | קבלה על תרומות | Donation receipt (section 46): nonprofits | C100, D110, D120 / no | Donor tax-ID, the section-46 text, a nonprofit profile | M | Morning, iCount, Rivhit (secondary) | MUT-656, epic MUT-2060 (Nonprofits) | Later | Yes |
| 410 | יציאה מקופה | Cash-out slip from a till | C100 / no | Needs a till (Sondok POS) | M | POS products | MUT-1175 | Not for now | Yes |
| 420 | הפקדת בנק | Bank deposit slip | C100 / no | Cheque deposit batches exist (MUT-1443) but not as this document | S | POS products | MUT-1175 | Not for now | Yes |
| 500 | הזמנת רכש | Purchase order to a supplier | C100, D110 / no | Spike MUT-1977: not a document type for MTB3A | S | iCount (secondary) | MUT-1977 | Never as a type | No |
| 600 | תעודת משלוח רכש | Delivery note received from a supplier | C100, D110 / no | Received documents are filed as expenses, not issued | S | iCount (secondary) | MUT-2149 | Never as an issued type | No |
| 610 | החזרת רכש | Purchase return | C100, D110 / no | Received side: a supplier credit (MUT-1800) | S | iCount (secondary) | MUT-1800 | Never as an issued type | No |
| 700 | חשבונית מס רכש | Purchase tax invoice (self-issued purchase, e.g. reverse charge) | C100, D110 / yes | Reverse-charge purchases | M | none known | none | Not for now | Yes |
| 710 | זיכוי רכש | Purchase credit | C100, D110 / yes | Received side, handled as a supplier credit | S | none known | MUT-1800 | Never as an issued type | No |
| 800 | יתרת פתיחה | Opening balance | B-records | General ledger epic (accountants only) | L | accounting packages | MUT-1277 | Not for now | No |
| 810-840 | כניסה/יציאה כללית למלאי, העברה בין מחסנים, עדכון ספירה | General stock in/out, warehouse transfer, count update | stock records | Inventory is out of scope for MTB3A | L | Rivhit and inventory packages | none | Never (inventory is out of scope) | No |
| 900 / 910 | דוח ייצור כניסה / יציאה | Production report in/out | stock records | Manufacturing, out of scope | L | inventory packages | none | Never | No |

Also closed as spikes (none becomes a document type): retainer (MUT-1978), deposit receipt (MUT-1979, `MUT-2058` waits for the accountant), cheque return (MUT-1981, built as MUT-2057's bounce record).

## Which additions need a registration update

Only issuing a code the registration did not tick: **200 when `DELIVERY_NOTES` goes on in production** (MUT-2143; the popup answers still say "five documents"), then 210, 310, 405 and 332 if they are ever built. Quotes, orders as a number on a document, purchase and received-side documents never need one. `online-form-answers.md` now points here.

## Proposals (no ticket filed; Basel decides)

1. Update the registration for 200 before `DELIVERY_NOTES` is switched on (an operator step, not code).
2. Return note 210 after the delivery note has real use: S, on top of MUT-2143.
3. Donation receipt 405 stays in the Nonprofits epic (MUT-2060).
4. 332 proforma only when a cash-basis customer asks; it needs the computerised-audit unit first.

## Facts I could not verify here

The "competitors" columns are second-hand; verify against each product's own price page before they are quoted anywhere. Allocation-number applicability beyond 305, 320 and 330 follows the API guide as read on 2026-12-15 and should be re-read before any new type is built.
