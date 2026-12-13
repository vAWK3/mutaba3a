# MUT-1949: one business identity (Invoicing reads the profile's business details)

Status: **decided** 2026-12-13 (Basel accepted D1–D9 and the four-ticket split: MUT-1962 server, MUT-1963 reconcile, MUT-1964 portal, MUT-1965 phone). ADR-554. Server built in MUT-1962. Epic MUT-566. Priority: Highest (Basel, 2026-12-13).
Relates: MUT-1406 (tax identity, ADR-474), MUT-646 (invoicing setup), MUT-1853 (tax details required, ADR-541), MUT-1617 (required details at issue), MUT-788/789 (signup business address), MUT-1580/1606 (transfer details, ADR-488), MUT-1948 (Business details form redesign), MUT-1951 (add customer while issuing).

## 1. Problem

Basel, 2026-12-13, local sandbox: "I was asked for address, city, name, VAT ID twice. Invoicing should read from them, not ask me again."

Today one business is described by three records, each with its own form:

| Record | Where it is typed | Holds |
|---|---|---|
| `organizations` (MUT-788) | signup "For a business" (portal `signupBusiness.ts`, phone MUT-789) | display `name`, `addressLine1`, `city`, `postalCode`, `addressCountry` |
| `profile_tax_identities` (MUT-1406) | Business details (`TaxIdentityForm` in `BusinessDetailsDrawer`; phone `tax_identity_section.dart`), business type at profile create | legal/trade name, business type, company number, sealed ID number, VAT file, withholding file, income-tax track, activity |
| `issuer_details` (MUT-646) | Profile › Invoicing step 1 (`InvoicingSteps.tsx` `DetailsStep`; phone `invoicing_setup_screen.dart` `_DetailsStep`) | `legalName`, `vatId`, `dealerType`, `address`, `city`, `phone`, `email`, `website` + every letterhead/issuing setting |

ADR-474 d2 already mirrors **legal name and business type** between the identity and the issuer, both ways, in one transaction. Nothing links:

- the **number** (`issuer_details.vatId` vs the identity's `companyNumber` / sealed `idNumber` / `vatFileNumber`), and
- the **address** (`issuer_details.address/city` vs `organizations.addressLine1/city`).

So the person types them twice, and they drift: the number that prints on documents and goes to the Tax Authority (`issuer.vatId`) can differ from the number the accountant sees (identity), and `setupMissing` checks both separately (`DETAILS` from the issuer, `TAX_IDENTITY` from the identity, ADR-541).

## 2. Acceptance criteria (from the ticket, made testable)

1. A new business profile whose Business details are complete (type, legal name, the type's number) and whose address is saved reaches Invoicing with name, type, number, address and city shown as done; Invoicing asks only for what is its own (phone or email, logo, defaults, numbering, Tax Authority).
2. Changing the number (or name, type, address) in Business details shows the same value in Invoicing, in the letterhead preview and on the next issued document, at once.
3. A change made through any old door (old phone build's `PUT /v1/issuer`) lands in the same owner record; no write path can leave the two different (invariant test per path).
4. Existing profiles are reconciled once; no issued document changes (snapshots are immutable; the reconcile never touches `issued_documents`).
5. Release-QA: portal and iOS, new business profile through to ready to issue.

## 3. Decision: who owns what

**Recommendation (D1): the profile's Business details own the business's legal identity.** Name, type and numbers live in `profile_tax_identities` (already "the source of truth for business type and legal name", ADR-474 d2); the address lives on the profile (`organizations` address columns, MUT-788, already set at signup). `issuer_details` keeps only what is about issuing, and its identity columns become a **derived copy written only by the server** in the owner's transaction.

Why keep the columns as a derived copy rather than drop them: about 20 server readers use `issuer.vatId` / `legalName` / `address` (PDF looks, uniform file A000/A100/B100, SHAAM `approvalRequest.vatNumber`, allocation check, income-invoice reading's registration numbers, Form 101 employer, statements PDF, Malafat brand overlay, retention archive, sample PDF, send action). A derived copy changes none of them, needs no DDL, keeps `GET /v1/issuer` byte-compatible for phone builds in the stores, and still leaves exactly one place a person can change each fact. Drift becomes impossible by construction (one writer) and is checked by an invariant test plus a nightly drift count.

### 3.1 Field-by-field

| Field | Today (record · form) | Owner after | Derived copy | Who reads it |
|---|---|---|---|---|
| Display name | `organizations.name` · signup, profile create, profile settings | unchanged (`organizations.name`) | — | switcher, lists, mail. Not the legal name. |
| Legal name | identity `legalName` (Business details) + issuer `legalName` (Invoicing), mirrored both ways (ADR-474) | **identity** | issuer `legalName` | documents (snapshot), PDF, uniform file, Form 101, accountant desk |
| Trade name | identity · Business details | identity | — | accountant desk, Business details |
| Business type | identity `businessType` + issuer `dealerType` (mirrored) + Invoicing dealer select | **identity** | issuer `dealerType = dealerTypeOf(businessType)` | issuing VAT rules, VAT periods, uniform file |
| Number printed (ע.מ. / ח.פ.) | issuer `vatId` (Invoicing) vs identity `companyNumber` / sealed `idNumber` / `vatFileNumber` (Business details); **not linked** | **identity** | issuer `vatId = printedNumberOf(identity)` (§3.2) | documents, SHAAM allocation `vat_number`, uniform file, allocation check, income-invoice reading |
| Company number, ID, VAT file, withholding file, income-tax track, activity | identity only | identity | — (number feeds `vatId`) | accountant, payroll, issuing gate (ADR-541) |
| Address line, city | `organizations.addressLine1/city` (signup) + issuer `address/city` (Invoicing); **not linked** | **profile** (`organizations` columns) | issuer `address`, `city` | documents, letterhead, Form 101 employer, statements |
| Postal code, address country | `organizations` only | profile | — (not printed today) | `/v1/me` |
| Issuing country, `vatIdScheme` | issuer | issuer (jurisdiction, locked after first document, ADR-287) | — | packs, number normalisation |
| Phone, email, website | issuer · Invoicing | **issuer** (D3: letterhead contacts, asked once today) | — | documents |
| Logo, signature, stamp, style, ink, accent, language, prices incl. VAT, footer, sign line, signer, offer-after-save, documents preference, numbering, Tax Authority | issuer / `issuing_setup` | issuer / `issuing_setup` (unchanged) | — | issuing |
| Transfer details | `payment_accounts` (ADR-488) | unchanged | — | issue drawer, PDF |
| `bankDetails`, `paymentTermsDays` | issuer, legacy (MUT-1580 retired them) | untouched | — | old documents only |

Malafat-managed firms (ADR-513 d5, MUT-1740): the brand pack keeps overriding address and contacts on what prints (`brandedIssuer`); the derived copy is written as today's stored value and the overlay still applies on read. The identity rule is unchanged for them (MUT-1853 AC5: the identity lives in MTB3A).

### 3.2 The printed number

`printedNumberOf(identity)` in one pure helper (`server/src/business-identity/compose.ts`):

- COMPANY, NONPROFIT, PARTNERSHIP → `companyNumber` (the pack's `taxIdentity.requiredForIssuing.numberByType`, the same rule ADR-541 gates on).
- LICENSED, EXEMPT → `vatFileNumber` when set, else the ID number (unsealed inside the write transaction with `PROFILE_PII_KEY`; the full number never leaves the server except where it already does: printed on documents, as today's `issuer.vatId`).
- None available → no derived number: `issuer.vatId` keeps its last value and `setupMissing` reports `TAX_IDENTITY` (the issuer row is never written with an empty number; the column stays NOT NULL).

Note for ADR: `issuer_details.vatId` is plain today and stays plain. A licensed dealer's number prints on every document by law; the identity keeps the ID sealed for every other reader (ADR-474 d3 unchanged).

## 4. Server changes (behind `ONE_BUSINESS_IDENTITY`)

Flag `ONE_BUSINESS_IDENTITY` (Terraform `one_business_identity`, default false; `/v1/me` feature `one_business_identity`). Config refuses it on without `CLIENT_IDENTITY`. Signed-out local mode has no tax identity (`createLocalApp` takes no `clientIdentity`), so the flag is inert there and Invoicing works as today.

1. **One write path.** `server/src/business-identity/write.ts`: after any owner write, inside the same transaction, recompute the derived columns and `updateMany issuer_details` only when they differ (extends today's `mirrorOntoIssuer` in `prisma-tax-identities.ts`, which mirrors name + type only). Called by: identity `PUT` (owner door and accountant door, MUT-1410), the new profile address write, the reconcile job, and `PUT /v1/issuer` write-through. Memory store mirrors it.
2. **Profile address becomes editable.** `PATCH /v1/profiles/{id}` accepts `address` (`OrganizationAddressSchema`, BUSINESS only, owners and co-owners; 409 `NOT_BUSINESS` as its siblings). Additive.
3. **`PUT /v1/issuer` write-through (backward compatibility).** `legalName`, `vatId`, `dealerType`, `address`, `city` become optional in the schema (additive for clients). Flag on:
   - absent → taken from the owners;
   - present and equal → nothing;
   - present and different → written to the owner first through the same rules and the same error reasons (an old phone's form shows its 422 on `vatId`/`legalName`): `legalName` → identity; `dealerType` → identity type (a partnership saved as LICENSED stays a partnership, ADR-474 d2); `vatId` → by type and prefix, the backfill job's rule (`5[128]…` → `companyNumber`; a dealer with no sealed ID → sealed as `idNumber`; a dealer whose sealed ID differs → `vatFileNumber`); `address`/`city` → profile address (country = issuer country, postal code kept).
   Flag off → today's behaviour exactly (fields required, ADR-474 mirror only).
4. **Two-step check moves with the data.** `PUT /v1/issuer` needs the second step (MUT-710 D10) because it sets what the Tax Authority receives. With the number and name now changed in Business details, the identity `PUT` and the address `PATCH` require the second step **when the write changes a derived field and the profile has an issuer row**. Without this the change would be a security regression. The accountant's door follows ADR-541's/MUT-1410's existing rules (decision D7).
5. **`GET /v1/issuing/setup`** gains `identity` (additive): `{ legalName, businessType, number: { kind: companyNumber|idNumber|vatFileNumber, value }, address: { line1, city } | null, complete, gaps: TaxIdentityField[], addressMissing: boolean }`, so both clients render done rows without a second call. Flag on: `DETAILS` means contact gaps only (phone or email, MUT-1617) plus the profile address; name/type/number gaps are `TAX_IDENTITY` (computed whenever this flag is on, not only under `TAX_DETAILS_REQUIRED`, because a document cannot print without them). `fields` and `taxIdentityFields` keep their meaning.
6. **Issuer row creation.** Flag on, Invoicing step 1 saves contacts with `PUT /v1/issuer` (no If-Match) and no identity fields; the server creates the row from the owners. If the identity has no printable number or name yet: 409 `ISSUING_SETUP_INCOMPLETE` with `missing: [TAX_IDENTITY]` and `taxIdentityFields` (existing shapes), never a new code.
7. **`GET /v1/issuer`** unchanged in shape; values are the derived copy (equal to the owners by the invariant).
8. **Drift guard.** A daily job count (`business_identity_drift`, counts only, Sentry warning when > 0) compares derived columns against `compose(owners)`.
9. **Contract:** OpenAPI minor bump; `openapi:check`; ADR (next free number at merge; today ADR-554) overriding ADR-474 d2 ("mirror name and type both ways") with "identity and profile own; issuer columns are a server-written copy; `PUT /v1/issuer` writes through". `.claude/SYSTEM_OVERVIEW.md` MUT-1406 section updated.

## 5. Migration (reconcile existing profiles)

No DDL. A one-off, idempotent job `POST /jobs/v1/business-identity/reconcile` (X-Job-Token; `?dryRun=true` default true; counts only in logs and in the answer; audit `business_identity.reconciled` with field names only). It never touches `issued_documents`.

Per business profile with an `issuer_details` row, per field (name, type, number, address, city):

1. **Owner empty, issuer set** → fill the owner from the issuer (name; type through `identityFromIssuer`; number by the §4.3 mapping; address with country = issuer country). The common case (profiles that set up invoicing before MUT-1406/788).
2. **Equal** (normalised: trimmed, digits only for numbers, `dealerTypeOf` for the type) → nothing.
3. **Different, profile has issued documents** → keep the value the latest issued document printed (`issued_documents.issuer` snapshot of the most recent `issuedAt`): if that equals the issuer's value (the normal case), the issuer wins and the owner takes it; if it equals the owner's value (the issuer was edited after the last document), the owner wins. If the owner's field was last changed by the **accountant** after that document (`fieldChanges[field].by = ACCOUNTANT`), it is **not** auto-resolved: counted as `review` and listed by profile id for Basel (D4).
4. **Different, no issued documents** → the later write wins: identity `fieldChanges[field].at` vs `issuer_details.updatedAt` (address: issuer wins, signup's address is always older than Invoicing). Unknown → the issuer (what would print).
5. After the owners are settled, the derived copy is recomputed through the one write path.

Reconcile writes don't stamp `fieldChanges` (no "changed by" marker for a system fix) and send no mail.

### 5.1 Dry-run report (read-only, counts only)

For `docs/operations/before-release.md`. Run with the read-only role before the job:

```sql
WITH b AS (
  SELECT o.id,
         t."organizationId" IS NOT NULL                          AS has_identity,
         t."legalName" AS t_name, t."businessType" AS t_type,
         t."companyNumber", t."vatFileNumber", t."idNumberLast4", t."idNumberSealed" IS NOT NULL AS has_id,
         i."legalName" AS i_name, i."dealerType" AS i_type, regexp_replace(i."vatId", '\D', '', 'g') AS i_vat,
         o."addressLine1", o.city AS o_city, i.address AS i_address, i.city AS i_city,
         EXISTS (SELECT 1 FROM issued_documents d WHERE d."organizationId" = o.id) AS has_docs
  FROM organizations o
  JOIN issuer_details i ON i."organizationId" = o.id
  LEFT JOIN profile_tax_identities t ON t."organizationId" = o.id
  WHERE o."personalOwnerUserId" IS NULL AND o."profileType" IS DISTINCT FROM 'PERSONAL'
), d AS (
  SELECT *,
    has_identity AND t_name IS NOT NULL AND btrim(t_name) <> btrim(i_name)                                   AS name_differs,
    has_identity AND t_type IS NOT NULL
      AND (CASE t_type WHEN 'PARTNERSHIP' THEN 'LICENSED' ELSE t_type::text END) <> i_type::text            AS type_differs,
    CASE WHEN t_type IN ('COMPANY','NONPROFIT','PARTNERSHIP') THEN "companyNumber" IS NOT NULL AND "companyNumber" <> i_vat
         WHEN "vatFileNumber" IS NOT NULL THEN "vatFileNumber" <> i_vat
         WHEN has_id THEN "idNumberLast4" <> right(i_vat, 4)   -- last-4 proxy; the job compares the digest exactly
         ELSE false END                                                                                       AS number_differs,
    ("companyNumber" IS NULL AND "vatFileNumber" IS NULL AND NOT has_id)                                     AS number_missing,
    "addressLine1" IS NOT NULL AND (btrim("addressLine1") <> btrim(coalesce(i_address,'')) OR btrim(o_city) <> btrim(coalesce(i_city,''))) AS address_differs,
    "addressLine1" IS NULL AND i_address IS NOT NULL                                                         AS address_fill
  FROM b
)
SELECT count(*)                                         AS business_profiles_with_issuer,
       count(*) FILTER (WHERE has_docs)                 AS with_issued_documents,
       count(*) FILTER (WHERE NOT has_identity)         AS no_identity_row,
       count(*) FILTER (WHERE name_differs)             AS name_differs,
       count(*) FILTER (WHERE type_differs)             AS type_differs,
       count(*) FILTER (WHERE number_differs)           AS number_differs,
       count(*) FILTER (WHERE number_differs AND has_docs) AS number_differs_with_docs,
       count(*) FILTER (WHERE number_missing)           AS number_missing_in_identity,
       count(*) FILTER (WHERE address_differs)          AS address_differs,
       count(*) FILTER (WHERE address_fill)             AS address_fill_from_issuer,
       count(*) FILTER (WHERE name_differs OR type_differs OR number_differs OR address_differs) AS any_conflict
FROM d;
```

The job's `dryRun=true` answer gives the same counts with exact ID comparison (digest) and the `review` bucket (accountant-changed conflicts) by profile id, no values. Expected scale: tiny (Basel is the only real user, `project-no-payers-yet`), so every conflict can be eyeballed.

## 6. Interim pre-fill vs full single source

| | A. Interim: pre-fill only | B. Full single source (recommended) |
|---|---|---|
| What | Invoicing reads the identity and profile address, pre-fills and shows them done; saving still writes `issuer_details`; the mirror is widened to number + address both ways | Owners own; issuer identity columns are a server-written copy; `PUT /v1/issuer` writes through; Invoicing shows done rows and links to Business details |
| Drift | Still possible: two editable records, two-way mirror with number mapping both ways (ID ↔ vatId ambiguity: which of ID / VAT file did the person mean?) | Impossible by construction: one writer per fact |
| Old phones | Unchanged | Unchanged (write-through) |
| Server size | M (the two-way number mapping is the hard part either way) | M (same mapping, one direction) + reconcile S |
| UI size | same as B | same as A |

B costs about the same as a correct A, because the number mapping is the work in both, and A leaves two editable copies. **Recommend B**, shipped server-first behind the flag. The UI that "shows them as done" is the same in both.

## 7. Rollout

1. **API** release with MUT-1949-server + reconcile job, `one_business_identity = false`. No behaviour change.
2. **Dry run**: SQL report (§5.1) then the job with `dryRun=true`; Basel looks at the counts and any `review` ids.
3. **Reconcile** (`dryRun=false`), then the SQL again: `any_conflict = 0` except `review`.
4. **Web** release (portal Invoicing step 1 + Business details address) with `one_business_identity = true` in the same `deploy.sh` (local mirrors prod flags, MUT-1950: add to `production.tfvars` and the local stack at the same time).
5. **Phone** release (invoicing setup + business details address). Old phone builds keep working the whole time: `GET /v1/issuer` returns the derived values (pre-filled when a row exists), and their `PUT /v1/issuer` writes through. They may still show the fields; they can no longer create drift (D8: no forced update).
6. Flag removal ticket after the phone build is the floor (tech-debt Task under MUT-804).

## 8. UI changes (wireframes come next; no UI code before Basel picks)

Screens that change:

| Surface | File | Change |
|---|---|---|
| Portal Invoicing step 1 | `src/hosted/pages/invoicing/InvoicingSteps.tsx` `DetailsStep`, `InvoicingSetupPage.tsx` | Name, type, number, address, city become read-only done rows from `setup.identity`, one "Change" that opens `BusinessDetailsDrawer` over the page; missing ones show as one line with "Complete" (same drawer). The step asks only phone/email/website. Registry lookup and dealer select leave this step. |
| Portal Business details | `TaxIdentityForm.tsx`, `BusinessDetailsDrawer.tsx` | Gains address + city (profile address). **Overlaps MUT-1948** (same form). |
| Portal letterhead preview | `Letterhead.tsx` | Reads the composed identity (no visual change). |
| Phone Invoicing setup | `invoicing_setup_screen.dart` `_DetailsStep` (and `_syncBusinessType` goes away) | Same as portal: done rows + Change → Business details screen; contacts only. |
| Phone Business details | `business_details_screen.dart`, `tax_identity_section.dart` | Gains address + city. |
| Not changed | signup business form, `ProfileCreateDrawer`, `MalafatInvoicing.tsx`, `firm_invoicing_screen.dart` | — |

**Order with MUT-1948 and MUT-1951.** MUT-1948 redesigns the same Business details form; MUT-1951's planner is drawing the issue-drawer Add-client wireframes (a different form; shares only the registry-lookup control). Proposed order:

1. MUT-1949 server + reconcile now (no UI; unblocks everything).
2. **One wireframe round** for MUT-1948 that includes the address group and the "needed to issue" summary, plus MUT-1949's Invoicing step 1 done rows, side by side (desktop + phone), on the Review Desk. One pick from Basel covers both, so `TaxIdentityForm` is rewritten once.
3. Build MUT-1948 + MUT-1949-portal on one branch by one builder (same files), then MUT-1949-phone with the MUT-1948 phone follow-up.
4. MUT-1951 proceeds independently; its new-customer form reuses the same registry-lookup component.

## 9. Ticket split (proposal)

| Ticket | Repo / surface | Size | Build | Depends on |
|---|---|---|---|---|
| MUT-1949-S: server one business identity (flag, compose, one write path, write-through, address PATCH, setup `identity`, two-step, drift count, OpenAPI, ADR) | mini-crm server + memory store | M | opus (identity contract the phone reads, Tax Authority number) | — |
| MUT-1949-M: reconcile job + dry-run SQL + before-release steps | mini-crm server | S | opus (live data) | S |
| MUT-1949-P: portal Invoicing step 1 done rows + Business details address (with MUT-1948) | mini-crm portal | M | sonnet | S, wireframe pick |
| MUT-1949-F: phone invoicing setup + business details address | mutaba3a-flutter | M | sonnet | S, wireframe pick |

QA specs ride with P and F.

## 10. Risks

- **Two-step regression** (§4.4): without it, Business details would change the Tax Authority number with one factor. Covered by tests.
- **Number mapping ambiguity** for dealers (ID vs VAT file): write-through uses the backfill job's rule; a test table covers every type × prefix × existing-ID case.
- **Version churn**: a derived write bumps `issuer_details.version`; an old phone with an open form gets 409 and refetches (existing handling, `invoicing_setup_screen.dart` invalidates on conflict).
- **Accountant edits now reach documents' number**, not only the name (D7).
- **Country lock / non-IL issuers**: only IL is live; for another pack the number stays issuer-owned until that pack defines `printedNumberOf` (guard: compose returns null outside IL; flag-on behaviour applies to IL issuers only).
- **Local signed-out mode**: no identity; flag inert; Invoicing unchanged there. Tested.
- **Malafat-managed firms**: brand overlay must still win on what prints; existing MUT-1740 tests extended.

## 11. QA scenarios (release-qa, `qa/features/portal/invoicing.yaml`, phone `qa/features/ios/…`)

1. `setup-identity-from-profile` (core): new business profile → Business details: licensed dealer, legal name, ID number, address, city → Invoicing: step 1 shows those five as done, asks phone or email only → finish setup → issue a tax invoice → the PDF prints the same name, number and address.
2. `setup-identity-missing`: business profile with no number → Invoicing step 1 shows one missing line → Complete opens Business details over Invoicing → save → the line becomes a done row without leaving Invoicing.
3. `identity-change-reaches-invoicing`: change the VAT number in Business details (second step asked) → Invoicing step 1 and the letterhead preview show the new number → issue → new PDF has the new number; an earlier document's PDF still has the old one.
4. `identity-company`: company with ח.פ. → Invoicing shows the company number as the printed number.
5. iOS `setup-identity-from-profile` and `identity-change-reaches-invoicing`: the same on QA iPhone.
6. Not recorded (route tests): old client `PUT /v1/issuer` write-through, reconcile, drift count, flag off.

## 12. Analytics (`docs/analytics/events.json` first)

- `invoicing_identity_shown { platform, state: complete|incomplete, missing: number_of_gaps }` once per Invoicing step 1 open (no names, no numbers).
- `invoicing_identity_change_opened { platform, from: done_row|missing_line }`.
- Existing `tax_details_fixed` gains `where: invoicing` (from MUT-1853).
- Server: `business_identity_write_through { source: issuer_put, client: phone|portal|api }` counted (log metric, no values), to see when old phone builds stop writing through; `business_identity_drift` daily count.
Success: the second ask disappears (no `PUT /v1/issuer` with identity fields from new clients); `business_identity_drift` stays 0; Invoicing step 1 completion time falls.

## 13. Decisions (all accepted by Basel, 2026-12-13, as recommended)

- **D1 Owner.** Business details (tax identity) owns name, type and number; the profile owns the address; Invoicing shows them and links to Business details. *Recommended.*
- **D2 Where the address is edited.** In Business details (added to the MUT-1948 redesign), not in Invoicing. *Recommended.*
- **D3 Phone, email, website.** Stay in Invoicing (asked once today, letterhead contacts). Alternative: move to Business details too. *Recommended: stay.*
- **D4 Conflict rule for existing profiles.** With issued documents: what the latest document printed wins; without: the later write wins; an accountant's later change is listed for you, not auto-resolved. *Recommended.*
- **D5 Legal name at creation.** Pre-fill (unsaved) Business details' legal name from the profile name when empty. *Recommended yes* (one less field to type).
- **D6 Invoicing step 1 when details are missing.** One line + "Complete" opening the Business details drawer over Invoicing (*recommended*), vs. the full form embedded in the step.
- **D7 Accountant.** An accountant's edit of the number or name changes what the next document prints (already true for the name); the owner sees "Changed by your accountant". *Recommended yes.*
- **D8 Old phone builds.** No forced update: they keep working and write through; they may still show the fields until updated. *Recommended.*
- **D9 Order.** Server now; one wireframe round shared with MUT-1948; one builder for MUT-1948 + MUT-1949 portal. *Recommended.*

## 14. Reuse and impact

Reuses: `identityFromIssuer`/`mirrorOntoIssuer` (ADR-474), backfill mapping (`backfillColumns`, `PERSON_NUMBER_SQL`), `taxIdentityGaps` (ADR-541), `OrganizationAddressSchema`/`addressColumnsFor` (MUT-788), `BusinessDetailsDrawer`, `MissingTaxDetailsCard` pattern, `requireTwoFactor`. New: `server/src/business-identity/{compose,write,reconcile}.ts`. No new component on the portal beyond the done-row list (check `COMPONENT_REGISTRY.md` for a fact-row component first; `RowGroup`/`YouRows` likely fits).
i18n: new strings only for the done rows' "Change"/"Complete" (ar/en/he, `arabic-copy-pass`, Review Desk). Cost: none (no new infra; one job; one flag).
