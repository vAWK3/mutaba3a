# MUT-1818 — test plan

TDD: tests first (red), then the build. Node 22, `vitest --maxWorkers=3`, affected files only until the end.

| Layer | File | Cases |
|---|---|---|
| Unit | `messages/__tests__/messageRules.test.ts` | `unreadBadge`: 0 → null, 3 → "3", 99 → "99", 100 → "99+" |
| Component | `__tests__/DeskPill.test.tsx` (new) | accountant + flags on: pill is Client books · Messages · My books; Messages carries "2" from the inbox and its name says "Messages, 2 Unread"; no badge at 0; flag off (`message-settings` 404): no Messages entry; non-accountant role: none; threads flag off: entry without a count; lit entry follows `?view=messages`; tapping it navigates to `?view=messages&tab=conversations` and counts `accountant_messages_pill_tapped {unread:true}` |
| Component | `__tests__/Messages.test.tsx` (updated) | Messages is reached from the pill, not a Client books tab (`messages-tab-button` gone); page title Messages; subtabs; Conversations and Scheduled counts; Templates default without threads flag |
| Component | `conversations/__tests__/ConversationDeepLink.test.tsx` (extended) | `/client-books?talk=<id>` lands on `?view=messages&tab=conversations` with the thread read; a talk opened from a client's drawer stays on Client books |
| Contract | `scripts/__tests__/analytics-taxonomy.test.ts` | new pinned hash 2.126.0 |
| Regression | `MessagesSend.test.tsx`, `ClientBooks.test.tsx`, `DeskV2.test.tsx`, `Fees.test.tsx`, `PartnerTab.test.tsx` | unchanged behaviour; only the tab-button path updated where they used it |
| Release-QA | `qa/specs/portal/accountant-messages.spec.ts` | `@portal.accountant-messages.messages-pill` (scenarios 1 to 5 of the brief) |

QA re-runs (only what the change touches): `portal.accountant-messages.*` flows that open the Messages tab by clicking it (templates, send, send detail) are re-recorded because they now reach Messages through the pill; `portal.accountant-threads.*` flows open by address, so they run only if the redirect or the page shell changed their route (checked by test).

Skipped, with the reason: client-side messages (`client-messages.yaml`): untouched components and routes; accountant desk table, VAT, identity, partner, fees flows: the Clients view's code is unchanged except the removed tab button, covered by `ClientBooks.test.tsx` and `DeskV2.test.tsx`.
