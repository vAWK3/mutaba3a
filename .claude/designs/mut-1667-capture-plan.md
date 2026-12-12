# MUT-1667: capture plan (2026-12-11)

Story and captions are decided (Jira comments 16955, 16962; set A in `mut-1667-caption-variations.md`). This is the build plan. Nothing captured yet.

## What exists
- Store frames today: `screenshots/ios/6.9-iphone/{ar,en}` (capture, fx, profiles, recent, reports, share) and `screenshots/ios/13-ipad/{ar,en}` (01_capture, 02_capture_category_picker, 03_target_picker, 04_recent, 05_settings_profiles, ...). Old story (logging, FX, profiles), none of set A.
- Generator: `make screenshots MINI_CRM_SERVER_DIR=../mini-crm/server` -> `scripts/capture_screenshots.sh` -> `integration_test/screenshots_test.dart` (one build, locale switched in-app, QA iPhone then QA iPad). Frames come from the real app, so only the framing/caption layer in `screenshots/` (Next.js) is new.

## Frame map (set A) to screens and sources
| # | Caption (ar / en) | Screen | Source of the still |
|---|---|---|---|
| 1 | شاركه. انتهى. / Share it. Done. | System share sheet with MTB3A | Not drivable by integration_test (OS sheet). Compose: share-kind step screen from `share_file_router.dart` + a drawn sheet, or a manual simulator capture. **Check App Store / Play rules on showing the system sheet first (open item).** |
| 2 | 10 إيصالات... / Ten receipts, one share. | Shared receipts review, several files | `share.yaml` QA flow; seed 10 files |
| 3 | حوّله بالبريد... / Forward the email. Filed. | Receipts by email sheet | `receipts.yaml` flow; paid-plan profile; label as paid |
| 4 | النواقص أمامك. / See what's missing. | «بلا إيصال» list | `expenses.yaml` / `receipts.yaml` flow |
| 5 | فاتورة ضريبية... / Tax invoice, sent from your phone. | Issued document, sent | `issuing.yaml` flow; **needs MUT-566 allocation number on the build** |
| 6 | محاسبك يراه فورًا. / Your accountant sees it too. | Accountant access | `account.yaml` / accountant share flow |
iPad: frames 1, 4, 5 (3 frames).

## Steps
1. Add a `qaStill('<frame-id>')` step (writes a PNG per locale and device into `screenshots/out/`) at the end state of each flow above, reusing the existing flow seeds, so a QA run yields the stills (by-product of QA, per Basel).
2. Extend the `screenshots/` Next.js generator: set-A frame list, ar/en captions, subtitle; output the **existing file names and folders** so uploads replace.
3. Run on QA iPhone, then QA iPad (shared devices only; at most 2 booted; queue via `release-qa --wait`).
4. `make metadata-check`; Basel reviews the set; upload with the phone release after 0.9.0.

## Blocked on
- A build that includes MUT-566 (frame 5) and has `email_receipts` on in the seed (frame 3). Both ship with the next release's build, which is when the QA recordings exist; capturing earlier would show a UI that is about to change.
- Basel / native reviewer approval of the Arabic captions.
- Share-sheet store-rules check (frames 1 and 2).
- Hebrew storefront: later.
