# MUT-2048 UX: weekly feature guide by mail

epic-ops ux-architect, 2026-12-22. Inputs: `research.md`, `shape.md` (consent decided), ADR-602 d3, ADR-724, the shipped `MailPrefsGroup.tsx`, `MailOffPage.tsx`, phone `mail_prefs_group.dart`, mail frame `layout.ts` / `look.ts`, guide files under `src/content/guides/`.
Wireframes: `wireframes.html` (same folder). Two pickers for Basel: **Settings + mail-off (A / B / C)** and **Mail layout (M1 / M2 / M3)**.
Arabic and Hebrew in this file are **drafts** until `arabic-copy-pass` and Basel (Hebrew until MUT-689).

## 1. Information architecture

### Objects and names

| Object | en | ar (draft) | he (draft) | Where it lives | Glossary |
|---|---|---|---|---|---|
| Marketing email (the ADR-724 consent `marketing_email`) | Marketing email | الرسائل التسويقية | דוא״ל שיווקי | Settings › Notifications › Email (portal You › Notifications; phone Settings › Notifications › Email) | **new row** `marketing-email (P)`; same words as the sign-up box («رسائل تسويقية», "marketing emails", «דוא״ל שיווקי») so the person meets the thing they ticked |
| Product news (monthly mail, gated by the consent) | Product news | أخبار المنتج | חדשות המוצר | in A it is the marketing row's (i); in C its own row | existing row `product-news (P)` |
| Weekly guide (the mail; `mailPrefs.weeklyGuide`) | Weekly guide | الدليل الأسبوعي | המדריך השבועי | under Marketing email (A); a peer row (C); nowhere (B) | **new row** `weekly-guide (P)`, built on `guide (P)` الدليل / מדריך. Not «النشرة» (glossary: Newsletter is an Avoid word) |
| Guide (the content a mail points to) | Guide | الدليل | מדריך | Help › Guides; the mail reuses its `title`, `lead`, `hero` | existing `guide (P)` |
| Mail-off page | (no visible name) | | | `/mail-off?mail=weekly-guide#<token>` | - |

`weeklyGuide` is a `mailPrefs` category (opt-out, default on), never a second consent (shape.md). Effective rule everywhere: **sent = marketing_email yes on file AND weeklyGuide on AND an owner AND the guide has text in the person's language AND a next unused feature exists.**

### Entry points
- **Sunday mail** (the main one, Principle 1 *starts where they already are*): button → the feature.
- **Mail footer** "Stop the weekly guide" → mail-off page; the List-Unsubscribe header (RFC 8058 one-click) turns off `weeklyGuide` with no page.
- **Settings › Notifications › Email** on portal and phone: turn it back on, or off.
- No in-app entry for the guide mail itself (no banner, no badge: Principle 5 *calm*).

### What links to what
Mail button → tagged link on the app's own domain → phone app (universal / app link) or portal → the feature screen. Mail footer → `/mail-off` (portal, public). Mail-off "broken link" → Settings › Notifications (text only, as today).

## 2. Journey

**First Sunday (person: owner, signed up 3 weeks ago, records expenses by hand on the phone, never scanned).**
1. Sun 10:00, Gmail on the phone: inbox row reads «امسح إيصالًا في ثوانٍ» with the guide's lead as preview.
2. Opens: the hello band, the scan picture, the guide's title and one line, one button «مسح إيصال».
3. Taps. The link is on the app's domain, so the phone app opens straight on Capture › Receipt (installed) or the portal opens the same place (not installed / desktop). One tap from mail to camera.
4. Scans a receipt within 7 days → counted as converted for that guide (MUT-2052). Next Sunday's mail skips scanning for good.

**The tenth Sunday.** The mail is the next feature they have not used; features already used are skipped; when the list runs out, mail stops without a goodbye mail (Principle 5).

**Had enough of the weekly mail, keeps monthly news.** Gmail's "Unsubscribe" (header one-click) or the footer link → mail-off page: "Turn off “Weekly guide”?" → one press → "Turned off: Weekly guide" with **Turn it back on** (undo, Principle 3) and **Stop all marketing mail** as a quiet second action.

**Wants nothing promotional at all.** Same page → Stop all marketing mail → "All marketing mail is off" + Turn it back on. Writes `marketing_email` OUT (source `unsubscribe`, surface `email`).

**Changes mind later, at the desk or on the phone.** Settings › Notifications › Email: Marketing email on reveals Weekly guide under it (A). The row says "Unsubscribed" when it was turned off from a mail, and turns back on from the same row (shipped pattern).

## 3. Flows with edges

### F1 Mail → feature (happy path)
1. Tap button → `GET https://<app host>/go/<feature>?m=<mailId>` (path listed in the AASA and Android assetlinks).
2. App installed + signed in → app logs the click (API) and opens the feature. Not installed → portal logs the click, opens the feature (signed in) or sign-in then the feature (signed out; the destination survives sign-in).
3. Feature not on this surface (Receipts by email is portal-only today) → the portal page for it, or on the phone app the guide page with its steps.

Edges:
- **Link scanners** (Outlook Safe Links, Gmail prefetch): only GET counts, HEAD ignored, under 60 s after send marked `prefetch` (research). The person sees nothing.
- **Signed in as someone else** on that device: the feature opens for the signed-in person; the click is still the mail's (the link carries the mail id, not a session).
- **Phone offline** when tapping: the app opens the feature (it works offline where the feature does); the click is queued and sent when back online, or lost. Lost clicks are acceptable (conversion is measured by use, not by click).
- **Guide feature since removed or flag off**: the link falls back to Home. The job never sends a guide whose feature is off (planner).

> Technical note for the planner (decided here, Principle 1): the tagged link must be on the **app's associated domain**, not an API redirect host. iOS does not reliably open a universal link after a redirect from another host, so an API-host redirect would drop people in Safari instead of the app. Today the AASA lists only `/accountant-invite*` and `/owner-invite*` (`server/src/smoke.ts`); MUT-2052 / MUT-2385 add `/go/*`.

### F2 Stop the weekly guide from the mail (footer link)
`/mail-off?mail=weekly-guide#token` → **ask** ("Turn off “Weekly guide”?", one primary button; a press, so a scanner changes nothing) → **off** (Turned off: Weekly guide; Turn it back on; Stop all marketing mail) → optional **all off**.

Edges:
- **Header one-click** (Gmail/Apple Mail "Unsubscribe"): turns `weeklyGuide` off server-side, no page. Settings then shows the row "Unsubscribed".
- **Token broken / expired / account deleted** (404): the shipped broken line: "This link no longer works. You can change it in Settings › Notifications."
- **Already off** (pressed twice, old mail): the press answers off again, same "off" screen; no error (idempotent).
- **Marketing already off** (person stopped all earlier, opens an old guide mail): after the press the server answers `marketing: off`, so the page shows **all off** directly (no Stop all button to press for nothing).
- **Network failure on the press**: the shipped error banner ("Couldn't reach MTB3A…"), the button stays to try again.
- **Signed in as another person on that browser**: irrelevant; the token names the person (shipped).

### F3 Stop all marketing mail (mail-off page)
Press → `marketing_email` OUT (source `unsubscribe`, surface `email`) → "All marketing mail is off" + Turn it back on. Turn it back on writes IN (source `settings`, surface `email`; it is the person's own press on their own link, the same standing as a settings switch) and returns to the "off" screen for the weekly guide (the guide stays off: undo restores exactly what was there).

### F4 Settings (portal and phone)
**A (recommended).** Marketing email switch. On → Weekly guide row unfolds under it (`Unfold`, spring, reduced-motion = fade), with its own switch. Off → the Weekly guide row folds away; its value is kept and comes back with the parent.

Edges:
- **Never answered marketing** (account made by an accountant, the operator or Malafat, MUT-2337): Marketing email reads off, no Weekly guide row. Turning it on records the yes (source `settings`, surface `portal` / `ios` / `android`) and unfolds Weekly guide (on).
- **Turned off from a mail**: the row's sub reads "Unsubscribed" (shipped pattern), switch off.
- **Accountant-only person** (no owner profile): no Weekly guide row (they never get it); Marketing email stays.
- **Save failed** (server error): the switch goes back to the server's value and "Couldn't save. Try again." appears in place under the group (shipped pattern on both apps). In A, a failed parent save also refolds/unfolds the child back.
- **Phone offline**: the same failure line, switch back. No queued write: consent must be recorded when it happens (ADR-724), so it is never replayed later.
- **Two devices**: each reads the server on open; no live push.
- **Guide in the person's language missing** (Scan a receipt has no Hebrew yet): nothing in Settings; the job skips that guide for Hebrew readers until it has text.

**B.** One Marketing email switch. Off stops news, offers and the guide together; the guide mail's one-click also turns Marketing email off. Overrides ADR-602 d3 (own opt-out).
**C.** Two peer rows, Product news and offers / Weekly guide. Either on → yes on file; both off → no on file. Needs Product news back as its own `mailPrefs` category (reverses ADR-724 d6, which folded it into the consent).

## 4. State inventory

| Surface | States and what each shows |
|---|---|
| Portal Email group (A) | loading: hidden (shipped) · marketing on, guide on: two rows, child indented · marketing on, guide off by mail: child sub "Unsubscribed" · marketing on, guide off in settings: child switch off, no sub · marketing off (said no / stopped all / never answered): one row, child folded · accountant-only: parent only · saving: row `busy` · save failed: switch reverted + line under group · (i) open: one line under the row |
| Phone Settings › Email (A) | the same, as `SwitchListTile`s with the email icon; child row indented to the title's start (72), no icon · offline/failed: reverted + red line |
| Mail-off page | ask · off (Turn it back on, Stop all marketing mail) · all off (Turn it back on) · back on · broken link · unreachable (banner, button stays) · busy (spinner in the pressed button) |
| Weekly guide mail | images on · images off (alt text; title, lead and button still read) · dark-mode client (frame stays light: `color-scheme: light only`, ADR-214) · RTL (ar, he; mirrored hero file) · button link copyable under it (ADR-101) |
| Inbox row | subject ≤ 45 chars + preheader (= the guide's lead) |

## 5. Copy deck

Shipped strings reused as they are: group «البريد»/Email/דוא״ל; Unsubscribed (`hosted.mailPrefs.unsubscribed`); Couldn't save (`hosted.reminders.settings.saveFailed`); the mail-off category copy `hosted.mailCategory.*` with `{kind}`; unreachable banner; Privacy; the frame's copy hint.

### Settings
| Key (proposed) | en | ar (draft) | he (draft) |
|---|---|---|---|
| mailPrefs.kind.marketingEmail (A, B) | Marketing email | الرسائل التسويقية | דוא״ל שיווקי |
| mailPrefs.info.marketingEmail (A) (i) | Product news, offers and the weekly guide. Off stops all three. | أخبار المنتج والعروض والدليل الأسبوعي. إيقافها يوقف الثلاثة. | חדשות המוצר, מבצעים והמדריך השבועי. כיבוי עוצר את שלושתם. |
| mailPrefs.info.marketingEmail (B) (i) | Product news, offers and the weekly guide. | أخبار المنتج والعروض والدليل الأسبوعي. | חדשות המוצר, מבצעים והמדריך השבועי. |
| mailPrefs.kind.weeklyGuide | Weekly guide | الدليل الأسبوعي | המדריך השבועי |
| mailPrefs.weeklyGuideSub | Sundays | كل أحد | בימי ראשון |
| mailPrefs.info.weeklyGuide (i) | One feature you haven't used yet, by mail. | ميزة لم تستخدمها بعد، بالبريد. | אפשרות אחת שעוד לא השתמשתם בה, בדוא״ל. |
| mailPrefs.kind.productNewsOffers (C only) | Product news and offers | أخبار المنتج والعروض | חדשות המוצר ומבצעים |
| (C) sub | Once a month (shipped) | مرة في الشهر | פעם בחודש |

### Mail-off page
| Key | en | ar (draft) | he (draft) |
|---|---|---|---|
| ask (shipped `mailCategory.offAsk`, kind = Weekly guide) | Turn off “Weekly guide”? | إيقاف «الدليل الأسبوعي»؟ | לכבות את „המדריך השבועי”? |
| off (shipped `offDone`) | Turned off: Weekly guide | أُوقفت: الدليل الأسبوعي | כובה: המדריך השבועי |
| mailOff.stopAll (new) | Stop all marketing mail | إيقاف كل الرسائل التسويقية | עצירת כל הדוא״ל השיווקי |
| mailOff.allOff (new) | All marketing mail is off. | أُوقفت كل الرسائل التسويقية. | כל הדוא״ל השיווקי כבוי. |
| on again (shipped `onButton`) | Turn it back on | أعِدها | הפעלה מחדש |
| (B) ask | Turn off “Marketing email”? | إيقاف «الرسائل التسويقية»؟ | לכבות את „דוא״ל שיווקי”? |

### The mail (new: subjects and buttons only; title, lead and hero come from the guide file)
| Guide | Subject en | Subject ar (draft) | Subject he (draft) | Button en | ar (draft) | he (draft) |
|---|---|---|---|---|---|---|
| scan-a-receipt | Scan a receipt in seconds | امسح إيصالًا في ثوانٍ | (no he guide yet: skipped) | Scan a receipt | مسح إيصال | - |
| receipts-by-email | Forward receipts instead of typing them | أعِد توجيه الإيصالات بدل كتابتها | העבירו קבלות במקום להקליד | Get your receipts address | عنوان الإيصالات | כתובת הקבלות |
| issue-first-invoice | Issue your first invoice from MTB3A | أصدِر أول فاتورة من متابعة | הפקת החשבונית הראשונה ב-MTB3A | Issue a document | إصدار مستند | הפקת מסמך |
| footer | Sent to {email} · Privacy · Stop the weekly guide | أُرسلت إلى {email} · الخصوصية · إيقاف الدليل الأسبوعي | נשלחה אל {email} · פרטיות · הפסקת המדריך השבועי | | | |

Preheader = the guide's `lead`. No «פרסומת» / «إعلان» / "promotional" wording in subject or body (ADR-602 d1); the frame's `PROMOTIONAL` footer line is therefore **not** used for this mail (planner: confirm `sender` handling with ADR-602, it is outside the UX).
Subject rule: a verb and what they get, ≤ 45 characters, no emoji, no "!" (research).
English subject 2 is 39 characters; all fit.

## 6. Decisions

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | **Settings: A, nested.** Marketing email is the one consent; Weekly guide sits under it and only exists while it is on. The screen mirrors the rule (guide needs the yes), so no state is ever shown that can't happen (a guide "on" while marketing is off). | 3 Fewest decisions; 8 Says only what's needed; Apple *Familiarity* (iOS hides dependent settings under a parent switch) | Wave: per-type off + one clear stop-all; avoids the QuickBooks many-row trap |
| D2 | The parent row is named **Marketing email**, the words of the sign-up box, not "Product news". What's inside goes behind its (i). | 7/8; Familiarity | MUT-2316 consent wording |
| D3 | Child folds away rather than showing disabled. A disabled row a person can't act on is noise; its value is remembered. | 5 Calm; 3 progressive disclosure; 6 Feels physical (the `Unfold` spring) | iOS Settings |
| D4 | Mail-off: weekly guide off first, **Stop all marketing mail** as the quiet second action, never a list of checkboxes. | 3; 5 | Wave; Duolingo per-type unsubscribe |
| D5 | Undo by **Turn it back on**, no "are you sure". | 3 | shipped mail-off pattern |
| D6 | **Mail: M1**, one picture, one line, one button. | 8; 1 (the button is the next step); Apple *Simplicity* | Duolingo, Notion: one thing per mail |
| D7 | Button names the action in the feature ("Scan a receipt"), not "Learn more". | 8; 1 | Notion, Slack drips |
| D8 | Links on the app's own domain so the phone app opens (not Safari). | 1; 4 | - |
| D9 | No open pixel; the frame stays light in dark clients (shipped ADR-214). | 5 | HEY, Linear |
| D10 | A guide without the person's language is skipped, not sent in another language. | 7 Arabic first (every language as designed) | - |
| D11 | Never-signed-in accounts: skipped in v1 (shape Q3). No UI. | 2 Nothing to set up | - |

### Alternatives (wireframe page)
- **A Nested** (recommended): one consent, one dependent opt-out; the screen can't show an impossible state. Costs one more row; the (i) carries what Marketing email includes.
- **B Folded**: one switch, nothing to understand. Costs the monthly news on every weekly unsubscribe (the weekly mail is the one people tire of first) and overrides ADR-602 d3.
- **C Peers**: two named things, each with its own switch; reads simplest in a list. Costs a hidden rule (the consent is the OR of two rows; turning both off records a legal "no" the person never saw as such) and reverses ADR-724 d6.
- **M1 Guide card** (recommended): fastest to read on a phone, one decision. Needs PNG exports of the guide heroes for mail (the SVGs exist; build step, not new art).
- **M2 Steps**: teaches inside the mail; costs length (3 to 4 steps), step text that names screens out of context, and fewer reasons to tap.
- **M3 Text only**: lightest, never broken by blocked images; costs the warmth the mail kit was made for (MUT-466) and looks like a service mail.

## 7. Memory-rule check
- Minimal copy / no explainer: the only lines beyond labels are the two (i) helps, required by the 2026-12-18 toggle rule; nothing else explains. Mail body = title + lead (approved guide copy) + button.
- Icons only from the set: email, info, back, chevron only. No new icon. The guide heroes are existing repo art; the mail needs **PNG exports** of them (`[D? still]` only if Basel wants mail-specific art).
- Desktop + phone: every alternative is drawn on portal (desktop width), phone (real size) and mail-off (phone browser).
- **Possible conflict**: B breaks ADR-602 d3 (Basel's own opt-out call) and C reverses ADR-724 d6; both are shown because the brief asked for them, each labelled.
- **Possible conflict**: the Hebrew mail for Scan a receipt cannot be sent (guide has no Hebrew) — skip rule D10, not a copy invention.
