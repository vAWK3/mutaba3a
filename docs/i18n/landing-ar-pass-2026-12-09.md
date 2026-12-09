# Landing Arabic pass, 2026-12-09

Source: `src/lib/i18n/translations/ar/landing.json` (290 strings). Method: `arabic-copy-pass` (checker `--digits western`, then editorial review against the English). Applied 2026-12-09 on Basel's word, except `chapters.payment.body` (انقر kept: the mock is the portal). Approved by Basel on 2026-12-09 "for now"; a native review is still welcome. Decision 2 below is open.

## Result

The marketing copy is already short and native-sounding. No mission filler, no empty superlatives, no mirrored "not only … but", Western digits throughout, plural forms complete. What the pass found: stray em dashes, a few translated phrasings, "by offer" sentences that read awkwardly, and two terminology splits that need a decision.

Not touched: `privacyPolicy.*` (53), `terms.*`, `partnerTerms.*`. Official and legal row, and `feature/mut-732-publish-legal` (7e5dce541, not merged) is changing that copy. Run the pass on it after that merges. Checker hits there, for then: «يمكنك» repeated in three strings, «يتم هذا» (security), «السجلات الخاصة بنا», «IP الخاص بك» ×9 (→ a noun phrase such as «عنوان IP»), one em dash in `scope.body`.

## Decisions for Basel

1. **زبون / عميل:** not a decision, a rule (MUT-1433, phone changelog): زبون = a business's customer, عميل = an accountant's client or Malafat's. The mix on the landing follows it (the Malafat band says العميل). An Arabic glossary and lint (like Hebrew's) do not exist yet.
2. **Official document names**, which the landing quotes and the portal also uses: «فاتورة ضريبية»، «إشعار دائن»، «فاتورة ضريبية/إيصال»، «رقم التخصيص». They agree with the portal, but I could not check them against the Tax Authority's Arabic pages (the Arabic/MENA tax skills do not cover Israel). `[verify on official source]`, ideally with the accountant review (MUT-698).
3. «برامج الاشتراك» for plans matches the portal (19 uses; «باقة» appears twice there). Keep unless you want «باقات» everywhere.

## Proposed changes

| Key | Now | Proposed | Why |
|---|---|---|---|
| `hero.subheadline` | كل زبون، وكل مبلغ مستلَم، وكل مصروف — سجّله من هاتفك في ثوانٍ، ونقرأ لك الإيصالات، وتجد كل شيء في بوابتك على أي حاسوب. | سجّل كل زبون ومبلغ مستلَم ومصروف من هاتفك في ثوانٍ. نقرأ لك الإيصالات، وتجد الأرقام نفسها في بوابتك على أي حاسوب. | One run-on sentence with a dash and the vague «كل شيء». |
| `hero.subheadlineStarter` | … وفواتيرك — على هاتفك وفي بوابتك. | … وفواتيرك: على هاتفك وفي بوابتك. | Dash. |
| `chapters.invoices.body` | فواتير ضريبية، وإيصالات، وإشعارات دائنة، وطلبات دفع — بالعربية أو العبرية أو الإنجليزية، من هاتفك أو بوابتك. | فواتير ضريبية وإيصالات وإشعارات دائنة وطلبات دفع، بالعربية أو العبرية أو الإنجليزية، من هاتفك أو من بوابتك. | Dash; list joined by commas, not repeated «و،». |
| `getIt.lead` | حساب واحد لعملك كله — بوابة في متصفحك، وتطبيق في جيبك. | حساب واحد لعملك كله: بوابة في متصفحك وتطبيق على هاتفك. | Dash; «في جيبك» is a translated ad idiom. |
| `meta.title` | متابعة — سجّلها قبل أن تنساها | متابعة | سجّلها قبل أن تنساها | Dash in a title; check the English title keeps its dash or change both. |
| `faq.try.a` | … ولا تنتقل إلى حساب لاحقًا. | … ولا تُنقل إلى حساب لاحقًا. | «تنتقل» reads as "you don't move"; the meaning is the records are not transferred. |
| `faq.receipts.a` | تُقرأ إيصالاتك على خوادمنا نحن. | تُقرأ إيصالاتك على خوادمنا. | «نحن» is English emphasis carried over. |
| `faq.backup.a` | مع الحساب، حسابك هو النسخة الاحتياطية. | مع الحساب، تبقى بياناتك محفوظة فيه. | «الحساب … حسابك» repeats. |
| `faq.free.a` | برامج الاشتراك بعرض: اطلب حسابًا وسنرد عليك بعرض. | تُقدَّم برامج الاشتراك بعرض يصلك بعد طلب الحساب. | «بعرض» twice; check against the English "Plans are by offer". |
| `faq.free.aOpen` | … أو اطلب حسابًا وسنرد عليك بعرض يناسب مؤسستك. | … أو اطلب حسابًا وسنرسل لك عرضًا يناسب مؤسستك. | «نرد بعرض» is a calque. |
| `requestAccount.form.lead` | أخبرنا عن عملك. سنرد عليك بالبريد الإلكتروني خلال يومَي عمل بعرض. | أخبرنا عن عملك. سنرسل لك عرضًا بالبريد الإلكتروني خلال يومَي عمل. | «بعرض» dangles at the end. |
| `requestAccount.form.notice` | نستخدم هذه البيانات فقط للرد عليك بعرض. | نستخدم هذه البيانات فقط لإرسال العرض إليك. | Same. |
| `requestAccount.success.body` | شكرًا يا {name}. سنرد على {email} خلال يومَي عمل بعرض. | شكرًا يا {name}. سنرسل العرض إلى {email} خلال يومَي عمل. | Same. |
| `malafat.body` | اربط Malafat مكتبك بحسابك في متابعة، فتظهر فيه المبالغ المستلَمة التي تسجّلها من التطبيق باسم العميل الصحيح. | اربط حساب مكتبك في Malafat بحسابك في متابعة، فتظهر المبالغ المستلَمة التي تسجّلها من التطبيق عند العميل الصحيح. | «Malafat مكتبك» is English word order; «فيه» has no clear referent. Pick the زبون/عميل word per decision 1. |
| `pricing.recommended` | الأنسب لك | موصى به | The English says "Recommended"; «الأنسب لك» claims a fit for this reader. |
| `chapters.payment.body` | … انقر «{action}». | … اضغط «{action}». | Only if the chapter shows the phone ("Tap"); keep «انقر» if it shows the portal. |
| `phone.body` | تطبيق الهاتف للتسجيل السريع: دخل أو مصروف في ثوانٍ، حتى وأنت خارج التغطية، أو صورة إيصال نقرؤها لك. أما البوابة، حسابك في المتصفح، فهي حيث ترى الصورة كاملة: كل زبون، وما عليه، وما دفعه، على أي حاسوب. | تطبيق الهاتف للتسجيل السريع: دخل أو مصروف في ثوانٍ، حتى دون اتصال، أو صورة إيصال نقرؤها لك. والبوابة، وهي حسابك في المتصفح، تعرض الصورة كاملة على أي حاسوب: كل زبون، وما عليه، وما دفعه. | Long, with an appositive stuck between «أما» and its predicate. |
| `faq.invoices.a` | … وفواتير ضريبية-إيصالات … | … وفواتير ضريبية/إيصالات … | The portal writes «فاتورة ضريبية/إيصال». `[verify on official source]`. |
| `chapters.clients.body` | … وما عليه لك من مستحقات … | … وما عليه لك … | «عليه لك من مستحقات» is redundant. Owed stays المستحق in the portal. |

## Reviewed, no change

CTAs, sign-in, plan names, all plural templates (`pricing.limits.*`), request form labels and errors (`errTooLong` is built plural-safe on purpose), crash screen, sample data, receipt and invoice mocks, FAQ answers not listed above. The checker's remaining hits there are false positives («المرحلة الأخيرة», sample business «حلول تقنية», «بنقرة واحدة» used literally).

## To apply

Edit `ar/landing.json` only (Arabic keys), keep every `{placeholder}`, run `npm run test:run -- src/pages/landing`, then screenshots of hero, FAQ and request form in RTL. Where an English counterpart should change too (the `meta.title` dash), run `/slopmonster` on that string and edit both.
