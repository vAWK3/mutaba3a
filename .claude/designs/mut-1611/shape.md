## Shape (epic-ops planner, 2026-12-10)

**Problem.** A first-time potential user called the demo documents basic. The spike (MUT-1612, `.claude/designs/mut-1611/spike.md`) shows why. The three styles are monochrome by rule (ADR-261). The tables have no visual structure. The number columns and the transfer details are misaligned in RTL. The title and number are split. In Minimal the logo overlaps the title. No signature is visible, and the bottom half of the page is empty. Modern and Minimal drop the business's contact details. The three styles don't read as three different documents. The letterhead preview is an HTML mock, so it can't promise to match the printed PDF.

**Who it's for.** The business that issues the document: freelancers and small firms, Arabic and Hebrew speakers, who judge us in their first demo. Their clients read the document, as a PDF on WhatsApp or email, often on a phone, sometimes printed for a supplier desk that wants it signed.

**Jobs.**
- When I issue my first invoice, I want it to look like it came from a real business, so my client takes it seriously and pays.
- When I set up my letterhead, I want to see exactly what my client will get, so I choose once and forget about it.
- When a supplier desk needs a signed copy, I want a place to sign and stamp, so I don't have to make my own template.
- When my client's bookkeeper files the document, I want every required detail to be there and legible, so nobody calls me back.

**Success.**
- No more "looks basic" complaints in demos.
- People customise the look. The events below measure this.
  - `letterhead_style_changed {style, from}`
  - `letterhead_accent_changed {accent}`
  - `letterhead_signature_set {kind: image|stamp|line, on}`
  - `letterhead_preview_opened {surface}`
  - Existing events: `issue_document_transfer` and `issued_document_action` keep counting issued documents.
- Target: at least half of the profiles that issue a document have changed the style, accent or signature from the default within their first week. Basel is the only real user now, so we read this once there are trial users.

**v1 scope.**
- The three styles are redesigned in direction B, the colour band (Basel's pick, 2026-12-10). Each is clearly different, with colour, headers, titles, styled tables, logo placement and a footer band.
- One accent colour per profile, from a short preset list. It is snapshotted on each document.
- Required business and document details are enforced before issuing (MUT-1617). Optional details print only when filled.
- A signature area in every style:
  - a visible digital-signature mark (the PAdES signature already applied)
  - an optional signature image with the signer's name
  - an optional line to sign by hand
- The portal letterhead shows the real PDF as its preview, rendered by the same code as the issued PDF, with a style picker. It works at desktop and phone widths.
- Hebrew and Arabic first. English renders from the same layouts.
- Bidi punctuation fixes in mixed text.
- A visual regression test for each style and language, plus release-QA.

- A stamp image (חותמת / ختم) beside the signature image (Basel, 2026-12-10).

**Later.**
- A custom accent colour.
- A full Flutter phone picker (follow-up ticket).
- Per-document signature choice.
- A trusted (CA-issued) signing certificate (ADR-265 item 6).

**Out of scope.** Quote type (MUT-1603), the PDF viewer and history (MUT-1583, MUT-1586), payment-terms wording (MUT-1580), the English copy PDF (MUT-1602), new styles beyond the three, and phone layout beyond the portal setup screens.

**Risks.**
- **Fonts and RTL in pdfmake-rtl.** D-PDF5: RTL text keeps to its start edge. D-PDF6: Arabic is Thmanyah only. Every new layout must keep passing the three-script gate.
- **Already-issued documents change look.** They print with the new layouts on their next copy. Their content is unchanged, and their accent comes from their old ink (black becomes graphite, blue becomes blue).
- **Older phone builds.** They send only `ink`/`documentStyle`. The server must accept them unchanged.
- **Signing.** Production signs with an interim self-issued certificate (ADR-265 item 6). The visible mark says "signed digitally", not "verified".
- **Timeline.** The target is next week. Direction B is picked; the PDF layouts start once MUT-1633 and MUT-1618 land.

**Product questions** (answered by Basel 2026-12-10 21:30 where marked; the rest as recommended):
1. **Which direction, A, B or C?** **B, the colour band** (Basel). Wireframes: https://claude.ai/artifact/ERbysBLmEyM29Jwz5G7Czi
2. **Colour.** Each style gets a default accent, and the business may pick from 6 presets (Blue, Graphite, Green, Violet, Wine, Copper; defaults: Professional Blue, Modern Green, Minimal Graphite), with no free colour wheel in v1. The BLUE ink becomes the blue preset, and the ink setting leaves the UI. *(Approved by Basel with the pick.)*
3. **Signature line.** The line to sign by hand is a letterhead setting, off by default, printed on every document type when on. The visible digital mark is always on.
4. **Required details (MUT-1617).**
   - Business: legal name, dealer type and VAT/ID number, address, city, and a phone or an email.
   - Customer: the name always. The customer's ID is required on a tax invoice that needs an allocation number, as today.
   - Everything else is optional and prints only when filled.
   - The portal adds the website field, which the server already stores.
5. **Existing documents.** They re-print in the new layouts (same content), keeping their own style and an accent mapped from their ink. *(Recommended, so every copy looks current.)*
6. **A stamp image (חותמת / ختم) in v1?** **Yes, in v1** (Basel). It sits in the signature row beside the signature image, as an optional letterhead setting.

**Plan:**
- Branch `plan/mut-1611` (mini-crm), folder `.claude/designs/mut-1611/`: `research.md`, `spike.md`, `ux.md`, `wireframes.html`, `plan.md`, `adr-draft.md`.
- Wireframes: https://claude.ai/artifact/ERbysBLmEyM29Jwz5G7Czi
- Build order: MUT-1617 and MUT-1633 can start now, then MUT-1618, then MUT-1614 (MUT-1443 is Done), then MUT-1615, then MUT-1616.
- Follow-up outside the epic: MUT-1634 (the phone setup).
