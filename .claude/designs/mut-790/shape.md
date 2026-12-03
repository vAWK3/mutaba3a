# MUT-790 Shape (epic-ops planner, 2026-12-03)

Basel's epic text stays as written on MUT-790. This is the planner's shape below it.

## Problem

People type every income and expense by hand although their bank and card statements already list them. MUT-791 (Done, ADR-362) reads a PDF statement into rows on the server (date, description, signed amount, currency, row key, unreadable rows, card-section checks), behind `BANK_STATEMENTS`. Nothing yet turns those rows into suggestions, lets a person confirm them, or asks for the receipt or invoice behind each new entry.

## Who

A freelancer or small business owner (Arabic first; Israel and the West Bank; ILS, often a USD or JOD row). The statement arrives once a month: a PDF downloaded from the bank or card site on a laptop, or a PDF in mail / WhatsApp on the phone. Today they copy rows by hand, send the PDF to their accountant, or skip it.

## Jobs

- When my monthly card or bank statement arrives, I want the income and expenses it lists filled in for me, so I don't type each one.
- When a row is already in my books (I scanned the receipt, I recorded the payment), I want it recognised, so nothing is counted twice.
- When an entry came from the statement, I want to be asked once for its receipt or invoice, so my books are complete for my accountant.

## Success (PostHog, opt-in, anonymous, no statement content)

`statement_uploaded {pages, kind}`, `statement_read_done {rows, unreadable}`, `statement_confirmed {added_expense, added_income, linked, skipped, duplicates}`, `needs_receipt_attached {from: list|entry}`, `needs_receipt_list_opened`. Success = a person who confirms a statement does it again next month; median skipped share falls over time.

## v1

1. Server: classify each row (expense / income / ignore), match to existing entries (MUT-437 matcher), flag duplicates from earlier statements by row key, store per-row decisions; Confirm applies them in one transaction, marks entries "from bank statement", deletes the file (MUT-792 + new Confirm ticket).
2. Portal: upload, reading progress, review table, Confirm, summary (MUT-793).
3. Portal: "needs receipt / invoice" list for entries from a statement (MUT-794).
4. Phone: upload from Files / share sheet, same review, needs-receipt with camera attach (MUT-795, after the portal).

## Later

CSV statements (MUT-438), vendor multi-month statements (MUT-505), rules learnt from past choices ("always skip transfers to my savings"), import from own Claude (MUT-432), bulk invoices import (MUT-649).

## Out of scope

Bank connection / open banking; posting without review; Tax Authority reporting changes; Hebrew mail.

## Risks

Sign ambiguity (`sign_unknown` rows must be decided by the person); income rows without a client; double counting with already scanned receipts and Malafat-fed income; sensitive file retention (7-day sweep, delete on Confirm); scans meter (one read = one scan, D3).

## Open product questions (recommendation first, pending Basel)

1. Income rows: a bank credit has no client. Recommended: suggest a client from past payments with the same description; with no match the row needs a client chosen before it can be added (or it is skipped). Alternative: add income with no client ("unassigned").
2. Default for rows the reader marks `sign_unknown` or transfers between own accounts: recommended "skip" preselected, shown at the top.
3. Where the needs-receipt list lives (the wireframe pick decides).
4. Portal language: recommended ar + en + he, following MUT-686 / MUT-1033 (the epic text said no Hebrew on the portal, written before the portal got Hebrew).
5. Phone v1 includes the review (recommended), or phone only uploads and shows needs-receipt while review stays on the portal.
