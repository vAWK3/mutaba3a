# Mutaba3a hosted pilot: the offer

> **Status:** ready for Basel's sign-off (MUT-323 AC1, epic MUT-322). Internal document: none of it goes on the website. MUT-171/185 keep prices off the site until billing exists (MUT-332).
> **Seller:** Barmajiyat Ltd (UK).
> **Decided 2026-10-19:**
> - prices, currencies, the 12-month lock and yearly pricing;
> - support by email within 2 working days (one working day from MUT-1239, 2026-12-10);
> - closing an account: 30 days, then deletion;
> - lapsed payment means read-only + export;
> - Malafat firms pay through Malafat.
>
> **Decided 2026-10-20** (MUT-323 comment 12220):
> - the pilot runs 3 months;
> - feedback calls in week 2 and at the end;
> - Stripe subscriptions created by hand in the dashboard from day one;
> - the VAT wording: "Prices exclude VAT. Israeli VAT is added for an Israeli address.";
> - firms pay the Freelancer price until firm books v1 ships, then move to the Firm founder price (§2).
>
> **Decided 2026-10-31** (pricing program MUT-528, MUT-530, ADR-235; the single list price below was replaced by three plans in MUT-701, see §5): the founder prices drop to **₪21 / $6** (Freelancer) and **₪109 / $33** (Firm) a month, below the then list prices (Freelancer ₪29 / $9, Firm ₪149 / $45, now legacy). They were ₪39 / $10 and ₪299 / $80.
>
> The rate per country is open in MUT-355. It blocks the first invoice, not this sign-off. §6 lists what else is open.

## 1. Who the pilot is for

Ten paying users, in two groups:

- **Freelancers** who need to know who owes them money across more than one business.
- **Small firms** (lawyers, accountants, 2–10 people) whose owner wants the firm's money and their personal money in one place, kept apart.

The pilot is for **owners only**. A firm's staff can't be invited yet; that comes with firm roles (MUT-305/306).

**Malafat firms are not part of this offer.** Their Money access comes as a Malafat add-on on their Malafat bill (MAL-870). If one asks through /hosted, send them to Malafat instead.

## 2. Prices

Founder prices, monthly, excluding VAT:

| Tier | Monthly | Yearly (2 months free) |
|---|---|---|
| **Freelancer** | ₪21 / $6 | ₪210 / $60 |
| **Firm**, per firm | ₪109 / $33 | ₪1,090 / $330 |

- Customers in Israel pay in **ILS**; everyone else (Jordan, the Gulf, elsewhere) pays in **USD**.
- **The founder price stays locked for 12 months** from the day the account opens, whatever the list price becomes.
- **A yearly plan costs 10× the monthly price.**
- **The list prices** after the lock, for reference (three plans, MUT-701, ADR-275; the amounts live in `server/src/scripts/stripe-plans.ts` and are set with `npm --prefix server run billing:plans`): Solo ₪39 / $12, Business ₪89 / $27, Firm ₪249 / $75 a month, VAT-exclusive; a year costs 10× the month. The founder price (§1) stays locked for its 12 months on the plan the person holds, whatever the list price becomes. The old single Freelancer list price (₪29 / $9, MUT-528) is **legacy**: its keys stay active only until MUT-707 has moved everyone. The founder price is never shown to anyone outside the pilot.
- **VAT:** say exactly this: "Prices exclude VAT. Israeli VAT is added for an Israeli address." (MUT-750, ADR-290; the rate is `billing-countries.json` `vatRates.IL`, not named in copy.) The rate for each customer country is MUT-355 (Barmajiyat Ltd's accountant), which must be settled before the first invoice. Stripe Tax takes this over in MUT-332.
- **Pilot length:** the pilot runs **3 months**. After that the founder price continues until its 12 months are up.
- **Firms during the pilot:** until firm books v1 ships, the Firm tier has nothing the Freelancer tier lacks (staff invites come later, MUT-305/306). So a firm joins at the **Freelancer founder price** (₪21 / $6). When firm books v1 ships, tell the firm first, then move it to the **Firm founder price** (₪109 / $33), locked for 12 months from that day.

## 3. What each tier includes

The table lists **only what has shipped** (the same rule as the /hosted copy). Anything on the roadmap goes in "Coming". Don't promise a date for it.

| | Freelancer | Firm |
|---|---|---|
| Hosted account, signed in on every device | ✓ | ✓ |
| Web portal + iPhone app + Android app | ✓ | ✓ |
| Your own profiles (personal + businesses), up to 6 | ✓ | ✓ |
| Income: received, owed and payments | ✓ | ✓ |
| Clients and matters / projects | ✓ | ✓ |
| Expenses with categories and receipt photos | ✓ | ✓ |
| Trip and expense groups | ✓ | ✓ |
| Currencies: ILS, USD, EUR, JOD, each kept in its own currency, with reference conversion rates | ✓ | ✓ |
| Arabic and English, Arabic by default | ✓ | ✓ |
| Firm books v1–v2 when they ship: receipts library, vendors, VAT on expenses | | ✓ |
| **Coming, no date promised:** roles and invites for staff, bills and what the firm owes, staff reimbursements, month close, VAT summary, accountant pack (CSV / XLSX + receipts) | | Coming |

**Hold before sending:**
- **Download all my records** (MUT-325) isn't shipped yet. Until it is, promise that "we export your records for you on request".

## 4. What the pilot promises

- **Support:** email, a first reply within one working day (Mon-Fri 09:00-17:00 Asia/Jerusalem; MUT-1239, from the day the shared mailbox is live, `docs/operations/support-mailbox.md`). No WhatsApp or phone support; a call is offered only by us, from a support thread (MUT-1245).
- **Moving in:** if you used the free app, we move your records into the hosted account with you, by hand. This promise already exists on /hosted.
- **Feedback:**
  - a 20-minute call in week 2, and a 30-minute call at the end of the pilot (the exit interview in `pilot-metrics.md` §3);
  - anything else by email, whenever you like.
- **Your data is yours:**
  - **Before MUT-325 ships:** you can ask for your records at any time, and we send them to you as a file.
  - **Once MUT-325 ships:** you download them yourself.
- **If you stop paying:** your account becomes read-only. You can still see and download everything. Nothing is deleted because a payment lapsed.
- **If you close your account:** you have **30 days** to change your mind, and then everything is deleted. Backups clear 14 days after that.
- **Where the data lives:** Google Cloud in Belgium (`europe-west1`), backed up daily, with each backup kept for 14 days. The privacy policy says this in full (MUT-524); the terms (MUT-324) cover the rest.
- **What we're not:** we're not your accountant. Mutaba3a doesn't file taxes or issue legal e-invoices.

## 5. How pilot users are invoiced

Use **Stripe from day one, with no code**. Subscriptions are created by hand in the Stripe dashboard:

1. Open the **Mutaba3a** Stripe account in the Barmajiyat Ltd Organization.
2. Create two Products, **Freelancer** and **Firm**. Give each four prices: monthly and yearly, in ILS and in USD.
3. Create the customer's subscription from the Stripe dashboard, with "email invoice" collection. Stripe emails a hosted invoice page, and the customer pays by card.
4. Set the statement descriptor to `MUTABA3A`.
5. **Link the subscription to the person** (MUT-332 §5):
   - On the Customer, set metadata `mutaba3a_user_id` = the person's user id (from the admin listing).
   - On a Firm subscription, also set `mutaba3a_organization_id`.
   - Use the catalog's lookup keys (`freelancer_founder_monthly_ils` …) when creating the Prices.
   - Give the subscription a schedule: 12 months at the founder price. The phase that moves it to the list price is added once the GA list prices exist (MUT-332 D4).
   - MUT-360's webhook then picks the subscription up with no migration. Once it's switched on (pilot runbook §1.7), a payer shows as paid on `GET /v1/me` with no step from the operator beyond the metadata, and a nightly reconcile repairs anything a webhook missed.

Why Stripe from day one, when the pilot could be invoiced by hand:
- The subscriptions already exist when MUT-332's code lands, so there is nothing to migrate.
- Card changes and receipts are handled by Stripe.
- MUT-332 later connects the same subscriptions to the server's entitlements.

The account itself is still provisioned by hand (pilot runbook, MUT-327).

## 6. Still open

- **The VAT rate per customer country:** MUT-355, for Barmajiyat Ltd's accountant. It blocks the first invoice, not this sign-off. Until then the wording in §2 is all we say.
- **The reply address** *(default)*: replies go from the address the request emails' reply-to points at (see the reply template).
- **Copy that waits on other tickets:**
  - "download your records yourself", until MUT-325 ships;
  - the terms link, until MUT-324's /terms is live.

## 7. The free feedback pilot (accountants' clients, MUT-751)

Beside the paying pilot above, which is unchanged. Plan: `docs/designs/pilot-testers-business-plan.md`.

- **Who:** 5 to 8 clients of a design-partner accountant. The accountant creates each account (accountant channel); we grant the plan after.
- **What they get:** Business, free, for 60 days: 3 businesses, 2 partners, 250 documents and 500 scans a month. Limits are counted, never refused.
- **What they see:** "Free until <date>", their usage, and the three plans with Expected prices (Solo ₪39, Business ₪89, Firm ₪249 a month, excl. VAT) until the final ones are set (MUT-761).
- **What we watch:** a first scan and a first invoice, unaided, on phone and on web. Feature wishes only after week 3.
- **Extending:** only we can. Testers write to us.
- **The end:** Starter, free, with `STARTER_PLAN` on; read-only with download otherwise. Their records stay.
- **Open:** whether testers agree to be watched or recorded (plan open question 5). Session replay stays off.

---

# برنامج متابعة المستضافة التجريبي: العرض

> **الحالة:** مسودة بانتظار موافقة باسل (MUT-323). وثيقة داخلية لا يُنشر منها شيء على الموقع.
> **البائع:** Barmajiyat Ltd (المملكة المتحدة).

## ١. لمن البرنامج

عشرة مستخدمين يدفعون:

- **المستقلون** الذين يريدون معرفة من يدين لهم بالمال عبر أكثر من عمل.
- **المكاتب الصغيرة** (محامون ومحاسبون، من شخصين إلى عشرة) التي يريد صاحبها أموال المكتب وأمواله الشخصية في مكان واحد، كلٌّ على حدة.

البرنامج **لأصحاب الحسابات فقط**. دعوة الموظفين تأتي مع أدوار المكتب لاحقًا.

**مكاتب ملفات (Malafat) خارج هذا العرض:** تحصل على المتابعة المالية كإضافة ضمن فاتورة ملفات.

## ٢. الأسعار

سعر المؤسسين، شهريًا، قبل ضريبة القيمة المضافة:

| الباقة | شهريًا | سنويًا (شهران مجانًا) |
|---|---|---|
| **المستقل** | ‏21 ₪ / ‏6 $ | ‏210 ₪ / ‏60 $ |
| **المكتب**، لكل مكتب | ‏109 ₪ / ‏33 $ | ‏1,090 ₪ / ‏330 $ |

- الدفع **بالشيكل** داخل فلسطين، و**بالدولار** لبقية الدول.
- **السعر ثابت 12 شهرًا** من يوم فتح الحساب.
- السعر السنوي يعادل **10 أشهر**.
- **أسعار القائمة** بعد انتهاء التثبيت، للمرجع (ثلاث خطط، MUT-701): Solo ‏39 ₪ / ‏12 $، وBusiness ‏89 ₪ / ‏27 $، وFirm ‏249 ₪ / ‏75 $ شهريًا، والسنة بعشرة أشهر. يبقى سعر المؤسسين ثابتًا 12 شهرًا على الخطة التي يملكها الشخص. سعر «المستقل» القديم (29 ₪ / 9 $) قديم ويُسحب بعد MUT-707. لا يُعرض سعر المؤسسين على أحد خارج التجربة.
- **ضريبة القيمة المضافة:** نقول هذا بالضبط: «الأسعار لا تشمل ضريبة القيمة المضافة، وتُضاف الضريبة حيث يفرضها القانون.» لا نذكر نسبة. نسبة كل بلد يحددها محاسب الشركة في MUT-355 قبل أول فاتورة.
- **مدة التجربة:** **3 أشهر**. بعدها يستمر سعر المؤسسين حتى تكتمل أشهره الاثنا عشر.
- **المكاتب خلال التجربة:** يدفع المكتب **سعر المؤسسين لباقة المستقل** (‏21 ₪ / ‏6 $) حتى تصدر النسخة الأولى من دفاتر المكتب. عندها نُبلغه أولًا، ثم ينتقل إلى سعر المؤسسين لباقة المكتب (‏109 ₪ / ‏33 $)، ثابتًا 12 شهرًا من ذلك اليوم.

## ٣. ما تشمله كل باقة

نذكر فقط ما هو متاح اليوم:

- **الباقتان معًا:**
  - حساب مستضاف على كل أجهزتك، مع البوابة على الويب وتطبيقَي الآيفون والأندرويد.
  - حتى 6 ملفات شخصية وتجارية.
  - الدخل المستلم والمستحق والدفعات، والعملاء والقضايا.
  - المصاريف مع صور الإيصالات، ومجموعات المصاريف للرحلات.
  - أربع عملات، كلٌّ يبقى بعملته: الشيكل والدولار واليورو والدينار الأردني.
  - العربية والإنجليزية، والعربية هي الأساس.
- **باقة المكتب تضيف:** دفاتر المكتب عند صدورها: مكتبة الإيصالات، والمورّدين، وضريبة القيمة المضافة على المصاريف.
- **قادم دون موعد محدد:** أدوار الموظفين، والفواتير المستحقة على المكتب، وإغلاق الشهر، وملف المحاسب.

## ٤. ما نَعِد به خلال التجربة

- **الدعم:** بالبريد الإلكتروني فقط، والرد خلال يومَي عمل.
- **نقل سجلاتك:** ننقل سجلاتك من التطبيق المجاني معك، يدويًا.
- **رأيك:** مكالمة مدتها 20 دقيقة في الأسبوع الثاني، وأخرى مدتها 30 دقيقة في نهاية التجربة. وما عدا ذلك بالبريد متى شئت.
- **بياناتك لك:** نرسلها لك ملفًا متى طلبت، وقريبًا تنزّلها بنفسك.
- **إذا توقف الدفع:** يصبح الحساب للقراءة فقط، ويبقى التنزيل متاحًا، ولا يُحذف شيء.
- **إذا أغلقت حسابك:** أمامك **30 يومًا** للتراجع، ثم يُحذف كل شيء، وتُمحى النسخ الاحتياطية بعد 14 يومًا أخرى.
- **مكان البيانات:** خوادم Google Cloud في منطقة europe-west1 (بلجيكا)، مع نسخ احتياطي يومي نحتفظ بكل نسخة منه 14 يومًا.
- **لسنا محاسبك:** متابعة لا تقدّم إقراراتك الضريبية ولا تُصدر فواتير إلكترونية رسمية.

## ٥. الفواتير

- نستخدم **Stripe من اليوم الأول، دون برمجة**: ننشئ اشتراك كل عميل يدويًا من لوحة Stripe، في حساب **Mutaba3a** التابع لـ Barmajiyat Ltd.
- تصل الفاتورة بالبريد، ويدفع العميل بالبطاقة.
- حين يصل MUT-332 تكون الاشتراكات موجودة، فلا ننقل شيئًا.

## ٧. التجربة المجانية لعملاء المحاسبين (MUT-751)

إلى جانب التجربة المدفوعة أعلاه، ولا تغيّرها.

- **لمن:** 5 إلى 8 من عملاء محاسب شريك. المحاسب ينشئ الحساب، ونحن نمنح الباقة بعده.
- **ما يحصلون عليه:** باقة Business مجانًا لمدة 60 يومًا: 3 أعمال، شريكان، 250 مستندًا و500 مسح في الشهر. الحدود تُعدّ ولا تمنع.
- **ما يرونه:** «مجانًا حتى <التاريخ>»، استخدامهم، والباقات الثلاث بأسعار متوقعة (Solo ‏39 ₪، Business ‏89 ₪، Firm ‏249 ₪ شهريًا، دون ضريبة).
- **التمديد:** منّا فقط. يكتب لنا المختبِر.
- **النهاية:** باقة Starter المجانية إن كانت مفعّلة، وإلا للقراءة فقط مع التنزيل. السجلات تبقى.
