# MUT-1668: Landing remake, consistent with the product docs

**Status: DRAFT for Basel (2026-12-11).** Nothing built. Not for web 0.14.0; ships with a later web release on Basel's command.
Arabic below is a draft until Basel or a native reviewer approves it (`docs/i18n/arabic-copy.md`).

## 1. Source-of-truth check

- Confluence living docs (space MTB3A): index and glossary were last run **2026-12-04** from web 0.9.0 / phone 0.5.0. Several supplements since (12-07 to 12-09) are not folded in. **The housekeeper/scribe run the ticket asks for first has not happened**, so the docs are older than web 0.13.0 / phone 0.8.x and cannot yet be the reference. Run it before the copy is final.
- The landing's chapter, FAQ and pricing claims were checked below against the code and the portal strings (`src/hosted/i18n`), which are newer than the docs.
- Same story as MUT-1667: "You rarely need to log. You just share." (Basel, 2026-12-11), V4 "let your accountant in", bold, 2 to 5 words.

## 2. Gap inventory (landing today)

| # | Where | Finding | Action |
|---|---|---|---|
| 1 | `hero.headline*`, `meta.title` | "Log it before you forget it" leads with **logging**. The decided story leads with **sharing** and the accountant. The phone chapter also says "The phone app is for logging". | Rewrite hero, meta, phone chapter to the share-first story. |
| 2 | `SoonSection`, `soon.bankStatement` | Announces bank and card statements as "Soon". Statements are in the portal (`StatementsPage`, archive, per-row profile, MUT-1358/1493). "Nothing announced that is dark or retired" cuts both ways: a shipped feature must not stay "soon". | Confirm what is released and on which plans; move to a live chapter or drop the strip. Also `mock.import.*` copy. |
| 3 | `ForwardSection` ("Just forward.") | Title only, no body line; gated by `emailReceipts`. Paid plans only. | Keep gated; add the plan chip like Books check ("On paid plans"). Check `email_receipts` is on in production (open item on MUT-1667). |
| 4 | `chapters.receipts` ("Snap the receipt. We read it.") | Promises reading. Prod read baseline 2026-12-02: amount 42%, date 61%. MUT-1667 already dropped "filled in / we read it". | Soften to what is true: "Photo or PDF. Filed." and mention review. |
| 5 | Missing chapters | Not on the landing at all: **documents list** (chips, search, month, bulk send), **To review**, **Without receipt / Without document**, **business customers / Business details**, **support desk ("A human answers", approved)**, voice/Siri. | Decide which earn a chapter (section 3). |
| 6 | Names | Landing says "Books check", "Clients", "profile". In-app and glossary: check «بلا إيصال», «للمراجعة», customers «زبائن» vs accountant's «عملاء» (MUT-1400 glossary), "Income" not "Received" (MUT-1201). | A key-by-key name pass against `src/hosted/i18n/{ar,en,he}.json` and `app_*.arb`, after the housekeeper run. |
| 7 | `accountant` chapter | "Invite them read-only or send a PIN link." Accountant access now also covers inquiries, messages, desk; FEATURES.md says the accountant's desk is **not promoted** (direct channel). | Keep owner side only; reword to the V4 line ("Let your accountant in"). |
| 8 | Hebrew | `landing.json` exists for **ar and en only**; no he. Index says Hebrew landing waits for MUT-689. | Out of scope unless Basel wants it; flag, do not ship half. |
| 9 | `faq.try`, `faq.backup` | "Try it on this device" mode still described; correct per ADR-097/100 (signed-out mode). | Keep; verify wording against the portal string. |
| 10 | `faq.businesses.aStarter`, pricing limits | Plan numbers are data from the plans API; fine. VAT line present (`pricing.vat`). | None. Keep the single VAT line. |
| 11 | Privacy policy copy | Dated 2026-12-10, separate legal track (MUT-732). | Do not touch. |
| 12 | Allocation numbers | FEATURES.md: do not promise. MUT-566 is landing in the next release; the invoice chapter does not mention them. | Keep silent until Basel says. |

## 3. Three directions (wireframes in `mut-1668-landing-wireframes.html`, desktop and phone)

- **A. Share-first.** Hero "Share it. Done." with the share sheet; chapters follow the six store frames (share, ten receipts, forward, what's missing, tax invoice, accountant). Store and landing match one-to-one.
- **B. Accountant-first (V4).** Hero "Let your accountant in." Owner benefit under each chapter; share is chapter 2.
- **C. Owner's month.** Hero is the owed list ("Who paid. Who hasn't."); sharing and the accountant are chapters 2 and 3; support desk closes.

Shared across all three: pricing and Get it sections unchanged; Soon strip removed or replaced; no money totals as hero numbers; sample data invented; minimal copy; one VAT line; plan chip on paid-only features.

## 4. Copy (draft, hero for A)

| Key | ar (draft) | en |
|---|---|---|
| hero line 1 | شاركه. | Share it. |
| hero line 2 | انتهى. | Done. |
| subheadline | لا داعي للكتابة. | Skip the typing. |

The rest waits for Basel's direction pick; then Arabic goes through `arabic-copy-pass`, English through `/slopmonster`.

## 5. QA scenarios (for `qa/features/web/landing.yaml`)

1. Hero shows the chosen headline in Arabic first; switching to English changes it; the primary button opens sign-up or request as before.
2. Every chapter named on the page exists in the product under the same name (a spec reads the landing keys against the portal key list).
3. No "Soon" label for a released feature; the forward and Books check chapters appear only when their flags are on.
4. Prices show once with "These prices do not include VAT".
Existing features in `landing.yaml` (header CTA, press, hover) stay; only chapter/hero specs change.

## 6. Needs Basel

1. Pick A, B or C (or mix).
2. Say whether statements move out of "Soon" now.
3. Hebrew landing: later (recommended) or now.
4. OK to run the housekeeper/scribe now so the copy pass has current docs.
