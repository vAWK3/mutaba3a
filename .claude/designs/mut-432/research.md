# MUT-432 research: log receipts and card statements from your own Claude (MCP)

Date 2026-12-07. Research only, patterns not copy. [verified] = read on a live page, URL given. [search] = from a search snippet or third party, not read on the vendor page. [mine] = my own suggestion or inference.

## 1. The person's life (short)

- **Who:** freelancers, sole traders (Israeli עוסק פטור / עוסק מורשה), small firms; also a personal profile beside one or more business profiles. They already talk to an AI assistant for other work. [mine]
- **What they hand over:** a folder of receipt photos and PDFs (phone camera roll, email attachments, WhatsApp images) and a monthly card or bank PDF statement. Usually at month end or before a VAT/accountant deadline, mostly on a laptop (desktop Claude / Claude.ai) because the statement PDF lives in email or the bank site; receipts are captured on the phone. [mine]
- **What they do today:**
  - Israel: photograph or WhatsApp the receipt into Morning (ex Green Invoice), which reads it and adds an expense ready for the accountant; monthly expense report sent to the accountant automatically or on demand. [verified] https://www.greeninvoice.co.il/magazine/expenses (marketing page; accuracy not stated). Others named in the brief (iCount, Rivhit, Hashavshevet) not researched.
  - Many just send a WhatsApp album or a shoebox of paper to the accountant, or keep a spreadsheet. [mine]
  - Arab region: Wafeq says its OCR fills vendor, reference, date, currency, amount from an attached receipt and reads Arabic bills, and detects columns in bank statements/CSV with suggested mapping. [search, vendor marketing] https://www.wafeq.com/en-qa/product-updates/optical-character-recognition-ocr . Same source claims Qoyod has no OCR (competitor claim, unverified). Bank feeds are generally unavailable across Middle Eastern banks, so statements are imported by hand. [search] https://www.wafeq.com/en/wafeq-vs-zoho-books
- **Pain that MCP removes:** the person must decide per item "which business is this?" and then retype or re-upload. Their Claude already has the files and the conversation.

## 2. Similar apps (what each does, how connecting works, scope, destination, review, duplicates)

### 2.1 QuickBooks (Intuit) official Claude connector
- Connect: Claude.ai Customize > Connectors > QuickBooks > Connect > sign in with Intuit > **select the company** > choose permissions. [verified] https://quickbooks.intuit.com/learn-support/en-us/help-article/accounting-bookkeeping/use-quickbooks-connector-claude/L3YBlo6Ht_US_en_US
- Scope: personal Claude connection bound to ONE company chosen at connect time. Third-party guide says one connector = one company, second company = second install; Intuit has no read-only accounting scope. [search] https://anythingmcp.com/guides/connect-quickbooks-online-to-claude . Third-party Meridian lets you pick several companies and read-only/read-write per company [search, vendor] https://claude.com/marketplace/connectors/meridian-connector-for-quickbooks
- Review: only deletes and payment reminders ask for confirmation; created invoices are saved immediately and the page tells you to check them in QuickBooks. [verified, same URL]
- Duplicates: not described.
- Takeaway: entity chosen once at connection = simple, but wrong for a person with several businesses (they would need several connections).

### 2.2 Xero MCP server (XeroAPI, open source)
- Connect: local server with Custom Connection (client ID/secret tied to ONE organisation) or Bearer Token mode meant for several accounts at runtime. [verified] https://raw.githubusercontent.com/XeroAPI/xero-mcp-server/HEAD/README.md
- Destination: tenant is fixed by credentials; README does not describe a per-item picker. Does not say whether create tools make drafts (update tools act on draft documents).
- Not a consumer connector; developer setup. Shows the "one credential = one org" default.

### 2.3 Ramp MCP (Claude and ChatGPT directory; `https://mcp.ramp.com/mcp`)
- Connect: person installs from Claude/ChatGPT directory or adds URL, browser OAuth. **Person-level**; at sign-in choose **Full access or Read-only**. Tool sees only what the person's role allows, actions attributed to the person. Connection expires after 30 days and is renewed by reconnecting. Admins can restrict who may use it (role, department, user). Demo URL with sample data. [verified] https://support.ramp.com/hc/en-us/articles/45516494479891-Ramp-MCP ; demo/admin restriction [search] https://agents.ramp.com/docs/mcp/setup
- Write: with full access, submit expenses and **upload receipts**; approvers can approve or reject in chat.
- Review: page does not say whether chat asks confirmation before writes.
- Takeaway: read-only vs full at consent, 30-day expiry, attribution to the person, demo mode.

### 2.4 Notion MCP
- Connect once from AI app or Notion's gallery; managed in Settings > Notion MCP. Acts with the person's own permissions, "does not bypass" them. Enterprise admins approve or block clients (tab "Manage workspace clients"), see who connected, disconnect all; unapproved clients show "Disabled by admin". [verified] https://www.notion.com/help/notion-mcp ; approval flow [search] https://www.notion.com/help/set-up-enterprise-managed-connections-for-notion-mcp
- Scope: person-level connection + optional admin policy layer. Page does not describe a workspace picker or write confirmation.
- Takeaway: person-level switch with an owner-level override and a visible "who connected" list.

### 2.5 Expensify (SmartScan, multiple workspaces)
- Routing: every new expense/report goes to the person's **default workspace**; change in Settings > Workspaces > Group > Make Default; to use another, pick the workspace on the report's Details, and it can be moved afterwards by changing the Workspace field. [verified] https://help.expensify.com/articles/expensify-classic/workspaces/Navigate-multiple-workspaces
- Help advises selecting the workspace before creating an expense, to land correctly. [search] https://help.expensify.com/articles/expensify-classic/workspaces/Expense-Settings
- Users complain (community) that a scanned receipt lands in an unwanted report; workaround is to detach it. [search, user post] https://community.expensify.com/discussion/comment/15392 . No Expensify MCP found.
- Takeaway: a default destination plus cheap "move" is the proven pattern.

### 2.6 Dext Prepare and Hubdoc (multi-client capture)
- Dext is accountant-first: items arrive by app, web upload, per-user email address, WhatsApp, Dropbox; priced per client. [search, review sites] https://www.trustradius.com/compare-products/dext-vs-expensify
- Duplicates: three modes (automatic delete, review in the costs inbox, off), set as account default, per supplier or in bulk; flagged items can be deleted, attached to the original or kept; costs only, admin roles only. [search] https://help.dext.com/en/articles/216124-how-does-dext-handle-duplicate-documents
- Review: items sit in an inbox for approval then publish to the accounting package; a reviewer says Dext allows batch approval where Hubdoc needs one-by-one. [search, single review] https://www.trustradius.com/reviews/dext-prepare-with-receipt-bank-2024-12-13-10-16-23
- Hubdoc routing details not found. Per-item entity routing mechanism of Dext not confirmed.

### 2.7 Morning (Green Invoice), Wafeq (local context, see section 1)
- Morning: photo or WhatsApp in, auto-read, lands "ready for the accountant" (a review state, not silent booking). [verified] https://www.greeninvoice.co.il/magazine/expenses
- Wafeq: OCR fills fields, "user completes only what was not detected". [search]

### Not researched (time): Stripe MCP, Linear/Asana connect pages, FreshBooks, Shoeboxed, Brex, Expensify AI.

## 3. Words

Vendors' words seen: "Connectors", "Connect", "Full access / Read-only", "Manage workspace clients", "Disabled by admin", "Default workspace", "Make Default", "Costs inbox", "suspected duplicate", "ready for the accountant", "needs attention / missing receipts" (Ramp tool names, [search]).

Suggested MTB3A copy vocabulary (minimal, per Basel's rule; Arabic Levantine-friendly, Hebrew; [mine], needs native review):

| Concept | English | Arabic | Hebrew |
|---|---|---|---|
| Connect your AI | Connect Claude | ربط Claude | חיבור Claude |
| Connected apps | Connected apps | التطبيقات المرتبطة | אפליקציות מחוברות |
| Added by AI | Added by Claude | أضافها Claude | נוסף על ידי Claude |
| Review | To review | بانتظار المراجعة | ממתין לבדיקה |
| Approve / approve all | Approve / Approve all | اعتماد / اعتماد الكل | אישור / אישור הכול |
| Destination | Goes to | تُسجَّل في | יירשם ב |
| Which business | Business / profile | النشاط / الملف | עסק / פרופיל |
| Receipt / statement | Receipt / Statement | إيصال / كشف حساب | קבלה / דף חשבון |
| On / off | Allow Claude | السماح لـ Claude | לאפשר ל-Claude |
| Possible duplicate | Possible duplicate | قد يكون مكرّرًا | ייתכן כפול |
Notes: Basel's rule: profile label in the portal for matters is «الملف» (kept); keep "Claude" in Latin script in all three languages; times 24h; dates Levantine month names.

## 4. Steal and avoid

1. **Connection scope: per person, not per profile (steal Ramp + Notion; avoid QuickBooks/Xero).** QuickBooks/Xero bind the connection to one company, so someone with 3 businesses needs 3 connectors. Ramp and Notion bind to the person and act with that person's permissions, attributed to them. MTB3A: one connection under "You", sees all the person's profiles; person-level on/off. Also copy Notion's visible "connected apps" list with disconnect, and Ramp's consent choice **Full vs Read-only** plus expiry/re-consent. Consider an owner-level override later (Notion enterprise approve/block) for co-owned profiles: a co-owner's Claude should only write to profiles where they have write rights.
2. **Destination per item: default + suggestion from history + always editable (steal Expensify default-workspace + move; avoid silent default).** Expensify's "default workspace" produces the "landed in the wrong place" complaint, and QuickBooks saves immediately. MTB3A today asks the destination every time (inbox or profile), which is safe but chatty for 40 receipts. Option: tool returns a per-vendor suggested profile (from past entries via find_similar_expenses) and Claude proposes a table "receipt, vendor, profile" for one confirmation; unknown vendor goes to inbox, never to a guessed profile. Wrong-profile fix must be one tap (move between profiles).
3. **Approval: land in a review state in the app, approve in batch (steal Dext inbox + batch approve + Morning "ready for the accountant"; avoid QuickBooks "saved right away").** The chat is good for asking intent; the app screen is the place for 30 rows. Items from Claude arrive marked "added by Claude" in the inbox (already built) and can be approved all at once, with edits inline. A reviewer praises Dext batch approval over Hubdoc row-by-row [single review, [search]]. Hybrid recommendation [mine]: Claude proposes in chat, writes to inbox, person approves in the app; never auto-book into a profile without a stated destination.
4. **Duplicates: flag, never silently delete (steal Dext modes; avoid its "automatic delete" default for money).** Dext offers auto-delete / review / off and lets you keep, delete or attach to original. MTB3A already has statement-line to receipt matching (currency + amount, +-3 days, similar vendor). Reuse: show "possible duplicate" in the review screen with keep / merge; same rule across the person's own profiles (cf. MUT-1362). Auto-delete only for exact repeat of the same uploaded file hash.
5. **Safety dial at consent (steal Ramp).** Read-only option for people who only want questions answered; write access separately. Connection expiry (Ramp: 30 days) is a trade: safer, but friction; pick longer than Ramp for a bookkeeping habit or silently refresh, [mine]. Demo/sample-data connection (Ramp) is a cheap way to try before turning on writes; maybe a sample profile.
6. **Do not rely on file upload from the chat (avoid; see 5).** And do not make setup developer-only (Xero's client ID/secret): MTB3A's OAuth connector via Claude.ai custom connector is the right shape; add a `how_to` tool and a short in-app "Connect Claude" page with three steps, since custom connector URL entry is already a high bar.

## 5. File upload from a Claude.ai chat: verified facts

- Anthropic's connector file-transfer feature (upload from chat to a remote MCP tool, download back) exists but is **beta**, uses an experimental MCP extension `io.modelcontextprotocol/files`, and expects breaking changes. [verified] https://claude.com/docs/connectors/building/files
- **It only works for connectors added from the Connectors Directory** with the address matching the listing exactly. Adding by URL does not link the connector to a listing; unlinked connectors receive no files and Claude strips files from their results, with no error to the server. [verified, same URL]
- Support article states directly: custom connectors and MCP servers you add yourself do not support file transfers. [verified] https://support.claude.com/en/articles/18534325-send-files-to-connected-apps-and-save-files-from-them
- Other requirements: MCP revision 2026-07-28 over Streamable HTTP; SDK that can return `upload_required` (TypeScript SDK 1.32.2 supports neither); Anthropic must approve the storage hosts; storage accepts whole file in one PUT/POST; a fixed server URL (per-customer URLs are not supported); account must have access (email mcp-review@anthropic.com for testing). [verified]
- Team and Enterprise: Owner must enable "File uploads to connectors" (off by default). Not available in orgs with HIPAA, zero data retention, IP allowlist etc., nor in incognito chats or scheduled tasks. [verified, both URLs]
- Flow: tool declares a file argument (`x-mcp-file`, with accept types and maxSize); first call gets name/type/size/digest, server returns signed upload URL (`upload_required`), Anthropic servers PUT the bytes, Claude calls again and the tool runs. Limits: 10 files per call (Claude Code 8), response under 1 MB, ~200 s total in a chat, 60 s per call; chat-side limits 400 MB per file, 500 MB total, 10 files. [verified]
- Consequence for MTB3A: our current `start_receipt_upload` / `complete_receipt_upload` (Claude PUTs to a signed URL itself) cannot work from Claude.ai chat sandbox without network egress to our host, and the official `files` extension is closed to custom connectors. Routes: (a) get listed in the Connectors Directory then implement the extension (costly: listing review, host approval, new SDK, revision 2026-07-28); (b) works today in Claude Code/Desktop where Claude can PUT bytes from disk; (c) in Claude.ai chat, read the receipt in the model and send **extracted fields** (vendor, date, amount, currency, category) via add_expense with the file attached later in the app (item lands in inbox "needs receipt image") or via the email-in route (MTB3A already has receipts by email, MUT epic); (d) text-only dump of statement rows (Claude reads the PDF, passes rows as structured JSON; batch tool with many rows). (c)+(d) are the realistic near-term path. [mine]
- MCP spec side: tool results can carry text, image, audio, embedded resources; the general spec has no inbound file type for tool arguments, which is why Anthropic ships the experimental extension. A June 2026 developer post reports the same from testing 7 services. [search] https://dev.to/kenimo49/7-services-0-upload-solutions-why-mcp-file-transfer-fails-2f2o (single developer, treat as supporting only)

## 6. Implications for the open questions (planner shortcut)

- **Several profiles, right landing:** person-level connection; `list_profiles` first; per-item destination with a history-based suggestion per vendor; unknown goes to the inbox; one confirmation for a batch table (steal 4.2). Statement rows: same, per row, plus statement to receipt match already built.
- **Approve in chat or app:** propose in chat (one batch confirmation of destinations), write to the inbox as "added by Claude", approve in the app in batch (steal 4.3). QuickBooks' immediate save is the cautionary tale.
- **On for everyone + person-level switch:** per-person connection, switch under "You", consent choice Full/Read-only, list of connected apps with disconnect, expiry (4.1, 4.5). Operator allowlist (Notion-style admin approve) can stay as a kill switch.
- **how_to tool:** return the three-step current instructions plus the person's profile names and what Claude should ask first; no vendor does this, so no pattern to copy (not found).
- **Upload from Claude.ai chat:** not possible for custom connectors today (section 5); plan on extracted-field entry and email-in, and revisit if a Directory listing is wanted.
