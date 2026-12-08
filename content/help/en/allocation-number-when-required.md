---
slug: allocation-number-when-required
cluster: allocation
type: explainer
lang: en
languages: [ar, en, he]
title: When is an allocation number required?
description: When an invoice needs an allocation number, and what its absence means for the buyer's input VAT deduction.
related: [what-is-an-allocation-number, which-document-when, connect-tax-authority]
last_reviewed: null
cites_tax_law: true
---

A tax invoice needs an allocation number when its amount goes above a threshold the Tax Authority sets. The threshold changes with the invoice date, so it is always read together with its date.

:::dated-rule
asOf: 2026-12-02
source: https://www.gov.il/en/service/request-assignment-number-for-tax-invoice
text: As of 2 December 2026, per the Tax Authority: a tax invoice issued to a customer with a business or company number needs an allocation number when its amount before VAT exceeds ₪5,000 [verify on gov.il], the threshold that applies to invoices dated from 1 June 2026.
:::

## What its absence means

Without an allocation number the buyer may not be able to deduct the input VAT on the invoice. MTB3A warns you when you record an expense invoice that needs a number and has none.

## In MTB3A

- When you issue, MTB3A works out whether the document needs a number from its type, date and amount [check].
- If it does and your profile is connected to the Tax Authority, the number is requested automatically.
- If it isn't connected, MTB3A asks you to request it on the Authority's site and enter it.

## Note

The threshold is published by the Authority and can change. Check the Authority's page before relying on it.
