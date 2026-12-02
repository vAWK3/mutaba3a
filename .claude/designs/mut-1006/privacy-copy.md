# MUT-1008: privacy policy wording for AI receipt reading (ar, en, he)

Legal wording is Basel's: this is the draft he approves (Epic Inbox item on MUT-1008). The English and Arabic are in `src/lib/i18n/translations/{en,ar}/landing.json` on `feature/mut-1008-ai-adr-privacy` (keys `landing.privacyPolicy.whatYouEnter.body`, `landing.privacyPolicy.sharing.body`, `landing.faq.receipts.a`, `landing.privacyPolicy.updated`). The website's legal-text language type is `en | ar` only, so the Hebrew below is not wired: it goes in with the website's Hebrew (the portal's is MUT-686). Native read of the Arabic and Hebrew is not done.

Every claim below is from Google's and Anthropic's public docs read on 2026-12-02 (links in ADR-371's DPA check). Two points are open there and the wording is kept inside what is known: how long Google keeps requests for abuse checks for Haiku 5.5 / Sonnet 5.5 (the policy says Google's terms set it), and whether Anthropic is a Google sub-processor (the policy names Claude by Anthropic next to Google Cloud).

## What you enter (replaces "The reading is done by software we run ourselves: no outside AI or OCR company ever sees your receipts, and no AI language model reads them.")

- **en:** By default the reading is done by software we run ourselves, and no other company sees your receipts. If you turn on AI reading (an option on paid plans, off until you turn it on), a receipt with missing fields is also read by an AI model run by Google Cloud (Vertex AI) in the EU, as described under "Who else handles your data".
- **ar:** تتم القراءة افتراضيًا ببرنامج نشغّله بأنفسنا، فلا تطّلع على إيصالاتك أي شركة أخرى. وإن شغّلتَ القراءة بالذكاء الاصطناعي (خيار للخطط المدفوعة، مُطفأ حتى تشغّله)، فسيُقرأ الإيصال الناقص الحقول أيضًا بنموذج ذكاء اصطناعي تشغّله Google Cloud (Vertex AI) في الاتحاد الأوروبي، كما هو موضّح في قسم «من يتعامل مع بياناتك أيضًا».
- **he:** כברירת מחדל הקריאה נעשית בתוכנה שאנו מפעילים בעצמנו, ושום חברה אחרת לא רואה את הקבלות שלך. אם תפעיל קריאה בבינה מלאכותית (אפשרות במסלולים בתשלום, כבויה עד שתפעיל אותה), קבלה עם שדות חסרים תיקרא גם על ידי מודל בינה מלאכותית שמפעילה Google Cloud (Vertex AI) באיחוד האירופי, כמתואר בסעיף «מי עוד מטפל בנתונים שלך».

## Who else handles your data (added after "...so no other company reads it.")

- **en:** Only if you turn on AI reading in the app's privacy settings does a receipt with missing fields also go to Google Cloud's Vertex AI service in the EU. There an AI model (Claude, by Anthropic) reads the receipt image or text and your category names, to suggest the date, total, vendor and category. Google's terms say it does not use this data to train models, and set how long it keeps requests to check for abuse. We keep only the suggested fields. Turn it off at any time and nothing more is sent.
- **ar:** ولا يذهب إيصال ناقص الحقول إلى خدمة Vertex AI من Google Cloud في الاتحاد الأوروبي إلا إن شغّلتَ القراءة بالذكاء الاصطناعي من إعدادات الخصوصية في التطبيق. هناك يقرأ نموذج ذكاء اصطناعي (Claude من Anthropic) صورة الإيصال أو نصه وأسماء فئاتك، ليقترح التاريخ والمبلغ والمورّد والفئة. تقول شروط Google إنها لا تستخدم هذه البيانات لتدريب النماذج، وهي التي تحدد مدة احتفاظها بالطلبات لمراقبة إساءة الاستخدام. ولا نحتفظ إلا بالحقول المقترحة. أطفئ الخيار متى شئت فلا يُرسَل بعدها شيء.
- **he:** רק אם הפעלת קריאה בבינה מלאכותית בהגדרות הפרטיות באפליקציה, קבלה עם שדות חסרים נשלחת גם לשירות Vertex AI של Google Cloud באיחוד האירופי. שם מודל בינה מלאכותית (Claude של Anthropic) קורא את תמונת הקבלה או את הטקסט שלה ואת שמות הקטגוריות שלך, כדי להציע תאריך, סכום, ספק וקטגוריה. לפי התנאים של Google, היא לא משתמשת בנתונים אלה לאימון מודלים, והיא קובעת כמה זמן היא שומרת בקשות לצורך בדיקת שימוש לרעה. אנחנו שומרים רק את השדות המוצעים. אפשר לכבות בכל עת, ואז לא יישלח דבר נוסף.

## FAQ "Do you read my receipts?" (appended)

- **en:** If you turn on AI reading, receipts with missing fields are also read by an AI model in the EU.
- **ar:** وإن شغّلتَ القراءة بالذكاء الاصطناعي، فتُقرأ الإيصالات الناقصة الحقول أيضًا بنموذج ذكاء اصطناعي في الاتحاد الأوروبي.
- **he:** אם תפעיל קריאה בבינה מלאכותית, קבלות עם שדות חסרים ייקראו גם על ידי מודל בינה מלאכותית באיחוד האירופי.

## Consent line beside the toggle (from `ux.md`, owned by MUT-1011 / MUT-1012)

`receiptAi.consent`: «تُرسَل الإيصالات الناقصة إلى Google Cloud Vertex AI (الاتحاد الأوروبي).» / Receipts with missing fields go to Google Cloud Vertex AI (EU). Bump `RECEIPT_AI_CONSENT_VERSION` (`'2026-12'`) when any wording above changes after launch.
