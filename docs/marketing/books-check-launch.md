# Books check: landing, store, help and release-note copy (MUT-1064, epic MUT-1055)

What is wired, what is a draft, and who has to sign it. Nothing here is published: the website, the store and the help
centre change only on Basel's command (Netlify deploys and store submissions are his). Copy comes from the signed-off
deck, `.claude/designs/mut-1055/copy-deck.md` (MUT-1056, Done). Positioning rules: owners of established businesses and
people keeping personal books; never "freelancers"; no "audit", "compliance", "reconciliation" claim.

## Status at a glance

| Piece | State | Needs |
|---|---|---|
| Landing block (en, ar) | **Built, off.** Shows only while `GET /v1/self-service` says `booksCheck: true` (`BOOKS_CHECK` with `BOOKS_CHECK_PUBLIC`, Terraform `books_check` and `books_check_public`). The feature can run for testers while the website says nothing. Signed lines only, the delivered hero art (D1, MUT-1058) with its right-to-left and dark twins. | Nothing to sign. Ships with the web release, appears by itself when Basel applies `books_check_public`. |
| Landing in Hebrew | **Not shipped.** The website carries Arabic and English; Hebrew waits for MUT-686 and MUT-689. | Hebrew lines are below for the author. |
| Store listing line and screenshot slide | **Drafts below.** Art delivered (store crop, D1). The slide needs a real device capture. | English accepted or changed by Basel; ar and he by a native-briefed author; the capture from the phone flow `ios.receipts.books-check`. |
| Help-centre guide (en, ar) | **Drafted** as `src/content/guide-drafts/books-check-after-upload.json`, not live. | Art from Claude Design (brief beside it); Basel's sign-off; promotion (below). |
| Confluence guide page | **Housekeeper's job**, not done here. | See "What the housekeeper must publish". |
| Release notes (ar, en, he) | **Drafted below** for the release scribe. | The scribe, at the release that turns the feature on. |
| PostHog dashboard | **Spec only**: `docs/analytics/books-check-dashboard.md`. | Basel builds it (stage 1 of the rollout). |
| Usability test | **Script ready**: `docs/operations/books-check-usability-test.md`. | Basel runs it with 5 people. |

Deviation from the deck: the deck says the landing section ships `soon` until the release. The block has no `soon`
state: it is hidden until it is published, because Basel's rule for this ticket is "hidden until it is on for everyone"
and a Soon chip would announce a feature before testers have used it.

## 1. Landing (built)

| | en | ar |
|---|---|---|
| Kicker (the name) | Books check | فحص الدفاتر |
| Plan chip | On paid plans | في برامج الاشتراك المدفوعة |
| Headline | Accountant-ready the first time | جاهز للمحاسب من المرة الأولى |
| Promise line | Every receipt on its expense. Nothing twice. | كل إيصال على مصروفه، ولا شيء مرتين. |
| What it finds (four labels) | Copies · Receipts for recorded expenses · Expenses with no receipt · Small differences | نسخ مكررة · إيصالات لمصاريف مسجّلة · مصاريف بلا إيصال · فروق صغيرة |

No button, no supporting sentence: the block says what it is and what it finds. It sits after the receipts chapters.

## 2. Marketing slots: drafts, not signed off

English drafts are for Basel to accept or change. **Arabic and Hebrew are written fresh by a native-briefed author, never
translated from the English**; the "starting point" column offers the deck's signed-off lines only so the author has the
product's own words.

| Slot | en draft | ar and he | Starting point (signed off, in the deck) |
|---|---|---|---|
| Store listing line (description) | After a batch of receipts, Books check finds copies and receipts for expenses you already recorded. Fix them from one list. | needs an author | the release-note line below |
| Store subtitle line (the promise) | Every receipt on its expense. Nothing twice. | needs an author | ar «كل إيصال على مصروفه، ولا شيء مرتين.» · he «כל קבלה על ההוצאה שלה. שום דבר לא פעמיים.» |
| Store screenshot, caption | Books in order before the accountant | needs an author | ar «الدفاتر مرتّبة قبل المحاسب» · he «ספרים מסודרים לפני רואה החשבון» |
| Store "What's new" | Books check: fix copies and receipts for recorded expenses from one list, with Undo. | needs an author | |
| Landing hero umbrella | none: the block is a chapter, not a hero line | | |
| Help page title | Check your books after a batch upload | needs an author | the guide draft |

Rules for whoever writes the Arabic and Hebrew: formal MSA, never dialect; dates in Levantine months; Hebrew formal and
gender-neutral; the brand is «متابعة» in Arabic sentences and MTB3A in English and Hebrew; the plan word is «برنامج
الاشتراك» / "plan" / «מסלול»; **never** تدقيق, مراجعة الحسابات, مصالحة, ביקורת, audit, compliance; "firm" means any
business; no claim that a checked book is accountant-approved.

## 3. Store screenshot slide

- **Art:** `assets/illustrations/source/books-check-hero-store(-rtl)(-dark).svg`, viewBox 536x482 (10:9), for the 1000x900 art
  area of the screenshot deck.
- **Slot:** caption (above); the device area holds a capture of the report on QA iPhone, with the Fix {n} exact bar showing.
- **The capture** comes from the phone release-QA flow `ios.receipts.books-check` (MUT-1063), in Arabic and English, and
  Hebrew from the `he` locale pass. Nothing is captured by this ticket.
- **Where it goes:** `mutaba3a-flutter/mutaba3a/screenshots/src/app/page.tsx` (add one `CopyId` and its `SLIDES` entry),
  exported to `ios/fastlane/screenshots`; listing text in `ios/fastlane/metadata/{en-GB,ar-SA}` and the Android
  equivalent; `make metadata-check` verifies offline. It is the phone release's change. **The phone repo is not edited
  from this ticket** (its builders are in flight, and the store changes only with a release).
- **The phone release that carries it:** the Books check merged to the phone after `v0.6.0+31` (MUT-1063 is not in the
  0.6.0 tag), so the first phone release after 0.6.0.

## 4. Help centre

Draft guide: `src/content/guide-drafts/books-check-after-upload.json`, "Check your books after a batch upload"
(ar, en; surfaces portal, phone, web; no plan numbers, no explainer sentences; steps quote the shipped labels).
Art brief for Claude Design: `src/content/guide-drafts/books-check-after-upload-art-brief.md`.

**Promoting it** (after sign-off and art), per `src/content/guide-drafts/README.md`: `git mv` it to `src/content/guides/`;
add `books_check_after_upload` to the `guide` enum of `guide_opened` and `guide_finished` in `docs/analytics/events.json`
(bump the contract past 2.40.0, pin the hash, copy it to the Flutter repo); add its id to `GUIDE_CLUSTERS` in
`src/content/help/guidePages.ts`; the phone bundle (MUT-677) picks the phone surface up.

### What the housekeeper must publish (Confluence MTB3A, barmajiyat.atlassian.net)

Not done here: Confluence is the housekeeper's.

1. **Guide page "Check your books after a batch upload"** (ar and en; Hebrew after MUT-689) as a child of
   `guides` > `scan-receipt` (34177026), with screenshots from the release-QA flows `portal.books-check.*` and
   `ios.receipts.books-check`: the banner after a batch, the report, Fix {n} exact with its toast and Undo, a row's action
   and Dismiss, the dismissed list with Restore, and the free-plan teaser.
2. **Store** (33783810): the listing line, subtitle line, caption and "What's new" from §2 once Basel has accepted them.
3. **Copy bank** (34045954): the deck's §2 lines (headline, promise, four finds, chip, release-note line) in all three
   languages, and the never-list above.
4. **Glossary:** «فحص الدفاتر» / Books check / «בדיקת הספרים»; exact vs possible («تامة» / «محتملة»); the dismissed list.

## 5. Release notes (draft for the release scribe)

The release that turns `books_check` on carries web, API and, with the phone release, the phone. Lines in the shape of
`release-notes.json` (en, ar; he when the notes carry it):

| | Line |
|---|---|
| en | Books check: after a batch of receipts, it finds copies and receipts for expenses you already recorded. Fix them from one list. |
| ar | فحص الدفاتر: بعد رفع دفعة من الإيصالات، يجد النسخ المكررة والإيصالات التي تخص مصاريف مسجّلة، وتصحّحها من قائمة واحدة. |
| he | בדיקת הספרים: אחרי העלאת קבוצת קבלות, הבדיקה מוצאת כפילויות וקבלות להוצאות שכבר נרשמו. התיקון נעשה מרשימה אחת. |

Second line, for the web notes only:

| | Line |
|---|---|
| en | Fix all the exact matches at once, and Undo them together. |
| ar | صحّح كل المطابقات التامة دفعة واحدة، وتراجع عنها معًا. |
| he | תיקון כל ההתאמות המדויקות בבת אחת, וביטול שלהן יחד. |

The lines are the deck's signed release-note line plus one that restates Fix all and Undo in the app's words. They
name no plan limit and no audit claim. Free plans see counts and the teaser; the notes do not promise more.
