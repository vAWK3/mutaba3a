# MUT-2337 plan: marketing-email choice for an account made for someone else

Epic MUT-2316. Extends ADR-724. Wireframes: `wireframes.html`. Copy: `copy.md`. Sources: `research.md`.

Basel, on the ticket: "if by accountant or operator or malafat, the person issuing them should have the toggle to on/off after asking the user (new account being provisioned), so go with whatever they do, but give option to have it on or off"

## Where accounts are made for someone else today
| Who | Where | Screen |
|---|---|---|
| Accountant | `POST /v1/accountant/customers` (`server/src/routes/accountant-customers.ts`) | portal `AddCustomerDrawer.tsx`; phone `desk_customers.dart` |
| Operator | `POST /admin/v1/users` through `server/src/scripts/users.ts` | none; command line only |
| Malafat | `PUT /v1/integration/members` makes a pending seat; the account is made when the person consents at `POST /v1/auth/malafat/consent` | none on our side |

## Decisions
1. **Default off.** Only an explicit yes writes a row. False or absent on create writes nothing (no answer already means off).
2. **Accountant.** `marketingEmail?: boolean` on `POST /v1/accountant/customers`, written in the create transaction. `PUT /v1/accountant/customers/{userId}/marketing-email {on}` while the account is unclaimed; 403 `CUSTOMER_CLAIMED` after. Same accountant ownership check as the sibling routes.
3. **Existing accounts.** The `exists` and `requested` answers ignore the field and say nothing about it.
4. **The person wins.** If their latest answer came from `signup`, `settings`, `unsubscribe` or `existing_account`, a provisioner cannot change it. Their later choice in Settings > Notifications or the unsubscribe link replaces a provisioner's at any time; both exist already.
5. **What the accountant can read.** The client row gains `marketingEmail: boolean | null`: null once claimed or once the person has answered.
6. **Record.** New sources `by_accountant`, `by_operator`, `by_malafat`. `consent_events` gains nullable `recordedByUserId` (FK users, SetNull) and `recordedByRef` VarChar(255) for a Malafat subject. Additive migration.
7. **Operator.** Optional `marketingEmail` on `POST /admin/v1/users`; `--marketing-email on|off` on the script's `create` and `accountant-create`. The operator app (MUT-2064) reuses the field when it gets a create form.
8. **Malafat.** Optional `members[].marketingEmail: { on: boolean, askedAt: ISO time, bySubject: string }` on `PUT /v1/integration/members`. Held on the pending seat; written only when the consent page *creates* the account; ignored for an account that exists or is already linked. Absent leaves the held value as it is.
9. **Sending.** An account whose yes came from a provisioner gets no marketing mail until it is claimed (password set, or signed in through Malafat), so a mistyped address is never mailed. Applies to Product news and the come-back mail.
10. **Pilot grant.** `marketingEmailForPilot` must not turn on what a provisioner explicitly turned off.
11. Changing an unclaimed client's email keeps the choice; so do a new link and a new code.
12. Clients send the field only when it is on. The server is released before the portal and the phone.

## Tickets
- **Server** (new): 1-11. Independent of the pick. Under C it needs a small follow-up (setup check and redeem carry the choice).
- **MUT-2337**: portal screens. Waits for the pick.
- **Phone** (new): Add client sheet, and the code pane under B. Waits for the pick. The phone has no page for an unclaimed client, so a later change under A is made on the web; under B, New code shows the switch again.

## Alternatives
- **A, recommended.** Last row of the Add client form, and the client's drawer on the web. One place, seen before saving, nothing extra to do.
- **B.** Under the code after adding, when the accountant is speaking to the client. Easy to close past.
- **C.** A, plus a box on the client's own setup page. Strongest record, one more thing for the client, more work.

## ADR draft (number taken at merge)
**A person who opens an account for someone else may record that person's yes to marketing email.** Amends ADR-724, where only the person or the pilot grant could. Off unless recorded; the record names who recorded it; the person's own answer always wins; nothing is sent before the account is claimed. Whether such a record is enough under section 30A of Israel's Communications Law is open with a lawyer; C is the fallback.

## Risks
- Legal: see `research.md`. Until it is answered the server can ship; whether to send on a provisioner's yes in Israel is Basel's call.
- Barmajiyat Identity is due to replace Sign in with Malafat. The held seat value must move with it.

## Outside this ticket
- Malafat's own add-member screen needs the switch and must send the field (Malafat repo, mac-2).
- People who open their own account from an invitation (`/v1/accountant-invites/signup`, `/v1/owner-invites/signup`, `/v1/invitations/redeem`), Identity sign-up and the Malafat consent page see no marketing box. They stay off.
