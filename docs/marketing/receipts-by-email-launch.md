# Receipts by email: landing, store and release-note copy (MUT-1080, epic MUT-1067)

What is wired, what is a draft, and who has to sign it. Nothing here is published: the website and the store change only
on Basel's command (Netlify deploys and store submissions are his).

## Status at a glance

| Piece | State | Needs |
|---|---|---|
| Landing block "Just forward." (en, ar) | **Built, off.** Shows only while `GET /v1/self-service` says `emailReceipts: true` (launch stage 3), so shipping the website earlier advertises nothing. Carries only the copy deck's signed-off line and the address. | Nothing to sign. Ships with the web release; appears by itself at stage 3. |
| Landing art D4 (still) and D5 (motion) | **Wired** in the block (`ForwardScene`): 1600x1000 on desktop, 800x800 on phones, composed right to left for Arabic, brand tokens for dark mode, 3 loops then still, no motion under reduced motion. | Basel's look at the QA screenshots `just-forward-en`, `just-forward-ar`, `just-forward-ar-375`. |
| Landing hero umbrella line, supporting line | **Not shipped.** Drafts below. | A native-briefed author for ar and he; Basel's yes. |
| Store screenshot (D6) | **Art delivered, slide not built.** The frame needs the caption (below) and a real device capture. | Caption sign-off; the capture comes from the phone QA flow `ios.receipts.email-in` (MUT-1076). |
| Store "What's new" and listing line | **Drafts below.** | Release scribe at the phone release; native-briefed author for ar. |
| Privacy policy paragraph (en, ar) | **Restored** in the policy with `receipts@mtb3a.cloud`, "Last updated" 6 December 2026. | Basel's approval of the address change (see the release checklist). |

## 1. Landing

Shown (signed off in the copy deck, §1 `emailInFeatureLine`):

| | en | ar |
|---|---|---|
| Title | Just forward. | أعِد توجيهها، والباقي علينا. |
| Address (always left to right) | receipts@mtb3a.cloud | receipts@mtb3a.cloud |

No eyebrow, no supporting sentence, no button: the block says one thing. Hebrew is not on the website (the site carries
Arabic and English; Hebrew waits for MUT-686).

## 2. Marketing slots (copy deck §11): drafts, not signed off

English drafts are for Basel to accept or change. **Arabic and Hebrew are written fresh by a native-briefed author, never
translated from the English** (plan rule 10); the lines in the "starting point" column are the in-app strings that are
already signed off, offered only so the author has the product's own words next to the brief.

| Slot | en draft | ar and he | Starting point (signed off, in-app) |
|---|---|---|---|
| Landing hero (umbrella) | Paid. Filed. Done. | needs an author | ar «ادفع أينما شئت، ونحن نتابع.» · he «שילמתם? זה כבר בספרים.» (the deck's picks, not signed off) |
| Landing feature, supporting line | Forward a receipt email. It lands in To review. | needs an author | ar «يصل إلى «للمراجعة».» · he «מגיע ל«לבדיקה».» |
| Store screenshot, eyebrow | Receipts by email | needs an author | ar «الإيصالات بالبريد» · he «קבלות במייל» |
| Store screenshot, headline (2-3 lines) | Just forward. | needs an author | ar «أعِد توجيهها، والباقي علينا.» · he «פשוט מעבירים.» |
| Store screenshot, subtitle | It lands in To review. | needs an author | as the supporting line |
| Store "What's new" | Forward your receipt emails to MTB3A. They land in To review, ready to file. | needs an author | |
| Store description, one added line | Forward a purchase email and the receipt is waiting in To review. | needs an author | |
| Help page title (MUT-1079) | Forward receipts by email | needs an author | must not claim tax validity |

Rules for whoever writes the Arabic and Hebrew: formal MSA, never dialect, and dates in Levantine months («1 كانون
الثاني»); Hebrew is formal and gender-neutral; the brand is «متابعة» in Arabic sentences and MTB3A in English and Hebrew;
"filed" means *approved*, so an email never "registers" (the deck's «مُسجَّل» rule); no claim that an emailed receipt is a
valid tax document.

## 3. Store screenshot D6

- **Sizes:** iPhone 1206x2622 (ar, en, he) and iPad 2064x2752 (ar, en), exactly the Claude Design frames
  (`MUT-1067-receipts-by-email/results/canvas/project/D6*.dc.html`). The scene behind the caption is `ForwardScene`'s
  composition `d6-phone` / `d6-ipad` (the shop envelope in flight at the start edge, the receipt stack at the end edge);
  only `d4-wide` and `d4-square` are ported to the website today, so the store slide takes the other two layouts from
  the design file when the deck is built.
- **Slots:** eyebrow, headline, subtitle (above); the device area holds a capture of the Receipts strip with the
  "Receipts by email" sheet open (iPhone screen area 876 wide, 1600+ tall, bleeding off the bottom).
- **The capture** is recorded by the phone QA flow `ios.receipts.email-in` on QA iPhone (and QA iPad for the iPad
  frames), in Arabic and English; Hebrew from the `he` locale pass. No capture is made for this ticket.
- **Where the slide goes:** `mutaba3a-flutter/mutaba3a/screenshots/src/app/page.tsx` (the Next.js deck: add one
  `CopyId` and its `SLIDES` entry), exported to `ios/fastlane/screenshots`; the listing text lives in
  `ios/fastlane/metadata/{en-GB,ar-SA}` and the Android equivalent. `make metadata-check` verifies them offline. It is
  the phone release's change, after the caption is signed off and MUT-1076 is on a build; the phone repo has its own
  builders in flight, so it is not edited from this ticket.

## 4. Release notes

The release scribe drafts them from what reaches Done: web (the receipts strip and sheet, the email icon on receipts,
the privacy paragraph), API (the intake and its jobs) and the phone. They carry no marketing line before stage 3.
