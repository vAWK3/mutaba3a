# Privacy policy: what error reports collect (DRAFT, not approved, not published)

MUT-2315. Basel, 2027-01-01: keep collecting, say what we collect. Wording goes to Basel before it is published.

Where it goes: the "Technical records" item (`landing.privacyPolicy.data.items.technical`), which stays as it is, followed by this sentence group. Phone and web error reports.

## EN

**Error reports.** When something breaks, Sentry receives what failed and what happened just before it, your device or browser, the system and app version, your language, an internal ID, and your approximate location (city, region and country) worked out from your IP address. The report does not keep the IP address, your name or your email.

## AR

**تقارير الأعطال.** عند حدوث عطل، تصل إلى Sentry تفاصيله وما سبقه مباشرةً، ونوع جهازك أو متصفحك، وإصدار النظام والتطبيق، واللغة، ورقم تعريف داخلي، وموقعك التقريبي (المدينة والمنطقة والدولة) المستنتج من عنوان IP. ولا يُحفظ في التقرير عنوان IP ولا اسمك ولا بريدك.

## HE

**דוחות שגיאה.** כשמשהו נכשל, Sentry מקבלת את פרטי התקלה ומה שקדם לה, את סוג המכשיר או הדפדפן, גרסת המערכת והאפליקציה, השפה, מזהה פנימי ומיקום משוער (עיר, אזור ומדינה) שנגזר מכתובת ה-IP. כתובת ה-IP, השם והמייל לא נשמרים בדוח.

## Facts the text rests on

- Production event 485a74af (phone, 2026-12-30): `user.geo` = country, city, region; `user.ip`, `user.email`, `user.name` empty; `user.id` set.
- Org setting `scrubIPAddresses` is on; no `$user.geo` rule on any of the four projects.
- The policy already names Sentry among providers. The Hebrew policy shows English today (MUT-686 D10).
