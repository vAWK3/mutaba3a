# MUT-1425 research: accountant invites any client, one invites list

Date 2026-12-14. Method: WebSearch (extended) result summaries plus one live fetch (Morning help centre index, thin). "Verified" below means the vendor's own help page appeared in search results and was summarised; I did not click through each live page. Details to re-check before copy is final are marked (check). No usage data pulled for this research step (the planner pulls PostHog separately).

## 1. The person's life

**Accountant** (Israeli or Palestinian bookkeeper, CPA office, often Arab-Israeli, 30-300 small clients). Collects documents over WhatsApp and email. Works on a desktop at the office, answers clients on the phone. The invite is a one-off chore they want done in under a minute, and they want to see at a glance who has not answered.

**Client** (freelancer or small owner, on the phone, between jobs). They get a request from a person they already know. Their questions: who is this, what will they see, can I stop it.

**When the invite happens**
- First meeting or signing a new client (most common; accountant has the client's email or phone in hand).
- Client switching accountants (client already has an MTB3A account and a profile; the old grant must be separate from the new one; SUMIT allows only one accounting firm at a time).
- Year-end and tax-return season, when accountants chase documents and discover who is not connected.
- Client already uses MTB3A alone and mentions it to their accountant ("I already have it, ask me for access").

**Cost of today's gap:** an accountant who cannot reach an existing account either creates a duplicate account or asks the client to invite them, over WhatsApp. Both lose the invite from the desk.

## 2. Similar apps

Which side starts, how an existing account is matched, scope, pending, expiry, revoke.

**1. QuickBooks Online Accountant / Intuit Accountant Suite** (help pages seen in search, not live-clicked; check)
- Both directions exist. Client invites accountant by email; accountant adds client by email.
- Accountant accepts via the email link, signs in with their firm account, and if they belong to several firms picks which firm the client joins.
- Match is by the email tied to the accountant's sign-in. Common failure: invite sent to a different email than the one on the firm account, or the user is signed into another company in the browser.
- Invites expire after 30 days; the client must send a new one. Client account must be active and under its accountant-user limit.
- Scope: the whole company file; roles set afterwards.
- Complaint pattern (community threads): "can't find the client who sent me an invite", "can't accept invite". The invite lands in a place the accountant cannot see.

**2. Xero / Xero Partner Hub (HQ) / Practice Manager** (help and partner guides)
- Client side: Settings, Users, Invite a user, name and email, role, send. Only subscriber or a user with Manage users can invite.
- Advisor side: accepts with their own login, then links the org to the practice's client record ("Add or link existing Xero organisation"). Accepting without linking leaves the org orphaned; fix via Clients, Link to existing organisation.
- Role renamed (Advisor to Administrator in places), which guides contradict (check).
- Praise: advisor switches orgs in one place. Complaint: two-step (accept, then link) confuses.

**3. FreshBooks** (support article and blog)
- Client side only: Invite, choose Accountant, name and email, Send. Accountant gets an email to log in or set up their own account; the client then shows as a business to switch into.
- Up to 10 accountants per business on Plus and Premium (check; one review says unlimited).
- Acceptance, pending and revoke screens were not described in what I found.

**4. Morning (Greeninvoice), Israel** (help centre; live fetch of the accountants page showed only guide titles)
- Owner side: Personal area, Permissions, green plus, enter email, pick permission type, send. Invitee completes details and sets a password.
- Permission types: representative (accountant), routine operations, partner. Plan-gated: Basic has representative only.
- Gotcha: the recipient must log out of any other Morning account on the device or the approval fails. This is the duplicate-identity trap.
- Revoke by deleting the permission. There is a separate accountants' system (cpa.greeninvoice.co.il, "מערכת למייצגים") listing client businesses and a "representative permission" notion (הרשאת מייצג).
- Accountant cannot start; no request flow found.

**5. SUMIT (OfficeGuy), Israel** (help.sumit.co.il articles)
- Owner adds users under Settings, Users and permissions. Levels: Viewer, Member, Manager, Owner, Accounting. Only an Owner can add or change.
- A person without permission gets their own separate account, not access: the duplicate-account trap in the wild.
- Only one accounting firm at a time; the old one must be removed first, and exports data. Accountant document handover also works by emailing a login link to a configured address.

**6. Gusto (cross-category, closest match to MUT-1425)** (official help centre)
- Accountant starts: enters client business legal name, client email and name; Gusto invites the client to create an admin account.
- If the client already has a Gusto account, the accountant picks "Send a request to be added as their accountant" instead of creating a new one. This is exactly the target split: new person gets sign-up, existing account gets a request.
- Employer can also add the accountant as an administrator from their side.

**7. Slack Connect (cross-category, pending list and approval)** (Slack help and API docs)
- Invitation by email or link; recipient accepts or declines; sender's side can revoke an unaccepted invite; admins can require approval and review requests in a list; admins can restrict who accepts.
- Pattern: one list of invitations with state, owned by whoever can act.

**8. Google Drive "Request access"** (Drive help)
- Requester clicks Request access, optional message, Send. Owner gets an email naming the requester's account and the item, can approve with a role, optionally notifying the requester.
- Common failure: requesting from the wrong signed-in account. No stated time limit.

**9. Karbon, Canopy, TaxDome (client portal invites)** (vendor help and firm guides)
- Karbon: invite per client; one login can be linked to many; second invite uses "Use existing account" and signs in. Links reportedly expire after 7 days (firm guide, check). Resend from the management page.
- Canopy: Resend invite from the client record; changing the email means revoke and re-invite.
- TaxDome: invited-not-activated shows as "Pending activation"; resend any time.
- Pattern: an accountant-side client row carries the invite state and a Resend action.

## 3. Content

Observed vocabulary in competitors: invite, request to be added, accept, decline, pending, revoke / remove access, "link existing". Hebrew products use הרשאה (permission), הזמנה (invitation), מייצג (representative of the taxpayer), רואה חשבון / רו"ח. Nothing observed uses "share the books"; Morning frames the whole thing as permission.

**Arabic (Levantine-natural, MSA register; common words only; draft until Basel approves)**
| Moment | Candidate |
|---|---|
| Accountant sends | «دعوة عميل» (the accountant's term is عميل, not زبون) |
| Existing account asks | «طلب ربط» (link request); keep «طلب ربط من [الاسم]»; avoid dialect titles |
| Accept | قبول (with the choice of profiles: «اختر الملفات التجارية للمشاركة») |
| Decline | رفض |
| Cancel outgoing | إلغاء الدعوة |
| Stop sharing | إيقاف المشاركة |
| Status | بانتظار الرد / مقبولة / مرفوضة |
Notes: عميل for the accountant's client, زبون only for the business's own customer (memory rule). "Books" = «الدفاتر» reads natural for an accountant; for the client, say what is shared («الدخل والمصروفات») if the product copy needs it. Avoid the formal «تفويض». Per UI-copy rule, no explanatory sentences.

**Hebrew:** הזמנה (invite), בקשת חיבור (link request), אישור / דחייה, ביטול הזמנה, רואה חשבון, לקוח, בהמתנה / אושרה / נדחתה, הפסקת שיתוף. Avoid מייצג here: it names the Tax Authority's representative permission, a legal status MTB3A is not granting.

**English:** Invite, Request, Accept, Decline, Cancel invite, Stop sharing; Pending, Accepted, Declined.

**Emails and notices (patterns only):** subject names the sender and what they ask ("[Name] wants to connect as your accountant"); body: who, one button, what is shared once accepted, no legalese. Reminder and expiry notice go to both sides.

## 4. Steal / avoid

**Steal**
1. **Split by whether the email already has an account** (Gusto): same accountant action, the system decides sign-up invite vs in-app request. The accountant never has to ask "do they have an account?". (Careful: see avoid 3.)
2. **Scope chosen by the client at accept** (Karbon per-entity, Slack approval): client picks which profiles to share at the moment of accepting, with none pre-selected for people with several profiles, one pre-selected when only one exists.
3. **One list, state on the row, action on the row** (Slack Connect admin list, TaxDome "Pending activation", Canopy Resend): pending / accepted / declined, who, when, with Accept/Decline on incoming rows and Cancel/Resend on outgoing.
4. **Two-way notifications on every state change** (Google Drive notifies the requester of the decision): accountant is told when accepted or declined; client is told when cancelled.
5. **Revoke lives with the client, any time, one tap** (Morning delete-permission, Xero Users): and the accountant's row shows the revocation.

**Avoid**
1. **Invites that die silently** (QuickBooks 30-day expiry, reported "can't find the invite" threads): show expiry on the row, offer Resend, mark expired as its own state.
2. **Two-step accept then link** (Xero): accepting should be the whole job; no second linking screen.
3. **Duplicate accounts from mismatched email or being signed in elsewhere** (SUMIT creating a separate business account; Morning's log-out-first gotcha; QuickBooks wrong-email failures): match on normalised email, tell the accepter which account they are signed in as, and when the signed-in email differs from the invited one, offer a switch rather than a new account. For existing accounts, do not reveal to the accountant whether the email has an account until the client acts (the list shows "pending" either way) to avoid account enumeration.
4. **Scary permission screens** (Morning's permission-type matrix, SUMIT's five levels): one grant, a plain list of what the accountant can see, no role choice at v1.
5. **Accountant spam and unsolicited requests** (Slack admin approval and acceptance restrictions exist for this reason): rate-limit invites per accountant, allow Decline and a "block this sender" later, show who is asking and their firm name, never show the client's data before accept.
6. **Plan-gating the accountant's access** (Morning Basic vs Best): MUT-1425 should not gate by permission tier.

## 5. Open points for the planner (recommendations)
- Expiry: 30 days, shown on rows, Resend creates a fresh link (QuickBooks precedent). Recommended, pending Basel.
- Both directions in one list: client-started invites (existing flow) appear on the desk with the same states (Slack-style single list).
- Phone number invite later; email only at v1 (as the ticket says).
- Re-invite after decline: allowed after a cool-off (suggest 7 days) to limit spam.
- Verify before relying on any quoted competitor behaviour: QuickBooks and Xero button names, FreshBooks accept/revoke, Morning accountant-guide steps (page body not retrieved), Karbon 7-day expiry.

## Sources
- https://quickbooks.intuit.com/learn-support/en-us/help-article/account-management/accept-client-invites-quickbooks-online-accountant/L6Nxt19RC_US_en_US
- https://quickbooks.intuit.com/learn-support/en-us/help-article/payroll-subscriptions/add-clients-quickbooks-online-accountant/L6OvGOw2L_US_en_US
- https://central.xero.com/s/article/Create-a-client-in-Practice-Manager-AU
- https://taxgenie.com.au/xero-hq/
- https://support.freshbooks.com/hc/en-us/articles/227346507-How-do-I-invite-and-manage-team-members
- https://www.greeninvoice.co.il/help-center/permissions/
- https://www.greeninvoice.co.il/help-center/cpa-guides/
- https://help.sumit.co.il/he/articles/10336046 and /10415449, /6208681
- https://support.gusto.com/article/106622089100000/add-and-refer-clients-to-your-partner-dashboard
- https://slack.com/help/articles/115005912706-Slack-Connect--Manage-channel-approval-settings-and-invitation-requests
- https://support.google.com/drive/answer/16722399
- https://help.karbonhq.com/s/articles/25936407-manage-karbon-for-client-access
- https://support.getcanopy.com/en/articles/9375945-invite-clients-to-the-client-portal
- https://help.taxdome.com/article/127-multiple-logins-profile-access
