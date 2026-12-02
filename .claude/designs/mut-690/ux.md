# MUT-690 UX: the public help centre

Epic-ops ux-architect, 2026-12-02. Inputs: `research.md`, `shape.md`, `plans.md` (T1–T10), mini-crm `DESIGN.md`, `src/styles/theme.css` and `brand/*.css`, the landing chrome (`LandingHeader`, `LandingFooter`, `LegalPage`), `src/content/guides/*.json`, `.claude/designs/guides-and-help/` (copy deck, draft, baseline mockup), `.claude/designs/mut-691-website-real-html.md`, the delivered `help-*` and `guide-*` art, and tickets MUT-690/678/692/695.

Wireframes: `wireframes.html` (same folder). Three alternatives, A/B/C × ar/en/he × light/dark × desktop 1280/phone 375, clickable through index → explainer → how-to → Q and A → 404, plus the Hebrew-missing page. **Waiting on Basel's pick (A recommended).** Nothing below the pick is refined until he answers.

---

## 1. Information architecture

### Objects and their names

| Object | العربية | English | עברית | What it is |
|---|---|---|---|---|
| Help centre | مركز المساعدة (short: مساعدة) | Help centre (short: Help) | מרכז העזרה (short: עזרה) | `/help`, `/en/help`, `/he/help`: the index |
| Cluster (topic) | موضوع | Topic | נושא | A group of pages on one subject. Three in v1 (below). Internal word "cluster" never shows |
| Explainer | شرح | Explainer | הסבר | "What is…" page: the answer, the dated rule, the source |
| How-to | خطوات في «متابعة» | Steps in MTB3A | שלבים ב-MTB3A | A guide from `src/content/guides/*.json` rendered on the web (MUT-678) |
| Q and A | أسئلة | Questions | שאלות | Short questions and answers, each with its own anchor (`#q1`) |
| Last reviewed | آخر مراجعة | Last reviewed | נבדק לאחרונה | Date from `reviews.json` (T5), only on pages that cite a rule |
| Source | المصدر (link text: صفحة سلطة الضرائب) | Source (link: The Tax Authority's page) | מקור (link: אתר רשות המסים) | The authority's own page, new tab |
| Dated rule | (no label; starts "كما في {date}، وفق سلطة الضرائب:") | "As of {date}, per the Tax Authority:" | "נכון ל-{date}, לפי רשות המסים:" | The only place a threshold or amount may appear (T2) |

The three clusters (names chosen so "receipt" means one thing per cluster):

| Key | العربية | English | עברית | Languages |
|---|---|---|---|---|
| allocation | رقم التخصيص وسلطة الضرائب | Allocation numbers and the Tax Authority | מספר הקצאה ורשות המסים | ar, en, he |
| documents | المستندات التي تُصدرها | Documents you issue | מסמכים שמפיקים ללקוחות | ar, en, he |
| receipts | إيصالات المصاريف | Expense receipts | none | ar, en |

### URLs (T3, MUT-691 D2)

`/help` (Arabic, x-default), `/en/help`, `/he/help`; pages `/help/<slug>` with the same ASCII slug in every language. Seeded slugs: `allocation-number` (explainer), `connect-tax-authority` (how-to = guide `tax-authority`), `allocation-number-questions` (Q and A; `why-no-allocation-number` in C), `scan-receipt` (how-to, ar/en only). Alternative B replaces page slugs by topic slugs: `allocation-number`, `invoice-documents`, `expense-receipts`, with `#answer`, `#rule`, `#steps`, `#questions`.

No cluster pages in A or C (the index is the cluster view; T3 only adds `/help/<cluster>` if a layout needs it).

### What links to what (recommended A)

- Header (every help page): wordmark → landing (`/` or `/en/`; on `/he/` pages → `/he/help` until MUT-689 ships a Hebrew landing), Help → index, Sign in (desktop only), language switch, Create an account.
- Index → each page (cards list the pages in the cluster with a quiet type tag).
- Explainer → its how-to (one "In MTB3A" bridge card) and the source; rail → the cluster's other pages.
- How-to → Create an account (end band), source; rail.
- Q and A → how-to (inline, inside the answer that needs it), source; rail.
- Every page → support email line, footer (Help, Privacy, Terms).
- Landing footer gains Help (`/help`, `/en/help`).

## 2. Entry points (ranked)

1. **A search result landing directly on an article.** The main one: the person never sees the index. So the article carries everything needed to act: the answer in the first screen, the rule with its date, the one next step. (Principle 1, starts where they are.)
2. **WhatsApp link from an accountant or a colleague.** The path carries the language (`/he/help/allocation-number`), so the preview and the page open in the client's language. Preview = `og:title` (page title) + `og:description` (the lead) from MUT-691's head builder.
3. **Support replies** paste the URL in the person's language. Q and A anchors (`#q1`) let a reply point at one answer.
4. **Landing page:** footer Help link; the FAQ answers about invoices, receipts and the accountant link the matching page on the noun already in the sentence (no new sentence).
5. **Portal guide drawer / phone guide sheet:** **not in v1.** An "Open on the web" button sends a signed-in person out of the app to read the same text (breaks principle 1 and 3). What the job "a link I can forward" needs is a *Share* action (phone share sheet, portal Copy link) that shares the `/help` URL in the app's language. That touches Flutter and the portal drawer, which this epic excludes (plans: no Flutter change): propose it as a follow-up ticket under MUT-672.
6. **Help 404** and the Hebrew "also in Arabic and English" line on `/he/help` route people back in.

## 3. Journeys

**Searcher, first visit (owner or office worker, phone, Arabic, between jobs).** A buyer's bookkeeper refused an invoice: "where is the allocation number?". Searches رقم تخصيص فاتورة → lands on `/help/allocation-number` → reads the one-sentence answer and the dated rule without scrolling far → sees "In MTB3A: Connect to the Tax Authority" → either leaves with the answer (a success: they request the number on gov.il) or opens the how-to → reads four steps with scenes → Create an account (new tab, `landing_cta_clicked {from: help, help_page: howto, help_cluster: allocation}`). Hundredth visit: none; they come back through search, or a bookmark, to the same URL.

**MTB3A user.** Inside the product the guide drawer already answers. The web pages matter when they are away from the app (a colleague asks, a support reply, a search for "متابعة رقم تخصيص"). The page reads the same as the in-app guide (one source, MUT-678). The header's Sign in link (desktop) takes them back; on a phone they use the app.

**Accountant (desk, desktop, often reading Hebrew).** Finds `/he/help/allocation-number` (search or from a colleague), switches to the client's language with the switch (URL becomes `/help/allocation-number`), copies the address bar, sends it on WhatsApp. The client opens it in Arabic, the rail shows the how-to next. For the receipts cluster (no Hebrew) the accountant reads Arabic or English; `/he/help` says the topic exists in those languages.

## 4. Flows and edges

| Situation | What happens | Why |
|---|---|---|
| `/he/help/scan-receipt` (page has no Hebrew) | A small static page in Hebrew chrome: "הדף הזה קיים בערבית ובאנגלית", the page's Arabic title, two buttons **العربية** / **English** to the same slug. `noindex`, not in the sitemap, no `he` hreflang. No automatic redirect. | A Hebrew reader may prefer English, an Arab citizen with a Hebrew phone may prefer Arabic: let them pick in one tap rather than guess (principle 3). An honest page beats a silent redirect or a 404 for a link that someone shared. |
| Language switch on a page with no Hebrew | Shows only ع and EN. | Never offer a dead end (principle 3). |
| `/he/help` index | Shows the two Hebrew clusters, then one line "נושאים נוספים בערבית ובאנגלית: العربية · English". | The receipts topic exists; say so in one line, no explanation. |
| Unknown slug `/help/allocation-numbr` | Real HTTP 404 (MUT-691 D3) in the path's language: help-not-found 160×160, "Page not found", one button to the help index, the support line. `_redirects`: `/en/* /en/404.html 404`, `/he/* /he/404.html 404`, `/* /404.html 404`. | Calm, one way out (principle 5). Per-language 404 so a Hebrew mistype doesn't land in Arabic. |
| Unknown language prefix or `/help/` with a trailing slash | Netlify normalises the slash; an unknown prefix is the root 404. | |
| Slow network | Prerendered HTML shows the full text before any JS; fonts `swap`; every art box has a fixed size, so nothing jumps. No spinner on any help page. | Survives interruptions (principle 4). |
| Offline after load | The page stays readable; links to other pages need the network and fail the browser's way. No offline banner. | A static page has nothing to sync. |
| JS off | Everything works: links are real `<a href>`, the language switch is links, B's sections are native anchors, C's folded details are `<details>`. Lost: the cookieless analytics only. | MUT-691 prerender; the help header shows its CTA all the time, so no scroll-driven state is needed. |
| WhatsApp / iMessage preview | Title + lead in the page's language, the share image from MUT-691 (today Arabic-only). | See conflict 6: an English or Hebrew link shows the Arabic card. |
| Signup closed (no signup URL) | CTA reads "Request an account" and goes to `/#get-it` (or `/en/#get-it`), as on the landing. | Same rule as `HeaderCta`. |
| Starter plan on | Help still says **Create an account**, never "Start free". | No plans or prices on help pages (conflict 1). |
| Flag-gated feature (e.g. Claude) | The how-to shows a tag "متاح عند الطلب / Available on request / זמין לפי בקשה" beside its eyebrow (MUT-678 AC3). | A fact, not a plan or a price. |
| Law page whose review is overdue | Never shown stale: the build fails (T5). The visitor never sees an "outdated" banner. | |
| Source link | New tab, `rel="noopener noreferrer"`, label is the authority's name, never the URL. | |
| The 90-day reconnect | Shown as MTB3A's behaviour (how-to note, Q3 answer), never inside the dated-rule block or next to "per the Tax Authority". | T10. |
| Signed-in user | Same pages; no account state is read (website bundle has no portal code, T6). | |

## 5. State inventory

**Index.** Default (three cluster cards in ar/en; two in he + the "also in" line) · light/dark · desktop (3 columns) / phone (stacked) · a cluster with no page in the language is hidden · a page not yet published is absent (adding a file adds it, MUT-692 AC3).

**Explainer.** Default: crumbs, h1, lead (the one-sentence answer), explainer art 160×160 (beside the title on desktop, after the lead on a phone), dated-rule block + "prevails" line + source, body paragraphs, the "In MTB3A" bridge, meta (last reviewed, source), rail / "In this topic", support line · no guide in this language → bridge hidden · no rule cited → no rule block, no date (source still shown if any) · missing review / overdue → build fails, never rendered.

**How-to.** Default: crumbs, eyebrow "In MTB3A", h1, lead, numbered steps with scenes 160×160 (RTL file when one exists), note (`role="note"`), "If it doesn't work", Create an account band, source · no note / no ifStuck / no source → that part absent · flag-gated → "Available on request" tag · signup closed → Request an account · no Hebrew → not built in he (the Hebrew-missing page answers instead).

**Q and A.** Default: crumbs, h1, list of questions (h2 each, `id="qN"`), answers (paragraph or short list), inline link to the how-to where an answer needs it, meta with last reviewed when any answer cites a rule · opened at `#qN` → scrolled to that question.

**404.** One state per language prefix; `help_page = not_found` in the event.

**Not-in-this-language page.** One state per missing (page, language); noindex.

**Shared chrome.** Header (desktop: wordmark both names, Help, Sign in, switch, CTA · phone: wordmark active name only, switch, CTA short label) · footer · skip link · focus ring · dark mode by OS or the site toggle (tokens, `data-theme`).

## 6. Copy deck (shell strings; content is MUT-694/695/696/697)

Minimal; no explainer or reassurance lines. Hebrew is formal (infinitive / impersonal forms), terms to be checked against MUT-683's glossary. Arabic needs a native read. Dates: Western digits, Levantine months in Arabic (DESIGN.md, ADR-253): "15 تشرين الثاني 2026".

| Key | العربية | English | עברית |
|---|---|---|---|
| help | مساعدة | Help | עזרה |
| helpCentre (index h1) | مركز المساعدة | Help centre | מרכז העזרה |
| signIn | سجّل الدخول | Sign in | כניסה |
| signup | أنشئ حسابًا | Create an account | פתיחת חשבון |
| signupShort (phone header) | أنشئ حسابًا | Sign up | הרשמה |
| request | اطلب حسابًا | Request an account | בקשת חשבון |
| langLabel | تغيير اللغة | Switch language | החלפת שפה |
| lang items | ع · EN · עב (each with its own `lang`) | same | same |
| skip | تخطَّ إلى المحتوى الرئيسي | Skip to main content | דילוג לתוכן הראשי |
| breadcrumb (aria) | مسار التنقل | Breadcrumb | נתיב ניווט |
| newTab (sr-only) | (يُفتح في علامة تبويب جديدة) | (opens in a new tab) | (נפתח בכרטיסייה חדשה) |
| inTopic | في هذا الموضوع | In this topic | בנושא הזה |
| reviewed | آخر مراجعة: {date} | Last reviewed: {date} | נבדק לאחרונה: {date} |
| source | صفحة سلطة الضرائب | The Tax Authority's page | אתר רשות המסים |
| asOf | كما في {date}، وفق سلطة الضرائب: | As of {date}, per the Tax Authority: | נכון ל-{date}, לפי רשות המסים: |
| prevails | النص الرسمي لسلطة الضرائب هو المرجع. | The Tax Authority's own text prevails. | הנוסח של רשות המסים הוא הקובע. |
| inApp (eyebrow) | في «متابعة» | In MTB3A | ב-MTB3A |
| ifStuck | إن لم ينجح | If it doesn't work | אם זה לא עובד |
| onRequest | متاح عند الطلب | Available on request | זמין לפי בקשה |
| contact | للتواصل: info@mtb3a.com | Contact: info@mtb3a.com | לפניות: info@mtb3a.com |
| notFound | الصفحة غير موجودة | Page not found | הדף לא נמצא |
| toHelp | إلى مركز المساعدة | Go to Help | למרכז העזרה |
| type tags | شرح · خطوات · أسئلة | Explainer · Steps · Questions | הסבר · שלבים · שאלות |
| notInHebrew (h1) | — | — | הדף הזה קיים בערבית ובאנגלית |
| alsoIn (he index) | — | — | נושאים נוספים בערבית ובאנגלית: |
| footer | متابعة · مساعدة · الخصوصية · الشروط | MTB3A · Help · Privacy · Terms | MTB3A · עזרה · פרטיות · תנאים |
| B: onPage / sections | في هذه الصفحة · الجواب · القاعدة · الخطوات · أسئلة | On this page · Answer · The rule · Steps · Questions | בדף הזה · התשובה · הכלל · השלבים · שאלות |
| C: details / nextQs | التفاصيل · أسئلة أخرى | Details · Other questions | פרטים · שאלות נוספות |

Brand: Arabic copy says «متابعة», English and Hebrew say MTB3A (as the guides do). The baseline mockup's "مصلحة الضرائب" and "support@mtb3a.com" are replaced by سلطة الضرائب (the Tax Authority's own Arabic) and info@mtb3a.com (pending Basel).

Seeded content in the wireframes (draft for MUT-695/697, not signed off): the allocation-number explainer, the Tax Authority how-to (ar/en exactly as `tax-authority.json`; Hebrew drafted), three Q and A (two cite the Tax Authority, one is MTB3A's 90 days), the scan-receipt how-to (from `guides-draft.md`), and one-line answers for the other six index entries.

## 7. The three alternatives

| | A · Library with a topic rail | B · One topic, one scroll | C · Questions first |
|---|---|---|---|
| Thesis | Every search lands on one page that does one job; a rail lists the rest of the topic. | The topic's single page answers, gives the rule, the steps and the questions without leaving it. | The help centre is the list of questions people type; each page opens with the one-sentence answer, steps follow, details fold. |
| Index | Three cluster cards (art 120×96, title, its pages with a type tag). | Three wide topic rows (art 120×96, one-line answer, section chips). | A list of questions with one-line answers, grouped under the cluster name (art as a small group mark on desktop). |
| Article | Crumbs, answer, rule, body, "In MTB3A" bridge; sticky rail at the start side; on phone the rail becomes an "In this topic" card after the article. | Sticky table of contents (desktop) / sticky chip bar (phone); sections #answer #rule #steps #questions. | Single 760 column: question as h1, answer card with the dated rule line, then the step strip or a bridge, "Details" folded, "Other questions". |
| Best at | One intent per URL (each query has a page); MUT-692's three templates and MUT-678's per-guide URL map 1:1; plans T1–T4 unchanged; all delivered art at its drawn size. | Phone searcher: one load answers everything; one link for an accountant (`#steps`); one review per topic. | Matching search wording; answer above the fold; troubleshooting questions as first-class pages. |
| Costs | "What" then "how" is two pages; rail drops below on phone; most pages to write and review. | One URL competes for several queries; MUT-678's guide URL becomes an anchor or redirect; T2 becomes page-per-topic; long pages; Hebrew all-or-nothing per topic. | No cards; help-explainer-* unused; explainer and Q and A merge (two templates, not three); folded details; risk of thin pages. |
| Learns from | Morning / Green Invoice (cluster cards, flat slugs, related guides, end CTA); Zendesk (language in path). | Kol Zchut (one section per document, dated, notable points); gov.il service pages. | Stripe support (question titles, excerpts); Midrag Q and A; Morning's "why no number" list. |

**Recommendation: A.** The main entry is a search landing on an article, so the decisive question is what each query lands on. A gives every target query its own page (research §6 and the shape's "one page per intent" risk), keeps the planned content model as it is (T1–T4, MUT-678's stable guide URL, MUT-692's three templates), uses every delivered asset at its drawn size, and keeps Hebrew per page, which the receipts cluster needs. Two things from C are folded into A as content rules, not layout: page titles phrased the way people search (MUT-694), and the lead is the one-sentence answer (already T2's `lead`). B's strength (one scroll) is covered by A's bridge card and rail at the cost of one tap.

## 8. Decisions (principle + example)

1. **Answer first.** The lead is the one-sentence answer; on a phone the art comes after it, never above. Principle 8 / 3; Stripe's question-shaped pages.
2. **One dated rule block per law page**, directly under the lead: "As of {date}, per the Tax Authority:" + the rule + "The Tax Authority's own text prevails." + source. Structural (T2), never in body text. gov.il disclaimer; Kol Zchut's visible date; research "avoid" 1 (Morning's undated pages).
3. **Last reviewed only where a rule is cited**; how-to pages show the source only. Basel's law policy; T5.
4. **Language switch lists only the page's languages; a missing-language URL is a small choice page, not a redirect or a 404.** Principle 3; gov.il's identical-slug path languages.
5. **Language in the path, never stored** (MUT-691 D2), so a shared link opens in the sender's chosen language. Zendesk / gov.il.
6. **Create an account always in the help header** (no hero to mirror), one big CTA only at the end of a how-to; explainers bridge to their how-to, not to signup. Principle 3, one next step; Morning's end CTA.
7. **Support is one quiet line at the end** (address only), no contact form, no "was this helpful", no share button, no search box. Principle 5 (calm) and the epic's out-of-scope list.
8. **Topic names separate the two kinds of receipt** ("Documents you issue" vs "Expense receipts"). Principle 8, labels people use; the copy deck's own receipt/إيصال overlap.
9. **No cluster pages** (the index is the cluster view). Fewer thin pages; T3.
10. **Western digits, Levantine months** (DESIGN.md, ADR-253), ₪ amounts in the rule only; numbers and the mail address isolated (`bdi`/`dir=ltr`) in RTL. Principle 7.
11. **RTL designed, not mirrored:** rail on the start side (right in Arabic/Hebrew), forward chevrons are the bidi-mirrored ›, external-link arrow points to the reading end (↖ in RTL), step scenes use their `-rtl` files.
12. **Phone header:** wordmark in the active language only, switch, short CTA label (as the landing does at ≤ 400 px); Sign in hidden. Landing MUT-231.
13. **The 90-day reconnect is MTB3A's**, said in the how-to note and a Q and A, never under "per the Tax Authority". T10.
14. **Hebrew wordmark goes to `/he/help`** until a Hebrew landing exists (MUT-689), so a Hebrew reader isn't dropped into Arabic.
15. **Accessibility:** one h1 per page, breadcrumb `nav`, language links carry `lang`, skip link, 44 px targets in lists, the brand focus ring, art is decorative (`alt=""`) with the text carrying the meaning, smooth scroll off under reduced motion.

## 9. Assets beyond what is delivered

- **A:** none. help-cluster-* 120×96 (cards), help-explainer-* 160×160 (explainer), guide-* 160×160 (steps), help-not-found 160×160.
- **B:** none. Same files: cluster art on index rows, explainer art at the topic head.
- **C:** none. Cluster art as group marks; guide scenes shown at their central 120×96; help-explainer-* unused.
- **All, to check (not new):** `help-cluster-documents`, `help-explainer-documents` and `guide-invoice-2` have no `-rtl` file; confirm with Claude Design that they read correctly unmirrored (symmetric), or ask for the RTL files.
- **Optional, all (MUT-693's call):** a language-neutral share image (1200×630) so English and Hebrew WhatsApp previews don't show the Arabic card. Prefer reusing an existing mark-only card if one exists.

## 10. Rule conflicts and open questions (for the planner / Basel)

1. **"Start free" on help pages.** The landing's CTA says "Start free" when the Starter plan is on (MUT-731); that names a plan. Help pages always say "Create an account". Technical choice taken; no question.
2. **"Israel" in Hebrew search terms.** The reform is searched as "חשבוניות ישראל" (research §4). The no-"Israel" rule (pending Basel, shape Q3) covers English titles; extend the same exception rule to Hebrew titles/meta only when MUT-694 measures the term. MUT-696's ticket summary says "Israeli invoice documents": page copy must not.
3. **The Tax Authority guide has no Hebrew.** MUT-695 requires a Hebrew how-to, but `tax-authority.json` is ar/en and T2's `he` rule covers help pages, not guides. The guide schema needs the same optional `he` (MUT-678/695, terms from MUT-683). The wireframe's Hebrew steps are a draft.
4. **Invoicing availability.** If issuing with allocation numbers is still "live for selected accounts", the Tax Authority how-to needs the "Available on request" tag (MUT-678 AC3). Basel's call; the tag is in the copy deck (`onRequest`) and sits beside the how-to eyebrow in any alternative.
5. **Hebrew signup.** "פתיחת חשבון" opens the portal signup, which has no Hebrew until MUT-686.
6. **Share card language.** og:image is the Arabic card on every language today (MUT-691); see §9.
7. **Arabic credit-note term** (إشعار دائن, the product's own) is unsettled until MUT-694 (research §4).
8. **Numerals:** the brief suggested Arabic-Indic digits as an option; the site convention is Western digits (DESIGN.md), so the wireframes use "15 تشرين الثاني 2026".
9. **Pending from the shape, unchanged:** support email info@mtb3a.com; reviewer; no "Israel"; cookieless counting; the layout pick (this page).
10. **Portal/phone "Share this guide"** as a follow-up ticket (entry point 5), not in this epic.

## 11. What changed from the baseline mockup (`guides-and-help/mockups/index.html`)

The baseline is closest to A without the rail. Changed: rail / "In this topic"; dated-rule block with the "prevails" line; last-reviewed only on rule pages; the Hebrew index hides the receipts cluster and says where it is; the missing-language page; per-language 404; info@mtb3a.com; سلطة الضرائب instead of مصلحة الضرائب; «متابعة» in Arabic copy instead of "MTB3A"; topic names that separate the two kinds of receipt; the guide copy from the shipped `tax-authority.json` instead of the earlier draft.
