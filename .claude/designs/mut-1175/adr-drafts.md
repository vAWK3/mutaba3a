# MUT-1175 ADR drafts (the builder of each ticket moves its ADR into `.claude/DECISIONS.md` with the next free number)

Numbers are left open because other branches take ADR numbers in parallel (ADR-440 was the last on mac-main
fba3ca8b6).

## ADR-A: The walk-in buyer is a hidden client of the profile; the document names no client (MUT-1177)

**Context.** A 320 posts an Owed and a Received. Output VAT is read from Owed rows (`vat-summary.ts`), and
`Receivable.customerId` is NOT NULL. A walk-in sale has no client record. The uniform file already maps a document with
no client to the walk-in account `0` / «לקוח מזדמן».

**Decision.**
1. Each profile gets at most one client with `kind = WALK_IN`, created on the first walk-in 320, inside the issue
   transaction (`INSERT … ON CONFLICT DO NOTHING` on a partial unique index).
2. The walk-in 320's Owed and Received post to that client, so the VAT summary, Owed and Received work unchanged.
3. The document itself keeps `customerId = null` and snapshots the optional buyer (name, phone, VAT number, address)
   with `walkIn: true`. The uniform file and the journal therefore keep writing account `0`, with no change.
4. A walk-in 400 posts its Received with no client, as a 400 does today.
5. The walk-in client never appears where a person picks or manages clients: lists, search, pickers, statements,
   counts, MCP tools, accountant client lists. A direct read, edit, archive or delete of it answers 404. Ledger rows
   that point at it are serialized with `walkIn: true` and no name. The full data download includes it, so a restore
   keeps the ledger whole.
6. Only a 320 or a 400 may be walk-in. A 305, 330 or 300 needs a real client (walk-in credit notes are MUT-1179).

**Rejected.**
- A 320 with no Owed: it loses the VAT from the VAT summary, the MUT-660 N1 gap.
- A visible "walk-in" client: it fills Clients and reports with a fake client.
- Nullable `Receivable.customerId`: it touches every Owed reader.

## ADR-B: Card is a recorded payment method (MUT-1273, split from MUT-1178)

**Decision.**
1. `PaymentMethod` gains `CARD` in the database, in the published `PaymentMethod` schema (read side), on an issued
   320/400's payment, on a captured Received and on a credit note's refund.
2. Bill payments keep `CASH | BANK` through their own request schema, because the expense side has no card account
   yet.
3. A card is recorded, never charged: the business's own terminal takes the money.
4. The optional details are the last 4 digits, the acquirer, the deal type, the number of installments and the
   approval code. They are kept only in the document's `paymentDetails`, never a full card number (no PCI scope).
5. Uniform file D120: 1306 = 3. Fields 1313, 1314 and 1315 are filled from the details per spec 1.31 §4.7.
6. Journal: CARD posts to a new fixed money account `CARDS` («כרטיסי אשראי», group 110).
7. Old phones read an unknown method as cash (the Flutter `fromWire` fallback) until the phone ticket ships. That shows
   the wrong label for card documents only, and no money changes.

## ADR-C: The day close (Z) covers everything issued since the last close, numbered per profile, never changed (MUT-1274, split from MUT-1180)

**Decision.**
1. `issued_day_closes` has one row per close: `number` (per profile, from its own counter, never reused or reset),
   `businessDate` (the Asia/Jerusalem date of the close, unique per profile), the number range per type (320, 400,
   330), totals per currency (gross, net, VAT, by method, refunds, credit notes, count) and the optional cash count.
2. A close takes the range after the previous close's last numbers, up to each type's counter. It holds the
   day-close counter row `FOR UPDATE` and the three document counter rows `FOR SHARE`, so an issue that is still
   committing finishes first and no document can fall between two closes.
3. An update or delete trigger refuses changes, like `issued_documents`. It is kept 7 years with the documents.
4. The X is the same computation, saved nowhere.
5. There is no device dimension until MUT-1176. If the accountant answers א1 "per device", a nullable `deviceId` and a
   per-device key are added then.

**Rejected.** A calendar day (late sales after midnight fall out). Allowing a reopen (it defeats the point).

## ADR-D: Consent to receive documents digitally is an append-only record per contact, checked when MTB3A hands a copy to be sent (MUT-1184)

**Decision.**
1. `digital_document_consents` is insert-only (trigger). Each row holds the contact (normalized phone or lowercase
   email), the client if known, `GIVEN | WITHDRAWN`, when the consent was given, the method (`ELECTRONIC | WRITTEN`),
   the wording version the app showed, the source app and who recorded it. The latest row per contact is its state.
2. The copy route gains channel `SEND` with a required `recipient` and an optional inline `consent`. Without a live
   GIVEN consent for that recipient, the route answers 409 `DIGITAL_CONSENT_REQUIRED`. An inline consent is recorded
   with the copy, in one transaction. The copy row keeps the recipient and the consent id.
3. `DOWNLOAD`, `EMAIL` and `SHARE` keep working as they do today, pending Basel's answer on extending the check (inbox).
4. The future public document link (MUT-1182) goes through the same check.
5. The records are kept 7 years, like the documents they cover.
