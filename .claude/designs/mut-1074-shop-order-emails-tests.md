# MUT-1074 shop order emails: test plan

Brief: `mut-1074-shop-order-emails.md`. Code: `server/src/email/inbound/__tests__/shop-orders.test.ts` (fixtures in `__tests__/fixtures/shop-mail/`, anonymised from real mail: names, addresses, card digits, order numbers, item ids and links replaced).

| Area | Cases |
|---|---|
| Classifier on real mail | Amazon confirmation = order; eBay "ORDER CONFIRMED" = order; eBay "ORDER UPDATE" x2 = shipping, files nothing |
| Amazon reader | total from `Order Total`, USD, vendor Amazon, order number, email date, hashed order ref; spoofed domain reads nothing; no total or two totals leaves total empty; refund keeps amount empty |
| eBay reader | charged total (4441, not the item price 2775); vendor eBay not the seller; order number; shipped mail never yields a total |
| Existing | body-read, store contract, pipeline, extractor suites unchanged and green; root suite (it imports server code) |
| Later (needs samples) | Amazon shipped/delivered/refund, eBay refund, SHEIN, AliExpress, ar and he |
