# MUT-1611 technical plan (epic-ops planner, 2026-12-10)

The source of truth is the tickets: their descriptions and the "Plan (epic-ops planner)" comments. This file collects the same plan in one place for the builders. Research: `research.md`, `spike.md`, `competitors.md`. UX: `ux.md`, `wireframes.html`.

## Build order

```
MUT-1617 required details ─┐
MUT-1633 letterhead data ───┼─► MUT-1618 signature in the view model ─► MUT-1614 PDF layouts ─► MUT-1615 picker + real preview ─► MUT-1616 visual tests + release-QA
                           │                                             (direction B, picked)       (direction B, picked)
```

- **Can start now**: MUT-1617, MUT-1633 (letterhead data) and MUT-1618. They hold no layout.
- **After MUT-1633 and MUT-1618** (and MUT-1443, now Done): MUT-1614, then MUT-1615. Basel picked direction **B, colour band** on 2026-12-10 21:30, so nothing waits on a pick any more.
- **Last**: MUT-1616, which guards the result.

## Technical decisions

Each choice below is the recommended option (RULES §3). Basel's answers of 2026-12-10 21:30 are in decisions 3, 11, 12 and 13.

1. **The snapshot goes in the issuer JSON, with no migration on `issued_documents`.** A document already keeps its logo as `issuer.logoId` in its issuer snapshot (`routes/issuing.ts:95 issuerSnapshot`). The new keys go in the same place:
   - `accent`: a preset key
   - `signatureId`: an issuer_sign_images row of kind `signature`
   - `stampId`: an issuer_sign_images row of kind `stamp` (Basel 2026-12-10: the stamp ships in v1)
   - `signerName`
   - `signLine`: a boolean

   An old document has none of these keys and prints with defaults. Its accent comes from its `ink` column: BLACK becomes `graphite` and BLUE becomes `blue`. No live-data migration is needed.
2. **New columns on `issuer_details`, all additive:**
   - `accent VARCHAR(16) NULL`: null means the style's default
   - `signLine BOOLEAN NOT NULL DEFAULT false`
   - `signerName TEXT NULL`
   - `ink` stays for older phone builds. When `accent` is null and `ink` is BLUE, the document uses `blue`.

   Plus `issuing_setup.signatureId UUID NULL`, `issuing_setup.stampId UUID NULL` and one table `issuer_sign_images` (a copy of `issuer_logos` plus `kind VARCHAR(16)`: `signature` or `stamp`): append-only, PNG/JPEG, at most 256 KB, checked once with `logoPrints`. One table with a kind, not two copies of the logo table. Routes: `GET/PUT/DELETE /v1/issuer/signature` and `/v1/issuer/stamp`, mirroring the logo routes, both over that table.
3. **Accent presets live in code, not in the database.** `ACCENTS` in `server/src/issuing/types.ts` maps each key to a hex value. The keys are a string, so adding one needs no migration. The six keys, from the ux-architect, are `blue` (the old BLUE ink), `graphite` (replaces black), `green`, `violet`, `wine` and `copper`, each at least 7:1 on white. Style defaults: Professional `blue`, Modern `green`, Minimal `graphite`. Basel approved these with the pick (2026-12-10). Every accent must reach a 4.5:1 contrast on white for text and must read in greyscale.
4. **Colour in the PDF (ADR draft: `adr-draft.md`).**
   - Body text stays near-black `#111111`.
   - The accent and its tints (computed in code: accent mixed with white at 8/16/32%) are the only other colours.
   - The gate test's ink-only check becomes "only text ink, white, the accent and its tints".
   - This overrides ADR-261 "black or blue ink only" and ADR-263 item 6, "the letterhead is HTML".
5. **The preview is the PDF.**
   - New endpoint `POST /v1/issuing/letterhead/preview/pdf`. Body: the unsaved defaults (style, accent, language, signLine, signerName), plus an optional `logo: 'current'|'none'`, `signature: 'current'|'none'` and `stamp: 'current'|'none'`.
   - It renders a fixed sample tax invoice through the real `layoutDocument`, marked as a draft. The details come from the profile's saved issuer details, or a neutral sample when there are none. The lines come from the sample.
   - It never counts a copy, never takes a number and is never signed.
   - The portal draws page 1 with `pdfjs-dist`, which it already ships, into a canvas. The canvas is debounced 300 ms after each change, and the request in flight is cancelled.
   - `Letterhead.tsx` (the HTML mock) is retired from the Defaults step. Its click-to-edit regions become the step list beside the preview.
6. **Visible digital-signature mark.**
   - The layout prints a mark: a text block in the signature area, with «נחתם דיגיטלית» / «موقّع رقميًا» / "Digitally signed" · the business name · the date of issue.
   - On a non-draft copy it reads «נחתם דיגיטלית». On a draft or the setup preview it reads «טיוטה · לא נחתם» / «مسودة · غير موقّعة», per ux.md.
   - The PAdES field stays invisible (zero rect), so the text mark is just text. That keeps the three-script gate simple and avoids a widget appearance stream.
7. **Bidi.** Neutral punctuation next to a digit or Latin run (`–,`, `،` before a digit) gets an explicit direction mark (LRM/RLM, in the document's direction) in `kit.text` before `fontRuns`. The gate corpus gains both failing strings from the spike.
8. **Required details (MUT-1617).**
   - `setupMissing` returns `DETAILS` also when the row exists but lacks address, city, or both phone and email.
   - The 409 body gains `details.fields: string[]`.
   - The response shape is otherwise unchanged, so older phone builds keep handling `ISSUING_SETUP_INCOMPLETE` as today.
   - `PUT /v1/issuer` keeps these fields optional in its schema. The gate is at issue time, which avoids breaking older clients that save partial details.
9. **Flags.** Everything ships behind `DOCUMENT_LOOK_V2`, a server feature switch in the existing flags module.
   - Off: the current layouts and the HTML letterhead.
   - On: the new layouts, the accent, the signature area and the PDF preview.
   - The switch is removed one release after it is turned on.
10. **Analytics** (`docs/analytics/events.json`, contract bump in MUT-1615): the letterhead events listed in the Shape (`letterhead_style_changed`, `letterhead_accent_changed`, `letterhead_signature_set` (kind image, stamp or line), `letterhead_preview_opened`), each with `surface` (portal or phone-web). No PII; the signer's name is never sent.
11. **Direction B, colour band (Basel, 2026-12-10 21:30).** MUT-1614 builds direction B from `ux.md` and `wireframes.html` (alternative B) for all three styles. A and C are dropped. B needs the page background layer for the band (ux.md §8); C's rounded panels are not needed.
12. **Stamp in v1 (Basel, 2026-12-10 21:30).** The signature row (ux.md §6) becomes: digital-signature mark at the start · signature image + signer name · stamp image · line to sign by hand at the end. The stamp is fit into 80×80 pt (stamps are often round), printed as uploaded, never tinted. When there is no stamp the row closes up with no gap. A stamp without a signature image is allowed. Drafts and the setup preview print the stamp too; the "Draft · not signed" mark already says it isn't issued.
13. **MUT-1585 shows the same PDF.** MUT-1593 (documents list epic MUT-1585) opens an issued document in a panel over the list (Basel picked layout A). That panel shows the PDF this epic draws, through the existing document PDF route. Nothing here changes that route's contract; builders of MUT-1614/1615 and MUT-1593 should know both surfaces show the same file.

## Tickets

See each ticket's description for its acceptance criteria and QA, and its "Plan (epic-ops planner)" comment for the files to touch.
