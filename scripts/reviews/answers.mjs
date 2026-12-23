#!/usr/bin/env node
// MUT-2272: print a ticket's review decisions for agents. Usage: node scripts/reviews/answers.mjs --ticket MUT-2247 [--comment]
// --comment prints the same lines as a Jira comment body (markdown) for the epic-ops tooling to post; the server never
// writes to Jira.
import { adminToken, api, arg, formatAnswers } from './lib.mjs';

const ticket = arg(process.argv, 'ticket');
if (!ticket) {
  console.error('usage: node scripts/reviews/answers.mjs --ticket MUT-2247 [--comment]');
  process.exit(2);
}
const call = api({ token: adminToken() });
const list = (await call('GET', `/admin/v1/reviews?ticketKey=${encodeURIComponent(ticket)}&limit=100`)).items;
const items = [];
for (const it of list) items.push(await call('GET', `/admin/v1/reviews/${it.id}`));
const text = formatAnswers(items);
if (process.argv.includes('--comment')) console.log(`**Review desk answers (${ticket})**\n\n\`\`\`\n${text}\n\`\`\``);
else console.log(text || `no review items for ${ticket}`);
