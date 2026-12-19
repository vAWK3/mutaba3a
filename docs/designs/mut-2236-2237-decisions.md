# MUT-2236 / MUT-2237 / MUT-2244: decisions for Basel

Epic MUT-2232 (pen-test hardening). Written 2026-12-19 on `plan/mut-2236-2237-wireframes`. Pick one answer per line; the recommendation is marked ★. Wireframes: `docs/designs/wireframes/` (open `index.html` or the artifact).

What is already merged on `mac-main` (server only, not released): every MCP call audited (MUT-2235, Done); 50 writes per grant per 24 hours, `RATE_LIMITED` past it (ADR-701); the consent decision takes `scopes` and `acknowledgeUnverified` (ADR-702); Origin check and 30 bad tokens a minute on `/mcp`. What is not built: the consent page's choice and unverified step, the pending-review state, their copy.

Production today (`production.tfvars`): `agent_access_for_all = true`, `mcp_inbox_writes_enabled = true`, `review_inbox = true`. So MCP is live for every account, and To review is on.

## D1. MCP in the pen-test scope (scope-answers Q1)

| Option | Consequence |
|---|---|
| ★ In | Infoguard tests `/oauth` and `/mcp`. MUT-2236 and 2237 must be live by 2027-01-11, so the two UI builds stay on the critical path. A finding here is found by us first, not by a customer. |
| Out | Two UI tickets can slip past the window. The endpoints stay open on production untested; the certificate says MCP was excluded. |

## D2. When the portal sends `acknowledgeUnverified` (MUT-2237)

The merged API refuses to approve an unverified, non-loopback app unless the page sends `acknowledgeUnverified: true`. Today's ConsentPage does not send it. Claude (claude.ai, claude.com) and apps on this computer (Claude Code) are not affected.

| Option | Consequence |
|---|---|
| ★ Ship the new ConsentPage in the same release as the API | Nothing breaks. The release waits for the page (about 2 build days after the pick; the plan's release is around 2026-12-29). |
| API first, page later (accept the interim) | Only a third-party app that is neither Claude nor local fails to connect from the portal until the page ships, with the generic error. Nobody uses one today (you are the only real user). Fail closed, so safe. |
| Hold this part of the API release | Hold back commit 8fc85a7ac at release time. Re-opens the read-only and Origin findings for the window. Not worth it. |

Recommendation: same release; if the page is late, release the API anyway (the second row) and tell Infoguard (scope-answers Q8).

## D3. The read-only choice on the consent page (MUT-2237)

| Option | Consequence |
|---|---|
| ★ Two choices, «يقرأ فقط» / «يقرأ ويضيف»; default Read and add for Claude and apps on this computer, Read only for an unverified app | Claude still files receipts after one consent (ADR-197 D5 kept). A stranger's app starts with the smaller grant. |
| Two choices, Read only always the default | Least privilege. Most people connect Claude read-only without noticing and must reconnect before Claude can add. |
| Read and add always the default | Same as today plus a choice; weakest answer to the finding. |
| Also restrict to chosen profiles (ticket's optional item) | One more control and a server rule on every tool. ★ Not now: agents already reach only owned and co-owned profiles (MUT-436 P1). File as a follow-up if Infoguard asks. |

## D4. Consent wireframe (MUT-2237)

| Option | Consequence |
|---|---|
| A. One card; a tick «بدأت هذا الربط بنفسي» unlocks Allow | Quickest build. The pause is a tick in the same motion as Allow; a tester may call it soft. |
| ★ B. An unverified app gets its own first step («هل بدأت هذا الربط بنفسك؟»), then the usual card | The extra step the ticket asks for, impossible to miss. Claude and local apps never see it. About half a day more than A. |
| C. Read by default, adding is a switch; unverified apps read only | Strictest, but Claude connects read-only by default (see D3) and needs a server rule beyond ADR-702. |

**Picked: B** (Basel typed this in the orchestrator chat, 2026-12-19, relayed by the orchestrator). Built on `feature/mut-2237-consent-b` with D3's ★ choice (Read and add by default for Claude and apps on this computer, Read only for an unverified app). The D8 copy is still a draft until approved on the Review Desk (`docs/i18n/mut-2237-copy-review.md`).

## D5. Pending review for agent-created records (MUT-2236)

What waits: expenses an agent adds to a profile (`add_expense` with a profile) and the receipts it attaches to them. Inbox entries (`file_inbox_entry`) already wait in To review as unsorted entries; no change.

**Where they appear (wireframe)**

| Option | Consequence |
|---|---|
| ★ A. In To review, a group «مصاريف من Claude» with Confirm / Delete per row and «تأكيد الكل»; Home's Needs you shows the count | Reuses the one list for everything before the books (ADR-489), its Home count and its phone twin. Smallest change. |
| B. In Expenses, tinted rows with «للمراجعة», a bar to confirm all | Where the person looks for an expense, but counted and uncounted rows mix; every list, export and the accountant desk must learn the state. Largest change. |
| C. A batch drawer from a Home notice | Fits "file my folder" well, but a second before-the-books list beside To review, and easy to confirm all unread. |

**How approved or rejected**: Confirm puts the record in the books as it is (date, category, supplier) and keeps «أضافها Claude» on it. Delete removes it and its receipt; nothing was ever counted. Editing before Confirm opens the usual expense drawer. Only the person can confirm: from the portal or the phone, never through MCP (no tool may confirm, and a session-only route does it).

**What counts while pending**: nothing. Not in Expenses, totals, Home's This month, reports, VAT, exports, Books check or the accountant's desk.

**If ignored**

| Option | Consequence |
|---|---|
| ★ It waits, with no end date; the Home count stays | Nothing is lost and nothing counts that you never saw. The count is the reminder. |
| Deleted after 30 days | Tidy, but a receipt Claude filed while you were away disappears. Needs copy and a notice. |
| Counted after 7 days | Defeats the control the pen test asks for. Not recommended. |

## D6. Past 50 writes per grant in 24 hours (MUT-2236)

| Option | Consequence |
|---|---|
| ★ Refuse (built): the tool answers `RATE_LIMITED`, Claude tells you, nothing is stored | Simple and fail-closed; the audit shows each refusal. With D5 a planted instruction can at most fill To review with 50 rows a day. |
| Queue the extra writes for tomorrow | Holds content on the server from a model that may be under a planted instruction; needs a queue, expiry and UI. No gain once D5 exists. |
| Change the number | Optional env `MCP_WRITES_PER_GRANT_PER_DAY` without a code change; 50 stays unless you say. |

## D7. Optional two-step sign-in and the other MUT-2244 questions

Two-step sign-in (authenticator app or emailed code, ADR-274) exists and is optional; the issuing gate (`two_factor_issuing_gate_enabled`) is off.

| Question | Options | ★ |
|---|---|---|
| A nudge for owners and bookkeepers | (a) none, stays optional; (b) one dismissible notice on Home and a You › Account row «الدخول بخطوتين» until on; (c) required for owners of issuing profiles by turning on the issuing gate | ★ (b) now, (c) once the Tax Authority approvals ship. (c) now locks issuing for anyone without it the day it turns on. |
| Passkey and emailed code during the 15-minute password lock | (a) they keep working; (b) everything locks | ★ (a): the lock guards against guessing a password; a passkey cannot be guessed, and a locked owner can still get in. |
| security.txt on the website | needs a mailbox | ★ `security@brmajiyat.com` forwarded to you; then one build step writes it. |

The answers go in `docs/operations/pen-test/scope-answers.md` Q8.

## D8. Copy for approval (ar / en / he)

Arabic is MSA, through `arabic-copy-pass`; minimal UI copy, no explainer lines. Draft until approved. Strings marked "kept" exist and are approved.

**Consent (MUT-2237)**

| Key (`hosted.consent.*`) | ar | en | he |
|---|---|---|---|
| title (kept) | ربط تطبيق | Connect an app | חיבור אפליקציה |
| access | الصلاحية | Access | הרשאה |
| choice.read (kept, from connect.scopeRead) | يقرأ فقط | Can read | קריאה בלבד |
| choice.readLine | يرى ملفاتك وزبائنك وفئاتك ومورّديك ومصاريفك | Sees your profiles, customers, categories, suppliers and expenses | רואה את הפרופילים, הלקוחות, הקטגוריות, הספקים וההוצאות |
| choice.write (kept, from connect.scopeWrite) | يقرأ ويضيف | Can read and add | קריאה והוספה |
| choice.writeLine | يضيف مصاريف للمراجعة | Adds expenses to review | מוסיף הוצאות לבדיקה |
| unverified.title (kept, connect.trust.UNVERIFIED) | تطبيق غير موثّق | Unverified app | אפליקציה שלא אומתה |
| unverified.line | لم نتحقق من هذا التطبيق. | We couldn’t verify this app. | לא הצלחנו לאמת את האפליקציה. |
| unverified.returnsTo | يعيدك إلى {host} | Sends you back to {host} | מחזירה אל {host} |
| unverified.ask (B) | هل بدأت هذا الربط بنفسك؟ | Did you start this connection? | האם החיבור הזה התחיל ביוזמתך? |
| unverified.no (B) | لا، إلغاء | No, cancel | לא, ביטול |
| unverified.yes (B) | نعم، التالي | Yes, next | כן, הבא |
| unverified.tick (A, C) | بدأت هذا الربط بنفسي | I started this connection | החיבור הזה התחיל ביוזמתי |
| write.switch (C) | السماح بإضافة مصاريف | Allow adding expenses | לאפשר הוספת הוצאות |
| write.unverifiedReadOnly (C) | التطبيق غير الموثّق يقرأ فقط | Unverified apps can only read | אפליקציה שלא אומתה יכולה רק לקרוא |

Replaced: `hosted.consent.trust.UNVERIFIED` (a long explainer) gives way to `unverified.line` + `returnsTo`; `hosted.consent.scope.write` said "after you approve them in the chat", which the server does not enforce, so it goes.

**Pending review (MUT-2236)**

| Key | ar | en | he |
|---|---|---|---|
| chip (kept, `expenses.drawer.addedByClaude`) | أضافها {claude} | Added by {claude} | נוסף על ידי {claude} |
| group / Home line | مصاريف من {app} | Expenses from {app} | הוצאות מ-{app} |
| status chip (kept, glossary to-review) | للمراجعة | To review | לבדיקה |
| confirm | تأكيد | Confirm | אישור |
| confirmAll | تأكيد الكل | Confirm all | אישור הכול |
| delete (kept, common.delete) | حذف | Delete | מחיקה |
| deleteAsk | حذف هذا المصروف؟ | Delete this expense? | למחוק את ההוצאה? |
| confirmed (toast; one / two / few / many / other) | مصروف واحد مؤكد / مصروفان مؤكدان / {count} مصاريف مؤكدة / {count} مصروفًا مؤكدًا / {count} مصروف مؤكد | 1 expense confirmed / {count} expenses confirmed | הוצאה אחת אושרה / שתי הוצאות אושרו / {count} הוצאות אושרו |
| capReached (Connected apps row) | بلغ الحد اليومي | Daily limit reached | המכסה היומית נוצלה |
| review (C, Home notice button) | مراجعة | Review | בדיקה |
| confirmSelected (C) | تأكيد المحدد · {count} | Confirm selected · {count} | אישור הנבחרים · {count} |
| deleteSelected (C) | حذف المحدد | Delete selected | מחיקת הנבחרים |

**Two-step nudge (MUT-2244, only if D7 (b))**

| Key | ar | en | he |
|---|---|---|---|
| nudge | فعّل الدخول بخطوتين | Turn on two-step sign-in | הפעלת אימות דו-שלבי |
| nudgeAction | تفعيل | Turn on | הפעלה |

Notes on the Arabic pass: «عملائك» in today's read line becomes «زبائنك» (glossary: زبون is the business's customer); «متابعة» is avoided as a button word because it is the product name («التالي» instead); buttons keep the portal's verbal-noun form («تأكيد», «حذف», «السماح») as the approved strings do; the {app} name stays in Latin inside `<bdi>`.

## D9. Phone parity

★ The phone shows the same pending group in its To review and the same Home count, in the same release as the portal's (phone To review exists). The consent page is web only (the phone opens it in the browser).

## Order once picked

1. Arabic, English and Hebrew approved on the Review Desk.
2. MUT-2237 page (one Opus builder) and MUT-2236 server state + portal (another), in parallel; phone half of 2236 after.
3. Specs: `portal.connect.read-only`, `portal.connect.unverified-step`, `portal.mcp.pending-review` (confirm, delete, confirm all), release-qa lint clean.
