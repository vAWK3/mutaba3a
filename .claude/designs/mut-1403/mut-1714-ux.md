# MUT-1714 UX: one file on a conversation message (MUT-1427 S4)

ux-architect for epic MUT-1403 (planner plan-mut-1403), 2026-12-14. Scope: MUT-1714 only. The client or the accountant adds **one** file (PDF, JPEG, PNG, at most 10 MB) to a message in their conversation, on the portal (`src/hosted/conversations/ConversationDrawer.tsx` + `support/ReplyComposer.tsx`) and the phone (`conversations/conversation_thread_screen.dart`).

Wireframes: `mut-1714-wireframes.html` in this folder (A/B/C, Client/Accountant viewer, a 14-state picker, ar/en/he, light/dark, portal drawer at 1024×700 and phone at 390×844, clickable pick → send → checking → ready → open). **Recommended: A.** Nothing below gets built before Basel picks.

Builds on MUT-1427 alternative A (Basel's pick, 2026-12-11): the conversation drawer (`?thread=` / `?talk=`), the support bubble look, mute covers push and email. Those stay as they are.

**Server shape (the planner's decision, not reopened):** one file per message. A message may be a file with no text. The file is served only once it is uploaded and scanned CLEAN, and only to thread participants. A file waits for its scan before anyone can open it, the sender included. States: uploading, scanning, ready, blocked as infected, failed. The file leaves with the thread and goes into the client's data export.

---

## 1. Information architecture

### Objects and names

| Object | Arabic | English | Hebrew (draft) | Notes |
|---|---|---|---|---|
| The control | إرفاق (A, C) / إضافة (B) | Attach / Add | צירוף / הוספה | `hosted.external.attach` is shipped; it's an icon button with that label for VoiceOver |
| The thing sent | ملف | file | קובץ | one word for PDF and image alike. No «مرفق» on screen: people say «بعتلك الملف» |
| Photo (phone pick) | صورة | Photo | תמונה | |
| Camera (phone pick) | الكاميرا | Camera | מצלמה | opens the document scanner, see Q2 |
| The open view | (no title: the file name) | | | reuses the receipt preview |
| Share-in target (C) | رسالة إلى {name} | Message to {name} | הודעה אל {name} | a third row in the shipped share step |

### Where it lives
- **Inside the composer only.** The composer exists wherever the person can write: the client's thread, the accountant's thread from Conversations or the client drawer. When there's no composer there's no attach either: ended, blocked, not reaching, locked.
- **C adds** the portal drop target (the whole drawer) and paste, plus the phone share step («رسالة إلى رنا نصّار»). With two or more accountants on the profile, the share step lists one row per accountant.
- **No new page, list or tab.** v1 has no "Files" view in the conversation. Files show only in their bubbles (Q4).

### What links to what
composer control → system picker / menu / sheet → (B: preview step) → bubble with file row → tap → preview (portal: `ReceiptPreview`/`ClientDocumentPreview`; phone: `receipt_viewer_screen.dart`) → Download (portal) / Share (phone, save to Files). Push and mail work as they do today: they open the thread.

---

## 2. Journey

**Amal (client, phone first).** Rana writes at 08:45: «بتقدري تبعتي إيصال الطحين قبل الأحد؟». The push opens the thread. Amal taps the paperclip, then Camera, and the scanner crops the receipt. A chip appears above the field. She types «هاي إيصال الطحين.» and taps ردّ. The bubble rises in with the file row and «جارٍ فحص هذا الملف…» under it. A few seconds later the line goes away and the row can be opened. She doesn't need to do anything else.
- With C, if the receipt is already in a WhatsApp chat from the supplier: Share › MTB3A › «رسالة إلى رنا نصّار» opens the thread with the file in the chip. She doesn't have to save it to Photos first.

**Rana (accountant, desktop).** Conversations › Amal's row is bold. The drawer opens with the file row in Amal's bubble. Click → the preview over the drawer → Download → into her own accounting software. Later she sends the November VAT statement back the same way: paperclip → file → Send.

**The hundredth time:** paperclip → pick → Send, three taps. A file on its own needs no text.

---

## 3. Flows

### F1 Pick a file (portal)
- A, C: paperclip at the reading start of the composer's button row → the browser's file dialog with `accept=".pdf,.jpg,.jpeg,.png"`. B: + opens the same dialog, because the portal has only one source.
- Right after the pick, `checkReceiptFile` runs (type, empty, size, name). If it fails: an inline banner above the field (shipped copy), no chip, nothing uploaded, and the text stays.
- If it passes: A, C show a chip (file icon, name, «PDF · 1.8 ميغابايت», ×) and the signed upload **starts at once** (`receiptUpload.ts`). B swaps the drawer body for the preview step: the file large, one «أضف رسالة» field, Send, Back.
- C also takes a file dropped anywhere on the drawer (a full-drawer target «أفلت الملف هنا») and a pasted image (⌘V of a screenshot). Both go through the same check.
- Picking again replaces the file in the chip. There's one file per message, so a second chip never appears.

### F2 Pick on the phone
- A: paperclip → a small pull-down menu above it: صورة · الكاميرا · ملف.
- B: + → a bottom sheet with three tiles (صورة · الكاميرا · ملف) and a strip of the last 8 photos. Tapping a photo picks it. → full-screen preview with «أضف رسالة» and Send.
- C: paperclip → the A menu (the fallback). Main path: share from any app → the shipped share step with a new row «رسالة إلى {name}» → the thread opens with the chip filled.
- Photo: `ImagePickerPhotoPicker` (HEIC → JPEG on the device, scaled to stay under 10 MB). Camera: the document scanner (`document_scanner.dart`), Q2. File: `file_picker` with the three types. Permission denied: the system's own prompt. If photo access is denied for good, the Photo row opens the picker with limited access (PHPicker needs no permission). B's recent strip needs full access and hides itself without it.

### F3 Send (with or without text)
- Send is enabled when there's text **or** a file. With a file alone, the bubble shows only the file row.
- A, C: if the upload is still running at Send, the message goes once the upload finishes. The chip shows «جارٍ الرفع… 62%» until then. Nothing waits on a second tap.
- B: Send in the preview step starts the upload, and the bubble shows the progress.
- After it's sent, the bubble shows the file row plus «جارٍ فحص هذا الملف…» until the scan ends: ready (the line goes, the row can be opened), infected or scan failed. The poll every minute and on focus updates the state (shipped). While the drawer is open, the scan state polls a little faster (builder: every 5 s for 1 minute, then the shipped minute).
- Push and mail go when the message is written, as today. They never name the file and never carry it. Quiet hours apply as before.

### F4 Failures
| Case | What the sender sees | Surface |
|---|---|---|
| Too big | banner «{name}: حجم الملف أكبر من 10 ميغابايت.», no chip | both, at pick |
| Wrong type | banner «{name}: اختر ملف PDF أو JPEG أو PNG.» | the portal filter hides it; drop, paste and share-in can still bring one |
| Upload fails | A, C: the chip turns rose «لم تُرسل.» + أعد المحاولة. B: under the bubble | both |
| Offline, portal | shipped composer banner «لم تُرسل. أنت غير متصل.»; Send becomes أعد المحاولة; chip and text kept | portal |
| Offline, phone | bubble in the shipped queue «بانتظار الإرسال». The file is copied to app storage so a kill loses nothing, and it sends when the network is back | phone |
| Several files at once (drop / share) | Q3 | C mostly |
| Infected | both sides: row without open, chip «محظور: قد يكون هذا الملف ضارًا». The message text still shows | both |
| Scan failed | both sides: «تعذّر فحص هذا الملف», no open | both |
| Conversation ended or blocked mid-upload | the write is refused as today (`THREAD_ENDED`, `THREAD_BLOCKED`); the shipped lines replace the composer; the uploaded file is dropped server side | both |

### F5 The receiver opens it
Tap or click the file row → preview (PDF pages / image, pinch to zoom on the phone). Portal: Download in the preview header and a Download icon next to the row. Phone: Share in the viewer's top bar (save to Files or pass on). No "open in a new tab" link: the signed URL is short-lived. Opening doesn't change seen state; it's the opening of the thread that counts.

### F6 Infected file
Nobody can open it, sender and receiver alike. Both see the file name (so they know which one) and the shipped blocked chip. The sender can send another file. There's no delete in v1 (Q5).

---

## 4. State inventory

| Surface | States and what each shows |
|---|---|
| Composer (portal) | empty · picker open (OS dialog; C also drop target) · chip uploading % · chip ready · chip failed + retry · too big / wrong type banner · offline banner + Retry · (B) preview step · no composer (ended, blocked, not reaching, locked): no attach |
| Composer (phone) | empty · menu (A, C) / sheet (B) · (B) full-screen preview + caption · chip uploading / ready / failed · banner too big / wrong type · (C) arrived from share with the chip filled |
| Bubble file row | uploading % (B; A/C only while Send waited) · checking · ready (tap opens; portal Download icon) · infected · scan failed · queued (phone offline) · B only: image thumbnail when ready |
| Preview | loading (shipped) · PDF · image · failed to load (shipped `ReceiptPreview` error + Download) · URL expired → fetch a new one quietly |
| Share step (C, phone) | rows: receipts · invoices (when a profile issues) · «رسالة إلى {name}» per accountant with an ACTIVE grant (not blocked); hidden when none |
| Reduce motion | the bubble rise-in becomes the colour fill only; the progress bar jumps without the transition |
| VoiceOver | attach button «إرفاق»; chip reads name, size, state; × «إزالة»; the file row reads «افتح {name}»; the scan line is a live region on the sender's own bubble only |

---

## 5. Copy deck (draft; Arabic through `arabic-copy-pass`, English through /slopmonster, Hebrew draft)

"shipped" = an existing key reused as is. Sizes use the shipped unit word. Times are 24-hour.

| Key (proposed) | Arabic | English | Hebrew |
|---|---|---|---|
| attach (aria, A/C) | إرفاق (shipped `hosted.external.attach`) | Attach | צירוף |
| add (aria, B) | إضافة | Add | הוספה |
| pick rows | ملف · صورة · الكاميرا | File · Photo · Camera | קובץ · תמונה · מצלמה |
| remove (chip ×) | إزالة (shipped `…receipts.remove`) | Remove | הסרה |
| caption (B) | أضف رسالة | Add a message | הוספת הודעה |
| size | {n} ميغابايت / {n} كيلوبايت | {n} MB / {n} KB | {n} מ״ב / {n} ק״ב |
| uploading | جارٍ الرفع… {percent}% (shipped `hosted.invoices.upload.uploading`) | Uploading… {percent}% | מתבצעת העלאה… {percent}% |
| checking | جارٍ فحص هذا الملف… (shipped `hosted.documents.scan.pending`) | Checking this file… | בודקים את הקובץ… |
| infected | محظور: قد يكون هذا الملف ضارًا (shipped `…scan.infected`) | Blocked: this file may be harmful | נחסם: ייתכן שהקובץ מזיק |
| scan failed | تعذّر فحص هذا الملف (shipped `…scan.failed`) | We couldn't check this file | לא הצלחנו לבדוק את הקובץ |
| too big | {name}: حجم الملف أكبر من 10 ميغابايت. (shipped `hosted.invoices.errors.tooLarge`) | {name}: the file is larger than 10 MB. | {name}: הקובץ גדול מ-10 מ״ב. |
| wrong type | {name}: اختر ملف PDF أو JPEG أو PNG. (shipped `hosted.invoices.errors.invalidType`) | {name}: choose a PDF, JPEG or PNG file. | {name}: יש לבחור קובץ PDF,‏ JPEG או PNG. |
| not sent / offline / retry | لم تُرسل. · لم تُرسل. أنت غير متصل. · أعد المحاولة (shipped `hosted.support.err.*`) | Not sent. · Not sent. You're offline. · Retry | לא נשלח. · לא נשלח. אין חיבור. · ניסיון חוזר |
| queued (phone) | بانتظار الإرسال (shipped `supportQueued`) | Waiting to send | ממתין לשליחה |
| open (aria) | افتح {name} (shipped `hosted.receipts.open`) | Open {name} | פתיחת {name} |
| download | تحميل (shipped) | Download | הורדה |
| share (phone viewer) | مشاركة | Share | שיתוף |
| drop target (C) | أفلت الملف هنا | Drop the file here | שחררו את הקובץ כאן |
| share step row (C) | رسالة إلى {name} | Message to {name} | הודעה אל {name} |

No new push or mail copy: a message with a file notifies exactly like a text message. Mail never attaches the file and never names it.

Note: `hosted.support.system.attachmentDropped` («المرفقات لا تُحفظ مع الرسائل.») is shipped for the support desk's inbound mail. It must not show in accountant conversations once files work there.

---

## 6. Alternatives

| | A · Paperclip and a chip (recommended) | B · Plus, then look before you send | C · The file comes from where it is |
|---|---|---|---|
| Thesis | A paperclip in the composer. The file becomes a chip above the text (the upload starts at pick) and goes out with the text as one message. Phone: a small menu Photo · Camera · File. | A + opens File · Photo · Camera (on the phone with a recent-photos strip). The file opens large with one "Add a message" line and Send. Images show as a picture in the bubble. | Portal: drop onto the drawer or paste. Phone: share from any app → «رسالة إلى رنا». The paperclip stays as the fallback. |
| Best at | Smallest change to the shipped composer; one control; text and file in one message (the AC exactly); fastest send because the upload runs while you type. | The surest send for photos of receipts; the fastest way to send a recent photo; most familiar on the phone. | Starts where the file already is (WhatsApp, Mail, Files); no saving first; reuses the shipped share step. |
| Costs | The file looks small before it goes; no thumbnail. | An extra screen every time, even for a PDF; thumbnails need a thumbnail served after the scan (new server work); the strip needs full photo access. | Drop and share-in are invisible until learned; the share step gets a third choice for every share; most to build. |
| Learns from | Gmail / Outlook compose, Intercom Messenger, Slack's file chip | WhatsApp, iMessage, Telegram | Slack and Front (drop, paste), Karbon / Canopy portals (drag upload), the iOS share sheet |

**Why A.** (1) *Fewest decisions*: one control in a place people already know, and nothing to confirm. (2) *Calm*: the composer keeps its shape; the chip appears only while there's a file. (3) *Survives interruptions*: the upload starts at pick, so Send is instant, and the phone queue holds the file offline. (4) It matches the server shape (one file + optional text = one message) without a second screen. (5) Cheapest to build on the shipped `ReplyComposer` and phone `_composer`. **Optional add-on after the pick:** C's drop-on-drawer on the portal costs no visible UI and fits A. Phone share-in can be its own ticket once usage shows files come from WhatsApp.

---

## 7. Decisions (each with its principle)

| # | Decision | Principle · example |
|---|---|---|
| D1 | One file per message. Picking again replaces it, so a second chip never appears. | 3 Fewest decisions · Intercom |
| D2 | A file with no text is a valid message; Send works with either. | 3 · WhatsApp |
| D3 | Type and size are checked on the device before any upload (`checkReceiptFile`), using the shipped error copy. | 4, 8 · server rules mirrored (`attachments/rules.ts`) |
| D4 | The upload starts at pick (A, C); Send never waits on a second tap. | 4 Survives interruptions · Slack |
| D5 | Sender and receiver both see the file only after the scan. The checking line shows on both sides; nobody can open it before then. | security · server rule |
| D6 | Infected: name shown, no open, the shipped chip; the text of the message stays. | 5 Calm, loud only for real problems |
| D7 | Push and mail don't change: no file name, no file, no "sent a file". | 5 Calm, 8 · the shipped push and mail templates stay byte for byte (S1 rule) |
| D8 | Opening goes through the shipped previews; no new viewer. | reuse |
| D9 | Phone offline: the file waits in the shipped send queue with a local copy; portal offline: banner + Retry, the chip kept. | 4 |
| D10 | Camera opens the document scanner, not a raw camera (Q2). | 2 Nothing to set up: a cropped, legible receipt is what the accountant needs |
| D11 | No attach where there's no composer (ended, blocked, locked). | one state |
| D12 | No file counts, badges or "files" tab in v1. | no-clutter |

---

## 8. Placeholders for the moments-designer (after Basel's pick)

- `[D? icon: photo]`: the Photo row/tile on the phone (A, B, C fallback). Nothing in either set fits (`ScanIcon` is the scanner, `FileIcon` the document).
- The camera row uses `ScanIcon` / `MScanIcon` if Q2 = scanner; a raw camera would need `[D? icon: camera]`.
- From the set: `AttachIcon`/`MAttachIcon` (A, C), `AddIcon`/`MAddIcon` (B), `FileIcon`/`MFileIcon`, `DownloadIcon`, `MShareIcon`, `PendingIcon` (checking), `ErrorIcon`, `OfflineIcon`, `CloseIcon`.
- Motion: reuse the bubble rise-in; the chip appears and leaves with the shipped press/toggle springs (`MMotion.spring`). Haptic: the shipped send tap; a light haptic at pick on the phone. The moments-designer decides on the haptic.

---

## 9. Similar apps (from knowledge, not verified today)

- **WhatsApp**: + / paperclip sheet (Document, Camera, Gallery…), a send preview with caption for photos. A document gets a file row, a photo a thumbnail. Upload progress shows in the bubble. That's model B.
- **Slack**: paperclip / + in the composer, drop anywhere, paste. Files become chips above the message box and go with the text. That's A plus C.
- **Intercom Messenger** (support chats): a paperclip in the composer that sends the file as its own message part; a file row with name and size in the bubble. Some workspaces turn attachments off.
- **Karbon client portal / Canopy client portal** (accountant portals): client uploads are mostly document requests ("upload here"), with drag-and-drop to a list. Messages carry attachments as links. Firms complain when messages and files sit in separate places.
- **TaxDome**: chats with attachments; files sent in chat can also be filed into the client's documents. Reviewers like that, which is why Q4 is a later ticket.
- **Greeninvoice (חשבונית ירוקה) / Rivhit**: sharing with the accountant ("רואה חשבון" access) is about reports and the books, not chat. I don't know of an in-app chat with files there. Not verified.

---

## 10. Product questions for Basel (beyond the pick)

| # | Question | Recommended |
|---|---|---|
| Q1 | Which alternative, A, B or C? | **A** (optionally with C's drop-on-drawer on the portal) |
| Q2 | Phone "Camera": the document scanner (crops and straightens the receipt, shipped) or a plain photo? | **The scanner**: legible receipts, and the icon is already in the set |
| Q3 | Several files dropped or shared at once: one message per file, sent in order (text goes with the first), or refuse more than one? | **One message per file**, at most 5 at a time |
| Q4 | Should the accountant (or client) be able to file a received file into the books (attach to an expense, save to Documents)? | **Later ticket**, not v1 |
| Q5 | Can the sender remove a file after sending? | **No in v1**: messages can't be deleted today; an infected file is already locked |
| Q6 | Image files: show a picture in the bubble (needs a thumbnail served after the scan) or a file row like PDFs? | **File row in v1** (A, C); thumbnail only if B is picked |
