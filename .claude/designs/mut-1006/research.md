# MUT-1006 research: AI receipt reading

Sources: all findings below come from web search snippets (no page was opened in full). Each claim is tagged "from search snippet" unless noted. Vendor marketing is marked as such. Nothing here is verified on a live app.

## The person's moment

- Who: a freelancer or small-firm owner in Israel, Palestine or Jordan, usually on a phone, often right after paying for something or receiving a paper receipt.
- When: at the point of a purchase or payment, or later in a batch when catching up before a tax or VAT deadline.
- Today, when OCR leaves fields empty: they type the amount and date by hand, or photograph the receipt and send it to the accountant (WhatsApp), or leave it unfiled.
- Pain signals in the wider market: fields that are blank or wrong (for example a pre-VAT subtotal taken as the total), and the first purchase from a new merchant needing a manual category. Vendor evidence for this is in the Zoho and Ramp notes below.
- Our prod baseline (from internal grading, not research): amount right 42%, date 61%, vendor 22%. Most of the time the problem is a blank, not a wrong value.

## Similar apps

### Expensify (SmartScan)
- Flow: in-app camera or upload; SmartScan fills merchant, date, amount, currency; user edits before submit. Reported scan time "usually 5 to 15 seconds" (mirror docs site) or "a few seconds" (vendor help). From search snippet.
- Fail state: "Receipt scanning failed. Enter details manually." Fix is manual entry or "Replace" to rescan; the image stays attached. Source: https://help.expensify.com/articles/expensify-classic/expenses/Troubleshoot-SmartScan-Issues (from search snippet)
- Opt-in or always on: scanning is on by default. No opt-in toggle for SmartScan found. Gap.
- Disclosure: subprocessor page lists cloud storage and transcription vendors that receive receipt images (https://use.expensify.com/subprocessors, from search snippet). Privacy policy: https://use.expensify.com/privacy (snippet only; two versions indexed, dates unclear). A terms-monitor site says receipts may be used for ML improvement (secondary source, low trust). An old report says some receipts went to human transcribers (ConsumerAffairs, undated).
- Field marking: not found in snippets. Gap.
- Limits: community posts and a French pricing page cite 25 free SmartScans per month; after that, manual upload. Conflicting reports say the free limit was removed in July 2025. Status unclear; check the pricing page. Source: https://community.expensify.com/discussion/comment/16489 and https://fr.expensify.com/pricing (from search snippet).
- Complaints: wrong totals and dates on blurry or handwritten receipts (help docs themselves say SmartScan may misread these). No independent SmartScan-specific slowness complaint found.

### Dext (Receipt Bank)
- Flow: capture, then extraction of supplier, date, tax, total, line items; user reviews before anything goes to accounting software. Source: https://dext.com/en/business-owners/data-extraction (from search snippet)
- Accuracy claim: "over 99%" and "99.9%" on some pages. Vendor marketing; no independent audit found.
- AI Assist (2026): each rule set to Manual review or Auto-apply; new rules default to Manual review; only a practice admin can enable it; Dext advises starting in Manual review. Sources: https://help.dext.com/en/articles/615879-managing-dext-ai-assist-guidance and https://help.dext.com/en/articles/500051-what-is-dext-ai-assist (from search snippet)
- Disclosure: data not used to train external models, stays in EU/UK regions, GDPR (vendor help page snippet). No consent screen found. Gap.
- Complaints (G2, mixed): AI suggestions sometimes wrong; slower processing since AI was added. https://www.g2.com/products/dext/reviews (from search snippet)

### QuickBooks Online (receipt capture)
- Flow: camera in mobile app, upload, or email forward; the receipt becomes a transaction to review, edit, or match. Source: https://quickbooks.intuit.com/learn-support/en-us/help-article/track-receipts/get-instant-receipt-reminders-credit-card/L4cSC9MiJ_US_en_US and https://quickbooks.intuit.com/au/blog/product-update/smart-receipt-capture (from search snippet)
- AI: US help says AI picks a category. Region-dependent: a UK article says snap supports home currency only; a Canadian article says other currencies are read. (from search snippet)
- Opt-in: not found. Always on as far as snippets show.
- Field marking and limits: not found in snippets. Gap.

### Zoho Expense (autoscan)
- Fills Date, Amount, Merchant, Currency, Payment mode (Zoho Spend help: https://www.zoho.com/spend/help/expenses/autoscan-receipts/, from search snippet). Some regional pages list only date and amount.
- Categories are not filled from the scan. First expense from a new merchant needs a manual category; later ones can be categorised during autoscan. This is the "vendor memory" pattern we also plan. (from search snippet)
- Failure: receipt marked unreadable (illegible, uninterpretable, or unsupported language); user fills fields by hand.
- Opt-in, disclosure, caps: not found. Gap.

### Ramp (receipt matching)
- Mobile capture, share extension, SMS, Slack and WhatsApp submission; "I don't have a receipt" action on a transaction. Source: https://support.ramp.com/hc/en-us/articles/360042588454-Submitting-Receipts-Memos (from search snippet)
- Reminders: push reminders are off by default; admins set a deadline; email reminder then escalation to manager. Source: https://ramp.com/blog/receipt-compliance/send-automated-reminders-when-receipts-are-overdue (vendor blog, snippet).
- Camera-roll matching: iOS only, on-device, relies on Apple Intelligence; says photos are not sent to a server. Source: https://support.ramp.com/auto-match-receipts-from-your-camera-roll (from search snippet). Claims 90%+ matching accuracy (vendor claim, unverified).
- Relevant to us: on-device vs. cloud is a disclosure choice, and Ramp states it explicitly.

### Wave (receipts)
- Scanning requires the Receipts Plan or Pro plan; free plan only allows manual attachments. Source: https://support.waveapps.com/hc/en-us/articles/15601519996436 (from search snippet). Third-party reviews conflict on this; trust Wave's page.
- Paid tier described as unlimited scans, bulk import up to 10 at a time (Wave page, snippet).
- Opt-in, AI disclosure, field marking: not found. Gap.

### Morning (formerly Green Invoice) and Israeli tools
- Morning: App Store listing does not mention receipt OCR. Result: unknown whether it scans receipts. https://apps.apple.com/us/app/morning/id6444256065 (from search snippet)
- iCount: online accounting for Israeli businesses, Hebrew UI, invoices and receipts that comply with the Israeli tax authority. No expense OCR found. (Wix listing, from search snippet)
- Rivhit: no results found. Unknown.
- Dokka (Israeli app, Hebrew App Store listing): photograph a receipt, it appears in the bookkeeper's dashboard. Says nothing about how fields are read. https://apps.apple.com/il/app/dokka/id1445350786?l=he (from search snippet)
- Harvest: Hebrew receipt scanning page exists but the snippet does not say how it reads Hebrew. https://www.getharvest.com/expenses/receipt-scanner-in-hebrew (from search snippet, title only)

### Google Lens / Microsoft-style readers
- Not searched (search budget). Unknown.

## Content

Patterns from these apps, described in our own words. Do not copy their text.

- Toggle names seen or implied: "SmartScan" (Expensify, a product name, not a toggle), "Auto-apply / Manual review" (Dext AI Assist, per rule). Pattern to borrow: a mode choice with "Review first" as the default.
- Failure copy: "Enter details manually" plus a "Replace" or "Rescan" action (Expensify). Pattern: say what failed and give one next step.
- Unknown field state: "unreadable" (Zoho). Pattern: a receipt-level state, not a per-field error.
- Reminder copy: a deadline set by an admin, then an email, then escalation (Ramp). Pattern for our monthly cap: say the date it resets, not a warning.
- Disclosure: Expensify relies on a subprocessor page; Dext on a data-region and no-training statement; Ramp on-device matching. Pattern: state where the image goes (country or vendor type) next to the toggle, and link the full list.
- Arabic, English, Hebrew: no source found for Arabic or Hebrew wording. Patterns that should read naturally in all three: short verb-first toggles ("Read receipts with AI"), a consent line that names the three things sent (image, date, total) and where they go (EU region), and a cap line that states the number and the reset date. Each language needs a native check; do not translate English literally.

## Steal / avoid

Steal:
1. Dext's default of Manual review for any new automation, with a one-step switch to auto (Dext AI Assist). Matches our "AI fills, person confirms" rule.
2. Zoho's first-merchant-manual, later-automatic category flow (Zoho Expense). Matches our vendor-memory-first plan.
3. Expensify's "Enter details manually" fallback that keeps the image attached (Expensify troubleshooting). Keeps the receipt even when AI is off or capped.
4. Ramp's on-device disclosure, stated plainly (Ramp camera-roll matching). Our LLM call goes to Vertex EU, so say so the same way.
5. Ramp's push reminders off by default (Ramp). Matches our opt-in default off.

Avoid:
1. Expensify's unclear cap history: a limit that changes or shows conflicting numbers in pricing pages. Show our cap number and reset date in-app.
2. Wave hiding receipt scanning behind a paid plan with no explanation in the free tier (Wave). We must say why a paid-only feature is locked, at the moment it is needed.
3. Dext's 99.9% accuracy marketing. Our UI should not promise a percentage; show the field state instead.
4. Expensify's silent use of human transcription (ConsumerAffairs, undated). Our consent line must name who sees the image.
5. Any AI-filled field that looks identical to an OCR-filled field. Reviewers at Dext and Zoho still need to see which source filled a value to check it.

## Gaps

- No page was opened in full; every claim is from search snippets. Verify the Expensify, Dext and Zoho consent and disclosure pages before design sign-off.
- Expensify's current free-scan limit is contradictory. Unknown.
- Field marking (AI vs. OCR vs. manual) was not found for any app. Unknown.
- No consent screen or opt-in flow was found for any app. Unknown.
- Morning, Rivhit and iCount: no receipt-OCR behaviour confirmed. Unknown.
- Google Lens and Microsoft-style readers: not searched.
- Arabic and Hebrew wording from these apps: not found.
- Accuracy and slowness claims are vendor marketing or anecdotal reviews; no independent benchmark found.
