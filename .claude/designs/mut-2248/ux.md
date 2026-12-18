# MUT-2248 UX: the website as the answer (tools, answers, town offices, app action)

ux-architect, 2026-12-18. Inputs: `shape.md`, `places-facts-pass1.md`, the AEO/GEO research (`aeo.md`, scratchpad, 2026-12-18), W4 final (plan/mut-2005 `final-w4-website.html` + `ux-data-papers-web.md`), the built site (37016c07f, `src/pages/landing/site/*`), today's `LandingPage.tsx`. Wireframes: `wireframes.html` (A/B/C, desktop + phone, ar/en/he, light/dark, facts/tax/JS-off states, the FAQPage JSON-LD built live from the visible blocks).

All Arabic and Hebrew here are **drafts** for `arabic-copy-pass` and a native Hebrew reviewer; English goes through /slopmonster. Nothing is approved copy. Town facts are **not verified**: every office value is from pass 1, shown "source pending" in the wireframes, and nothing about a town ships until the "Places: verified local facts" ticket re-checks it in a browser on gov.il, btl.gov.il and the authority's own site.

**Recommendation: A** (story home + tools band + Answers + one town-offices lookup), with each answer's "Full answer" link going to its own page (the W4 blog C post or the tool page), taken from C.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Tools (section, nav) | أدوات | Tools | כלים | Existing W4 nav word |
| VAT calculator | حاسبة ضريبة القيمة المضافة | VAT calculator | מחשבון מע״מ | Built (MUT-2020) |
| Payment due-date calculator | حاسبة موعد الدفع | Payment due-date calculator | מחשבון מועד תשלום | جاري+ in Arabic, "end of month" in English, שוטף+ only in Hebrew |
| Answers (section; C: hub page) | أجوبة | Answers | תשובות | Replaces today's "أسئلة شائعة / Questions" FAQ: one list, not two |
| Answer (one block) | جواب | Answer | תשובה | Question as heading + 40–60 word answer + source + date + Full answer |
| Full answer | الجواب كاملًا | Full answer | התשובה המלאה | Link to the answer's own page (post, tool or help article) |
| Your town's offices (section) | مكاتب بلدك | Your town's offices | המשרדים ביישוב שלך | **Never "our offices"**: these are public offices, not MTB3A's. New glossary row |
| Town (picker label) | البلد | Town | יישוב | |
| Town entry | (the town's name) | | | One entry per **local authority**; neighbourhoods and merged towns are aliases (below) |
| Fact labels | السلطة المحلية · ترخيص المصالح · مكتب ضريبة الدخل · مكتب ضريبة القيمة المضافة · فرع التأمين الوطني | Local authority · Business licensing · Income tax office · VAT office · National Insurance branch | הרשות המקומית · רישוי עסקים · פקיד שומה · משרד מע״מ · סניף ביטוח לאומי | Tax Authority's own names per glossary (ADR-567); Arabic office names need the gov.il Arabic pages |
| App action | (official store badge / QR + أو استخدمها على الويب) | Or use it on the web | או בדפדפן | One per page (W4) |

Aliases (one entry, several names people type; no duplicated fact rows):
- Beit Hanina بيت حنينا בית חנינא, Shuafat شعفاط שועפאט → Jerusalem Municipality entry, with the line "Beit Hanina is in the Jerusalem Municipality." (the neutral wording from pass 1's sensitivities: no "capital", "occupied", "annexed").
- Jaffa يافا יפו → Tel Aviv-Yafo Municipality.
- Musmus مصمص מוסמוס → Ma'ale Iron Local Council.
- Tarshiha ترشيحا תרשיחא → Ma'alot-Tarshiha City Council.
- Population and "Arab-majority / mixed city" are **not shown**: they don't help anyone act, and pass 1 found no source for the second.

### Where each piece lives (A)

Home `/` (ar, x-default), `/en/`, `/he/` (Hebrew home is new: today the site has no Hebrew home):
1. Header: Help · Tools · Features · Blog · language · Sign in (W4 nav unchanged).
2. Hero: today's share-not-log story + the page's one app action (phone: the official badge for that phone's store; desktop: QR + "Or use it on the web"). The sticky header repeats it after the hero scrolls away (today's behaviour, same action).
3. Tools band (`#tools`): the two W4 calculators, compact and live; "Copy result" and "Open the calculator". No second app action here; the full tool page has its own CTA under the result (W4).
4. Answers (`#answers`): product and tool answers in every language; tax answers only once reviewed. Today's FAQ section is folded into this.
5. What MTB3A does: today's nine chapters condensed to four cards (receipts, invoices, accountant, clients) + "All features" (W4 features A).
6. Your town's offices (`#offices`, each town `#town-<slug>`): rendered only when at least one town has 3 verified facts.
7. Pricing (unchanged, VAT-exclusive), Privacy band, footer.

Site: `/tools/vat-calculator`, `/tools/payment-due-date`, `/features[/slug]`, `/blog[/slug]` (W4, built). Each answer's Full answer goes to its post, tool page or help article. `llms.txt` / `llms-full.txt` list the published answers (same source). No `/places/<town>` URLs in v1.

### Links between them
home tools band → tool page → its blog post → back to the tool (W4); answer → Full answer page → back to home `#answers`; town entry → the authority's and offices' own official pages (each fact links out to its source); footer → Help · Tools · Features · Blog. The internal-link map in shape v1 §6 follows this.

---

## 2. Journeys

**Rana, graphic designer in Sakhnin, on Android, from Google.** She searches «حاسبة ضريبة 18%» between two jobs. Google lands her on `/tools/vat-calculator` (the tool page ranks for the tool query, not the home). She types 2,400, reads 2,832, taps Copy result, pastes it into WhatsApp. Under the result sits one Google Play badge. She doesn't tap it today. A week later she searches «مكتب ضريبة الدخل سخنين»: the home's `#town-sakhnin` is the candidate result, **but only once Sakhnin has 3 verified facts**. Until then the site doesn't answer that query at all, which is better than answering it wrong.

**Omar, in Nazareth, asks ChatGPT** "متى تُدفع فاتورة جاري+60؟". ChatGPT search (OAI-SearchBot allowed) quotes the first sentence of our answer block and links `mtb3a.com/#a-eom-60` (with `utm_source=chatgpt.com`, counted as `ref_kind=ai`). He lands on the home scrolled to the answer, sees the worked example (10 Mar → 30 May), then the date above it and the source line. He scrolls up to the tools band, sets his own date, and uses the QR on desktop to get the app.

**An accountant checking the site** before recommending it to a client opens Answers in Hebrew. Product answers say "Updated 18 Dec 2026". Tax answers show "Reviewed by <name> · last reviewed <date>", and only appear once that named accountant signs (MUT-2247). She clicks a fact's source link to check that the VAT rate goes to the Tax Authority page. She finds no claims about her own profession and no tax answer without a name on it.

**The hundredth visit.** Someone who already uses MTB3A comes back for the due-date tool. The home loads from cache, the tools band is in the first scroll on desktop and the second on phone, the result link (`?d=&n=&b=`) still works, and nothing asks them anything. Sign in is in the header. The app action shows the badge again, quietly; there is no "you already have the app" logic (cookieless, no profile).

---

## 3. Flows and edges

### Answers
1. The block renders from `src/content/answers/<id>.json` (shape §2): `{id, kind: product|tool|tax|place, topic, q{ar,en,he}, a{ar,en,he}, source{url,title}, reviewer?{name,role}, lastReviewed, link}`.
2. Build rules:
   - A language without `q`+`a` → no block in that language (no fallback text from another language; hreflang pages must match their language).
   - `kind: tax` without `reviewer` and `lastReviewed` → not built, not in FAQPage, not in llms.txt. The wireframe's Draft view shows it greyed with "Not published · awaiting named reviewer (MUT-2247)"; the public page never shows that state.
   - `lastReviewed` older than 12 months on a tax answer → the build drops it and fails loudly (recommended; open question 6).
   - The answer paragraph is checked for length: en 40–60 words; ar 30–55 and he 30–55 (Arabic and Hebrew attach prefixes, so the same content runs about 20% fewer words).
3. Section with zero answers in a language → the section and its nav anchor are not rendered.

### Tools on home
- Live: typing updates the result as you type (W4 behaviour); "Copy result" shows a ✓ for 1.2 s; "Open the calculator" goes to the tool page.
- Invalid amount → "Enter an amount" in the result area; no red banner.
- JS off / before hydration: prerendered example tables (VAT 100 → 118, 1,000 → 1,180; due date 10 Mar 2027: end of month +30 → 30 Apr, +60 → 30 May, invoice date +60 → 9 May). The same examples the answer quotes, so the page agrees with itself.

### Your town's offices
1. **Listing rule:** a town (authority entry) is listed only with ≥ 3 verified facts (fact = value + official source URL + check date, re-checked in a browser). Aliases follow their parent. Unverified facts are never shown publicly, not even as "unknown". Today **no town qualifies**, so at launch the section, its anchor and its `areaServed` entries are absent (wireframe: "Published today").
2. **Picker:** a native `<select>` of listed towns + a row of `#town-<slug>` chips. Choosing shows that town's card in place. The URL hash updates (`replaceState`), so the link can be shared. **This is a lookup over public facts, not a question about the person**: nothing is stored, the rest of the page doesn't change, nothing is sent except a counted `landing_place_selected {town_slug}`. That keeps it outside the "no self-declaration forms" rule.
3. No auto-detection by IP or location: Google crawls from the US without Accept-Language (aeo.md §6), and guessing someone's town is a privacy cost with no gain.
4. Each fact row: label, value, link to its source, "Checked 18 Dec 2026". A fact past 6 months since its check date → dropped from the build until re-checked (recommended).
5. JS off: every listed town card is prerendered in order; the chips are plain anchors; no select.
6. Sensitive naming: Arabic name first with the official Hebrew name beside it in the Hebrew page; the authority's own spelling (pass 1: check Jaffa/يافا/יפו, Acre/عكا/עכו, סח'נין, מסמס, עראבה).

### App action (one per page)
- Phone: one official badge by user agent (App Store on iOS, Google Play on Android; unknown → both). Desktop: QR to the store link + "Or use it on the web". Links carry `utm_source=site&utm_content=<home|tool|answer|feature|blog>`; App Store `ct=`; the sign-up link carries `from` into `signup_completed.acquisition`.
- No pop-up, no sticky bottom bar, no interstitial (W4).

### Edges
| Edge | What happens |
|---|---|
| JS off | Everything is prerendered HTML: answers, town cards, tool example tables, links. Only the live calculators and the picker need JS. |
| Slow 3G | No images in answers or places; text first; calculators hydrate after first paint (`afterLoadIdle`); fonts `swap`; Hebrew faces load only when a Hebrew glyph appears (unicode-range, today's setup). Budget: LCP < 2.5 s on a mid phone (shape §6). |
| Language with no answer yet | No block in that language; if none at all, the section isn't rendered. Never a machine translation. |
| Tax answer awaiting review | Not built. Not in FAQPage, llms.txt or the sitemap's lastmod. |
| Town with too few verified facts | Not listed; its alias names aren't listed either. |
| No town qualifies | Section, nav anchor, `areaServed` towns all absent. |
| Fact goes stale | Dropped at build after 6 months unchecked; if that takes the town under 3, the town drops too. |
| Rate changes (VAT) | Tools read the rate table at build (W4); the VAT answer is a tax answer and must be re-reviewed before it is rebuilt. Build check: an answer that states a rate must match the table. |
| Store unknown OS | Both badges. |
| Assistant quotes an old version | Every block shows its date; the sitemap lastmod and Article dates move with it. |

---

## 4. State inventory

| Surface | States |
|---|---|
| Home · tools band | live (result) · invalid input ("Enter an amount") · JS off (example tables) · copied (✓ 1.2 s) |
| Home · answers | product/tool blocks · tax blocks reviewed · tax blocks held (absent publicly; greyed in Draft preview) · language with none (section absent) |
| Home · town offices | absent (no town qualifies, today) · one or more towns (select + chips + one card) · alias chosen (card + "X is in Y.") · JS off (all cards) · hash link to a town (scrolled, chosen) · hash to an unlisted town (section top, first town) |
| Town card | facts with source + date · only the verified rows (others omitted) |
| App action | phone iOS badge · phone Android badge · unknown OS both badges · desktop QR + web link |
| B · Questions by town | absent · collapsed list · one open |
| C · /answers hub | all answers by topic · search filtering · no match ("No answer matches.") · JS off (no search, all shown) · town section as A |
| Draft preview (build-time, not public) | tax held chips · "source pending" / "not checked yet" / "source found · re-check pending" fact chips |

---

## 5. How an answer is written for AI quoting, and its JSON-LD

1. **Heading = the question as people ask it**, in that language's own words (ar «متى تُدفع فاتورة جاري+60؟», not a translated English title). It is an `h3` under the Answers `h2`, with `id="a-<id>"` so assistants and people can deep-link.
2. **First paragraph = the direct answer, 40–60 words in English (30–55 ar/he).** The first sentence answers on its own ("Count from the last day of the invoice's month, then add 60 days."), so a quote of one sentence is still right. Then one worked example with real numbers and dates. No "it depends" opener, no brand sell, no link inside the paragraph.
3. **Meta line:** Source (official page title, linked) · Updated <date> (product) or Reviewed by <name> · last reviewed <date> (tax) · Full answer.
4. **Same text everywhere:** the visible block, FAQPage JSON-LD, `llms-full.txt` and the Full answer page's lead all come from the same JSON. The build compares the rendered `h3`/`p` text with the JSON-LD strings and fails on any difference.
5. **FAQPage mapping (1:1):** `mainEntity[i].name` = the `h3` text; `acceptedAnswer.text` = the paragraph, word for word; `acceptedAnswer.url` = the Full answer URL. The meta line is not in the answer text. Only blocks that render are included; place facts are never in FAQPage. The wireframe's bottom panel shows the JSON built from what is on screen.
6. Note from research: Google stopped showing FAQ rich results on 7 May 2026 (aeo.md §2, verified). The markup is cheap and harmless, and Bing says the visible FAQ section matters, so the visible block is the investment and the JSON-LD is a by-product.

---

## 6. Copy deck (drafts: ar → arabic-copy-pass, he → native reviewer, en → /slopmonster)

| key | ar | en | he |
|---|---|---|---|
| answers.title | أجوبة | Answers | תשובות |
| answers.updated | حُدّث في {date} | Updated {date} | עודכן ב-{date} |
| answers.reviewed | راجعه {name} · آخر مراجعة {date} | Reviewed by {name} · last reviewed {date} | נבדק על ידי {name} · נבדק לאחרונה {date} |
| answers.source | المصدر | Source | מקור |
| answers.full | الجواب كاملًا | Full answer | התשובה המלאה |
| answers.all (C) | كل الأجوبة | All answers | כל התשובות |
| answers.search (C) | ابحث في الأجوبة | Search answers | חיפוש בתשובות |
| answers.noMatch (C) | لا جواب يطابق بحثك. | No answer matches. | אין תשובה מתאימה. |
| places.title | مكاتب بلدك | Your town's offices | המשרדים ביישוב שלך |
| places.town | البلد | Town | יישוב |
| places.alias | {a} ضمن {p}. | {a} is in {p}. | {a} בתחום {p}. |
| places.checked | تحقّقنا في {date} | Checked {date} | נבדק ב-{date} |
| places.facts | السلطة المحلية · ترخيص المصالح · مكتب ضريبة الدخل · مكتب ضريبة القيمة المضافة · فرع التأمين الوطني | Local authority · Business licensing · Income tax office · VAT office · National Insurance branch | הרשות המקומית · רישוי עסקים · פקיד שומה · משרד מע״מ · סניף ביטוח לאומי |
| B.byTown | أسئلة حسب البلد | Questions by town | שאלות לפי יישוב |
| B.townQ | ما المكاتب التي تخدم {t}؟ | Which offices serve {t}? | אילו משרדים משרתים את {t}? |
| B.h1 | احسب الضريبة وموعد الدفع | Work out VAT and due dates | חישוב מע״מ ומועד תשלום |
| tools.open | افتح الحاسبة | Open the calculator | לפתיחת המחשבון |
| cta.web | أو استخدمها على الويب | Or use it on the web | או בדפדפן |
| hero (he, new) | (unchanged ar) | (unchanged en) | משתפים קבלה. / היא נשמרת. / מהתמונות, מהקבצים או מכל אפליקציה, ישר לספרים. |

Answer drafts (full text in `wireframes.html`, `ANSWERS`): tax invoices in Arabic (product), accountant access (product), free plan (product; true only while Starter is on in production), end of month +60 (tool; matches the calculator), VAT rate 18% (tax, held), osek patur ceiling 2026 NIS 122,833 (tax, held; pass-1 figure is secondary, so it needs the gov.il page before the reviewer sees it). Glossary rows to add: answers, full-answer, town-offices, the five fact labels, عوسيك بتور / مشتغل معفى and عوسيك مورشيه / مشتغل مرخّص (aeo.md §6: cover both the official Arabic and the transliteration; Search Console decides which the heading uses).

Removed on purpose (minimal copy): section intros, "Why trust these answers", "We are not your accountant" disclaimers (the reviewer line does that job), population, any "near you".

---

## 7. Decisions (principle · research)

1. **Answers live on the home page, and each also has its own full page** (A + C's Full answer). *Starts where they are (1):* Basel's brief, and an assistant can deep-link `#a-<id>`. aeo.md rec. 3 says depth wins (one question per page), so the home block is the 40–60 word answer and the post is the depth. Both come from one source file, so they never disagree.
2. **Today's FAQ becomes the Answers section.** *Says only what's needed (8), no duplication:* two Q&A lists on one page would split the signal and the copy.
3. **One town-offices lookup on one page, never a page per town.** *Responsibility:* Google's doorway policy names "pages targeted at specific regions or cities" (aeo.md §2), and no competitor has city pages (§5). Anchors give shareable links without new URLs.
4. **The town picker is a lookup, not a profile question.** *Nothing to set up (2):* it filters public facts, stores nothing and changes nothing else on the page. No IP or location guessing (aeo.md §6, plus privacy).
5. **A town is listed only with ≥ 3 verified facts; unverified facts are omitted, never shown as "unknown" or "source pending" in public.** *Responsibility, calm (5):* a wrong office quoted by an assistant is worse than silence. Today that means the section ships empty-hidden, and the verification ticket decides when it appears.
6. **One entry per local authority; neighbourhoods and merged towns are aliases.** *Fewest decisions (3):* Beit Hanina and Shuafat resolve to the Jerusalem Municipality with one neutral line, so there are no duplicated fact sets and no political framing (pass 1 sensitivities).
7. **No population, no "Arab town / mixed city" labels.** *Says only what's needed (8):* not actionable, and pass 1 found no source for the labels.
8. **Tax answers carry a named reviewer and a date, and are simply absent until signed.** *Responsibility:* brief + MUT-2247; E-E-A-T; an accountant checking the site sees a name, not "our team".
9. **One app action per page: the hero's.** *Calm (5):* the tools band on the home shows results only. The full tool page keeps W4's CTA under the result, because that page has no hero action.
10. **No totals in any home mock.** Memory `feedback-no-totals-on-home` is about the app's Home; the landing's chapter mocks follow it too. A calculator result is the answer to the visitor's own input, not a total of their money, so it stays.
11. **Arabic-first headings in people's words, both term families.** *Arabic first (7):* aeo.md §6 (عوسيك مورشيه and مشتغل مرخّص). Never «شوطف»; زبون for a business's customer.
12. **Icons from the custom set only**: `tools`, `vat-period`, `calendar`, `workplace` (office), `language`, `devices`, `search`, `guide`. **Missing: a place / map-pin icon** (`pin.svg` is a pushpin). The slot is left out until Claude Design draws it; the wireframe marks "needs place icon".
13. **Store badges are the official files** (Basel's `/Users/basel/Downloads/badges`); the wireframes show a badge-shaped slot.

---

## 8. Events (fit the W4 / shape contract)
`landing_answer_viewed {answer_id, kind, lang}` (block ≥ 50% in view for 1 s; one per page view), `landing_answer_full_clicked {answer_id}`, `landing_place_selected {town_slug, via: select|chip|hash}` (no other property), plus the existing `landing_tool_*`, `landing_app_cta_seen {placement}`, `landing_store_tapped`, `landing_cta_clicked`. `landing_page_viewed.ref_kind = ai` with `ai_source` from referrer or `utm_source` (aeo.md §4 hosts). Cookieless counter + PostHog per ADR-236.

## 9. Placeholders for the moments pass
`[icon: needs place]` (town offices heading and cards); existing chapter mocks reused (no new stills); official badges (files exist); QR generated at build (no art). No motion proposed: the answers and places are reference text.

---

## 10. Tensions with the brief (for the planner)
1. **FAQPage JSON-LD has no Google benefit any more** (FAQ rich results gone since 7 May 2026). Keep it as cheap entity data; don't count it as a lever.
2. **"Places shown with source pending" vs "town with too few verified facts = not listed".** Both are honoured by separating the build preview (Draft) from the public page. At launch, though, the places module will be **absent** until the verification ticket lands. Basel should know that the places part of v1 depends entirely on that ticket.
3. **"Answers on the landing page" vs research's "one question per page".** Resolved with short block + Full answer page from one source (decision 1).
4. **A Hebrew home is new scope**: today there is no `/he/` landing. The brief's "answers in he on the landing page" means translating the whole home and a native Hebrew review.
5. **`areaServed` listing towns** (shape §4) says little for a software product that serves all of Israel. Recommend `areaServed: IL` only, and towns not at all (open question 4).

## 11. Open product questions (recommendation first)
1. **Pick A, B or C** (recommended A).
2. **Is the end-of-month +60 answer a "tool" answer (publish now) or a "tax" answer (wait for review)?** Recommended: tool. It is arithmetic matching the calculator, with no legal claim. Alternative: hold it for MUT-2247.
3. **Threshold to list a town:** 3 of 5 verified facts (recommended), or the local authority + any 1.
4. **`areaServed`:** `IL` only (recommended) vs the towns with verified entries (shape §4).
5. **Hebrew home in v1** (recommended yes: same page, native review) vs answers in Hebrew only on the tool and blog pages.
6. **Tax answer expiry:** drop from the build 12 months after `lastReviewed` (recommended) vs keep with an old date.
7. **Which 3 answers on the C home**, only if C is picked.
