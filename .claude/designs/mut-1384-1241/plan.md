# MUT-1384 (S1c portal) and MUT-1241 (S2 phone): Ask for help, Your questions, the thread

epic-ops planner, 2026-12-08. Epic MUT-1238. Planning only. Jira is the source of truth; this is the long form.

Inputs: epic Shape and Basel's answers (comment 2026-12-07 23:10: **Model 2**, layout **A · Help page**, list name **أسئلتك · Your questions · השאלות שלך**, Claude Design D1–D3 "Use these"); `.claude/designs/mut-1238/` (plan D1–D17, ux.md copy deck); ADR-470/471 (mac-main), ADR-476 (`feature/mut-1374-support-mail`), ADR-477 (`feature/mut-1242-support-reply-mail`); `server/src/routes/support.ts` + `support-schemas.ts` (MUT-1240, merged 3362ce901); nav-shell plan `plan/nav-shell` d8f2528bd (read only: "You › Help, unchanged; ships regardless"); moments comments on both tickets (2026-12-07); `research.md` in this folder.

**Wireframes:** `wireframes.html` here, published at https://claude.ai/artifact/TFCV7xPQEuUJrJPLggiFad (alternatives 1, 2, 3; **2 picked**; ar/en/he; light/dark; states).

## 1. Problem

The API, mail and reply-by-email are built (MUT-1240 merged; MUT-1374 and MUT-1242 on branches), and they're switched off. Nobody can ask yet: the portal's You › Help (MUT-1389) shows only guides, the guide's «Need help?» is a `mailto:`, and the phone's Account › Help shows only guides. A person stuck on a screen still writes an email with no context and can't see whether anyone answered. S1c is part of the launch cut; S2 follows in the iPhone release after it.

## 2. Decided

Fixed before this plan: help belongs to the person (You island / Account), Your questions lives under You › Help, Ask is a drawer (portal) or a sheet (phone), the reply name is the team («دعم MTB3A», ADR-470 §10; the moments comment's «ردّت سارة» is superseded), D1 `help`/`help-ar`, D2 `support-sent(-rtl)`, D3 motion, haptics as in the moments comments.

**Basel's picks, 2026-12-08** (Epic Inbox mut-1384-1208105342, mut-1241-1208105346):
- **Q1 = alternative 2, "Ask on the page".** You › Help plus «اطلب المساعدة» on error banners and the guide's «تحتاج مساعدة؟». Ask and the thread are URL-keyed drawers (`?ask`, `?thread=`) over the current page; `/support/{id}` opens Home with the thread; the failed request's id is attached.
- **Q2 = signed-out phone shows the support mail address in v1.** No in-app signed-out Ask on the phone.
- **Q3 = the error-banner door only on load errors and record-drawer save failures.**

The other alternatives are in the Appendix for the record.

## 3. Acceptance criteria

### MUT-1384 (S1c, portal, `src/hosted`), Size M, Build sonnet, Flag `SUPPORT_DESK_ENABLED` (server)

1. **Shown only with the desk on:** everything below appears only when `/v1/me` features include `support`. Without it, You › Help is Guides only (today), the guide's «Need help?» stays a `mailto:`, and error banners carry no Ask.
2. **You › Help** (`YouHelp.tsx`): a row «اطلب المساعدة» with the `help`/`help-ar` icon (D1, picked by language, never mirrored), then «أسئلتك» (only when the person has at least one thread), then «الأدلة». No empty-state sentence.
3. **Ask drawer** opens by URL key `?ask` (value: the door, `help | guide | error`) over the current page, via `Drawer` (drawer-first). Step 1: «عن شو بدك تسأل؟» and the eight categories in the server's order, one tap each. Step 2: the category as a chip (tap returns to step 1), the message field (autofocus, 1–5,000 characters, plain text), the context line, Send. Back returns to step 1; ✕/Escape/overlay close and keep the draft.
4. **Context line** «مرفق: الشاشة والخطة ورقم الإصدار» (from a guide: «مرفق: الدليل والشاشة…»; from an error: «…الشاشة والخطأ…»). Tapping it shows the exact values (screen name, plan, version, the error's request id). «إزالة» sends `context: null` and the line reads «لا شيء مرفق · تراجع». No confirm.
5. **Context pack built in the client** (`src/hosted/support/contextPack.ts`, pure): `platform: 'web'`, `appVersion` (build version), `route` = the **route pattern** (`/p/$profileId/expenses`, never ids or query), `screen` = the section key, `lastRequestIds` = up to 5 from a ring buffer fed by `ApiError.requestId`, `lastErrorId` = Sentry `lastEventId()` through the telemetry gate (lazy; empty when Sentry is off), `guideId` from the guide door. From You › Help the screen is the island's `?back=` page. `profileId` = the open profile when there is one. Plan and locale are the server's.
6. **Draft kept** per device in `localStorage` (try/catch) until sent; restored on reopen.
7. **Send** `POST /v1/support/threads` with an Idempotency-Key reused on retry. Sending state on the button; the drawer stays.
8. **Received** (on 201): D2 (`support-sent`, `-rtl` for ar and he) plays D3 once (≤ 600 ms; form out 0–150 ms linear, Received in from 100 ms; reduced motion: 150 ms cross-fade, D2 still), «وصلتنا رسالتك», «الرد حتى {when}» from `replyBy` (24-hour, Asia/Jerusalem, `getLocale`: «اليوم 16:00», «بكرا 13:00», «الثلاثاء 13:00», «2 كانون الأول 13:00» past a week), buttons «أسئلتك» and «تم». No promise sentence ("one working day" stays out until S0, MUT-1239).
9. **Errors:** offline → «لم تُرسل. أنت غير متصل.» + «أعد المحاولة», draft kept; 5xx → «لم تُرسل.» + Retry; 429 → «رسائل كثيرة. حاول الساعة {time}» from Retry-After; 422 → the field's message. Banner at the top of the drawer body (DESIGN.md banner rule, `error`/`offline` icons).
10. **Doors:** (a) You › Help row; (b) `GuideDrawer` «تحتاج مساعدة؟» opens `?ask=guide` with that guide's id and «كيف أعمل…» preselected, › returns to the guide; (c) the shared error banner gains an optional «اطلب المساعدة» action, turned on for `QueryView` load errors and the save-failure banners of the record drawers (income, expense, receipt, document), carrying that error's request id.
11. **Your questions** (`GET /v1/support/threads`, keyset pages of 20, "more" row): row = category label, preview (one line), state words («ردّ دعم MTB3A» when `unread` or the last message is staff; «الرد حتى {when}» while open; «مغلقة»), date (time today, «أمس», then «5 كانون الأول»). Unread rows bold with a dot. Loading: 3 skeleton rows. Load error: banner + Retry.
12. **Thread drawer** `?thread=<id>` over the current page: title = category, byline «{category} · من {screen}», bubbles (person at reading start, team at the other side, labelled «دعم MTB3A» or the staff name when `staffName` is set), system message `attachment_dropped` worded in i18n (ADR-477 §5), the reply-by line while open, composer at the bottom (`POST …/messages`, Idempotency-Key). Closed: composer → «اسأل من جديد» (opens `?ask` with the same category; 200 ms cross-fade). Opening calls `POST …/seen` once.
13. **Reply while open:** refetch on window focus and every 60 s while the drawer is open; the new bubble rises 8 px and fades in (250 ms), its fill eases from lavender over 1200 ms; no toast.
14. **Reply dot:** `YouIsland attention` (prop exists) and a dot on the Help tab when any thread is `unread` (source: `supportUnread` on /v1/me, MUT-1464). Appears 200 ms settle, once; clears with a 150 ms fade on `seen`. No count, no tab-title or favicon change.
15. **Route `/support/$threadId`** (ADR-476 §9): signed in → the last open profile's Home with `?thread=<id>` (no profile → `/you/help?thread=`); unknown or someone else's id → Your questions with nothing open; signed out → sign-in, then back here.
16. **Signed out** (local mode and `/sign-in`): «اطلب المساعدة» on the sign-in page and on local-mode You › Help opens the same drawer with «بريدك الإلكتروني» (required, inline validation), the Turnstile widget (action `support`), and a context line of language and version only; posts to `POST /v1/support/public` **over the network** (never the local Hono app, ADR-470 §8). Received adds «بالبريد إلى {email}» and has no «أسئلتك» button. No Your questions.
17. **ar (default, RTL), en, he**; light and dark; 24-hour; Levantine months; chevrons and back mirror in RTL, `help` vs `help-ar` by language.
18. **Telemetry** through `portalAnalytics.ts` and the telemetry gate: `support_ask_opened {door}`, `support_message_sent {door, category, has_context}`, `support_reply_seen`. Never text, email or ids.
19. **Icons:** only from `assets/icons/source` (help, help-ar, chevron, back, close, error, offline). No new icon.

QA (`qa/features/portal/support.yaml`, `qa/specs/portal/support.spec.ts`, tag `@portal.support.<id>`):
- `ask-from-help` (core: no): You › Help → Ask → Money looks wrong → type → Send → Received shows a reply-by time.
- `ask-from-error`: force a list load error → «اطلب المساعدة» → the drawer opens over the same page → context details show the request id → Send.
- `ask-from-guide`: open a guide → «تحتاج مساعدة؟» → «كيف أعمل…» preselected → back returns to the guide.
- `remove-context`: Remove → «لا شيء مرفق» → Send → the request body has `context: null` (route intercept).
- `see-reply`: seed a staff reply (operator API in the QA server) → dot on the island → You › Help → bold row → thread shows «دعم MTB3A» → dot gone.
- `reply-and-reopen`: closed thread → «اسأل من جديد» → Ask with the same category.
- `mail-link`: open `/support/<id>` → Home with the thread drawer.
- `signed-out`: `/sign-in` → Ask → email + Turnstile (test key) → Received «بالبريد إلى…».
- `desk-off`: `support` off → You › Help shows Guides only; guide link is mail.
- `rtl`: each of the above runs in ar by default; one en and one he pass of `ask-from-help`.
Paths: `src/hosted/support/**`, `src/hosted/pages/you/YouHelp.tsx`, `src/hosted/components/GuideDrawer.tsx`, the banner, `router.tsx` (support route).

### MUT-1241 (S2, Flutter `mutaba3a-flutter/mutaba3a`), Size M, Build sonnet

1. **Shown only with `support`** in `/v1/me` features; otherwise Help is Guides only (today).
2. **Account › Help** (`help_screen.dart`): «اطلب المساعدة» (filled row with `MHelpIcon`, D1), «أسئلتك» (only with ≥ 1 thread), «الأدلة» (today's group).
3. **Ask sheet** (`showAskSheet(context, ref, {door, guideId, category})`) rises from its trigger; step 1 categories, step 2 chip + field + context line + Send, as the portal (AC 3–4). Swipe down keeps the draft (`shared_preferences`).
4. **Doors:** Help row; the guide sheet's «Need help?» (MUT-677 bundle) with the guide attached; the error banners of Receipts, Recent and the record sheets get «اطلب المساعدة» carrying the failed call's request id.
5. **Context pack** (`lib/domain/support/context_pack.dart`, pure): `platform: ios|android`, `appVersion` (`package_info`), `route` = the go_router location pattern, `screen` = route name, `lastRequestIds` from `ApiClient` errors (≤ 5), `lastErrorId` = Sentry's last event id through `telemetry_gate.dart` (empty when off), `guideId`. Request also sends `channel`.
6. **Send** `POST /v1/support/threads` via `ActionKeys` (same key on retry). Offline: the message goes into the app's outbox; the sheet shows «بانتظار الإرسال» with D2 still (no D3, no haptic); it sends on reconnect with the same key.
7. **Received:** D2 + D3 once (≤ 600 ms), `HapticFeedback.lightImpact()` on its first frame, once. No haptic on Send tap, category tap, Remove/Undo, errors, rate limit, or a queued send. `MediaQuery.disableAnimations`: 150 ms cross-fade, D2 still, haptic stays.
8. **Your questions** list as the portal (AC 11), with the cached last page shown offline under an «غير متصل» line (`offline` icon).
9. **Thread screen** `/capture/account/help/:threadId` (pushed): bubbles, composer, closed → «اسأل من جديد», `seen` on open, queued replies show «بانتظار الإرسال». iPad: list + detail split in Account's split (`account_split.dart`).
10. **Push:** `kind == 'support_reply'` with `threadId` opens the thread (`app.dart` tap handler, beside `accountant_message`). Title/body come from the server (category label, never the text). No in-app banner in the foreground; the dot carries it. Needs MUT-1463.
11. **Reply dot** on the Capture avatar and on the Account › Help row: 200 ms settle in, 150 ms fade out on `seen`, no pulse, no haptic. Source `supportUnread` (MUT-1464), refreshed on app resume and on a `support_reply` push.
12. **Signed out:** no in-app Ask in v1 (Basel, Q2). The sign-in screen shows the support mail address as selectable text with a copy action; no Ask button.
13. ar (default RTL), en, he ARB keys; 375 pt phone (QA iPhone Small) and iPad (QA iPad portrait and landscape); light and dark.
14. Telemetry through `telemetry_gate.dart` / analytics transport: same three events and props as the portal.
15. Icons only from `assets/icons/source` (`help`, `help-ar`, `chevron`, `back`, `close`, `error`, `offline`).

QA (`qa/features/ios/support.yaml`, Flutter integration specs under the repo's release-qa kit): `ask-from-help`, `ask-from-error`, `remove-context`, `offline-queued` (airplane toggle on the sim, then online → sent), `see-reply` (seeded staff reply → dot → thread), `push-opens-thread` (simulated tap payload), `rtl-small` (ar on QA iPhone Small), `ipad-split` (portrait and landscape). Every QA build with `SENTRY_ENABLED=false POSTHOG_ENABLED=false`.

## 4. Flows (alternative 2)

1. **Stuck after an error (portal):** Spent, save fails → banner «لم يُحفظ المصروف. · أعد المحاولة · اطلب المساعدة» → drawer over Spent → topic → message (screen + error attached) → Send → Received → تم → back on Spent as it was.
2. **Ask from You › Help:** island (dot) → You › Help → Ask → … (screen = the island's `?back=` page).
3. **From a guide:** guide drawer → «تحتاج مساعدة؟» → Ask (guide attached, «كيف أعمل…» chosen) → › back to the guide.
4. **Reply arrives:** mail «رد من دعم MTB3A» → link `/support/{id}` → Home + thread drawer; or the island dot → You › Help → bold row → thread drawer; phone push → thread screen.
5. **Answer back:** composer → Send → the thread goes back to «الرد حتى …».
6. **Closed:** «اسأل من جديد» → Ask with the same category.
7. **Signed out:** sign-in page → «اطلب المساعدة» → email + message + Turnstile → Received by email.

## 5. States

| Surface | States |
|---|---|
| Help entry | desk off (Guides only); no questions (Ask + Guides); unread (dot on island/avatar and Help tab/row) |
| Ask topic | default |
| Ask message | empty (Send disabled); draft restored; context attached / details open / removed (Undo); sending; error + Retry; offline (portal: not sent + Retry; phone: queued); rate limited (time); signed out (email, Turnstile pending/failed «فشل التحقق. حاول مرة أخرى») |
| Received | today / tomorrow / weekday / date; signed out «بالبريد إلى…»; phone queued «بانتظار الإرسال» |
| Your questions | loading (3 skeleton rows); list; load error + Retry; phone offline (cached + «غير متصل») |
| Thread | open (reply-by line); replied; reply arrives while open; queued reply (phone); closed («اسأل من جديد»); not found (→ list) ; `attachment_dropped` system line |
| `/support/{id}` | signed in; signed out → sign-in → back; not mine → list |

## 6. API use and server gaps (separate follow-ups, not in these tickets)

Uses: `POST/GET /v1/support/threads`, `GET /v1/support/threads/{id}`, `POST …/{id}/messages`, `POST …/{id}/seen`, `POST /v1/support/public`, `/v1/me` features `support`.

- **G1 → MUT-1463: `support_reply` push is not sent.** `PushKind 'support_reply'` and its copy exist on `feature/mut-1374-support-mail`, but nothing calls it (ports.ts: "S2 sends it"). The operator reply path must call `PushService.notifyUser({kind:'support_reply', vars:{category}, data:{threadId}})` for account requesters, skipping notes. Server, S, sonnet. Blocks MUT-1241 AC 10. After MUT-1374 merges.
- **G2 → MUT-1464: unread signal for the dot.** Today the only source is `unread` per thread in the list. Add `supportUnread: boolean` to `/v1/me` (one indexed `exists` over the person's threads, 404-safe when the desk is off). Server, S, sonnet. Without it the clients fetch the first list page on app start, focus and resume, which works but costs a call per focus. Must land before S1c ships; S1c may start with the list fallback while it builds.
- **G3 console route** `/operator/support/{id}` belongs to MUT-1385 (S1d), not here.
- Phone signed-out ask stays out of v1 (Basel, Q2): no ticket.

No OpenAPI change in S1c or S2 themselves.

## 7. i18n keys

Portal `src/hosted/i18n/{ar,en,he}.json` under `hosted.support.*`; Flutter ARB `support*`. Copy from `mut-1238/ux.md` §6 with these changes: `questions.title` أسئلتك / Your questions / השאלות שלך; `state.replied` ردّ دعم MTB3A / MTB3A support replied / התמיכה של MTB3A השיבה (team name, ADR-470 §10; with `staffName`: «ردّ {name}»); `team` دعم MTB3A / MTB3A support / התמיכה של MTB3A; `context.lineGuide`, `context.lineError` (as the wireframe); `context.detail.{screen,plan,version,error,guide}`; `banner.ask` اطلب المساعدة; `system.attachmentDropped` المرفقات لا تُحفظ مع الرسائل. / Attachments aren't kept. / קבצים מצורפים לא נשמרים.; `when.today|tomorrow|weekday|date`. Hebrew is draft until a Hebrew reader passes it.

## 8. Analytics

Client events only through the gates (ADR-236; `portalAnalytics.ts` web, `telemetry_gate.dart` phone): `support_ask_opened {door: help|guide|error}`, `support_message_sent {door, category, has_context}`, `support_reply_seen`. Server events stay `support_thread_opened/first_reply/closed` (structured logs, ADR-470). No text, email or ids in any.

## 9. Build order and sizes

| # | Ticket | Repo | Size | Build | Depends on |
|---|---|---|---|---|---|
| 1 | MUT-1464 `supportUnread` on /v1/me | mini-crm server | S | sonnet | MUT-1240 (merged) |
| 2 | **MUT-1384** portal Ask, Your questions, thread, `/support/{id}` | mini-crm `src/hosted` | M | sonnet | MUT-1240; MUT-1464 before it ships |
| 3 | MUT-1463 send `support_reply` push | mini-crm server | S | sonnet | MUT-1374 merged |
| 4 | **MUT-1241** phone Help, Ask sheet, thread, push | mutaba3a-flutter | M | sonnet | MUT-1463, MUT-1464 |

1 and 2 can run in parallel (2 starts on the list fallback). MUT-1384 must be merged before `support_desk` is switched on (ADR-476 §9, its mail links). MUT-1241 ships in the iPhone release after the web and server release.

Neither UI ticket touches MUT-1430/1441 files beyond reading `YouIsland`'s `attention` prop (exists) and the Capture avatar; if the shell work moves the avatar, the dot moves with it.

## 10. Icons and Claude Design

Every icon is from the shared set (`assets/icons/source` in both repos): help, help-ar, chevron, back, close, error, offline, expand. D2/D3 are done (picked 2026-12-07). **No Claude Design request** is needed for alternatives 1 or 2. Alternative 3 would use `help`/`help-ar` in headers (same icon), also no request.

## 11. Answered questions

Q1 alternative 2, Q2 mail address on the phone's sign-in screen, Q3 load errors and record-drawer save failures only (§2). Nothing open.

## Appendix: alternatives not picked

| | 1 · Help tab | 2 · Ask on the page (recommended) | 3 · Help drawer |
|---|---|---|---|
| Door from a stuck page | island → You › Help → Ask (the island's `?back=` names the page) | error banner «اطلب المساعدة», guide «تحتاج مساعدة؟», and You › Help | help icon in every page header → Help drawer |
| Thread | drawer over You › Help | URL drawer `?thread=` over any page | pushed inside the Help drawer |
| `/support/{id}` | → `/you/help?thread=` | → profile Home `?thread=` | → Home, Help drawer on the thread |
| Phone | Account › Help, Ask sheet, thread screen | the same + Ask sheet from error banners and guide sheets | help icon in each main app bar |
| Size | portal M, phone M | portal M, phone M | portal L, phone L; waits on MUT-1445 |


- **1 · Help tab:** the only door is You › Help; the screen comes from the island's `?back=`; the thread opens on `/you/help?thread=`. Cheaper by AC 10(c), but cannot attach the failed request.
- **3 · Help drawer:** a help icon in every page header and main app bar opening one Help drawer/sheet (guides for the page, Ask, Your questions, thread inside). L on both; waits for MUT-1445's help pattern; most portal QA flows re-record.
