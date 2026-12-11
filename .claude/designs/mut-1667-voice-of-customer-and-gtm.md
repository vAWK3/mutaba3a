# MUT-1667 round 2: voice of the customer, competitor ads, captions, 90-day GTM (2026-12-11)

Draft research. Builds on `mut-1667-screenshot-story-research.md` (product, own material, competitors, segments, 4 draft stories).

Founder decisions this round builds on (Basel, 2026-12-11): audience first = Arab freelancers **and** their accountants; lead pains = paperwork and receipts, **and** proper tax invoices fast from the phone; caption tone = bold and punchy; today users come only from Basel telling friends plus one accountant.

House rules for captions: no "freelancer", no "starting", no country names, minimal copy, prices VAT-exclusive.

> **Conflict to confirm.** The audience is "Arab freelancers", but captions may not say "freelancer" (Basel, 2026-11-22) and may not name a country. My reading: the rule governs **copy**, not **targeting**. We aim ads, keywords and partner outreach at Arab freelancers, and the captions describe the job ("tax invoice from your phone", "snap the receipt") without naming the person or the place. "Arab" is also a targeting word only: it never appears in a caption. Open: may a caption name a **language** ("In Arabic")? Language is not a country, but it points at one audience. See questions.

## 0. Method and limits

- **App Store reviews**: the 100 or so most recent reviews per app from Apple's public review feed (`itunes.apple.com/{cc}/rss/customerreviews/id={id}/json`) for morning (IL, 56 reviews), iCount (IL, 100), Invoice4U (IL, 17), Sumit (IL, 7), Daftra and Daftra Expense Scanner (SA, 87 and 60), Qoyod (SA, 39), Wave, FreshBooks and Zoho Invoice (US, 100 each). Rivhit and EZcount have no consumer iOS app under those names.
- **Reddit is not reachable** with these tools (blocked for both search and fetch). Its subreddit voice is missing; trade blogs and vendor articles stand in for the accountant side.
- **Meta Ad Library returned 403** (it needs a logged-in browser). Ad angles below come from landing pages, offers and the vendors' own feature articles, not from live ads. Recording the live ads takes about 10 minutes by hand: search `morning`, `חשבונית ירוקה`, `iCount`, `Sumit`, `Daftra`, `قيود`, country IL and SA.
- **Arabic-speaking users in Israel**: no forum, Facebook group or review thread surfaced in Arabic or English search. The Arabic voice below is Gulf (Daftra, Qoyod). The real local vocabulary has to come from Basel's users and the partner accountant (see section 5, experiment 1, which doubles as interviews).
- **Daftra's reviews look seeded**: dozens of one-word 5-star reviews ("رهيب", "اسطوري"). I took only its substantive reviews.
- Low-star shares in the sample: morning 23/56, iCount 30/100, Invoice4U 13/17, Qoyod 26/39, Wave 71/100, FreshBooks 65/100. Recent reviews skew negative because the unhappy write, so read these as a list of pains, not as ratings.

## 1. Voice of the customer

### 1.1 Top pains (one quote per source, under 15 words, translated)

| # | Pain | Quote | Source |
|---|---|---|---|
| 1 | **The phone app cannot do the job, so it's back to the laptop** | «צריך לרוץ למחשב להוציא חשבונית ללקוחות» ("I have to run to the computer to invoice clients") | Invoice4U App Store review, [feed](https://itunes.apple.com/il/rss/customerreviews/id=1329666907/sortby=mostrecent/json) |
| 1b | same, in English | "I have to use my desktop computer to do the most absolute basic thing" | FreshBooks review, [feed](https://itunes.apple.com/us/rss/customerreviews/id=1052884030/sortby=mostrecent/json) |
| 1c | same | «אי אפשר להוציא חשבונית מהאפליקציה» ("You can't issue an invoice from the app") | iCount review, [feed](https://itunes.apple.com/il/rss/customerreviews/id=583446351/sortby=mostrecent/json) |
| 2 | **Receipts get lost in WhatsApp and email, and that loses money** | «חלקן נעלמות במייל או בוואטסאפ» ("some of them vanish in email or WhatsApp") | business owner in [mako / Nexter](https://www.mako.co.il/nexter-news/Article-93dfa47245f3e91027.htm) |
| 2b | the vendor framing of the same pain | «כסף על הרצפה» ("money on the floor": unrecorded expenses) | [morning, WhatsApp expenses article](https://www.greeninvoice.co.il/magazine/whatsappexpenses/) |
| 3 | **Issuing an invoice is emotionally hard** (the ask itself) | «ברמה האישית קשה לי להוציא חשבוניות» ("personally, I find it hard to send invoices") | morning review asking for a nudge to invoice after a job, [feed](https://itunes.apple.com/il/rss/customerreviews/id=6444256065/sortby=mostrecent/json) |
| 4 | **Slow, freezing, crashing apps, and adding an invoice is a struggle** | «بطئ التطبيق و صعوبة اضافة الفواتير» ("slow app, hard to add invoices") | Daftra review, [feed](https://itunes.apple.com/sa/rss/customerreviews/id=1347814396/sortby=mostrecent/json) |
| 5 | **Accounting jargon shuts out the non-accountant** | «لست محاسبا ولاافهم المصطلحات» ("I'm not an accountant, I don't get the terms") | Qoyod review, [feed](https://itunes.apple.com/sa/rss/customerreviews/id=1480519464/sortby=mostrecent/json) |
| 6 | **Accountants chase clients for paperwork every month** | «במקום לרדוף אחרי חשבוניות וקבלות» ("instead of chasing invoices and receipts") | accountant-software article, [d.co.il](https://www.d.co.il/Article11059/) |
| 6b | why clients send late | "gets deprioritised until reminders force the issue" | [Dext blog](https://dext.com/blog/single/how-to-get-clients-submit-expenses-without-chasing) |
| 7 | **Receipt scanning that does the wrong thing** | "When you take a picture of a receipt it creates a new transaction." | Wave review, [feed](https://itunes.apple.com/us/rss/customerreviews/id=881629660/sortby=mostrecent/json) |
| 8 | **The app isn't in my language** | "No English version despite promises" | Sumit review, [feed](https://itunes.apple.com/il/rss/customerreviews/id=1596271370/sortby=mostrecent/json) |

Also frequent, no quote (one per source used above):
- **No human support.** 15 of 56 recent morning reviews mention service or support (bot, no human answer). It is the most common complaint in morning, Qoyod and Wave alike.
- **Billing surprises.** Charged after a free trial, or the price doubled after year two (morning, iCount, Qoyod, FreshBooks "+26% in 3 years").
- **Login and sign-up failures.** Face ID dropped, sign-up not possible in the app (morning, iCount, Qoyod).
- **Language toggles hidden.** In morning, English is hard to find. Nobody offers Arabic in Israel, which is the gap from round 1.

### 1.2 What they praise

- **Easy and quick.** "سهل" and "سريع" are the most common Arabic praise words; «נוחה וקלה לתפעול» in Hebrew; "Easy to use" in English.
- **Saves time and effort**: «عملي جداً ويختصر الكثير من الوقت والجهد» (Daftra review).
- **One tap to file receipts**: «يسهل تنظيم المصروفات وأرشفة الفواتير بضغطه زر» ([Daftra Expense Scanner feed](https://itunes.apple.com/sa/rss/customerreviews/id=6449294654/sortby=mostrecent/json)).
- **WhatsApp**: "The WhatsApp integration is the main benefit" (morning review).
- **Invoicing that's almost enjoyable**: "It has made my invoicing one of my favorite tasks now." ([Zoho Invoice feed](https://itunes.apple.com/us/rss/customerreviews/id=413017364/sortby=mostrecent/json))
- **Free, and a human who answers**: Zoho's 5-star reviews repeat "free"; morning's 5-star reviews praise a named support agent.

### 1.3 Vocabulary for captions

| Idea | Arabic (their words) | Hebrew (their words) | English | Note |
|---|---|---|---|---|
| receipt | إيصال / وصل؛ «فاتورة» is used loosely for any slip | קבלה | receipt | Arabic users say «فاتورة» for a receipt too; our UI separates them |
| tax invoice | فاتورة ضريبية | חשבונית מס / חשבונית מס קבלה | tax invoice | the legal names sell in Israel (round 1) |
| expenses | مصاريف / مصروفات | הוצאות | expenses | Gulf apps write مصروفات, Levantine speech says مصاريف; the Arabic pass decides |
| the accountant | المحاسب | רו״ח / רואה החשבון | your accountant | |
| filing / archiving | أرشفة، تنظيم | לעשות סדר («עושים לי סדר») | sorted, filed | «סדר» is the strongest Hebrew praise word |
| easy / fast | سهل، سريع، بضغطة زر | קל, נוח, מהיר | one tap, seconds | «بضغطة زر» is natural Arabic for "one tap" |
| chasing | ملاحقة؛ «تلاحق وراهم» (colloquial) | לרדוף אחרי | chasing | |
| lost money | خسارة؛ «فلوس ضايعة» (colloquial) | כסף על הרצפה | money left behind | |
| paperwork | أوراق؛ «وجع راس» (colloquial) | ניירת | paperwork | «وجع راس» is punchy, but colloquial: the Arabic pass decides |
| who owes | المستحق (glossary rule) | | owed | |

Avoid (users signal confusion or distrust): accounting terms (Qoyod quote), "AI" (the glossary rule from round 1), "starting" (morning's whole funnel leads with «עסק מתחיל», a register we have ruled out).

## 2. How competitors advertise

| Vendor | Hero line (landing) | Pricing hook | Referral / accountant program |
|---|---|---|---|
| morning (Green Invoice) | «עוסק פטור? העסק שלך צריך חשבונית ירוקה» ([exempt-dealer page](https://www.greeninvoice.co.il/exempt-dealer/)); one page per tax status: exempt dealer, licensed dealer, Ltd, new business, switching from another system or from a receipt book | 30-day trial, no card; from ₪29 a month | Friend-gets-friend: the referrer gets ₪40 credit, the new customer gets one free month on an **annual** plan ([terms](https://www.greeninvoice.co.il/refer-and-earn-terms/)). A separate accountant system (cpa.greeninvoice.co.il); no public accountant referral fee. Expenses by WhatsApp only on the Best plan |
| iCount | «כל עסק וה-iCount שלו»; segments named "freelancers", "businesses with products", "offices" ([site](https://www.icount.co.il/)) | 45-day trial | Partners get **15%** on Advanced and up, taken as commission, a client discount or both |
| Sumit | «מערכת ניהול ששומרת על הכסף שלך» ([site](https://www.sumit.co.il/)) | **Free forever up to 10 actions a month**; paid from ₪19 a month plus VAT | Product for accountants («מייצגים»); no referral program found |
| Invoice4U | «הפקת חשבוניות אונליין» ([site](https://www.invoice4u.co.il/)) | **First two months free**; from 21 a month | One-click send to the accountant; no referral program |
| Qoyod | e-invoicing compliance, "secure and trusted" ([site](https://www.qoyod.com/)) | 14-day trial, no card | Commission affiliate program; a "Qoyod for accountants" edition |
| Daftra | «نظام ERP متكامل لإدارة أعمالك» ([site](https://www.daftra.com/)) | free start, no card | Agency and partner programs; sells accounting services |
| Wave | "Clear books. Confident decisions." ([site](https://www.waveapps.com/)) | Starter plan; Pro "for less than $1 a day" | Affiliate program; in-house bookkeepers |

Patterns:
- **Israeli vendors segment by tax status**, with one landing page per status. Gulf vendors sell compliance. Nobody sells by the job done ("invoice before you leave the client").
- **Trials are the hook**: 30 days (morning), 45 (iCount), 2 months (Invoice4U), free forever with a cap (Sumit). Our free Starter plan («البداية») is in line, not a differentiator. The accountant-given trial is ours alone.
- **WhatsApp is the expense-capture channel** in Israel (morning, and startups such as the one in the mako piece). Our receipts by email is the nearest feature; WhatsApp capture would close the gap (product question, not a caption).
- **Referral rewards are small** (₪40, one month, 15%). An accountant who brings many clients is under-rewarded everywhere, and a richer accountant offer is open ground.
- No vendor found pitching in Arabic to Arabic-speaking customers in Israel.

## 3. Caption variations (English, 2-5 words; 6 frames each, frame 1 = hook)

Captions stay within the house rules: no "freelancer", "starting" or country. "AR flag" marks captions that won't land in Arabic as written.

### V1 Receipts first: "Snap it. Done." (target: freelancers who hate paperwork)
1. **Snap it. Done.** (receipt scan)
2. **Lost receipts? Not anymore.** (Without receipt list)
3. **Forward it. Filed.** (receipts by email)
4. **Every expense counted.** (expenses by currency)
5. **Month end, already sorted.** (To review empty)
6. **Your accountant has it.** (accountant access)
- Why: pain 2 ("vanish in WhatsApp") and the money angle («כסף על הרצפה»); praise for «بضغطة زر».
- AR flag: "Forward it. Filed." loses its rhythm; the Arabic should be two verbs («حوّلها. تحفظت.»). The Arabic pass decides.

### V2 Invoice first: "Invoice before you leave" (target: freelancers who invoice clients)
1. **Invoice before you leave.** (issue invoice on the phone)
2. **Real tax invoices. Phone only.** (tax invoice document)
3. **No laptop. Ever.** (issue + send)
4. **Sent the moment it's done.** (email on issue)
5. **Who still owes you?** (Owed)
6. **Paid? Two taps.** (record payment)
- Why: pain 1, quoted by three apps ("run to the computer"); pain 3 (invoicing is hard, so make it the reflex at the job's end).
- AR flag: "Ever." as a one-word sentence is weak in Arabic; use «أبدًا» only if the Arabic pass agrees. "Real tax invoices" must be true on the shipped build (allocation numbers, MUT-566).

### V3 Accountant angle: "Stop chasing receipts" (target: accountants; listing for the partner page and accountant ads)
1. **Stop chasing receipts.** (client desk)
2. **Clients snap. You see.** (a client's documents in the desk)
3. **Missing? Already flagged.** (Without receipt / books check)
4. **Every client, one desk.** (client books list)
5. **Give clients a free trial.** (accountant-given trial)
6. **Exports your office uses.** (period download / חשבשבת export when shipped)
- Why: pain 6 («לרדוף אחרי חשבוניות וקבלות»; "deprioritised until reminders"). It is the only story that speaks to the person who recruits clients for us.
- AR flag: "Clients snap. You see." needs the accountant's word «عملاؤك» (glossary: an accountant's clients are «عميل»). Frame 6 waits on MUT-1629.

### V4 The client's side of the accountant: "Your accountant will thank you" (target: freelancers whose accountant chases them)
1. **Your accountant will thank you.** (accountant access)
2. **No more month-end hunt.** (To review)
3. **Snap once. They see it.** (receipt reaches the accountant)
4. **Nothing missing.** (Without receipt empty)
5. **Invoices they can file.** (tax invoice)
6. **Same numbers, phone and web.** (portal)
- Why: pain 6 seen from the client's side; the accountant is the one who suggests the switch (the Sumit review: "my accountant asked me to switch").
- AR flag: "will thank you" can read as sarcasm in Arabic; try «محاسبك رح يرتاح» (colloquial) or an MSA form. The Arabic pass decides.

### V5 Plain and fast: "Paperwork? Gone." (target: everyone; lead for a broad ad)
1. **Paperwork? Gone.** (home: Receipts & to-dos)
2. **One tap per receipt.** (scan)
3. **Tax invoice in seconds.** (issue)
4. **No accounting words.** (plain screen)
5. **A human answers.** (support desk) (only if we commit to it)
6. **Free to begin.** (Starter) ("begin", not "starting"; check that the rule allows it)
- Why: pains 4 and 5 (slow, jargon) and the support complaints. Frame 5 is a promise only a small team can keep. Keep it if Basel will answer.
- AR flag: "Paperwork? Gone." works as «الورق؟ خلص.» only colloquially. "in seconds" must hold on a real device.

**Recommended pairing for the store listing:** V2 frames 1-3 + V1 frames 1-3 (the two pains Basel picked), then the accountant frame. Run V3 as its own set for accountant ads and the partner page.

## 4. GTM: 90 days, budget-conscious

Assumptions: Basel's time is the scarcest resource. Prices are VAT-exclusive (Solo ₪39, Business ₪89, Firm ₪249; Starter free). Partner payouts are set offline (`docs/commercial/partner-program.md`). Instrumentation that exists today (`docs/analytics/events.json`): `partner_link_opened`, `partner_signup_attributed`, `desk_trial_given`, `accountant_invited` / `accountant_accepted`, `landing_cta_clicked`, `pricing_viewed`, `billing_checkout_started`, `pilot_first_scan_saved`, `pilot_first_invoice_issued`. UTM keys are on the PostHog allowlist (`src/lib/analytics/guard.ts`), and Play links carry UTM in `referrer` (`src/content/download-config.ts`).

### Channels, ranked by ROI hypothesis

| Rank | Channel | Cost (90 days) | Effort | Speed | Measure | ROI hypothesis |
|---|---|---|---|---|---|---|
| 1 | **Accountant partners**: the one accountant, then 5-10 more in Arab towns through that accountant's network | ₪0 up front; partner payouts per paying client; trials cost us only hosting | High: Basel meets each accountant, does onboarding, and is the support line | 2-6 weeks per accountant | `partner_signup_attributed` by partner, `desk_trial_given`, `accountant_accepted`, clients activated per partner, paid conversions | **Highest.** One accountant holds 30-200 clients and is the trusted voice; competitors' rewards are small (₪40, 15%), so a fair fee and accountant-given trials stand out |
| 2 | **Founder-led WhatsApp referrals**: current users and friends forward a link | ₪0 (optionally one free month per referral) | Low-medium | Days | per-user referral link with UTM `utm_source=wa&utm_campaign=ref-<code>`; signups per code | High per effort, but capped by Basel's network; good for interviews too |
| 3 | **Short Arabic videos** (Reels, TikTok): "receipt in 5 seconds", "invoice before you leave the client" | ₪0-1,500 (phone, editing, maybe a local creator) | Medium: 2 videos a week | 4-8 weeks to build reach | link in bio with UTM; App Store campaign links (`ct=`); ASC "Web referrer" source | Medium: slow but compounding; the same clips are the ad creative for 4 and 5 |
| 4 | **Apple Search Ads**, IL storefront, exact match: חשבונית, קבלה, חשבונית מס, فاتورة, إيصال, competitor names | ₪1,000-2,000 test | Low | Immediate | ASA console (CPT, tap-to-install), ASC App Analytics source "App Store Search"; per-user only with AdServices attribution (not built) | Medium: high intent. Finance CPT benchmark is about $3-4 in the US ([MobileAction](https://www.mobileaction.co/report/apple-search-ads-2025-benchmark-report/cost-per-tap/), [AppTweak](https://www.apptweak.com/aso-blog/apple-ads-benchmarks)); Israel is likely lower and Arabic keywords have little competition |
| 5 | **Meta ads** (IG, FB), Arabic creative, interest and geo targeting | ₪1,000-2,000 test, only after organic shows a winning hook | Low-medium | Immediate | UTM to landing → `landing_cta_clicked`; store campaign links; no Meta SDK (telemetry rules) | Medium-low. Israel all-industry CPI is about $2.6, finance worldwide about $22 ([superads](https://www.superads.ai/facebook-ads-costs/cost-per-app-install/israel)); no Israel finance data, so test small |
| 6 | **Arabic content and SEO** (the 13 guides from MUT-672, books-check landing, "tax invoice in Arabic") | ₪0 + writing time | Medium | 3-6 months | organic landing sessions with source = search; `landing_cta_clicked` | Low in 90 days, high after; do it in the background |
| 7 | **Chambers, associations, coworking**: one workshop with the partner accountant before a VAT period ("your books in order before the deadline") | ₪0-500 (room, coffee) | Medium | One-off spikes | event-specific UTM code / QR; signups that week | Medium if co-hosted by an accountant, low alone |
| 8 | **University and bootcamp graduates** | ₪0 | Medium | Slow, low willingness to pay | campus UTM | Low now; revisit after the accountant channel works |

### First 3 experiments

**E1: Accountant partner pilot (weeks 1-8).** Recruit 5 accountants through the existing one. Each gives the trial to at least 5 clients.
- Success at day 45: at least 15 clients **activated** (first scan or first tax invoice within 7 days) and at least 2 accountants with 5 or more active clients. Kill or rework if fewer than 2 accountants give a single trial within 3 weeks.
- Doubles as customer interviews: ask each accountant which words their clients use (fills the Arabic vocabulary gap from section 0).
- Instrument first: partner id carried onto the person and the profile in PostHog; a dashboard "per partner: trials given → activated → paid".

**E2: Hook test, receipts vs invoice (weeks 2-6).** Two 15-second Arabic videos (V1 "Snap it. Done." and V2 "Invoice before you leave"), posted organically and then each boosted with ₪500 on Meta to the same audience.
- Each video links through its own store campaign link and UTM.
- Success: the winner has CTR of 1% or more, cost per install of ₪15 or less, **and** wins on activation, not clicks. The winner becomes frame 1 of the store listing.
- Instrument first: App Store campaign tokens (`pt`/`ct`) and Play `referrer` UTM per video; activation split by `utm_campaign`.

**E3: Apple Search Ads exact match (weeks 3-7).** ₪1,000 over 4 weeks, IL storefront, about 20 keywords in Hebrew, Arabic and English, plus 3 competitor names (needs Basel's OK).
- Success: CPT of ₪8 or less, tap-to-install of 40% or more, install-to-activation of 10% or more. Stop any keyword above ₪25 per install.
- Instrument first: ASA keyword-level reports are enough at this size. Per-user attribution needs the AdServices token sent from the Flutter app (a ticket, not built).

### Instrument before spending a shekel

1. **One activation event for everyone**, not only pilot users: first scan saved or first tax invoice issued, within 7 days of sign-up. Today the `pilot_first_*` events cover only the pilot.
2. **Acquisition source on the person**: first-touch UTM, partner code and store campaign, stored at sign-up. No "how did you hear about us" question (Basel's no-self-declaration rule).
3. **Store campaign links and Play referrer** for every link we publish; one naming scheme: `utm_source` = channel, `utm_campaign` = experiment, `utm_content` = hook.
4. **No Meta or TikTok SDK** in the app: links and UTM only (telemetry and privacy rules).

Total suggested cash for 90 days: about ₪3,000-5,000 plus partner payouts.

## 5. Questions for Basel

1. **Audience vs caption rule**: target Arab freelancers in ads and outreach, while captions never say "freelancer", "Arab" or a country. Agreed?
2. May a caption name a **language** ("In Arabic", "Arabic or Hebrew")?
3. **Ad budget** for 90 days: is ₪3,000-5,000 right, or zero paid until E1 reads?
4. **Partner fee** per paying client, and may accountants give longer trials (60-90 days) than our default?
5. Will the existing accountant **introduce peers** and appear by name in a case story?
6. **Who is on camera** for the Arabic videos, in which register (local spoken Arabic or MSA)?
7. **Readiness for paid traffic**: is Android at parity (MUT-1261), and are tax invoices with allocation numbers (MUT-566) live on the phone? V2 frame 2 depends on it.
8. OK to bid on **competitor names** (morning, חשבונית ירוקה, iCount) in Apple Search Ads?
9. **"A human answers"** (V5 frame 5): will you promise it?
10. Should we build **WhatsApp receipt capture**? Competitors sell it, and it matches pain 2 more closely than receipts by email.

## Sources

App Store review feeds (Apple public RSS; cited per row above): morning `id6444256065`, iCount `id583446351`, Invoice4U `id1329666907`, Sumit `id1596271370`, Daftra `id1347814396`, Daftra Expense Scanner `id6449294654`, Qoyod `id1480519464`, Wave `id881629660`, FreshBooks `id1052884030`, Zoho Invoice `id413017364`.
Web: [mako / Nexter](https://www.mako.co.il/nexter-news/Article-93dfa47245f3e91027.htm), [d.co.il](https://www.d.co.il/Article11059/), [Dext](https://dext.com/blog/single/how-to-get-clients-submit-expenses-without-chasing), [morning WhatsApp expenses](https://www.greeninvoice.co.il/magazine/whatsappexpenses/), [morning referral terms](https://www.greeninvoice.co.il/refer-and-earn-terms/), [morning exempt dealer](https://www.greeninvoice.co.il/exempt-dealer/), [iCount](https://www.icount.co.il/), [Sumit](https://www.sumit.co.il/), [Invoice4U](https://www.invoice4u.co.il/), [Qoyod](https://www.qoyod.com/), [Daftra](https://www.daftra.com/), [Wave](https://www.waveapps.com/), [MobileAction ASA benchmark](https://www.mobileaction.co/report/apple-search-ads-2025-benchmark-report/cost-per-tap/), [AppTweak ASA benchmark](https://www.apptweak.com/aso-blog/apple-ads-benchmarks), [superads Israel CPI](https://www.superads.ai/facebook-ads-costs/cost-per-app-install/israel).
Not reachable: Reddit (blocked), Meta Ad Library (403), the morning Google Play page (404 on the guessed package id).
