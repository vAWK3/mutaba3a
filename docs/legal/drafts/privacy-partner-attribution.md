# Privacy policy: referral attribution (DRAFT for legal review)

MUT-585, epic MUT-579. Drafted for Basel's legal review together with MUT-732's privacy drafts. Not in force and not in the live policy. Follows Basel's answers of 2026-12-08 (`docs/commercial/partner-program.md`): the last sentence of each language is new. Review the Arabic and Hebrew with the English; the policy's own translation files stay the source of truth once it is accepted.

Where it goes: the policy's section on what we collect when you sign up, after the paragraph on the account itself.

## EN

If you open an account through a link from an MTB3A partner (an accountant or bookkeeper), we keep a record that the account came through that partner: the partner's account, the date, and the status of the referral. We use it to count the partner's referrals and to arrange his reward. The partner sees a count of his referrals by status. He does not see who they are, what you record in MTB3A or whether you pay. We keep the record for as long as the account exists and delete it with the account. If you did not come through a link, nothing is recorded. Anonymous usage counts, if you turn them on, say only whether an account came through a partner link, never which partner. If your accountant is an MTB3A partner, you may see "Your accountant is an MTB3A partner" in the product.

## AR

إذا فتحتَ حسابًا عبر رابط من شريك لمتابعة (محاسب أو مسك دفاتر)، نحتفظ بسجل يفيد بأن الحساب جاء عبر ذلك الشريك: حساب الشريك وتاريخ الفتح وحالة الإحالة. نستخدمه لعدّ إحالات الشريك ولترتيب مكافأته. يرى الشريك عدد إحالاته بحسب الحالة، ولا يرى من هم، ولا ما تسجّله في متابعة، ولا إن كنت تدفع. نحتفظ بالسجل ما دام الحساب قائمًا ونحذفه مع الحساب. إن لم تأتِ عبر رابط فلا يُسجَّل شيء. وتذكر أعداد الاستخدام المجهولة، إن فعّلتها، ما إذا كان الحساب قد جاء عبر رابط شريك فقط، ولا تذكر أبدًا أي شريك. وإن كان محاسبك شريكًا في متابعة، فقد ترى في المنتج عبارة «محاسبك شريك في متابعة».

## HE

אם פתחתם חשבון דרך קישור משותף של MTB3A (רואה חשבון או מנהל חשבונות), אנו שומרים רישום לכך שהחשבון הגיע דרך אותו שותף: חשבון השותף, התאריך ומצב ההפניה. אנו משתמשים בו כדי לספור את הפניות השותף ולהסדיר את תגמולו. השותף רואה ספירה של הפניותיו לפי מצב. הוא אינו רואה מי הן, מה אתם רושמים ב-MTB3A, או אם אתם משלמים. אנו שומרים את הרישום כל עוד החשבון קיים ומוחקים אותו עם החשבון. מי שלא הגיע דרך קישור, לא נרשם עליו דבר. ספירות שימוש אנונימיות, אם הופעלו, אומרות רק אם חשבון הגיע דרך קישור שותף, ולעולם לא איזה שותף. אם רואה החשבון שלכם הוא שותף של MTB3A, ייתכן שתראו במוצר "רואה החשבון שלך הוא שותף של MTB3A".

## Facts the text rests on (for the reviewer)

- Table `referrals` (MUT-580): referred account, partner account (cleared on the partner's deletion, his key kept), source, status, dates. Deleted with the referred account (purge).
- The partner's report shows counts by status only (MUT-581), no names and no amounts.
- PostHog gets `partner_signup_attributed` with `referred` true or false, never the partner or the code (contract 2.19.0, MUT-582).
