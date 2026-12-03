# MUT-1097 Co-owners: UX, IA and flows (ux-architect, 2026-12-03)

Epic MUT-1097: MUT-1098 server, MUT-1099 portal, MUT-1100 phone, MUT-834 handover.
Wireframes: `wireframes.html` (this folder): three alternatives A/B/C, portal and phone side by side, ar/en, light/dark,
the Q2 handover variant as a toggle. Claude Design brief: `claude-design-brief.md` (one scene for every alternative, one
motion only if C is picked).

Inputs read: shape.md, research.md, the four tickets, ProfileOwnersSection.tsx (MUT-373 DR1–DR14, AD1–AD3),
AcceptInvitePage.tsx + inviteState.ts (MUT-562), phone profile_owners_section.dart, accountant_invite_accept_screen.dart,
settings/accountant/* (MUT-563), app.dart link handling (MUT-564), MColors and the portal theme, the MTB3A glossary
(Confluence 33849346, v3 of 2026-12-02), ADR-379, the analytics contract (2.18.0), and Basel's memory rules.

**Recommendation: A, "Owners, in place".** Reasons at the end (section 10).

---

## 1. Information architecture

### Objects and names

Names follow the glossary (profile = ملف / פרופיל; business = نشاط تجاري / עסק) and the strings already shipped for
Owners (MUT-373/374). Hebrew is formal and gender-neutral (infinitive or noun forms, no imperatives addressed to one
gender).

| Object | العربية | English | עברית | Notes |
|---|---|---|---|---|
| The shared thing | الملف (ملف تجاري) | profile (Business profile) | פרופיל (פרופיל עסקי) | The UI names it by its name: «مكتب الأفق للهندسة». Never "workspace", never "company". |
| The section / list | المالكون | Owners | בעלים | Shipped title; kept. |
| A person who co-owns | شريك (label); مالك in the list | partner (in actions); owner (in the list) | שותף (in actions); בעלים (in the list) | "Invite a partner" is how people say it; the list keeps "Owners" because a partner is an owner, with the same rights. |
| The main owner (pays, invites, removes, hands over) | المالك الرئيسي | Main owner | בעלים ראשי | **New label, replaces "Created this profile"** (finding F1): after a handover the main owner did not create it. |
| You | أنت | You | אני | Shipped. |
| Invitation | دعوة | invitation (button: Invite a partner) | הזמנה | |
| Pending (status) | بانتظار القبول | Pending | ממתין לאישור | Shipped accountant wording, reused. |
| Expires | تنتهي {date} | Ends {date} | מסתיים {date} | Date in Levantine months: «17 كانون الأول». |
| Cancel an invitation | إلغاء الدعوة | Cancel invitation | ביטול ההזמנה | Shipped wording. |
| Remove a co-owner | إزالة | Remove | הסרה | Shipped. |
| Leave | مغادرة | Leave | עזיבה | Shipped. |
| Hand over | نقل الملكية | Hand over | העברת בעלות | «نقل الملكية» is the formal MSA term; «تسليم» reads as physical delivery. |
| Take over (B: the partner's side) | قبول نقل الملكية | Take over | קבלת הבעלות | Only in Q2 variant B. |
| Seats | {n} من 3 | {n} of 3 | {n} מתוך 3 | Data, so it stays (Basel's rule: plan limits as data). |

### Where things live

| Thing | Portal (desktop web) | Phone (Flutter) |
|---|---|---|
| Owners list (owners + pending + handover pending) | A: Profiles drawer › profile › Owners (where it is today, DR1). B: a "Partners" page per profile in the sidebar. C: an avatar stack beside the profile switcher in the top bar, opening a people popover. | A: Account › Profiles › profile › Owners (where it is today, MUT-374 D2). B: a "Partners · 2 of 3" row on the profile screen, pushing its own screen. C: the avatar stack on the Capture header's profile chip, opening a sheet. |
| Invite a partner | Under the owners, main owner only, while a seat is free. | Same. |
| Pending row + Cancel | In the same list as owners (Wafeq pattern). | Same. |
| Remove | On the co-owner's row, main owner only (unchanged MUT-373). | Same (new on phone: MUT-1100). |
| Hand over | Foot of Owners, main owner only, when at least one co-owner exists. | Same. |
| Leave | Foot of Owners, any owner but the main owner (unchanged). After a handover the old main owner gets it. | Same. |
| Accept an invitation | `/owner-invite#<token>` (two-panel page, mirrors `/accountant-invite`). | Universal link `/owner-invite*` opens the app on an accept screen (mirrors MUT-564). Signed out: held, then shown after sign-in or sign-up. |
| Take over (Q2 = B) | A card at the top of Owners for the receiving co-owner, and the email link opens the same profile's Owners. | Same card on the profile screen; the email link opens it. |

### Entry points

1. **The invite email** (the main one): subject, one line, one button (section 8). The button opens `/owner-invite#<token>`; on a phone with the app it opens the app (AASA).
2. **WhatsApp forward** of that email or link: same link, same behaviour. The page checks the signed-in address, so a forwarded link is safe (wrong-account state).
3. **Owners section** (main owner): Invite, pending rows, Remove, Hand over.
4. **The handover email** (Q2 = B only): opens the receiving partner's Owners with the Take over card.
5. **Notices to the main owner** (quiet): accepted / declined show as the row changing on the next read; one email when an invitation is accepted ("Nader joined"). No push in v1 (calm; Basel's reminder caps).

### What each person sees

| | Main owner | Co-owner | Invitee (not yet an owner) |
|---|---|---|---|
| Owners list | yes | yes | no |
| Pending rows | yes, with Cancel | yes, read-only (email + "Pending"), so nobody invites the same person twice | no |
| Invite a partner | yes, while a seat is free; "3 of 3" when full | no | no |
| Remove | on each co-owner | no | no |
| Hand over | yes, when a co-owner exists | no | no |
| Leave | no (until they hand over) | yes | no |
| Take over card (B) | "Waiting for {name}" row with Cancel | the receiver: Take over / Decline | no |

Co-owners see pending rows (decision D6) because they are equal partners in the books: hiding who is about to join their
business would surprise them. They cannot act on them.

---

## 2. Journey

**Samer (main owner), first time.** Samer and Reem agree after a site meeting to keep the books together. Samer opens
the phone, Account › Profiles › مكتب الأفق للهندسة › Owners, taps Invite a partner, types Reem's address, Send. The row
"reem.khoury@gmail.com · Pending · ends 17 كانون الأول" appears under him. Done in under 20 seconds, still standing with
her.

**Reem (invitee), first time, has no account.** She gets the email on her phone (or Samer forwards it on WhatsApp).
The button opens the app if she has it, otherwise the portal page. Signed out: she sees "Samer Haddad invited you to
مكتب الأفق للهندسة", Sign in to accept / Create an account. She creates an account (name, password, terms; the address
is the invitation's), lands on the shared profile with it active on Capture. No plan step: accepting needs no plan
(Basel, 2026-12-03).

**Reem, the hundredth time.** She never sees any of this again: the profile is in her switcher like her own. Owners is
something she opens only to leave.

**Samer, later.** He opens Owners and sees Reem as an owner, the pending row gone. If Reem never answered, the row says
"Ended 17 كانون الأول" and offers Invite again (F3). When Samer retires: Hand over › Reem › confirm (billing moves to
her). With Q2 = B he sees "Waiting for Reem · ends …" until she takes over; then a Leave button.

**Nader (third partner), wrong account.** Opens the link on the office PC signed in as nader@alofoq-eng.com, but the
invitation went to n•••@outlook.com: "This invitation was sent to another address", Sign out and use another account.

---

## 3. Flows

Notation: P = portal, M = phone. Every request shows the button's busy label; nothing locks the screen.

### F-1 Invite a partner (main owner)

1. Owners shows owners, pending rows, then **Invite a partner** (A: a row with a plus; B: a field always open on the
   Partners page; C: in the people popover).
2. Tap → an email field opens in place (A, C) or a full screen (B, mirrors MUT-563's accountant invite screen).
   Keyboard type email, autofocus, Send disabled until the address parses.
3. Send → busy "Sending…" → the new pending row slides in at the end of the list (spring, damping 1.0, `MMotion.toggle`),
   the field closes and the trigger returns; a status line "Invitation sent to {email}" (P: toast; M: snackbar).
4. Telemetry `co_owner_invited`.

Edges:
- **Invalid email**: inline under the field on Send, "Enter a valid email."
- **Own address**: 422 `SELF` → "That's your own address."
- **Already an owner**: 409 `ALREADY_OWNER` → "{email} already owns this profile."
- **Already invited**: 409 `ALREADY_INVITED` → "This address already has an invitation." (no duplicate row).
- **Seat taken meanwhile** (another device, a race): 409 `OWNER_LIMIT` → field closes, the list re-reads, the line
  "3 of 3 owners" replaces Invite.
- **Not the main owner any more** (handover on another device): 403 `NOT_MAIN_OWNER` → re-read `/v1/me`; Invite disappears.
- **Offline (M)**: Invite, Cancel, Remove and Hand over are disabled; one status line under Owners: "Needs a connection".
  Nothing is queued (MUT-1100 AC).
- **Unreachable (P/M online but server down)**: banner in the field "Something went wrong. Try again." The typed address
  stays.
- **Rate limited**: "Too many tries. Try again in a while."
- **Personal profile**: Owners is not shown (personal profiles are never shared).
- **Seats full**: no Invite; a muted line "3 of 3 owners" (F2: the AC says Invite is hidden; we show why in three words).

### F-2 Cancel an invitation (main owner)

1. Pending row → Cancel (P: link button on the row; M: tap the row → action sheet with Cancel invitation).
2. In-place confirm (P: under the row, AD2 pattern; M: action sheet from the row): title "Cancel the invitation to
   {email}?", buttons Keep / Cancel invitation. No body line (the link stopping is what "cancel" means).
3. Confirm → the row collapses (DR6 timing), status line "Invitation cancelled". Seat frees at once; Invite reappears
   if it was hidden.
4. Telemetry `co_owner_invite_cancelled`.

Edges: already accepted meanwhile (409 `INVITE_USED`) → the row becomes the new owner's row with the line "{name}
already joined"; already expired → the row shows Ended. Offline (M) → disabled.

### F-3 Accept an invitation (invitee)

Same states on both surfaces (P mirrors `inviteState.ts`; M mirrors MUT-564). The context shows the inviter, the
profile name and the masked address; art CD-1 on P's context panel and at the top of M's screen.

| State | Shows | Actions |
|---|---|---|
| checking | brand loader (`MMotion.loaderDelay` 400 ms before it appears) | none |
| signed out | "{inviter} invited you to {profile}" · "For {masked} · ends {date}" | Sign in to accept · Create an account |
| create account | name, password, terms (address fixed to the invitation's) | Create account and join |
| signed in (right address) | "Join {profile}?" · "Signed in as {email}" | Accept · Decline |
| wrong account | "This invitation was sent to another address" · "Sent to {masked}. You're signed in as {email}." | Sign out and use another account · Back to MTB3A |
| already an owner | "You already own {profile}" | Open {profile} |
| ended (expired 14 days) | CD art `link-expired` (exists) · "This invitation has ended" | none (body: "Ask {inviter} for a new one.") |
| cancelled / declined / used | `link-closed` (exists) · "This invitation is no longer available" | same body |
| unreachable | banner "Couldn't open the invitation." | Try again |
| declined (after pressing Decline) | "Invitation declined" | Back to MTB3A |
| accepted | lands on the shared profile, active; status line "You now co-own {profile}" | none |

Rules:
- **Accept only for the exact invited address** (shape risk 2). No colleague-domain hint (unlike accountants): the
  accountant's `domainHint` line is not reused.
- **Decline is one tap, no confirm** (principle: fewest decisions; it is reversible by asking again). It tells the main
  owner through the row (F-6), and frees the seat.
- **M signed out**: the link is held (as MUT-564 `_hold`), the sign-in screen shows a slim header "Invitation to {profile}"
  above the existing email step; after sign-in or sign-up the accept screen opens. Sign-up on the phone is the existing
  create-account step (MUT-584 `partner_create_view`), so no new form is built for the phone.
- **M wrong account**: "Sign out and use another account" first checks the outbox: with unsent entries it says
  "{count} entries haven't been sent yet" and offers only Back (F5), never a sign-out that loses records.
- **After accepting (P)**: navigate to `/` with the shared profile active; it is in the switcher (AC). **(M)**: the shared
  profile becomes the active profile (one shared active profile across Capture/Recent/Groups) and Capture opens.
- **Second device**: the same link opened later on another device shows "already an owner".
- **Accountant becomes owner**: same accept; the server ends the read grant in the transaction. No extra copy.
- Telemetry `co_owner_accepted {via: signed_in|signup}`, `co_owner_declined`.

### F-4 Remove a co-owner (main owner)

Unchanged on P (MUT-373 DR1–DR14). New on M: tap the co-owner row → action sheet "Remove {name}?" · body "{name}
loses access to {profile}. What they recorded stays." · Remove {name} (destructive) · Cancel. Row collapses, snackbar.
Telemetry `co_owner_removed`. Offline: disabled.

### F-5 Hand over (main owner) and Q2

Shown only to the main owner with at least one co-owner. **Both Q2 variants are in the wireframe as a toggle.**

Common start:
1. Hand over (foot of Owners, next to where Leave sits for others).
2. Choose who: with one co-owner it is named directly (no picker: fewest decisions); with two, a two-row choice.
3. Confirm: title "Hand over {profile} to {name}?" · facts as two short lines: "{name} becomes the main owner." /
   "Billing moves to {name}." · button "Hand over to {name}" (repeats the action, research: transfer confirms).

**Variant A (immediate).** 4A. Confirm → done. Samer's row loses "Main owner", Reem's gains it; Leave appears under
Samer's name; status line "{name} is now the main owner". Refused at once with 409 `PROFILE_LIMIT` if Reem's plan has no
room: "{name}'s plan has no room for another business." (Samer can't fix this; Reem must.) Telemetry
`profile_handed_over {mode: immediate}`.

**Variant B (partner takes over), recommended by the planner.** 4B. Confirm → request sent; the foot shows a row
"Handover to {name} · Waiting · ends {date}" with Cancel; Samer keeps every right until Reem accepts. Reem gets an
email and, in her Owners, a card at the top: "Samer Haddad asks you to take over {profile}" · "Billing moves to you." ·
Take over / Decline.
- Take over → if her plan has room: done; her card becomes the "Main owner" tag; Samer gets an email and, on his next
  read, Leave. Telemetry `handover_accepted`, `profile_handed_over {mode: accepted}`.
- **PLAN_LIMIT at accept**: the card stays, with the line "Your plan has room for {n} businesses." and a "Plans" link
  (data, not explainer). The request stays open until it ends. Nothing lapses to read-only (the reason B exists).
- Decline → Samer's row reads "{name} declined" with Hand over available again. Telemetry `handover_declined`.
- Samer cancels → card vanishes for Reem on her next read. Telemetry `handover_cancelled`.
- Ends after 14 days unanswered → Samer's row reads "Ended {date}".
- Remove Reem while a handover to her is pending → the confirm adds "The handover request ends." (a fact, needed).
- Reem leaves while the request is pending → the request ends.

What A removes compared with B: the pending row, the Take over card, the handover email to the receiver, the
accept-time plan check (moves to request time, where the main owner can't act on it), and the risk guard that the
shared books never lapse to read-only without the receiver agreeing. A saves one round trip.

### F-6 Leave after handover

The old main owner is a co-owner now: the shipped Leave flow (MUT-373 AD1, MUT-374 D3) with its unsent-entries line on
the phone. After leaving, P moves to the personal profile (DR4); M switches the active profile to Personal.
Telemetry `co_owner_left` (shipped analogue `accountant_left`).

### F-7 Notices back to the main owner (both surfaces, calm)

- Accepted → the pending row becomes an owner row on the next read; one email "Nader Salameh joined {profile}".
- Declined → the row turns muted "Declined" with Invite again · Dismiss (F3).
- Ended (14 days) → muted "Ended {date}" with Invite again · Dismiss (F3). These rows hold no seat.

---

## 4. State inventory

### Owners section (P drawer / M profile screen; A)

| State | Main owner sees | Co-owner sees |
|---|---|---|
| loading | existing `/v1/me` read; section renders from cache, no skeleton | same |
| solo (only the main owner) | "Only you own this profile." + Invite a partner | n/a |
| owners + free seat | rows + Invite a partner + Hand over | rows + Leave |
| with pending | pending rows (email, "Pending · ends {date}", Cancel) | pending rows read-only |
| seats full | "3 of 3 owners" instead of Invite | same rows |
| invite field open | field + Send + Cancel | n/a |
| sending / refused | busy label / inline line under the field | n/a |
| confirm cancel / remove | in place (P) / action sheet (M) | n/a |
| declined / ended row | muted row + Invite again · Dismiss | hidden |
| handover pending (B) | "Handover to {name} · Waiting · ends {date}" + Cancel; Hand over hidden | receiver: Take over card; others: nothing |
| handover refused PLAN_LIMIT (B) | row unchanged (waiting) | receiver: card + plan line + Plans link |
| offline (M) | all actions disabled, "Needs a connection" | Leave disabled too |
| error on read | existing profile error banner | same |

### Accept page / screen: section 3, F-3 table (11 states).

### Hand over: choose (1 or 2 co-owners) · confirm · busy · done (A) · waiting (B) · declined (B) · ended (B) · refused
PLAN_LIMIT (A at confirm, B at accept) · offline (M).

---

## 5. Copy deck

Formal MSA, formal gender-neutral Hebrew, plain English. Levantine months. No explainer lines. `{masked}` is the server's
masked address; emails in an RTL line are LTR-isolated (`⁦…⁩`).

| Key (suggested) | العربية | English | עברית |
|---|---|---|---|
| owners.title | المالكون | Owners | בעלים |
| owners.mainOwner | المالك الرئيسي | Main owner | בעלים ראשי |
| owners.you | أنت | You | אני |
| owners.solo | أنت المالك الوحيد لهذا الملف. | Only you own this profile. | הפרופיל הזה בבעלותכם בלבד. |
| owners.invite | دعوة شريك | Invite a partner | הזמנה לשותפות |
| owners.emailLabel | البريد الإلكتروني للشريك | Partner's email | כתובת האימייל של השותף |
| owners.send | إرسال الدعوة | Send invitation | שליחת ההזמנה |
| owners.sending | جارٍ الإرسال… | Sending… | שולח… |
| owners.sent | أُرسلت الدعوة إلى {email} | Invitation sent to {email} | ההזמנה נשלחה אל {email} |
| owners.pending | بانتظار القبول · تنتهي {date} | Pending · ends {date} | ממתין לאישור · מסתיים {date} |
| owners.seats | {n} من 3 مالكين | {n} of 3 owners | {n} מתוך 3 בעלים |
| owners.cancel | إلغاء الدعوة | Cancel invitation | ביטול ההזמנה |
| owners.cancelTitle | إلغاء الدعوة المرسلة إلى {email}؟ | Cancel the invitation to {email}? | לבטל את ההזמנה שנשלחה אל {email}? |
| owners.keep | إبقاء | Keep | השארה |
| owners.cancelled | أُلغيت الدعوة | Invitation cancelled | ההזמנה בוטלה |
| owners.declinedRow | رفض الدعوة | Declined | ההזמנה נדחתה |
| owners.endedRow | انتهت في {date} | Ended {date} | הסתיימה ב-{date} |
| owners.inviteAgain | دعوة مجددًا | Invite again | הזמנה חוזרת |
| owners.dismiss | إخفاء | Dismiss | הסתרה |
| err.email | أدخل بريدًا إلكترونيًا صحيحًا. | Enter a valid email. | יש להזין אימייל תקין. |
| err.self | هذا عنوانك أنت. | That's your own address. | זוהי הכתובת של החשבון הנוכחי. |
| err.alreadyOwner | {email} من مالكي هذا الملف. | {email} already owns this profile. | {email} כבר בין בעלי הפרופיל. |
| err.alreadyInvited | لهذا العنوان دعوة قائمة. | This address already has an invitation. | לכתובת הזו כבר יש הזמנה. |
| err.offline | يحتاج إلى اتصال | Needs a connection | נדרש חיבור |
| err.generic | حدث خطأ. حاول مجددًا. | Something went wrong. Try again. | משהו השתבש. יש לנסות שוב. |
| err.alreadyJoined | انضم {name} بالفعل | {name} already joined | {name} כבר בין הבעלים |
| remove.title | إزالة {name}؟ | Remove {name}? | להסיר את {name}? |
| remove.body | سيُزال وصول {name} إلى {profile}، وتبقى السجلات كما هي. | {name} loses access to {profile}. What they recorded stays. | הגישה של {name} ל-{profile} תיפסק. מה שנרשם נשאר. |
| handover.action | نقل الملكية | Hand over | העברת בעלות |
| handover.choose | إلى من؟ | To whom? | למי? |
| handover.title | نقل ملكية «{profile}» إلى {name}؟ | Hand over {profile} to {name}? | להעביר את הבעלות על {profile} אל {name}? |
| handover.fact1 | يصبح {name} المالك الرئيسي. | {name} becomes the main owner. | {name} יהיו הבעלים הראשיים. |
| handover.fact2 | تنتقل الفوترة إلى {name}. | Billing moves to {name}. | החיוב יועבר אל {name}. |
| handover.confirm | نقل الملكية إلى {name} | Hand over to {name} | העברה אל {name} |
| handover.done (A) | {name} هو المالك الرئيسي الآن | {name} is now the main owner | {name} הם עכשיו הבעלים הראשיים |
| handover.waiting (B) | نقل الملكية إلى {name} · بانتظار القبول · ينتهي {date} | Handover to {name} · Waiting · ends {date} | העברה אל {name} · ממתין לאישור · מסתיים {date} |
| handover.cancel (B) | إلغاء الطلب | Cancel request | ביטול הבקשה |
| handover.declined (B) | رفض {name} نقل الملكية | {name} declined the handover | {name} דחו את העברת הבעלות |
| takeover.title (B) | يطلب {name} نقل ملكية «{profile}» إليك | {name} asks you to take over {profile} | {name} מבקשים להעביר אליך את הבעלות על {profile} |
| takeover.fact (B) | تنتقل الفوترة إليك. | Billing moves to you. | החיוב יועבר אליך. |
| takeover.accept (B) | قبول نقل الملكية | Take over | קבלת הבעלות |
| takeover.decline | رفض | Decline | דחייה |
| takeover.planLimit | يتسع برنامج اشتراكك لـ {n} أنشطة تجارية. | Your plan has room for {n} businesses. | המסלול שלך מאפשר {n} עסקים. |
| takeover.plans | برامج الاشتراك | Plans | מסלולים |
| handover.planLimit (A) | لا يتسع برنامج اشتراك {name} لنشاط تجاري آخر. | {name}'s plan has no room for another business. | המסלול של {name} לא מאפשר עסק נוסף. |
| leave | مغادرة | Leave | עזיבה |
| accept.invited | دعاك {inviter} إلى «{profile}» | {inviter} invited you to {profile} | {inviter} הזמינו אותך אל {profile} |
| accept.forAddress | الدعوة لـ {masked} · تنتهي {date} | For {masked} · ends {date} | עבור {masked} · מסתיים {date} |
| accept.signIn | تسجيل الدخول للقبول | Sign in to accept | התחברות לאישור |
| accept.create | إنشاء حساب | Create an account | יצירת חשבון |
| accept.createJoin | إنشاء الحساب والانضمام | Create account and join | יצירת חשבון והצטרפות |
| accept.title | الانضمام إلى «{profile}»؟ | Join {profile}? | להצטרף אל {profile}? |
| accept.signedInAs | أنت مسجّل باسم {email}. | Signed in as {email}. | החשבון המחובר: {email}. |
| accept.accept | قبول | Accept | אישור |
| accept.decline | رفض | Decline | דחייה |
| accept.accepting | جارٍ القبول… | Accepting… | באישור… |
| accept.joined | أصبحت من مالكي «{profile}» | You now co-own {profile} | {profile} נוסף לפרופילים שלך |
| accept.declined | رُفضت الدعوة | Invitation declined | ההזמנה נדחתה |
| accept.mismatchTitle | أُرسلت هذه الدعوة إلى بريد آخر | This invitation was sent to another address | ההזמנה נשלחה לכתובת אחרת |
| accept.mismatchBody | أُرسلت إلى {masked}، وأنت مسجّل باسم {email}. | Sent to {masked}. You're signed in as {email}. | נשלחה אל {masked}. החשבון המחובר: {email}. |
| accept.signOut | تسجيل الخروج والدخول بحساب آخر | Sign out and use another account | התנתקות וכניסה עם חשבון אחר |
| accept.unsent (M) | {count} إدخالات لم تُرسل بعد | {count} entries haven't been sent yet | {count} רשומות עוד לא נשלחו |
| accept.back | العودة إلى «متابعة» | Back to MTB3A | חזרה ל-MTB3A |
| accept.already | أنت من مالكي «{profile}» | You already own {profile} | {profile} כבר בבעלותך |
| accept.open | فتح «{profile}» | Open {profile} | פתיחת {profile} |
| accept.endedTitle | انتهت هذه الدعوة | This invitation has ended | תוקף ההזמנה הסתיים |
| accept.goneTitle | هذه الدعوة لم تعد متاحة | This invitation is no longer available | ההזמנה כבר לא זמינה |
| accept.goneBody | اطلب دعوة جديدة من {inviter}. | Ask {inviter} for a new one. | אפשר לבקש הזמנה חדשה מ-{inviter}. |
| accept.unreachable | تعذّر فتح الدعوة. | Couldn't open the invitation. | לא ניתן לפתוח את ההזמנה. |
| accept.retry | حاول مجددًا | Try again | ניסיון נוסף |
| M.signInHeader | دعوة إلى «{profile}» | Invitation to {profile} | הזמנה אל {profile} |

Hebrew gender: every row is in the neutral form (noun or infinitive, "החשבון המחובר" instead of "מחובר/ת"). `{name}` verbs in Hebrew use the plural (formal neutral,
as the shipped Hebrew strings do).

---

## 6. Decisions (principle · research example)

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | Invite, pending, Remove, Hand over and Leave all live in the existing Owners section (in A). | Starts where they already are; Familiarity (things live in the same place) | Wafeq: pending on the same Users list; MUT-373 DR1 already placed Owners there. |
| D2 | One button in the email ("Open the invitation"), and the page routes signed-in vs signed-out. | Fewest decisions | Wave: two labels by case; we get the same with one link because the page knows the session. |
| D3 | Accept for the exact address only; a wrong-account state with Sign out, never a generic error. | Responsibility; Wayfinding | Wafeq documents the different-email dead end; research "Avoid 3". |
| D4 | Decline is one tap, no confirm. Cancel and Remove confirm (they affect someone else). | Agency: confirm only what is destructive to others | Apple principle 2. |
| D5 | Seats shown as data "{n} of 3 owners" only when full; no seat meter on every visit in A (B shows it always). | Says only what's needed; plan limits as data | FreshBooks seat toll is the thing to avoid (research "Avoid 1"). |
| D6 | Co-owners see pending rows read-only. | Equal partners; no surprises | 1Password Families shows pending members to every organizer. |
| D7 | Rename "Created this profile" to "Main owner". | Direct, specific labels | QuickBooks "primary admin"; the creator label becomes false after a handover. |
| D8 | Handover confirm states two facts (new main owner, billing moves) and repeats the action in the button. | Clarity of consequences; Agency | QuickBooks/Xero transfer confirms (research §3). |
| D9 | Q2: recommend B (receiver accepts), with PLAN_LIMIT checked at accept where the receiver can act on it. | Responsibility (nobody is handed a bill without agreeing); calm (books never lapse) | QuickBooks, Xero both require acceptance. |
| D10 | Phone offline: actions disabled with one status line; nothing queued. | Survives interruptions: says plainly what waits | MUT-563 accountant access, same pattern and string. |
| D11 | After accept the shared profile becomes active and Capture opens (M), `/` with it active (P). | Fewest decisions: land where the work starts | Wave "Add <business>" lands in it. |
| D12 | Phone sign-up from an invitation reuses the existing create-account step; the link is held across it. | Nothing to set up; don't build twice | MUT-564 `_hold`, MUT-584 create view. |
| D13 | Ended and declined invitations stay as muted rows with Invite again · Dismiss. | Calm but not silent | Xero idea post: senders get no notice of expiry. |
| D14 | Wrong-account sign-out on the phone never drops unsent entries. | Survives interruptions; Responsibility | MUT-374 D3 unsent line. |
| D15 | Motion: rows enter and collapse with the shipped spring and `--duration-toggle`; sheets come from their trigger; reduced motion cross-fades. | Feels physical; spatial consistency | apple-design §4, §7, §14. |

---

## 7. Telemetry

The code base names events `<object>_<past verb>` (contract 2.18.0: `accountant_invited`, `accountant_revoked`,
`accountant_accepted {via}`, `accountant_left`, `share_link_created`). `surface` is a shared super property
(`portal`, `ios`, `android`), set at init, not passed per event. So the planner's names are adjusted:

| Planner's name | Use | Properties | Sent by |
|---|---|---|---|
| owner_invite_sent | `co_owner_invited` | — | main owner's client |
| owner_invite_cancelled | `co_owner_invite_cancelled` | — | main owner |
| owner_invite_accepted | `co_owner_accepted` | `via: signed_in \| signup` | invitee's client |
| owner_invite_declined | `co_owner_declined` | — | invitee |
| co_owner_removed | `co_owner_removed` | — | main owner |
| (new) | `co_owner_left` | — | leaving co-owner |
| handover_requested | `handover_requested` | — | main owner (B only) |
| (new) | `handover_cancelled`, `handover_declined` | — | main owner / receiver (B only) |
| handover_accepted | `handover_accepted` | — | receiver (B only) |
| profile_handed_over | `profile_handed_over` | `mode: immediate \| accepted` | whoever completes it |

Contract bump in both repos (`docs/analytics/events.json`, `analytics_contract.dart`), never a person's email or a
profile name in properties. Time-to-accept comes from `co_owner_invited` → `co_owner_accepted` (different persons, so it
is a server metric in the operator console, not a PostHog funnel; note for the planner).

---

## 8. Emails (ar / en / he)

Sent in the inviter's app language at send time (as MUT-563 OP3). Subject, one line, one button. The footer is the
existing transactional footer.

**Invitation**

| | Subject | Line | Button |
|---|---|---|---|
| ar | دعاك {inviter} إلى «{profile}» على متابعة | تنتهي الدعوة في {date}. | فتح الدعوة |
| en | {inviter} invited you to {profile} on MTB3A | The invitation ends {date}. | Open the invitation |
| he | {inviter} הזמינו אותך אל {profile} ב-MTB3A | ההזמנה בתוקף עד {date}. | פתיחת ההזמנה |

**Accepted (to the main owner)**

| | Subject | Line | Button |
|---|---|---|---|
| ar | انضم {name} إلى «{profile}» | — | فتح «{profile}» |
| en | {name} joined {profile} | — | Open {profile} |
| he | {name} הצטרפו אל {profile} | — | פתיחת {profile} |

**Handover request (B, to the receiver)**

| | Subject | Line | Button |
|---|---|---|---|
| ar | يطلب {name} نقل ملكية «{profile}» إليك | تنتقل الفوترة إليك. ينتهي الطلب في {date}. | فتح الطلب |
| en | {name} asks you to take over {profile} | Billing moves to you. The request ends {date}. | Open the request |
| he | {name} מבקשים להעביר אליך את הבעלות על {profile} | החיוב יועבר אליך. הבקשה בתוקף עד {date}. | פתיחת הבקשה |

**Handed over (to the old main owner, both A and B)**: ar «أصبح {name} المالك الرئيسي لـ «{profile}»» · en "{name} is
now the main owner of {profile}" · he «{name} הם עכשיו הבעלים הראשיים של {profile}», button Open.

---

## 9. Art, icons, motion

- **New**: CD-1 `owner-invite` scene (+ `-rtl`) for the accept page's context panel and the phone accept screen's top,
  every alternative. Brief in `claude-design-brief.md`.
- **Reused**: `link-expired` (ended) and `link-closed` (cancelled / declined / used) from the shipped illustration set;
  the phone's `EmailInviteIcon` for the Invite row; the brand loader.
- **Only if C is picked**: CD-2 the "joined" moment motion (avatar joins the stack). Spec in the brief; no Lottie.
- Avatars are initials on `lavender` / `mint` / `peach` circles (text, not art).

---

## 10. The three alternatives and the recommendation

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A · Owners, in place** | Everything about who owns the business stays in the Owners section people already know; actions open in place under what they act on. | Fewest new places; reuses DR1–DR14 and the MUT-374 section; cheapest build; parity is easy (same list on both surfaces). | Invite is two levels deep (Profiles › profile); found only by someone who looks for it. | Wafeq users list; MUT-373 Owners. |
| **B · A Partners place** | Each business gets its own Partners page with the seat count, a standing invite field and an Ownership card, like the Accountant access screen. | Most legible overview ("2 of 3", who's pending, ownership in one place); room for later roles. | A new page and nav item for a list of three people; two places to look for "people" (Partners vs Accountant access); more build. | QuickBooks Manage users; MUT-563 Accountant access. |
| **C · People at the switcher** | The partners are visible where the business is used: an avatar stack beside the profile name on Capture and the portal top bar opens a people sheet; accepting is a welcome moment. | Discovery at the moment of need; makes "this is shared" visible every day; delightful join. | Adds chrome to Capture (Basel's minimal Capture rule); a sheet mixes daily use with admin; needs CD-2 motion; more QA. | Notion / 1Password avatars; Wave "Join". |

**Recommend A.** The need is rare per business (invite two people once, hand over once in years), so it belongs in the
place that already owns it rather than a new page (B) or daily chrome (C). A keeps Capture untouched, reuses the shipped
in-place confirm and Leave flows, gives phone and portal the same list, and the accept page reuses MUT-562's states. B's
seat count is kept in A as data when full. C's welcome moment is not needed: landing on the shared profile with it active
is the welcome.

---

## 11. Findings where the tickets' ACs should change

- **F1 (MUT-834, MUT-1099, MUT-1100)**: rename the role tag "Created this profile" / «أنشأ هذا الملف» / «יוצר הפרופיל»
  to **Main owner / المالك الرئيسي / בעלים ראשי**. After a handover it is false. AC: "the main owner's row shows Main
  owner".
- **F2 (MUT-1099, MUT-1100)**: AC "sees Invite while a seat is free" → add "when no seat is free, the line '3 of 3
  owners' shows in its place" (pending invites count).
- **F3 (MUT-1099, MUT-1100)**: add "declined and ended invitations stay as muted rows (no seat) with Invite again and
  Dismiss". Invite again = a new invitation to the same address (not the "Resend" kept for later).
- **F4 (MUT-1099, MUT-1100)**: co-owners see pending rows read-only (D6).
- **F5 (MUT-1100)**: wrong account on the phone: "Switch account" must not sign out with unsent entries (show the count,
  offer Back only).
- **F6 (MUT-1100)**: signed out on the phone, the link is held through sign-in or the existing create-account step, then
  the accept screen opens. AC should name "create account" on the phone too (today: "signed out" only).
- **F7 (MUT-834)**: if Q2 = B, add ACs: pending handover row with Cancel, Take over / Decline for the receiver,
  PLAN_LIMIT shown at accept with the plan line, 14-day end, emails (request, handed over), and "removing or leaving
  ends a pending handover". If A: PLAN_LIMIT refused at confirm with the receiver named.
- **F8 (MUT-834)**: "Hand over" is shown only with at least one co-owner; the "creator cannot leave" copy
  («لا يمكنك مغادرة ملف أنشأته. راسلنا…») goes, replaced by Hand over (the shipped `creatorCannotLeave` string becomes
  dead).
- **F9 (MUT-1098)**: one email to the main owner when an invitation is accepted, none on decline (row is enough).
- **F10 (all)**: telemetry names per section 7 (co_owner_* family), contract bump in both repos.
- **F11 (MUT-1099)**: the portal's mail-us "To add a partner, write to us" line (`addPartnerLead`/`addPartnerLink`) is
  removed; Invite replaces it.
