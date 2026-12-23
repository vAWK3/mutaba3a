#!/usr/bin/env node
// MUT-2272: file a batch of review items through the admin API. Dry run by default; --send posts.
// Usage: node scripts/reviews/file.mjs <batch.md> [--send]
// Idempotent: an item whose ticket key and title (any locale) are already on the desk is skipped.
import { readFileSync } from 'node:fs';
import { adminToken, api, newReviewBody, parseBatch, sameItem } from './lib.mjs';

const file = process.argv[2];
const send = process.argv.includes('--send');
if (!file || file.startsWith('--')) {
  console.error('usage: node scripts/reviews/file.mjs <batch.md> [--send]');
  process.exit(2);
}
const { items, errors } = parseBatch(readFileSync(file, 'utf8'));
if (errors.length) {
  for (const e of errors) console.error(`batch: ${e}`);
  process.exit(1);
}
if (!send) {
  for (const it of items) console.log(`would file: ${it.kind}${it.contentKind ? `/${it.contentKind}` : ''} ${it.ticketKey ?? '-'} · ${it.title.he ?? it.title.ar ?? it.title.en}${it.options.length ? ` · ${it.options.length} options` : ''}`);
  console.log(`${items.length} item(s); dry run, nothing sent (add --send)`);
  process.exit(0);
}
const call = api({ token: adminToken() });
let filed = 0;
for (const it of items) {
  const existing = it.ticketKey ? (await call('GET', `/admin/v1/reviews?ticketKey=${encodeURIComponent(it.ticketKey)}&limit=100`)).items : [];
  if (existing.some((e) => sameItem(it, e))) {
    console.log(`already filed: ${it.ticketKey} · ${it.title.he ?? it.title.ar ?? it.title.en}`);
    continue;
  }
  const created = await call('POST', '/admin/v1/reviews', newReviewBody(it));
  filed += 1;
  console.log(`filed ${created.id}: ${it.ticketKey ?? '-'} · ${it.title.he ?? it.title.ar ?? it.title.en}`);
}
console.log(`${filed} filed, ${items.length - filed} already there`);
