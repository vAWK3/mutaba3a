# In-product support desk: research for MTB3A

Evidence labels: **[live]** = fetched from the vendor's page this session; **[search]** = vendor page content as summarised by web search (not opened in full); **[secondary]** = reviews, forums, blogs, or my prior knowledge. Several vendor help URLs returned 404 or redirects, so most items are [search] or [secondary]. Treat anything marked [secondary] as a lead to confirm before it drives a decision.

## 1. The person's life

**Who asks, and about what**
- **Freelancer (solo, phone-first):** "Why is this client's total different from what I expect?", a currency conversion question, a lost sign-in, "how do I record a part payment". Often on the phone between jobs.
- **Small-firm owner (2-10 people, desktop for admin, phone for capture):** invoicing questions, who can see what, plan limits, a document that did not issue, a statement import that looks wrong.
- **Accountant / bookkeeper (desktop, several client books):** VAT period closing, exports, access grants, "my client cannot see my message". Highest value per message, least tolerance for delay.

**When**
- Invoice day and end of month: money is waiting on the answer, so the window is hours, not days.
- VAT filing period (Israel: monthly or bi-monthly, due around the 15th to 23rd): deadline pressure, accountant-driven.
- Sign-in trouble (lost passkey, no email code, second sign-in method): the person cannot reach the in-app form at all, so the signed-out screen needs a path too.
- First week after sign-up: "where do I start" questions, many answerable by Help per feature later.

**Device:** phone for quick capture questions and sign-in failures; desktop for reports, exports, accounting. A message started on one should be readable on the other.

**What they do today (assumed, to validate with the founder's own inbox/WhatsApp history):** WhatsApp the developer directly, email, or leave. Dropping out silently is the real cost: nobody files a bug report, they stop trusting the totals. For a money tracker the damage is trust, not annoyance. Founder time is the second cost: every WhatsApp ping interrupts build work and leaves no record, no owner, no clock.

**The WhatsApp expectation.** In Israel and Palestine, WhatsApp is the default business channel; Morning (Green Invoice) itself lists WhatsApp as a support channel [live: its home page names chat, email and WhatsApp; search summary of its terms says replies within 24 hours on business days]. We stay out of WhatsApp support (out of scope) and meet the expectation instead by:
1. A **named person and a real reply-by time** (the thing WhatsApp gives informally: a human who answers).
2. **Conversational look**: short bubbles, thread view, our reply appears as a message from a first name, not a "ticket".
3. **Push notification and an email on reply**, so the answer arrives where the person already looks, with a deep link back to the thread.
4. **Zero typing overhead**: signed-in users are never asked for name or email; the context pack replaces the "what version, what screen" back-and-forth.
5. **Voice or screenshot attach** (later slice) because people send screenshots on WhatsApp by reflex.
6. Honest line: we answer in the app and by email, not on WhatsApp. Say it once in the empty state or FAQ only if it reduces misdirected messages; do not explain beyond that (UI copy rule).

## 2. Similar apps

### 2.1 Morning / Green Invoice (חשבונית ירוקה), Israel, the key regional comparator
- Flow: contact page offers chat, WhatsApp and email. Search summary of its contact page: human chat Sun-Thu 09:00-16:00 plus an always-on AI bot [search]. Terms say support by WhatsApp, in-site chat or email with a reply within 24 hours on business days [search]. Home page markets "human, professional customer service" [live].
- Asks vs infers: not verified (chat needs sign-in state; not opened).
- Ack/reply time: the 24 business-hour figure sits in the terms, not in the message flow [search].
- Replies: chat/WhatsApp/email, so scattered across three places [inferred].
- Reviews: not collected. Lead for the planner: read Hebrew app-store reviews for "שירות" complaints.
- Links: https://www.greeninvoice.co.il/contact/
- Take: the stated 24-hour business-day promise, and human-first positioning. Gap we fill: the promise shown inside the flow, with a clock.

### 2.2 Intercom Messenger
- Flow: launcher opens Messenger, home with search/help, "Send us a message", conversation, replies arrive in the Messenger and by email if the person is not looking [secondary + search].
- Reply expectation: setting "Reply expectations". Automatic time = median first reply over the past 7 days, updated daily; with fewer than 5 conversations in 7 days it shows "replies as soon as they can"; manual options "in a few minutes / hours / a day" or a custom number of hours; office hours feed the calculation; team settings override workspace [search of the official article, https://www.intercom.com/help/en/articles/732436-share-your-expected-response-time].
- Infers vs asks: identity from the host app when logged in; asks for email for anonymous visitors [secondary].
- Praised: familiar, fast, rich. Criticised: bots standing between the person and a human; "typically replies in a few hours" that is not a promise [secondary, widely repeated in forums].
- Take: the idea of a computed reply time and office hours. Avoid: the vague bucket wording.

### 2.3 Help Scout Beacon
- Flow: Beacon opens, shows suggested articles, then a contact form; submission lands in the Inbox; the agent's reply goes to the customer's email. A Support History setting lets customers see earlier conversations (contact messages, chat transcripts, emails). `identify` in secure mode retrieves a logged-in user's previous conversations [search of https://docs.helpscout.com/article/1233-manage-contact-settings and developer docs].
- Reply time shown: configurable message text; no computed value found [not verified].
- Replies: email first, in-widget history optional.
- Reviews: praised for human, email-like tone; complaint pattern is "widget is a form, no live feel" [secondary].
- Take: articles-before-form with an always-visible way to reach a human; history screen. 

### 2.4 Crisp
- Flow: chatbox, offline state, email field. Developer SDK lets the host set `user:email` so a known person is never asked for email; option to hide the chatbox when operators are offline [search of https://help.crisp.chat].
- Ack/wording: configurable; exact defaults not verified.
- Take: pre-fill identity from the session. Avoid: hiding the support entry when offline (we want the ask button always on, with a reply-by time instead).

### 2.5 Xero (closest "case, not chat" model)
- Flow: "?" in-app shows articles aimed at the current page (machine-learning suggestion); at the bottom of an article choose contact support, which raises a case; one can ask for a phone call for complex issues [search of Xero's blog/contact page].
- Reply time: a real-time estimate of when they can get back, shown in **My cases**, together with status and who is looking after the case [search].
- Replies: by email; reading them requires signing in to My cases [search].
- Reviews: forum users complain there is no live chat or inbound phone, only requests and waiting [secondary, Xero product ideas forum].
- Take: estimate + owner + status in a "your messages" list; call-on-request as the escalation slice. Avoid: making the contact path three clicks deep behind articles.
- Links: https://blog.xero.com/product-updates/better-way-to-get-support/

### 2.6 Zoho Books
- Flow: Contact Support page with a form; free plan gets email only, phone only on paid plans; live chat on paid; stated maximum response times by tier 24 h / 8 h / 3 h [search of https://www.zoho.com/books/support-pricing/].
- Hours listed per region (e.g. 9:00-21:00 ET Mon-Fri on the US page) [search]; community posts complain staff gave conflicting hours [secondary].
- Take: stating a maximum per plan is honest and measurable. Avoid: plan tiers on support speed at our size (no payers yet; one promise for everyone), and inconsistent hours across pages.

### 2.7 QuickBooks Online
- Flow: contact page redirected to a "learn and support" hub [live: 301]. From knowledge: help panel with a search box, then "Contact us" with a typed description, then options chat or callback with an estimated wait [secondary, not verified this session].
- Reviews: frequent complaints about bots and callback loops before a human [secondary].
- Take: describing the problem in the person's own words, then routing. Avoid: forcing description before showing contact options, and callback-only.

### 2.8 FreshBooks
- Flow: not verified. Review sites: users praise helpful agents, but complain about slow replies and weekday-only availability [secondary: Capterra, G2, TrustBurn summaries].
- Take: weekday-only is fine if stated as the clock: "reply by Monday 10:00" on Friday night.

### 2.9 Linear contact form (small-team model)
- Flow: in-app/website form where the person picks problem, question or feedback; the type routes into a separate triage view in Intercom; email to support also lands in a triage view; logging in is requested so they can help faster [search of https://linear.app/contact/support and Linear's CX write-up https://linear.app/now/cx-in-linear].
- Take: a three-way type chip on the ask, feeding queue routing; triage view as the first staff screen.

(Notion, Wave, Rivhit, iCount, Monday.com support, Front/Missive staff side: Front/Missive covered in section 3; the rest not verified, skip unless the planner asks.)

## 3. Staff side patterns

- **Queue views:** unassigned / mine / waiting on person / waiting on us / done. Front and Missive both treat "unassigned" as the landing view; Linear routes by type into triage [search].
- **SLA clock:** Front measures elapsed time with no outbound reply and can count business hours only; default breach is a tag "SLA Breach" and an optional "SLA Warning" tag before the miss; replying clears the tag automatically [search of Front help]. Missive builds the same from rules (label after 30 min, reassign after 1 h) [search]. Pattern to take: clock starts at the person's last message, stops at our reply, counts working hours only, one warning state before the breach.
- **Breach colours (convention, [secondary]):** neutral until 50%, amber at 75-80%, red at breach; always pair with text ("2 h left", "late by 3 h") for colour-blind and RTL readers.
- **Ownership:** one named owner per thread, taking is one click, reassign is explicit. Front allows reassignment as an automatic breach action [search]. For 2 people: default owner = whoever opens it first, with a "mine" filter; no round-robin.
- **Internal notes:** visually distinct (tinted background, lock label), never sendable by accident, mentions optional. [secondary]
- **Saved replies:** keyed by short name, with placeholders (first name, plan), per language (ar/en/he). Pattern: insert, then edit, never auto-send.
- **Merging email and in-app threads:** one thread per person per topic; inbound email matched by reply token or address; a merge action for strays. Help Scout shows contact form, chat and email history in one list [search].
- **Nudges:** daily digest of threads nearing breach; push to owner at warning; weekly "oldest open" summary. Keep to one channel for a 2-person team to avoid noise.
- **Small team (2 people):** drop roles, round-robin and tiers. Keep: owner, clock, canned replies, notes, one "what is late" view. Add an "away until" date so the clock pauses honestly and the person sees a later reply-by.
- **AI drafts (later):** show draft in the composer with source facts (context pack, article links), never auto-send. [from brief]

## 4. Content

**Principles:** a time and a name, not reassurance (UI copy rule). Reply-by is a wall-clock time ("Reply by Tuesday 10:00"), computed from working hours, never "soon". Context line says what is attached, in plain words, with one remove action. Arabic: MSA-leaning but warm, Levantine-friendly (avoid stiff legalese; use «ردّنا»/«بنرد» only in casual spots, default to neutral MSA words understood in the Levant). Hebrew: direct, second-person singular, no corporate stiffness. Times 24-hour.

### Ask button label
- ar: «اطلب مساعدة» · «تواصل معنا» · «اسألنا» · «بحاجة لمساعدة؟» · «راسلنا»
- en: "Ask for help" · "Contact us" · "Ask us" · "Need help?" · "Message us"
- he: "בקשת עזרה" · "דברו איתנו" · "שאלו אותנו" · "צריכים עזרה?" · "כתבו לנו"
- Recommendation: «اطلب مساعدة» / "Ask for help" / "בקשת עזרה". "Contact us" reads as a form to email; "Ask" frames a person who answers.

### Sent confirmation with reply-by
- ar: «وصلتنا رسالتك. نرد عليك قبل الثلاثاء 10:00.» · «استلمنا رسالتك. سيردّ عليك سامر قبل الثلاثاء 10:00.» · «تم الإرسال. الرد قبل غد 10:00.» · «وصلت. ردّنا عليك قبل الثلاثاء 10:00.»
- en: "Sent. We'll reply by Tuesday 10:00." · "Got it. Sara will reply by Tuesday 10:00." · "Message received. Reply by tomorrow 10:00." · "Sent. Reply by Tuesday 10:00, here and by email."
- he: "ההודעה נשלחה. נחזור אליך עד יום שלישי 10:00." · "קיבלנו. סאמר יענה עד יום שלישי 10:00." · "נשלח. תשובה עד מחר 10:00." · "ההודעה התקבלה. מענה עד יום שלישי 10:00."
- Variation when queue is closed (weekend/holiday): same line with the next working time; no apology paragraph.

### "Your messages" empty state
- ar: «لا رسائل بعد.» · «لا توجد رسائل. اطلب مساعدة وسنرد عليك هنا.» · «رسائلك مع الدعم تظهر هنا.» · «لم ترسل أي رسالة بعد.»
- en: "No messages yet." · "Nothing here. Ask for help and replies appear here." · "Your messages with support appear here." · "You haven't sent anything yet."
- he: "אין הודעות עדיין." · "אין כאן כלום. בקשו עזרה והתשובות יופיעו כאן." · "ההודעות שלך עם התמיכה יופיעו כאן." · "עדיין לא שלחת הודעות."
- Per UI-copy rule prefer the shortest ("No messages yet.") plus the Ask button; the longer ones explain something the button already says.

### Context line with remove
- ar: «مرفق: الخطة، الشاشة، رقم الإصدار، آخر خطأ. بلا مبالغ ولا أسماء.» «إزالة» · «مرفق معلومات تقنية. إزالة» · «نرفق الخطة والشاشة والإصدار. إزالة» · «بيانات التشخيص: الخطة، الشاشة، الإصدار. إزالة»
- en: "Attached: plan, screen, app version, last error. No amounts or names. Remove" · "Technical info attached. Remove" · "Sending plan, screen and version. Remove" · "Diagnostics: plan, screen, version, last error. Remove"
- he: "מצורף: חבילה, מסך, גרסה, שגיאה אחרונה. בלי סכומים ושמות. הסרה" · "מידע טכני מצורף. הסרה" · "נשלחים החבילה, המסך והגרסה. הסרה" · "אבחון: חבילה, מסך, גרסה, שגיאה אחרונה. הסרה"
- Pattern: one line, collapsed, tap to see exact values (consent by visibility), removal needs one tap and does not warn or guilt. If removed, the message still sends.

## 5. Steal and avoid

**Steal**
1. **Computed reply-by from real clock and working hours** (Intercom's computed median and office hours; Front's business-hours clocks), but shown as a wall-clock time, a stronger promise than Intercom's buckets.
2. **"Your messages" list with status, owner and estimate** (Xero My cases): person sees who has it and when.
3. **Signed-in identity pre-filled, never ask for email** (Crisp `user:email`, Help Scout `identify`): the person is already known.
4. **Type chip on the ask: problem / question / feedback** (Linear), feeding staff triage and the right canned reply.
5. **Single-thread history across form, app and email** (Help Scout Support History): reply-by-email later maps into the same thread.
6. **SLA warning before breach, cleared on reply** (Front): small team sees "about to be late", not just "late".
7. Optional: **human-first stated promise** (Morning's "human service", 24 business hours): say "a named person", show the name.

**Avoid**
1. **Bot wall before a human** (Intercom bots, QuickBooks callback loops, [secondary]): the Ask button goes straight to a person; AI only drafts for staff.
2. **"Typically replies in a few hours"** (Intercom wording): vague, unenforceable, breaks on a Friday night. Use a reply-by time.
3. **Forcing email or name entry when signed in** (anonymous-visitor forms in Crisp/Intercom): never ask what the session knows.
4. **Hiding the contact option when offline or behind articles** (Crisp hide-when-offline option; Xero's contact link at the bottom of an article): always visible, with the next reply-by time.
5. **Support speed tiers and inconsistent hours** (Zoho): one promise, one place where hours live; hours shown must equal hours the clock uses.
6. **Replies reachable only after sign-in or only by email** (Xero reads in My cases; Help Scout is email-first): a person locked out must still get the answer by email, and a signed-in person must also see it in the app. Sign-in-trouble needs a signed-out ask path (email-required there).
7. **Context pack that includes content** (any crash-report widget that attaches screenshots/logs by default): ours stays at plan, screen, version, last error id; show it, make it removable, never attach amounts, names or document text.

## Open items for the planner
- Not verified live: Morning's in-product flow, QuickBooks and FreshBooks flows, Rivhit, iCount, Wave, Monday.com. Worth a hands-on trial sign-up if budget allows.
- Test the Arabic strings with one Levantine speaker; Hebrew strings with one Hebrew speaker.
- Decide working hours and holiday calendar (Israel vs Palestine weeks differ: Fri/Sat vs Sat/Sun... confirm) before promising a reply-by time.
