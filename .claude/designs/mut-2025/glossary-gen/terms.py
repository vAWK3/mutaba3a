# MUT-2026 glossary source: one row per term. gen.py writes docs/i18n/glossary.{md,json}.
UF = 'https://www.gov.il/BlobFolder/service/registration-software-designed-managing-computerized-accounting-system/he/Service_Pages_Income_tax_horaot-131.pdf'
KZHE = 'https://www.kolzchut.org.il/he/הוצאת_חשבונית_מס,_חשבונית_עסקה_וקבלה'
KZAR = 'https://www.kolzchut.org.il/ar/إصدار_فاتورة_ضريبة،_فاتورة_صفقة_وإيصال'
VATLAW = 'https://www.btl.gov.il/Laws1/00_0022_000000.pdf'
ALLOC_AR = 'https://www.gov.il/ar/service/request-assignment-number-for-tax-invoice'
ALLOC_HE = 'https://www.gov.il/he/service/request-assignment-number-for-tax-invoice'
EXEMPT_AR = 'https://www.gov.il/ar/service/request-open-exempt-dealer-via-internet'
LIC_AR = 'https://www.gov.il/ar/service/vat-apply-online'
F101 = 'https://www.gov.il/ar/service/itc101'
VATREP = 'https://www.gov.il/ar/service/reporting-or-payment-of-vat-reports'
VENDOR = 'https://www.gov.il/ar/service/verify-vendor-invoice-information'
MKT = 'none: market word'
PROD = 'none: product word'

SECTIONS = []
TERMS = []

def section(title):
    SECTIONS.append(title)

def T(id, en, ar, he, reg='common', off=MKT, rep=None, avoid=None, note='', surf=None, shared=False, legacy=None):
    rep = rep or {}
    avoid = avoid or {}
    TERMS.append(dict(id=id, section=SECTIONS[-1], en=en, ar=ar, he=he, register=reg, official=off,
                      replaces={k: rep.get(k, []) for k in ('en', 'ar', 'he')},
                      avoid={k: avoid.get(k, []) for k in ('en', 'ar', 'he')},
                      note=note, surfaces=surf, shared=shared, legacy=legacy))

# ---------------------------------------------------------------- 1
section('Brand and places')
T('brand', 'MTB3A', 'متابعة', 'מתאבעה', off='none: ADR-173, ADR-459', shared=True,
  rep={'he': ['MTB3A (in Hebrew text)']}, avoid={'en': ['Mutaba3a'], 'ar': ['MTB3A (in Arabic text)']},
  note='ADR-459 named the Hebrew מתאבעה; it ships 0 times, the sweep (MUT-2032) moves it in.')
T('malafat', 'Malafat', 'Malafat', 'Malafat', off='none: MUT-1050', shared=True, legacy='Malafat',
  avoid={'ar': ['ملفات (for the product)']}, note='Latin in plain text; its own mark where images render.')
T('home', 'Home', 'الرئيسية', 'ראשי', off=PROD, shared=True, rep={'he': ['בית']},
  note='Portal pill word; the phone help label בית follows it.')
T('income', 'Income', 'الدخل', 'הכנסות', off=PROD, shared=True, legacy='Income',
  rep={'en': ['Revenue', 'Sales'], 'ar': ['الإيرادات (owner screens)']}, avoid={'he': ['רווח'], 'en': ['Profit']},
  note='Nav label; the noun is دخل / הכנסה. Revenue words are accountant register (acct-revenue).')
T('expenses', 'Expenses', 'المصاريف', 'הוצאות', off=PROD, shared=True, legacy='Expense',
  rep={'en': ['Spending'], 'ar': ['المصروفات']}, avoid={'he': ['עלות', 'תשלום יוצא']},
  note='Singular مصروف / הוצאה / Expense.')
T('customers-nav', 'Customers', 'الزبائن', 'לקוחות', off=PROD, rep={'en': ['Clients (business side)']},
  note='The business side says Customer in English too (Question 1).')
T('more', 'More', 'المزيد', 'עוד', off='none: Basel 2026-12-10 (epic cross-ref D5)', shared=True,
  rep={'en': ['Special', 'Special features'], 'ar': ['ميزات خاصة'], 'he': ['תכונות מיוחדות']},
  note='The ✦ entry everywhere; "Special features" headings follow it.')
T('settings', 'Settings', 'الإعدادات', 'הגדרות', off=PROD, shared=True, rep={'en': ['Preferences']})
T('recent', 'Recent', 'الأخيرة', 'אחרונים', off=PROD, shared=True, rep={'en': ['Latest']},
  note='Portal said Latest, phone Recent.')
T('messages', 'Messages', 'الرسائل', 'הודעות', off=PROD, shared=True)
T('reports', 'Reports', 'التقارير', 'דוחות', off=PROD, shared=True, rep={'ar': ['ملخّص (as report)'], 'he': ['סיכום (as report)']},
  note='A summary is a different thing (monthly-summary).')
T('documents-place', 'Documents', 'المستندات', 'מסמכים', off=PROD)
T('to-review', 'To review', 'للمراجعة', 'לבדיקה', off=PROD, shared=True,
  rep={'en': ['Waiting', 'Pending (for review)', 'To-dos'], 'ar': ['بانتظار (for review)', 'مهام'], 'he': ['ממתין (for review)', 'משימות']},
  note='Waiting words stay only for someone else\'s answer (pending).')
T('in-out', 'In & out', 'الداخل والخارج', 'הכנסות והוצאות', off=PROD, shared=True)
T('your-data', 'Your data', 'بياناتك', 'הנתונים שלכם', off=PROD, shared=True, rep={'he': ['הנתונים']},
  note='Hebrew needs the owner word; plural address per D15.')
T('help', 'Help', 'مساعدة', 'עזרה', off=PROD, shared=True)
T('guide', 'Guide', 'الدليل', 'מדריך', off=PROD, shared=True, note='Plural الأدلة / מדריכים / Guides.')
T('ask-for-help', 'Ask for help', 'اطلب المساعدة', 'בקשת עזרה', off=PROD, shared=True,
  rep={'en': ['Contact support (in app)']}, note='Support is the team (support-team); the in-app action is Ask for help.')
T('books-check', 'Books check', 'فحص الدفاتر', 'בדיקת הספרים', off=PROD)
T('invoice-inbox', 'Invoice inbox', 'صندوق الفواتير', 'תיבת חשבוניות', off=PROD,
  rep={'ar': ['صندوق الوارد', 'صندوق'], 'he': ['תיבת דואר', 'תיבה']}, note='Bare "inbox" only inside its own page.')

# ---------------------------------------------------------------- 2
section('People')
T('customer', 'Customer', 'زبون', 'לקוח', off='none: MUT-1433', shared=True, legacy='Client',
  rep={'en': ['Client (business side)']}, avoid={'ar': ['عميل (business side)'], 'he': ['קליינט']},
  note='The people a business sells to. Plural الزبائن / לקוחות.')
T('client', 'Client', 'عميل', 'לקוח', reg='accountant', off='none: MUT-1433', surf=['accountant'],
  avoid={'ar': ['زبون (accountant side)'], 'he': ['קליינט']},
  note='An accountant\'s client (a client book). Hebrew keeps לקוח for both (Basel 2026-12-12).')
T('supplier', 'Supplier', 'مورّد', 'ספק', off='none: market word (gov.il ar says المزود: ' + VENDOR + ')', shared=True, legacy='Vendor',
  rep={'en': ['Vendor', 'Payee']}, avoid={'he': ['מוכר'], 'ar': ['المزود']},
  note='Phone said Supplier, portal Vendor; supplier is the word on bills and cheques.')
T('owner', 'Owner', 'مالك', 'בעלים', off=PROD, rep={'ar': ['صاحب (as role)']}, note='Plural المالكون / בעלים / Owners.')
T('co-owner', 'Co-owner', 'شريك', 'שותף', off=PROD, rep={'en': ['Partner (as co-owner)'], 'ar': ['مالك مشارك']},
  note='A co-owner acts as an owner on the books. "Partner" stays for the partner programme only.')
T('accountant', 'Accountant', 'محاسب', 'רואה חשבון', off=MKT, shared=True, legacy='Accountant',
  avoid={'he': ['חשב', 'מנה"ח']})
T('bookkeeper', 'Bookkeeper', 'مسؤول الحسابات', 'מנהל חשבונות', off=MKT,
  rep={'ar': ['محاسب (as the Bookkeeper role)']}, note='The member role; محاسب is only the accountant.')
T('member', 'Member', 'عضو', 'חבר צוות', off=PROD, rep={'he': ['חבר']}, note='Hebrew bare חבר reads as friend.')
T('employee', 'Employee', 'موظف', 'עובד', off=MKT, rep={'en': ['Staff', 'Team member (payroll)']},
  note='Plural الموظفون / עובדים.')
T('support-team', 'Support team', 'فريق الدعم', 'צוות התמיכה', off=PROD, shared=True,
  note='Staff show as the team, never by name (ADR-470).')

# ---------------------------------------------------------------- 3
section('Profiles and account')
T('profile', 'Profile', 'ملف', 'פרופיל', off=PROD, shared=True, legacy='Profile',
  rep={'en': ['Books (as a profile)'], 'ar': ['الملف الشخصي', 'حساب (as a profile)']}, avoid={'he': ['תיק', 'חשבון משתמש']},
  note='Never call a profile an account (Model 2).')
T('business-profile', 'Business', 'أعمال', 'עסקי', off=PROD, shared=True, note='The profile kind; the plan named Business is plan-business.')
T('personal-profile', 'Personal', 'شخصي', 'אישי', off=PROD, shared=True)
T('account', 'Account', 'الحساب', 'חשבון', off=PROD, shared=True, legacy='Account',
  note='The person\'s sign-in only; a bank account is bank-account.')
T('business', 'Business', 'مصلحة', 'עסק', off='none: gov.il ar uses صاحب مصلحة', legacy='Firm',
  rep={'en': ['Company (as any business)'], 'ar': ['العمل', 'منشأة', 'نشاط تجاري', 'مكتب (as any business)']}, avoid={'he': ['משרד', 'חברה', 'פירמה']},
  note='Any business. Firm stays a plan name; company is a legal form (company).')
T('matter', 'Matter', 'الملف', 'עניין', off='none: MUT-1051', legacy='Matter', rep={'he': ['תיק']},
  avoid={'ar': ['القضية', 'ملف قضائي']}, note='Until projects_v2 ships; then project replaces it.')
T('project', 'Project', 'مشروع', 'פרויקט', off='none: MUT-1462', note='Behind the projects_v2 flag.')
T('group', 'Group', 'مجموعة', 'קבוצה', off=PROD, shared=True, legacy='Group', avoid={'he': ['אשכול', 'גוש']})
T('category', 'Category', 'تصنيف', 'קטגוריה', off=PROD, shared=True, legacy='Category',
  rep={'ar': ['فئة', 'الفئة']}, avoid={'he': ['סיווג', 'תיוג']},
  note='The Categories page already says التصنيفات; one singular to match.')
T('password', 'Password', 'كلمة المرور', 'סיסמה', off=PROD, shared=True)
T('passkey', 'Passkey', 'مفتاح المرور', 'מפתח גישה', off=PROD, shared=True)
T('second-sign-in', 'Second way to sign in', 'طريقة دخول ثانية', 'דרך נוספת להתחבר', off=PROD, shared=True,
  avoid={'en': ['Backup in case Malafat fails']}, note='Beside Malafat sign-in: an addition, never insurance (memory rule).')

# ---------------------------------------------------------------- 4
section('Money basics (shared)')
T('amount', 'Amount', 'المبلغ', 'סכום', off=PROD, shared=True, legacy='Amount', rep={'ar': ['القيمة (as amount)'], 'en': ['Value']},
  avoid={'he': ['כמות כסף']})
T('total', 'Total', 'المجموع', 'סה״כ', off=PROD, shared=True, legacy='Total', rep={'ar': ['الإجمالي'], 'he': ['סה"כ']},
  avoid={'he': ['סך הכל', 'סכום כולל']}, note='Hebrew with gershayim ״.')
T('balance', 'Balance', 'الرصيد', 'יתרה', off=PROD, shared=True, legacy='Balance', avoid={'he': ['מאזן']},
  note='A running balance (statement, ledger). What is left on one item is remaining.')
T('remaining', 'Remaining', 'المتبقي', 'נותר', off=PROD, shared=True, rep={'en': ['Still owed', 'Left (as a label)']}, note='What is left on one item; "{amount} left" stays in a sentence.')
T('opening-balance', 'Opening balance', 'الرصيد الافتتاحي', 'יתרת פתיחה', off=PROD, shared=True)
T('currency', 'Currency', 'العملة', 'מטבע', off=PROD, shared=True, legacy='Currency', avoid={'he': ['מטבע חוץ']})
T('exchange-rate', 'Exchange rate', 'سعر الصرف', 'שער חליפין', off=PROD, shared=True, legacy='Exchange rate', avoid={'he': ['שער המרה']})
T('base-currency-amount', 'Conversion', 'تحويل عملة', 'המרה', off=PROD, shared=True, legacy='Conversion', avoid={'he': ['קונברסיה']},
  note='Showing an amount in the base currency only; never for a trade or a quote.')
T('currency-exchange', 'Currency exchange', 'صرف العملات', 'החלפת מטבע', off=PROD, shared=True, legacy='Currency exchange',
  rep={'en': ['Conversion (trade)', 'Convert'], 'ar': ['تحويل العملة'], 'he': ['המרות']},
  note='Guides and store still say conversion.')
T('payment', 'Payment', 'دفعة', 'תשלום', off=PROD, shared=True, legacy='Payment', rep={'ar': ['مدفوعات', 'سداد', 'تسديد']},
  avoid={'he': ['תשלומית']})
T('refund', 'Refund', 'استرداد', 'החזר', off=PROD, shared=True, legacy='Refund', avoid={'he': ['השבה']})
T('reference', 'Reference', 'مرجع', 'אסמכתא', off=PROD, shared=True, legacy='Reference', avoid={'he': ['רפרנס']})
T('notes', 'Notes', 'ملاحظات', 'הערות', off=PROD, shared=True, legacy='Notes', avoid={'he': ['הארות']})
T('entry', 'Entry', 'قيد', 'רשומה', off=PROD, shared=True, note='One recorded income or expense line.')
T('due-date', 'Due date', 'موعد الدفع', 'לתשלום עד', off=MKT, shared=True, legacy='Due date',
  rep={'ar': ['تاريخ الاستحقاق', 'موعد الاستحقاق', 'الاستحقاق (alone)'], 'he': ['מועד התשלום', 'תאריך פירעון (outside cheques)']},
  note='Second research pass: Kol Zchut «موعد دفع» (T2 derived); مستحق leaves the owner screens entirely (it reads both ways). تاريخ الاستحقاق stays only on accountant exports. Cheques keep their own date (cheque-due-date).')
T('overdue', 'Overdue', 'متأخر', 'באיחור', off=MKT, shared=True, legacy='Overdue',
  rep={'en': ['Late'], 'ar': ['تأخّر الدفع', 'متأخر السداد'], 'he': ['איחור (as chip)']}, avoid={'he': ['פיגור']},
  note='Shown only when it is the case.')
T('not-yet-due', 'Not yet due', 'لم يحن موعده', 'טרם הגיע מועדו', off=PROD, shared=True,
  rep={'ar': ['لم يستحق بعد'], 'he': ['טרם מועד התשלום']}, note='مستحق leaves states (S6).')
T('bank-transfer', 'Bank transfer', 'تحويل بنكي', 'העברה בנקאית', off=MKT, shared=True, note='Transfer details: بيانات التحويل / פרטי העברה.')

# ---------------------------------------------------------------- 5
section('Income on a business profile (S6, S7)')
T('to-collect', 'To collect', 'للتحصيل', 'לגבייה', off=MKT, legacy='Owed',
  rep={'en': ['Owed', 'Outstanding', 'Unpaid (income)', 'Due (state)', 'Open (document settlement)'],
       'ar': ['المستحق', 'مستحق', 'المستحقات', 'عليه مستحقات', 'لم يُدفع', 'غير مدفوع', 'دين', 'ديون'],
       'he': ['חוב פתוח', 'חובות פתוחים', 'חוב', 'חובות', 'לא שולם (income)', 'לתשלום (income state)', 'פתוח']},
  avoid={'ar': ['ذمم (owner screens)', 'مستحق (as a state)'], 'he': ['חייבים (owner screens)', 'לקוחות חייבים']},
  note='Arabic مستحق means owed and due both ways; the pair names the direction. Personal profiles keep Owed (MUT-2031).')
T('collected', 'Collected', 'محصَّل', 'התקבל', off=MKT, legacy=['Received', 'Money in', 'Settled'],
  rep={'en': ['Received', 'Settled', 'Paid (income)', 'Paid in full', 'Money in', 'Received in full'],
       'ar': ['المستلَم', 'المستلم', 'مستلم', 'مستلَم بالكامل', 'مقبوض', 'المبلغ المستلم', 'مسدّد', 'مسدَّد', 'مسدّدة', 'دُفع بالكامل', 'الداخل (page title)'],
       'he': ['מסולק', 'מסולקת', 'שולם (income)', 'התקבל במלואו', 'כסף נכנס']},
  avoid={'he': ['נגבה', 'הגיע', 'הכנסות כספים'], 'en': ['Settled']},
  note='One word for the state, the tab and the page. Arabic agrees with its noun (فاتورة محصَّلة); chips use the masculine.')
T('partly-collected', 'Partly collected', 'محصَّل جزئيًا', 'התקבל חלקית', off=MKT,
  rep={'en': ['Partly received', 'Partly paid (income)'], 'ar': ['مستلَم جزئيًا', 'مدفوع جزئيًا (income)', 'دُفع جزئيًا'], 'he': ['שולם חלקית (income)']})
T('collected-on', 'Collected on', 'تاريخ التحصيل', 'תאריך התשלום', off=PROD,
  rep={'en': ['Received on', 'Paid on'], 'ar': ['تاريخ الاستلام', 'تاريخ الدفع (income)'], 'he': ['תאריך הקבלה', 'התקבל ב-', 'התקבל בתאריך']},
  note='Hebrew keeps the printed document wording; phone said Paid on, portal Received on.')
T('billed', 'Billed', 'المفوتَر', 'חויב', off=PROD, legacy='Billed', rep={'ar': ['المفوتر'], 'he': ['חיוב (column)']},
  note='The gross on an income row (ADR-426).')
T('to-issue', 'To issue', 'للإصدار', 'להפקה', off=PROD, rep={'he': ['להנפקה']},
  note='Collected or to collect, with no document yet, where the profile issues here (S7).')
T('without-document', 'Without document', 'بلا مستند', 'ללא מסמך', off=PROD,
  rep={'en': ['No document'], 'ar': ['دون مستند'], 'he': ['אין מסמך']}, note='The bucket of entries nobody will issue for (S7).')
T('needs-document', 'Needs a document', 'ينقصها مستند', 'חסר מסמך', off=PROD)
T('not-for-invoice', 'Not for invoice', 'خارج الفوترة', 'לא לחשבונית', off=PROD)
T('wont-be-paid', 'Won\'t be paid', 'لن يُدفع', 'לא ישולם', off=PROD, shared=True, rep={'en': ['Write off']},
  note='Writes off the unpaid rest (ADR-537). Plain words, not the accounting term.')
T('record-payment', 'Record payment', 'تسجيل دفعة', 'רישום תשלום', off=PROD, shared=True,
  rep={'en': ['Mark as paid', 'Settle'], 'ar': ['تسديد', 'سدّد'], 'he': ['סילוק']},
  note='The one action that moves an amount toward Collected.')
T('credit-amount', 'Credit', 'رصيد دائن', 'זיכוי', off=MKT,
  rep={'ar': ['خصم', 'المخصوم', 'التخفيضات', 'رصيد لصالحك']}, avoid={'ar': ['خصم (reads as discount)']},
  note='An amount taken off what a customer owes. The document is credit-note; خصم reads as a discount.')
T('issued-elsewhere', 'Issued elsewhere', 'صادرة من جهة أخرى', 'הופקה במקום אחר', off=PROD,
  note='"We issue invoices in another system" (ADR-457).')

# ---------------------------------------------------------------- 6
section('Expenses and bills (S8)')
T('expense', 'Expense', 'مصروف', 'הוצאה', off=MKT, shared=True, avoid={'he': ['עלות']}, note='Singular of expenses.')
T('bill', 'Supplier bill', 'فاتورة مورّد', 'חשבונית ספק', off='none: market word (gov.il he חשבונית הספק, ar فاتورة المزود: ' + VENDOR + ')',
  rep={'en': ['Bill (alone, outside its own page)'], 'ar': ['فواتير (alone)', 'فاتورة (as a bill)'], 'he': ['חשבון', 'חשבונות', 'חשבון עסקה (as a bill kind)', 'חשבוניות ספק']},
  note='Something to pay; the paper behind it carries its own official name. Bills page: فواتير الموردين / חשבוניות ספקים / Bills.')
T('to-pay', 'To pay', 'للدفع', 'לתשלום', off=MKT,
  rep={'en': ['Unpaid (bills)', 'Due (bills)'], 'ar': ['غير مدفوعة', 'مطلوب'], 'he': ['לא שולמה', 'לא שולם (bills)']})
T('paid', 'Paid', 'مدفوع', 'שולם', off=MKT, rep={'ar': ['مدفوعة (chip)'], 'he': ['שולמה (chip)']},
  note='Money out only. Chips masculine; sentences agree with their noun.')
T('partly-paid', 'Partly paid', 'مدفوع جزئيًا', 'שולם חלקית', off=MKT, rep={'ar': ['مدفوعة جزئياً', 'دُفع جزئياً'], 'he': ['שולמה חלקית']})
T('document', 'Document', 'مستند', 'מסמך', off=PROD, shared=True,
  rep={'en': ['Receipt (a scan of unknown kind)'], 'ar': ['إيصال (scan of unknown kind)'], 'he': ['קבלה (scan of unknown kind)']},
  note='Any file before its kind is known (S8). A receipt is only proof of payment.')
T('needs-receipt', 'Needs receipt', 'ينقصها إيصال', 'חסרה קבלה', off=PROD, rep={'en': ['Needs a receipt']},
  note='Asks for proof of payment: a receipt, tax invoice/receipt or card slip (Question 3).')
T('without-receipt', 'Without receipt', 'بلا إيصال', 'ללא קבלה', off=PROD,
  rep={'en': ['No receipt'], 'ar': ['لا يوجد إيصال', 'دون إيصال'], 'he': ['אין קבלה']})
T('to-attach', 'To attach', 'للإرفاق', 'לצירוף', off=PROD)
T('how-paid', 'How was it paid?', 'كيف دُفعت؟', 'איך שולם?', off=PROD, shared=True,
  note='Answers: Not paid yet / لم تُدفع بعد / טרם שולם; As last time.')
T('card', 'Card', 'بطاقة', 'כרטיס', off=PROD, shared=True, rep={'he': ['כרטיס אשראי (label)']},
  note='Shown by its last 4 digits.')
T('bank-account', 'Bank account', 'حساب بنكي', 'חשבון בנק', off=PROD, shared=True,
  rep={'ar': ['حساب (as a bank account)']}, note='«إضافة حساب» read as a new sign-in account.')
T('suggestion', 'Suggestion', 'اقتراح', 'הצעה', off=PROD, shared=True,
  avoid={'en': ['Recommendation', 'Prediction', 'AI (for suggestions)'], 'ar': ['ذكي', 'تلقائي']},
  note='Suggested supplier / category: المورّد المقترح / ספק מוצע. One tap takes it.')
T('ai-read', 'AI read', 'قراءة بالذكاء الاصطناعي', 'קריאת AI', off=PROD, shared=True,
  note='Metered per week on Starter (MUT-1647). The thing read is a document.')

# ---------------------------------------------------------------- 7
section('Documents (official names: S1 to S5)')
T('quote', 'Quote', 'عرض سعر', 'הצעת מחיר', off='none: not a tax document (not in the uniform file)',
  avoid={'en': ['Estimate', 'Proposal', 'Proposed'], 'ar': ['عروض أسعار (singular label)']},
  note='Never counted in To collect. Same as MUT-1975.')
T('transaction-invoice', 'Transaction invoice', 'فاتورة صفقة', 'חשבונית עסקה',
  off='he: VAT Law s.1, s.45 ' + VATLAW + ' ; uniform file code 300 ' + UF + ' ; ar: secondary only (Kol Zchut ' + KZAR + ')', legacy='Payment request',
  rep={'en': ['Payment request'], 'ar': ['طلب دفع', 'طلب الدفع'], 'he': ['דרישת תשלום', 'חשבון עסקה']},
  avoid={'en': ['Pro-forma'], 'ar': ['فاتورة أولية', 'فاتورة مبدئية', 'حساب صفقة'], 'he': ['בקשת תשלום', 'חשבון עסקה']},
  note='The law\'s name for code 300; חשבון עסקה is vendor usage. Code keeps PAYMENT_REQUEST.')
T('transaction-account-legacy', 'Transaction invoice', 'فاتورة صفقة', 'חשבונית עסקה', off='uniform file code 300 ' + UF,
  legacy='Transaction account', rep={'en': ['Transaction account'], 'ar': ['فاتورة أولية'], 'he': ['חשבון עסקה']},
  note='Same document as transaction-invoice; kept so the he-glossary row maps (MUT-694).')
T('not-a-tax-invoice', 'Not a tax invoice', 'ليست فاتورة ضريبية', 'אינה חשבונית מס', off='VAT Law s.38, s.47 ' + VATLAW,
  rep={'en': ['Payment request · not a tax invoice'], 'ar': ['طلب دفع · ليس فاتورة ضريبية'], 'he': ['חשבון עסקה · אינו חשבונית מס']},
  note='The notice under a transaction invoice\'s title: «فاتورة صفقة · ليست فاتورة ضريبية».')
T('not-a-tax-document', 'Not a tax document', 'ليس مستندًا ضريبيًا', 'אינו מסמך מס', off=PROD, legacy='Not a tax document',
  rep={'ar': ['ليس مستنداً ضريبياً']}, note='Quotes. One tanween spelling.')
T('tax-invoice', 'Tax invoice', 'فاتورة ضريبية', 'חשבונית מס', off='VAT Law s.1, s.47 ' + VATLAW + ' ; gov.il ar ' + ALLOC_AR + ' ; code 305',
  legacy='Tax invoice', avoid={'ar': ['فاتورة ضريبة'], 'he': ['חשבונית מיסים', 'חשבונית מע״מ', 'חשבונית-מס']},
  note='Bare Invoice / فاتورة / חשבונית only where the type is already on screen (S4).')
T('tax-invoice-receipt', 'Tax invoice/receipt', 'فاتورة ضريبية/إيصال', 'חשבונית מס/קבלה',
  off='he: uniform file code 320 ' + UF + ' ; Kol Zchut ' + KZHE + ' ; ar: secondary only (Kol Zchut ' + KZAR + ')', legacy='Tax invoice-receipt',
  rep={'en': ['Tax invoice-receipt', 'Tax invoice receipt', 'Invoice-receipt'], 'ar': ['فاتورة ضريبية وإيصال', 'فاتورة مع إيصال', 'فاتورة ضريبية-إيصال'], 'he': ['חשבונית מס קבלה']},
  avoid={'ar': ['فاتورة ضريبية وإيصال (reads as two documents)'], 'he': ['חשבונית מס-קבלה', 'חשבונית מס / קבלה (spaces)']},
  note='One document. Slash as the Tax Authority writes it; no spaces, as Kol Zchut. Reverses MUT-683\'s no-slash rule (S2).')
T('receipt', 'Receipt', 'إيصال', 'קבלה', off='uniform file code 400 ' + UF + ' ; Kol Zchut ar ' + KZAR, legacy='Receipt', shared=True,
  avoid={'ar': ['وصل', 'سند قبض'], 'he': ['אישור תשלום', 'קבלת תשלום']},
  note='Proof that money was paid, issued or received. A scan of unknown kind is a document.')
T('credit-note', 'Credit note', 'إشعار دائن', 'חשבונית מס זיכוי', off='he: uniform file code 330 ' + UF + ' ; ar: unconfirmed (no source), market word',
  legacy='Credit note', rep={'ar': ['إشعار (alone)', 'إشعار الدائن'], 'he': ['חשבונית זיכוי', 'זיכוי (as the document)']},
  avoid={'ar': ['فاتورة ائتمان', 'إشعار (alone)'], 'he': ['הודעת זיכוי', 'תעודת זיכוי']},
  note='Arabic always in full: bare إشعار is a notification. Plural إشعارات دائنة. זיכוי stays the amount (S3).')
T('invoice-generic', 'Invoice', 'فاتورة', 'חשבונית', off=MKT,
  note='Only where the type is already shown (a column of tax invoices, the Invoices tab).')
T('delivery-note', 'Delivery note', 'شهادة إرسال', 'תעודת משלוח', off='uniform file code 200 ' + UF + ' ; Kol Zchut ar «شهادة الإرسال»',
  note='Not issued by MTB3A yet; the Arabic is Kol Zchut\'s literal form, unconfirmed as natural usage.')
T('allocation-number', 'Allocation number', 'رقم التخصيص', 'מספר הקצאה', off='VAT Law s.47 ; gov.il ' + ALLOC_HE + ' ; ' + ALLOC_AR,
  legacy='Allocation number', avoid={'he': ['מספר הקצאת', 'מספר אישור']})
T('israel-invoices', 'Israel Invoices', 'غير مستخدم', 'חשבוניות ישראל', off='gov.il programme name', legacy='Israel Invoices programme',
  note='Hebrew body text only, as the programme\'s name; never in Arabic or English copy.')
T('uniform-file', 'Uniform file', 'الملف الموحّد', 'קובץ אחיד', reg='accountant', off='Tax Authority uniform structure ' + UF, surf=['accountant'])
T('document-number', 'Document number', 'رقم المستند', 'מס׳ מסמך', off=PROD, legacy='Document number', avoid={'he': ['מספר מסמך סידורי']})
T('draft', 'Draft', 'مسودة', 'טיוטה', off=PROD, shared=True, legacy='Draft', rep={'ar': ['مسوّدة']}, avoid={'he': ['דראפט']})
T('original', 'Original', 'الأصل', 'מקור', off=PROD, legacy='Original', note='The first print.')
T('copy-mark', 'Copy', 'نسخة', 'העתק', off=PROD, rep={'he': ['עותק (on a document)']}, note='The mark on later prints (MUT-1600).')
T('cancelled', 'Cancelled', 'ملغى', 'בוטל', off=PROD, shared=True, legacy='Cancelled',
  rep={'ar': ['أُلغي', 'ملغاة (chip)', 'أُلغيت'], 'he': ['בוטלה (chip)']}, note='Chips masculine; sentences agree.')
T('cancellation', 'Cancellation', 'إلغاء', 'ביטול', off=PROD, note='A transaction invoice\'s cancellation record (CX-0002).')
T('valid-until', 'Valid until', 'ساري حتى', 'בתוקף עד', off=PROD, note='Quotes (MUT-1975).')
T('expired', 'Expired', 'منتهي', 'פג תוקף', off=PROD, rep={'ar': ['منتهٍ', 'انتهت']}, note='Quotes (MUT-1975).')
T('issued-from-quote', 'Issued from quote', 'صادر من عرض السعر', 'הופק מהצעת מחיר', off=PROD,
  rep={'en': ['Convert', 'Converted'], 'ar': ['تحويل', 'حُوِّل'], 'he': ['המרה', 'הומרה']},
  note='The line on an issued document. Action and states are Question 2: convert words already mean currency and bank transfer.')
T('purchase-tax-invoice', 'Purchase tax invoice', 'فاتورة ضريبية للمشتريات', 'חשבונית מס רכש', reg='accountant',
  off='uniform file code 700 ' + UF, surf=['accountant'], note='Accountant exports only (S8).')

# ---------------------------------------------------------------- 8
section('VAT and tax')
T('vat', 'VAT', 'ضريبة القيمة المضافة', 'מע״מ', off='VAT Law ' + VATLAW, shared=True, legacy='VAT',
  rep={'ar': ['ض.ق.م']}, avoid={'he': ['מס ערך מוסף', 'מע"מ']},
  note='Inside a VAT block the short «الضريبة» is fine (شامل الضريبة, الضريبة 18٪).')
T('vat-included', 'VAT included', 'شامل الضريبة', 'כולל מע״מ', off='he: VAT Law s.47(b)(1) "כולל מס"',
  rep={'ar': ['شامل ضريبة القيمة المضافة (in a toggle)']}, note='One of the two VAT modes on an amount (S10).')
T('before-vat', 'Before VAT', 'قبل الضريبة', 'לפני מע״מ', off='gov.il "סכום העסקה לפני מע"מ" ' + ALLOC_HE + ' ; gov.il ar قبل ضريبة القيمة المضافة',
  rep={'en': ['Plus VAT', 'Excl. VAT', 'Net'], 'ar': ['المجموع قبل الضريبة', 'غير شامل الضريبة'], 'he': ['+ מע״מ', 'לא כולל מע״מ']},
  note='The net amount and the second VAT mode: one wording (official), instead of S10\'s "Plus VAT".')
T('vat-rate-line', 'VAT {rate}%', 'الضريبة {rate}٪', 'מע״מ {rate}%', off=PROD, shared=True,
  rep={'ar': ['ضريبة القيمة المضافة {rate}%']})
T('zero-rated', 'Zero-rated', 'نسبة صفرية', 'שיעור אפס', off='VAT Law s.30', shared=True)
T('vat-exempt', 'Exempt', 'معفى', 'פטור', off='VAT Law s.31', shared=True, rep={'ar': ['معفاة (chip)']},
  note='A line or expense with no VAT; the dealer type is exempt-dealer.')
T('out-of-scope', 'Out of scope', 'خارج نطاق الضريبة', 'מחוץ לתחולת המע״מ', off=PROD, shared=True, rep={'he': ['מחוץ להיקף המע״מ']})
T('deductible-vat', 'Deductible VAT', 'ضريبة قابلة للخصم', 'מע״מ לקיזוז', off='VAT Law s.38 (input tax needs a tax invoice)',
  note='Owner register for input VAT; counted only from a tax invoice or tax invoice/receipt (S8).')
T('vat-period', 'VAT period', 'فترة التقرير', 'תקופת מע״מ', off='official: תקופת הדוח (VAT Law s.67) / فترة التقديم ' + VATREP,
  rep={'ar': ['فترة الضريبة', 'فترة التقديم']}, note='gov.il Arabic «فترة التقرير» (T1 extract).')
T('vat-report', 'VAT report', 'تقرير دوري', 'דוח מע״מ תקופתי', off='VAT Law s.67 ; ' + VATREP,
  rep={'ar': ['تقرير الضريبة الدوري']}, avoid={'ar': ['إقرار (for VAT)']}, note='gov.il Arabic «تقرير دوري» (T1 extract); the detailed report is «تقرير مفصل». إقرار is for income-tax forms.')
T('period', 'Period', 'الفترة', 'תקופה', off=PROD, shared=True)
T('tax-year', 'Tax year', 'السنة الضريبية', 'שנת מס', off='Income Tax Ordinance', shared=True)
T('tax-authority', 'Tax Authority', 'سلطة الضرائب', 'רשות המסים', off='gov.il', shared=True)
T('tax-details', 'Tax details', 'التفاصيل الضريبية', 'פרטי מס', off=PROD)
T('income-tax-track', 'Income tax track', 'مسار ضريبة الدخل', 'מסלול מס הכנסה', off=PROD)
T('withholding-file', 'Withholding file number', 'رقم ملف الخصومات', 'מספר תיק ניכויים', off='Income Tax: תיק ניכויים',
  note='Short column label: ملف الخصومات / תיק ניכויים.')
T('vat-file-number', 'VAT file number', 'رقم ملف ضريبة القيمة المضافة', 'מספר תיק מע״מ', off='gov.il')
T('dealer-or-company-number', 'VAT file or company number', 'رقم المشتغل أو رقم الشركة', 'מספר עוסק או ח.פ.', off=PROD,
  rep={'ar': ['رقم الملف الضريبي أو الشركة'], 'he': ['מספר עוסק או תאגיד', 'מספר עוסק או חברה', 'מספר עוסק או מספר תאגיד', 'מספר עוסק או ח״פ']},
  note='Five wordings for one field (open item mut-1406).')
T('id-number', 'ID number', 'رقم الهوية', 'מספר זהות', off='Population registry', shared=True,
  note='With a passport: رقم الهوية أو جواز السفر / מספר זהות או דרכון.')

# ---------------------------------------------------------------- 9
section('Business types')
T('business-type', 'Business type', 'نوع المصلحة', 'סוג העסק', off=PROD, rep={'he': ['סוג עסק']}, note='The legal form, below.')
T('licensed-dealer', 'Licensed dealer', 'مشتغل مرخّص', 'עוסק מורשה', off='VAT Law s.1 ; gov.il ar ' + LIC_AR, legacy='Licensed dealer',
  avoid={'ar': ['مرخص له']})
T('exempt-dealer', 'Exempt dealer', 'مشتغل معفى', 'עוסק פטור', off='VAT Law s.1 ; gov.il ar ' + EXEMPT_AR, legacy='Exempt dealer',
  avoid={'ar': ['عامل معفى']}, note='Issues receipts only; never sees VAT or tax-invoice words.')
T('company', 'Company', 'شركة محدودة الضمان', 'תאגיד', off='VAT Law s.1 "חבר בני אדם" (Companies Law: חברה)', rep={'he': ['חברה (business type)']},
  note='The lint rules חברה out as "business"; תאגיד as the Tax Authority form field. Arabic (Basel, 2026-12-14): «شركة محدودة الضمان», short form «م.ض.» after a company name, the common Israeli usage. Jordan\'s Companies Law says «شركة ذات مسؤولية محدودة»; not used.')
T('nonprofit', 'Nonprofit', 'جمعية', 'עמותה', off='Associations Law')
T('line-of-business', 'Line of business', 'مجال العمل', 'תחום פעילות', off=PROD,
  note='Activity (services, retail); not shipped. Never "business type" (MUT-1416).')

# ---------------------------------------------------------------- 10
section('Accountant register (accountant surfaces only: S9)')
T('acct-receivables', 'Receivables', 'ذمم مدينة', 'חייבים', reg='accountant', off='none: accounting term', surf=['accountant'],
  note='Lint allows חייבים on accountant surfaces only.')
T('acct-payables', 'Payables', 'ذمم دائنة', 'זכאים', reg='accountant', off='none: accounting term', surf=['accountant'])
T('acct-output-vat', 'Output VAT', 'ضريبة الصفقات', 'מע״מ עסקאות', reg='accountant', off='gov.il ar ' + VATREP, surf=['accountant'],
  rep={'ar': ['ضريبة المخرجات']}, note='gov.il Arabic says ضريبة الصفقات; overrides S9\'s ضريبة المخرجات.')
T('acct-input-vat', 'Input VAT', 'ضريبة المدخلات', 'מע״מ תשומות', reg='accountant', off='VAT Law s.1 "מס תשומות" ; gov.il ar ' + VATREP, surf=['accountant'],
  avoid={'ar': ['ضريبة الموارد']})
T('acct-debit', 'Debit', 'مدين', 'חובה', reg='accountant', off='none: accounting term', surf=['accountant'])
T('acct-credit', 'Credit', 'دائن', 'זכות', reg='accountant', off='none: accounting term', surf=['accountant'])
T('acct-revenue', 'Revenue', 'الإيرادات', 'הכנסות', reg='accountant', off='none: accounting term', surf=['accountant'])
T('acct-cash-receipts', 'Cash receipts', 'المقبوضات', 'תקבולים', reg='accountant', off='none: accounting term', surf=['accountant'],
  note='Lint keeps תקבולים out of app copy.')
T('ledger-card', 'Ledger card', 'بطاقة الحساب', 'כרטסת לקוח', reg='accountant', off=MKT, surf=['accountant'],
  rep={'en': ['Ledger (alone)']}, note='Also on a customer\'s page; its columns are acct-debit / acct-credit.')
T('statement', 'Statement', 'كشف حساب', 'דף חשבון', off=PROD, shared=True, legacy='Statement',
  rep={'ar': ['كشف (alone)', 'بيان']}, avoid={'he': ['דוח חשבון', 'תדפיס חשבון']},
  note='The customer-facing page. Plural كشوف الحساب / דפי חשבון.')
T('bank-statement', 'Bank statement', 'كشف حساب بنكي', 'דף חשבון בנק', off=MKT, shared=True, rep={'en': ['Bank text']},
  note='No term shipped before.')
T('client-books', 'Client books', 'دفاتر العملاء', 'ספרי לקוחות', reg='accountant', off=PROD, surf=['accountant'],
  rep={'he': ['כרטסות לקוחות']}, note='כרטסת is the ledger card; the phone and store already say ספרי לקוחות.')
T('close-month', 'Close month', 'إغلاق الشهر', 'סגירת חודש', reg='accountant', off=MKT, rep={'ar': ['مقفل']}, note='Owner or accountant with a grant (MUT-1452).')

# ---------------------------------------------------------------- 11
section('Accountant desk and sharing')
T('add-client', 'Add client', 'إضافة عميل', 'הוספת לקוח', reg='accountant', off=PROD, surf=['accountant'], rep={'ar': ['إضافة زبون (on the desk)']})
T('awaiting-claim', 'Awaiting setup', 'بانتظار التفعيل', 'ממתין להפעלה', reg='accountant', off=PROD, surf=['accountant'],
  rep={'en': ['Awaiting claim'], 'ar': ['لم يُفعَّل بعد'], 'he': ['ממתין לקבלה']}, note='ממתין לקבלה reads as "waiting for a receipt".')
T('active', 'Active', 'نشط', 'פעיל', off=PROD, shared=True, rep={'ar': ['فعّال', 'نشطة', 'على رأس العمل']})
T('client-number', 'Client number', 'رقم العميل', 'מספר לקוח', reg='accountant', off=PROD, surf=['accountant'])
T('take-card', 'Take card', 'أخذ البطاقة', 'קבלת כרטיס', reg='accountant', off=PROD, surf=['accountant'])
T('sharing', 'Sharing', 'المشاركة', 'שיתוף', off=PROD, shared=True)
T('invite', 'Invite', 'دعوة', 'הזמנה', off=PROD, shared=True, rep={'ar': ['ادعُ محاسبك (button)']})
T('pending', 'Pending', 'بانتظار القبول', 'ממתין לאישור', off=PROD, shared=True, rep={'ar': ['معلّق', 'بالانتظار'], 'he': ['ממתין']},
  note='Waiting for someone else\'s answer.')
T('access-request', 'Access request', 'طلب وصول', 'בקשת גישה', reg='accountant', off=PROD, note='Not shipped (MUT-1426).')
T('access-until', 'Access until {time}', 'وصول حتى {time}', 'גישה עד {time}', off=PROD, avoid={'en': ['Session', 'Remote control']},
  note='24-hour time.')
T('end-access', 'End access', 'إنهاء الوصول', 'סיום הגישה', off=PROD)
T('conversation', 'Conversation', 'محادثة', 'שיחה', off=PROD, note='One item is a message.')
T('reply', 'Reply', 'ردّ', 'תשובה', off=PROD, shared=True)
T('block', 'Block', 'حظر', 'חסימה', off=PROD, avoid={'en': ['Report', 'Spam']})

# ---------------------------------------------------------------- 12
section('Cheques')
T('cheque', 'Cheque', 'شيك', 'שיק', off='VAT Law s.1, s.47א ' + VATLAW + ' (he "שיק")', shared=True,
  rep={'he': ["צ'ק", 'צ׳ק']}, avoid={'en': ['Check']}, note='The law\'s spelling; Plural شيكات / שיקים / Cheques.')
T('post-dated-cheque', 'Post-dated cheque', 'شيك مؤجّل', 'שיק דחוי', off=MKT, shared=True, rep={'ar': ['شيك آجل']})
T('cheque-deposited', 'Deposited', 'مودَع', 'הופקד', off=MKT, shared=True, rep={'ar': ['مُودَع', 'أُودع', 'أودعته']})
T('cheque-cleared', 'Cleared', 'صُرف', 'נפרע', off=MKT, shared=True, rep={'ar': ['مُحصّل (cheque)', 'انصرف']},
  note='محصَّل is income state only.')
T('cheque-bounced', 'Bounced', 'مرتجع', 'חזר', off=MKT, shared=True, rep={'ar': ['مرتد', 'رجع', 'ارتدّ'], 'he': ['הוחזר']},
  note='The common word; «مرتد» carries a second, religious sense.')
T('cheque-to-clear', 'To clear', 'بانتظار الصرف', 'ממתין לפירעון', off=PROD, shared=True)
T('cheque-due-date', 'Cheque date', 'تاريخ الشيك', 'תאריך פירעון', off=MKT, shared=True, note='The date written on the cheque.')
T('cheque-number', 'Cheque number', 'رقم الشيك', 'מספר שיק', off=MKT, shared=True)
T('bank', 'Bank', 'البنك', 'בנק', off=MKT, shared=True)
T('branch', 'Branch', 'الفرع', 'סניף', off=MKT, shared=True)
T('account-number', 'Account number', 'رقم الحساب', 'מספר חשבון', off=MKT, shared=True)
T('cheque-book', 'Cheque book', 'دفتر شيكات', 'פנקס שיקים', off=MKT, note='MUT-1541.')

# ---------------------------------------------------------------- 13
section('Payroll')
T('payroll', 'Payroll', 'الرواتب', 'שכר', off=MKT)
T('payslip', 'Payslip', 'قسيمة الراتب', 'תלוש שכר', off='he: wage-protection law (Kol Zchut); ar none', rep={'ar': ['قسيمة راتب', 'تلوش', 'قسيمة (alone, outside a payslip column)'], 'he': ['תלוש (alone)']},
  note='Plural قسائم الرواتب / תלושי שכר.')
T('salary', 'Salary', 'راتب', 'שכר', off=MKT, note='As an expense: salary expense (MUT-1575).')
T('form-101', 'Form 101', 'نموذج 101', 'טופס 101', off='gov.il ' + F101, rep={'ar': ['نموذج ١٠١']}, note='Western digits.')
T('form-106', 'Form 106', 'نموذج 106', 'טופס 106', off='gov.il ar https://www.gov.il/ar/service/itc-106', note='Not shipped yet.')
T('position', 'Position', 'المنصب', 'תפקיד', off=PROD)
T('start-date', 'Start date', 'تاريخ البدء', 'תאריך תחילה', off=PROD, shared=True)
T('end-date', 'End date', 'تاريخ الانتهاء', 'תאריך עזיבה', off=PROD, rep={'ar': ['تاريخ الترك']})

# ---------------------------------------------------------------- 14
section('Plans and billing')
T('plan', 'Plan', 'برنامج الاشتراك', 'מסלול', off='none: MUT-1049', shared=True, legacy='Plan',
  rep={'ar': ['خطة', 'الخطة', 'الاشتراك (as the plan)'], 'he': ['מנוי (as the plan)', 'מינוי (as the plan)']}, avoid={'ar': ['باقة', 'خطة'], 'he': ['תוכנית', 'חבילה'], 'en': ['Tier']},
  note='Short «برنامج» in chips and tight rows.')
T('subscription', 'Subscription', 'الاشتراك', 'מינוי', off=MKT, shared=True, rep={'he': ['מנוי']}, note='The paid relation, not the plan.')
T('billing', 'Billing', 'الاشتراك', 'חיוב', off=PROD, shared=True, rep={'ar': ['الدفع (billing page)']},
  note='The page; Arabic names it by the subscription because الفوترة is Invoicing.')
T('invoicing', 'Invoicing', 'الفوترة', 'הפקת מסמכים', off=PROD, rep={'he': ['חשבוניות (as the area)']})
T('plan-starter', 'Starter', 'البداية', 'Starter', off='none: MUT-1049', shared=True, rep={'he': ['מתחילים', 'התחלה']},
  note='Plan names stay Latin inside Hebrew text: «מסלול Starter».')
T('plan-solo', 'Solo', 'مستقل', 'Solo', off='none: MUT-1049', shared=True, rep={'he': ['עצמאי']})
T('plan-business', 'Business', 'تجاري', 'Business', off='none: MUT-1049', shared=True, rep={'ar': ['أعمال (plan)', 'مصلحة (plan)'], 'he': ['עסקי', 'עסק (plan)']})
T('plan-firm', 'Firm', 'مؤسسة', 'Firm', off='none: MUT-1049', shared=True, rep={'he': ['עסק (plan)']})
T('plan-accountant', 'Accountant', 'المحاسب', 'Accountant', off=PROD, surf=['accountant'], rep={'he': ['רואה חשבון (plan)']})
T('free-trial', 'Free trial', 'تجربة مجانية', 'ניסיון חינם', off=PROD, shared=True, rep={'he': ['תקופת ניסיון חינמית', 'תקופת ניסיון חינם']},
  avoid={'en': ['Gift', 'Demo', 'Free forever']})
T('pilot', 'Pilot', 'التجربة المبكرة', 'פיילוט', off=PROD, shared=True, rep={'ar': ['تجريبي', 'التجربة', 'تجربتك']},
  note='The tester programme only; تجربة alone is the free trial.')
T('change-plan', 'Change plan', 'تغيير برنامج الاشتراك', 'שינוי מסלול', off=PROD, shared=True, rep={'en': ['Upgrade (button)']})
T('see-plans', 'See plans', 'برامج الاشتراك', 'מסלולים', off=PROD, shared=True)

# ---------------------------------------------------------------- 15
section('Notifications and help')
T('notification', 'Notification', 'إشعار', 'התראה', off=PROD, shared=True,
  rep={'en': ['Alert', 'Push'], 'ar': ['تنبيه'], 'he': ['פוש']}, note='Plural الإشعارات / התראות. Never bare إشعار for a credit note.')
T('reminder', 'Reminder', 'تذكير', 'תזכורת', off=PROD, shared=True, rep={'en': ['Nudge']})
T('tip', 'Tip', 'نصيحة', 'טיפ', off=PROD, shared=True, rep={'ar': ['تلميح']}, note='Plural نصائح / טיפים / Tips.')
T('monthly-summary', 'Monthly summary email', 'الملخّص الشهري بالبريد', 'סיכום חודשי בדוא״ל', off=PROD, shared=True,
  avoid={'en': ['Newsletter'], 'ar': ['النشرة البريدية']})
T('product-news', 'Product news', 'أخبار المنتج', 'חדשות המוצר', off=PROD, shared=True)
T('daily-check-in', 'Daily check-in', 'سؤال آخر اليوم', 'שאלה יומית', off=PROD, shared=True)
T('reply-by', 'Reply by', 'الرد حتى', 'מענה עד', off=PROD, shared=True, avoid={'en': ['SLA', 'Ticket', 'Case']})
T('your-questions', 'Your questions', 'أسئلتك', 'השאלות שלכם', off=PROD, shared=True, rep={'he': ['השאלות שלך']},
  note='D15: plural address.')
T('loading', 'Loading…', 'جارٍ التحميل…', 'נטען…', off=PROD, shared=True, legacy='Loading', note='The one place تحميل stays.')
T('link-inactive', 'This link is no longer active', 'هذا الرابط لم يعد فعّالًا', 'הקישור הזה כבר לא פעיל', off=PROD, shared=True,
  legacy='This link is no longer active')

# ---------------------------------------------------------------- 16
section('Actions (buttons)')
A = dict(off=PROD, shared=True)
T('save', 'Save', 'حفظ', 'שמירה', legacy='Save', rep={'ar': ['احفظ']}, avoid={'he': ['שמור', 'שמרו']}, **A)
T('cancel', 'Cancel', 'إلغاء', 'ביטול', legacy='Cancel', rep={'ar': ['ألغِ']}, avoid={'he': ['בטל']}, **A)
T('delete', 'Delete', 'حذف', 'מחיקה', legacy='Delete', rep={'ar': ['احذف']}, avoid={'he': ['מחק', 'מחקו']}, note='Gone for good.', **A)
T('remove', 'Remove', 'إزالة', 'הסרה', rep={'ar': ['حذف (as remove)', 'أزل']}, note='Off a list; the thing itself stays.', **A)
T('edit', 'Edit', 'تعديل', 'עריכה', legacy='Edit', rep={'en': ['Update (button)'], 'ar': ['عدّل'], 'he': ['שינוי (button)']}, avoid={'he': ['ערוך']},
  note='"Change" stays for one setting value (Change length).', **A)
T('add', 'Add', 'إضافة', 'הוספה', legacy='Add', rep={'en': ['Create (a record)', 'New (button)'], 'ar': ['أضف', 'إنشاء (a record)'], 'he': ['יצירה (a record)']},
  avoid={'he': ['הוסף']}, note='"New" stays as a label, not a button.', **A)
T('send', 'Send', 'إرسال', 'שליחה', legacy='Send', rep={'ar': ['أرسل']}, avoid={'he': ['שלח']}, note='To a person. Share makes a link.', **A)
T('share', 'Share', 'مشاركة', 'שיתוף', legacy='Share', rep={'ar': ['شارك']}, avoid={'he': ['שתף']}, **A)
T('issue', 'Issue', 'إصدار', 'הפקה', rep={'en': ['Generate'], 'ar': ['أصدر'], 'he': ['הנפקה', 'הוצאת (a document)']},
  note='הוצאת collides with expense הוצאה; הנפקה was phone only.', **A)
T('record', 'Record', 'تسجيل', 'רישום', rep={'en': ['Log', 'Enter (a record)'], 'ar': ['سجّل', 'إدخال (a record)'], 'he': ['הזנה (a record)', 'תיעוד']},
  note='"Enter" stays for typing a field (Enter your password).', **A)
T('attach', 'Attach', 'إرفاق', 'צירוף', rep={'ar': ['أرفق (button)']}, **A)
T('upload', 'Upload', 'رفع', 'העלאה', rep={'ar': ['تحميل (upload)', 'ارفع']}, **A)
T('download', 'Download', 'تنزيل', 'הורדה', legacy='Download', rep={'ar': ['تحميل (download)', 'نزّل']}, avoid={'he': ['דאונלוד']},
  note='تحميل meant upload, download and loading.', **A)
T('export', 'Export', 'تصدير', 'ייצוא', rep={'he': ['יצוא']}, **A)
T('scan', 'Scan', 'مسح', 'סריקה', rep={'en': ['Photograph', 'Snap'], 'ar': ['امسح', 'صوّر', 'تصوير'], 'he': ['צילום', 'צלמו']},
  note='Most-used and the market keyword (مسح الفواتير); store copy may say photograph.', **A)
T('undo', 'Undo', 'تراجع', 'ביטול פעולה', legacy='Undo', rep={'he': ['ביטול (snackbar)']}, **A)
T('done', 'Done', 'تم', 'סיום', legacy='Done', rep={'ar': ['تمّ', 'مكتمل'], 'he': ['בוצע', 'הושלם']}, avoid={'he': ['גמרתי', 'הושלם בהצלחה']}, **A)
T('next', 'Next', 'التالي', 'הבא', legacy='Next', rep={'en': ['Continue'], 'ar': ['متابعة']}, avoid={'he': ['המשך'], 'ar': ['متابعة (button: it is the brand)']},
  note='«متابعة» is the Arabic brand name.', **A)
T('back', 'Back', 'رجوع', 'חזרה', legacy='Back', avoid={'he': ['חזור']}, **A)
T('close', 'Close', 'إغلاق', 'סגירה', rep={'ar': ['أغلق']}, **A)
T('confirm', 'Confirm', 'تأكيد', 'אישור', rep={'ar': ['أكّد']}, **A)
T('approve', 'Approve', 'موافقة', 'אישור', rep={'ar': ['اعتماد']}, **A)
T('decline', 'Decline', 'رفض', 'דחייה', **A)
T('accept', 'Accept', 'قبول', 'אישור', note='Invites only; a request is allowed (Allow / السماح / אישור).', **A)
T('move', 'Move', 'نقل', 'העברה', rep={'he': ['העבר']}, **A)
T('archive', 'Archive', 'أرشفة', 'העברה לארכיון', **A)
T('restore', 'Restore', 'استعادة', 'שחזור', rep={'ar': ['استعِد']}, **A)
T('reverse', 'Reverse', 'عكس', 'היפוך', rep={'ar': ['إبطال']}, note='Takes back a payment; cancel is for documents and dialogs.', **A)
T('search', 'Search', 'بحث', 'חיפוש', **A)
T('filter', 'Filter', 'تصفية', 'סינון', **A)
T('preview', 'Preview', 'معاينة', 'תצוגה מקדימה', **A)
T('print', 'Print', 'طباعة', 'הדפסה', **A)
T('try-again', 'Try again', 'حاول مجددًا', 'נסו שוב', legacy='Try again',
  rep={'en': ['Retry'], 'ar': ['إعادة المحاولة', 'أعد المحاولة', 'حاول مرة أخرى', 'حاول مجدداً'], 'he': ['ניסיון חוזר', 'ניסיון נוסף', 'לנסות שוב']},
  avoid={'he': ['נסה שוב', 'נסי שוב']}, **A)
T('sign-in', 'Sign in', 'تسجيل الدخول', 'התחברות', legacy='Sign in', rep={'en': ['Log in', 'Login'], 'ar': ['دخول', 'سجّل الدخول']},
  avoid={'he': ['כניסה', 'לוגין']}, **A)
T('sign-out', 'Sign out', 'تسجيل الخروج', 'התנתקות', legacy='Sign out', avoid={'he': ['יציאה', 'לוגאאוט']}, **A)
T('skip', 'Skip', 'تخطي', 'דילוג', rep={'ar': ['تخطٍّ', 'تخطَّ']}, note='Common spelling, no tashkeel (arabic-copy-pass).', **A)
T('not-now', 'Not now', 'ليس الآن', 'לא עכשיו', avoid={'ar': ['إلغاء (as Not now)']}, **A)
T('later', 'Later', 'لاحقًا', 'אחר כך', rep={'ar': ['لاحقاً'], 'he': ['מאוחר יותר', 'בהמשך']}, **A)
T('turn-off', 'Turn off', 'إيقاف', 'כיבוי', rep={'ar': ['أوقفه']}, **A)
T('fewer-like-this', 'Fewer like this', 'أقل من هذا النوع', 'פחות מסוג זה', rep={'ar': ['أقل من هذا'], 'he': ['פחות כאלה']}, **A)
T('copy-action', 'Copy', 'نسخ', 'העתקה', rep={'ar': ['انسخ']}, note='Copies text; a document\'s copy mark is copy-mark.', **A)

# ---------------------------------------------------------------- Arabic source tiers (second research pass, 2026-12-14)
# T1 Tax Authority/gov.il, T2 Kol Zchut, T3 Jordan official (ISTD, JoFotara, Jordanian law), T4 common usage.
# check=True: the gov.il wording was seen only in a title or search extract: needs a gov.il browser check.
AR_SRC = {
  'quote': ('T4', False), 'transaction-invoice': ('T2', False), 'transaction-account-legacy': ('T2', False),
  'tax-invoice': ('T1', True), 'tax-invoice-receipt': ('T2 (adjective T1)', True), 'receipt': ('T2', False),
  'credit-note': ('T3', False), 'delivery-note': ('T2', False), 'bill': ('T4 (gov.il T1 extract: فاتورة المزود)', True),
  'allocation-number': ('T1', True), 'exempt-dealer': ('T1', False), 'licensed-dealer': ('T1', False),
  'company': ('Basel 2026-12-14 (common Israeli usage)', False), 'acct-output-vat': ('T1', True), 'acct-input-vat': ('T1', True), 'vat': ('T1', False),
  'before-vat': ('T1', True), 'vat-included': ('T4', False), 'vat-report': ('T1', True), 'vat-period': ('T1', True),
  'acct-receivables': ('T4', False), 'acct-payables': ('T4', False), 'collected': ('T4', False), 'to-collect': ('T4', False),
  'paid': ('T4', False), 'to-pay': ('T4', False), 'due-date': ('T2', False), 'overdue': ('T4', False),
  'acct-debit': ('T4', False), 'acct-credit': ('T4', False), 'payslip': ('T2', False), 'form-101': ('T1', False),
  'form-106': ('T1', True), 'cheque': ('T2', False),
}
OFFICIAL_DOC_NAMES = {'tax-invoice-receipt'}  # Basel 2026-12-14: the slash is allowed only in these
_ids = {t['id'] for t in TERMS}
assert set(AR_SRC) <= _ids, set(AR_SRC) - _ids
for t in TERMS:
    if t['id'] in AR_SRC:
        tier, chk = AR_SRC[t['id']]
        t['arSource'] = {'tier': tier, 'needsBrowserCheck': chk}
    t['officialDocumentName'] = t['id'] in OFFICIAL_DOC_NAMES
