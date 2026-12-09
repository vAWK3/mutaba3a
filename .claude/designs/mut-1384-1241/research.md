# MUT-1384 / MUT-1241 research: in-app help and message history

epic-ops planner, 2026-12-08. Narrow follow-up to `.claude/designs/mut-1238/research.md`, which covers the whole desk (8 apps, the person's life, content). This file covers only the two questions these tickets decide: **where Ask starts when a person is stuck on a page**, and **how the history of their questions and replies is shown**.

Source note: written from product knowledge of the apps below as of 2026. None was re-checked on a live page in this session, so treat the step counts as approximate.

## Apps

| App | Door to ask | What rides along | History | Thread view | Take / avoid |
|---|---|---|---|---|---|
| **Intercom Messenger** (many SaaS) | A floating launcher on every page; also opened from code (`show()`) on error states | Page URL, user attributes, custom data the product sets | "Messages" tab in the launcher panel, newest first, unread bold | Chat inside the same panel, push from the list | Take: the product can open the composer from an error state with context set. Avoid: the floating launcher over content (rejected for MTB3A in round 1, B: Calm, money tables) and live-chat expectations. |
| **Help Scout Beacon** | Launcher or a link that opens Beacon on a named article or on "Ask" | Page URL, session data set by the host | "Previous messages" inside the Beacon | Thread inside the Beacon; replies also by email | Take: one panel for answers + ask + previous messages, replies by email too (our ADR-477). Avoid: the panel mixing three jobs on a small width (our alternative 3's cost). |
| **Zendesk Support SDK** (iOS/Android) | A "Contact us" screen the app pushes, often from Settings › Help | Device, OS, app version, custom fields | "My requests" list (`RequestListActivity`), status per request | Pushed conversation screen; push notification opens it | Take: a plain pushed list → pushed thread on the phone, and the push deep-links to the thread (our MUT-1241). Avoid: the word "request" / "ticket" (word rules). |
| **Wise** | Help is a place (Account › Help), plus "Get help with this" on a transfer's own screen | The transfer or card the person came from | Help › "Your conversations" | Chat screen; closed ones read-only with "Start a new chat" | Take: a contextual door on the object where the trouble is, plus a fixed place for history (our alternative 2). Take: closed thread → Ask again. |
| **Xero** | "?" in the header opens a help panel for the page; "Contact support" at the bottom | Page, organisation, region | "My cases" on the support site, not in the app | Web page, email replies | Take: page-aware help when there is page help content (our alternative 3 grows into S4). Avoid: history outside the product; people can't see whether anyone answered. |

## What it means for MTB3A

1. **Two kinds of door.** A fixed place everyone can find (Wise Help, Zendesk "Contact us"), and a contextual door where trouble shows (Wise on the transfer, Intercom from error states). Basel's pick A is the fixed place; alternative 2 adds the contextual door without new chrome.
2. **Context is set by the product, never typed.** All five attach page/app data. Ours is the allow-listed context pack (ADR-470) with a visible, removable line, which none of them show to the person. Keep that.
3. **History sits next to the door**, newest first, unread bold, status in words. Nobody uses counts on the entry point except Intercom. We use one dot (Calm).
4. **Phone: list → pushed thread, push opens the thread.** Zendesk and Wise both do this; it fits go_router (`/capture/account/help/:threadId`).
5. **Closed thread → Ask again**, never a dead end (Wise).
6. **Avoid** a floating launcher, chat-speed expectations, and history outside the product.
