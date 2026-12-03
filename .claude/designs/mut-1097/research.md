# MUT-1097 Co-owners: research

Evidence legend: [S] = confirmed from a search-result excerpt of the vendor's own help page (direct page fetches mostly returned 403/404, so no page was read in full); [C] = community/third-party post; [M] = from memory, unverified. Nothing here was verified by looking at a live signed-in product.

## 1. The person's life

Who: two or three partners who own one business together: a shop, an engineering office, a clinic, a contractor, a family trading firm. One of them set up Mutaba3a; the others want to see and record in the same books under their own login. [M, product reasoning]

The invite moment:
- Mostly a spoken decision, then a message. Partners agree in the office or after a meeting, and the creator sends the invite from the phone while still together. Phone is the likely device for the creator; the partner opens the email or a WhatsApp-forwarded link on whichever device is at hand, often the phone. Desktop web matters for the partner who does the books at the office. [M]
- The invite is often forwarded or re-sent by WhatsApp when the email lands in spam or is not opened. Wafeq documents the "link expired or revoked, sender must resend" and "signed in with a different email than invited" cases [S: help.wafeq.com/hc/en-sa/articles/23508082360220], which are the two failure modes to expect.
- Partners frequently have several emails (work, Gmail, a shared office address). The wrong-account case is the most likely real-world failure.

What they do today instead [M]:
- One shared login and password, passed around on WhatsApp. Cost: no audit trail of who recorded what, a password leak when a partner leaves, no way to remove one person.
- Each partner keeps their own receipts and sends WhatsApp photos to whoever keeps the books. Cost: lost receipts, double entry, late recording.
- A shared spreadsheet or the accountant holding everything. Cost: the owner has no live view, and the accountant becomes the bottleneck.
- Cost of the status quo in one line: the books are only as current as the one person who types, and a partner exit means changing every password.

Handover moment: a creator who retires, emigrates, or sells their share wants to hand the profile to a partner and leave, without the partner having to re-create the books. This is rare but high stakes (the business's records leave the creator's hands). [M]

## 2. Similar apps

### QuickBooks Online (invite user / transfer primary admin)
- Invite: Settings, Manage users, Add user; pick a role; email invitation. [M]
- Transfer: only the current primary admin starts it. Settings, Manage users, pick the person, Actions, "Make primary admin", confirm and sign out. The target must already be an Admin. The target gets an email invitation and the transfer completes only when they accept. One older article says no action is needed; newer ones require acceptance. [S: quickbooks.intuit.com/learn-support/en-us/manage-your-quickbooks-account/change-your-quickbooks-online-master-admin-user/00/238760 and sibling regional articles]
- Stuck case: if the old admin has left and cannot sign in, it needs a request to Intuit's account-protection team. [S, same]
- Takeaway: acceptance required; prerequisite "must already be a co-admin"; an offline recovery path exists because owners vanish.

### Xero (invite user / change subscriber)
- Invite: Users, Invite a user, email plus role. [M]
- Transfer subscription: the current subscriber opens Subscription and billing, Manage subscription, Transfer subscription, enters the new subscriber's name and email. The transfer completes only when that person accepts. A confirmation email follows acceptance. [C/third-party guides; Xero Ideas post asking for a reminder before a pending transfer expires, which implies pending transfers lapse: productideas.xero.com/forums/967127-practice-tools/suggestions/49616381-notification-of-acceptance-of-a-xero-subscription]
- Billing moves with subscriber role: the new subscriber enters their own payment details. [M]
- Complaint (from that idea post): the old subscriber gets no clear notice of acceptance or expiry.

### FreshBooks
- Invite team member: Team members, pick the person, role and permissions, confirm there are enough available invitations, Invite. Team seats are a paid add-on; "unassigned" team members are free. Accountants up to 10 per business at no cost. [S: support.freshbooks.com/hc/en-us/articles/227346507]
- Ownership transfer: no self-serve flow found; third-party guide says contact support. "Transfer billing" exists only for accountant-to-client handoff. [C: stitchflow.com/user-management/freshbooks/manual]
- Takeaway: seat counting is visible at invite time ("enough invitations") which makes a paid seat feel like a toll. We avoid this: co-owners need no plan.

### Wave
- Invite: Settings, Invite or remove collaborators; choose role; the invitee gets an email. New user clicks "Join <business>" and creates an account; existing Wave user clicks "Add <business>". Access is per business. Invitations can be resent. [S: support.waveapps.com/hc/en-us/articles/208621236 and 208624386]
- Transfer: community answer says ownership is account-wide, no way to transfer one business to a new owner. [C: waveapps.vanillacommunities.com/discussion/comment/999] A known gap that people ask about, for example after buying a company.
- Takeaway: two button labels by case (new vs existing user) is a clear pattern; a per-business transfer is the thing users ask for and Wave lacks.

### Morning / Green Invoice (חשבונית ירוקה)
- Search found no help article on adding users; the terms say permitted actions depend on plan, and a separate accountant/representative (מייצג) system exists. [S: greeninvoice.co.il/terms, cpa-terms] The invite flow itself: not verified. [M: user management is plan-gated and mostly accountant-centric.]
- Takeaway: the Israeli market's reference product is accountant-first, so partner co-ownership with own accounts is a differentiator. Verify the live flow manually before positioning claims.

### Wafeq (regional Arabic-market app; Qoyod and Daftra not found)
- Invite: company-name menu, Users, enter email plus role (dropdown: Accountant, Manager, ...), Send; bulk invite exists. Pending status shows on the Users page until accepted. Invitee clicks "Accept Invite" in the email; if no account, is prompted to create one. Expired or revoked links must be re-sent by the sender; signing in with a different email than invited blocks acceptance. [S: help.wafeq.com/hc/en-sa/articles/22238972211356, 23508082360220, 22323681458332]
- Transfer: not found.
- Takeaway: the cleanest documented pattern for pending, accept, wrong-email; closest in market to us.

### 1Password Families (another category)
- Organizers are equals: any organizer can add or remove the organizer role of others, so the original holder has no protection. The invitee must be invited first, then the organizer confirms in Invitations. Role changes in the People page. A removed member loses shared items immediately and has 30 days to migrate personal items. [S/C: support.1password.com/family-organizer, 1password.community/discussion/comment/460242, support.1password.com/add-remove-family-members]
- Takeaway: "promote then step down" is how apps without a transfer button do handover; the 30-day grace for removed members is a humane touch. Equal co-owners with removal power is a trap for us (only creator removes).

### Notion workspace owner
- Official page: owners can manage other owners; a member can be made owner from the role dropdown; no acceptance step described. [S: notion.com/help/whos-who-in-a-workspace] Third-party: invitee must accept the invite first, and the old owner cannot be removed before another owner exists. [C: help.super.so/en/articles/13855198]
- Takeaway: two-step order (accepted co-owner first, then promote, then leave) is the common model, and it matches our epic.

## 3. Content

Patterns only; write our own text.

Invite email:
- Subject pattern across apps: "<Name> invited you to <Business> on <App>". Subject carries inviter and business name so it is recognised as not spam. [M]
- Body: who invited you, which business, what you will be able to do (co-owner), one primary button, expiry date, one line saying to ignore if unexpected. Keep under about 5 lines (our UI-copy rule: minimal).
- Button labels seen: "Accept invite" (Wafeq), "Join <business>" (Wave, new user), "Add <business>" (Wave, existing user). We should pick one verb, plus the sign-up path implied by the link.

Pending row labels: "Pending" (Wafeq). Add invitee email, sent date and expiry ("Expires 17 Dec"). Actions: Resend, Cancel invite.

Transfer confirm: patterns show (a) name the person, (b) say what you lose (you become a co-owner or leave), (c) say billing stays or moves, (d) one explicit confirm button that repeats the action ("Hand over", not "OK"). In our case billing stays with the creator, so the confirm must say the billing situation plainly. Needs a product decision: after handover and leave, who pays? (Open question for the planner; QuickBooks/Xero move billing with the role, here billing stays with the creator until they leave.)

Terms (suggestions, to be checked by a native reviewer):

| Concept | Arabic (formal MSA) | English | Hebrew (formal) |
|---|---|---|---|
| Co-owner | شريك / شريكة (مالك مشارك as the formal label) | Co-owner | שותף / שותפה (בעלים משותף) |
| Invite | دعوة | Invitation | הזמנה |
| Pending | قيد الانتظار | Pending | ממתינה |
| Cancel invite | إلغاء الدعوة | Cancel invitation | ביטול הזמנה |
| Resend | إعادة الإرسال | Resend | שליחה מחדש |
| Remove | إزالة | Remove | הסרה |
| Profile owner | مالك الملف | Owner | בעלים |
| Hand over | تسليم الملف / نقل الملكية | Hand over / Transfer ownership | העברת בעלות |
| Leave | مغادرة الملف | Leave | עזיבה |
| Accept | قبول الدعوة | Accept | אישור הזמנה / קבלה |

Notes:
- Arabic: "شريك" matches the person's own word for a business partner and is natural; use "مالك" where the legal role matters (the screen that shows who can do what). Avoid dialect. نقل الملكية is the standard term for ownership transfer; تسليم reads softer for a handover where one person leaves. [M]
- Hebrew: שותף is the everyday word; בעלים for ownership; העברת בעלות is standard. [M]
- Gender: Arabic and Hebrew forms need masculine/feminine handling for a named person; use neutral phrasing around the name where possible.

## 4. Steal / avoid

Steal:
1. Wafeq: "Pending" status on the same list as active members, with the invitee's email. [S]
2. Wave: email button differs for new vs existing users (Join vs Add), or one link that routes both ways; invite is bound to one business only. [S]
3. QuickBooks/Xero: transfer completes only when the recipient accepts, with the old owner keeping the role until then. [S/C]
4. QuickBooks: recipient must already be a co-owner before they can become the owner. Matches our "hand over to a co-owner". [S]
5. 1Password: grace period for removed members to take their own data; for us, make clear what a removed co-owner keeps (nothing of the business), and notify them. [S/C]
6. Xero (as a request): a reminder before an invite or transfer lapses, and a notice to the sender when it is accepted or lapses. [C]

Avoid:
1. Seat charged while pending, or a paid seat gating invites (FreshBooks): we have no plan requirement for co-owners; the cap of 3 should count pending invites against the slot only to prevent over-invite, and show it ("2 of 3").
2. A transfer with no way back when the owner disappears (Wave, FreshBooks: support-only): define the operator fallback and say so in the plan.
3. Wrong-signed-in-account dead ends (Wafeq: different email blocks acceptance): show "You are signed in as X, this invite is for Y" with a sign-out-and-continue action, not a generic error.
4. Equal co-owners who can remove each other (1Password): our rule that only the creator invites and removes is stronger; keep it, and tell co-owners what they cannot do.
5. Silent expiry with no resend and no notice to the sender (Xero idea post, Wafeq resend flow): the 14-day expiry should be visible and the creator should be able to resend in one tap.

## Open points for the planner
- Billing after handover and leave: who pays, and what happens to the profile if the paying creator leaves? Not answered by any app researched; QuickBooks and Xero move billing with the role.
- Live flows of Green Invoice, Qoyod and Daftra were not verified; check manually if parity claims matter.
