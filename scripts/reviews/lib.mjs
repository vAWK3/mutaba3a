// MUT-2272 (epic MUT-2250, ADR-661): the review desk from scripts. Agents file questions and pages through the admin
// API, read the decisions back, and pull approved pages into the website's review record. Node, no dependencies.
// The API is MTB3A_API_URL; the admin token comes from the macOS Keychain (service release-kit, account
// mtb3a-admin-token) or MTB3A_ADMIN_TOKEN, never from the repo or a .env file.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** The website's apex (config/hosts.json, ADR-155): a review's public link must be on it or its www. */
export const SITE_DOMAIN = JSON.parse(readFileSync(new URL('../../config/hosts.json', import.meta.url), 'utf8')).production.domain;
const onSite = (hostname, domain) => hostname === domain || hostname === `www.${domain}`;

export const LOCALES = ['he', 'ar', 'en'];
const ITEM_KINDS = ['question', 'content'];
const CONTENT_KINDS = ['help_page', 'post', 'calculator'];
const TICKET = /^[A-Z][A-Z0-9]{1,9}-\d{1,7}$/;

/** `## <heading>` starts an item; `key: value` lines and `### <field> <locale>` blocks fill it. */
export function parseBatch(markdown, { domain = SITE_DOMAIN } = {}) {
  const items = [];
  const errors = [];
  let item = null;
  let block = null;
  const finishBlock = () => {
    if (!item || !block) return;
    const text = block.lines.join('\n').trim();
    if (text) {
      if (block.field === 'option') block.opt.label[block.locale] = text;
      else (item[block.field] ??= {})[block.locale] = text;
    }
    block = null;
  };
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  lines.forEach((line, i) => {
    const at = `line ${i + 1}`;
    if (/^## /.test(line)) {
      finishBlock();
      item = { heading: line.slice(3).trim(), kind: null, contentKind: null, ticketKey: null, contextUrl: null, title: {}, body: {}, options: [], line: i + 1 };
      items.push(item);
      return;
    }
    if (!item) return;
    const head = /^### (title|body|option) (he|ar|en)(?: ([a-z0-9][a-z0-9_-]{0,39}))?\s*$/.exec(line);
    if (head) {
      finishBlock();
      const [, field, locale, key] = head;
      if (field === 'option') {
        if (!key) errors.push(`${at}: an option needs a key ("### option he deposit")`);
        let opt = item.options.find((o) => o.key === key);
        if (!opt) item.options.push((opt = { key, label: {} }));
        block = { field, locale, lines: [], opt };
        return;
      }
      block = { field, locale, lines: [] };
      return;
    }
    if (block) {
      block.lines.push(line);
      return;
    }
    const kv = /^(kind|content|ticket|link):\s*(.*)$/.exec(line.trim());
    if (kv) {
      const [, k, v] = kv;
      if (k === 'kind') item.kind = v;
      if (k === 'content') item.contentKind = v;
      if (k === 'ticket') item.ticketKey = v;
      if (k === 'link') item.contextUrl = v || null;
    }
  });
  finishBlock();
  for (const it of items) {
    const at = `item "${it.heading}" (line ${it.line})`;
    if (!ITEM_KINDS.includes(it.kind)) errors.push(`${at}: kind must be question or content`);
    if (it.kind === 'content' && !CONTENT_KINDS.includes(it.contentKind)) errors.push(`${at}: content must be help_page, post or calculator`);
    if (it.kind === 'question' && it.contentKind) errors.push(`${at}: a question has no content kind`);
    if (it.ticketKey !== null && !TICKET.test(it.ticketKey)) errors.push(`${at}: ticket must look like MUT-2247`);
    if (it.contextUrl !== null && !siteLink(it.contextUrl, domain)) errors.push(`${at}: link must be on https://${domain}`);
    if (Object.keys(it.title).length === 0) errors.push(`${at}: needs a title`);
    if (Object.keys(it.body).length === 0) errors.push(`${at}: needs a body`);
    if (it.options.length === 1 || it.options.length > 6) errors.push(`${at}: 0 or 2 to 6 options`);
    if (it.kind === 'content' && it.options.length) errors.push(`${at}: a page has no options`);
  }
  return { items, errors };
}

/** The admin API's body for one parsed item. */
export function newReviewBody(item) {
  return {
    kind: item.kind,
    ...(item.kind === 'content' ? { contentKind: item.contentKind } : {}),
    title: item.title,
    body: item.body,
    ...(item.options.length ? { options: item.options.map((o) => ({ key: o.key, label: o.label })) } : {}),
    contextUrl: item.contextUrl,
    ticketKey: item.ticketKey,
  };
}

/** Idempotence: the same ticket key and the same title in any locale is the same item. */
export function sameItem(item, existing) {
  if ((item.ticketKey ?? null) !== (existing.ticketKey ?? null)) return false;
  return LOCALES.some((l) => item.title[l] && existing.title?.[l] === item.title[l]);
}

/** An https link on the site (apex or www), nothing else. */
function siteLink(url, domain) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && onSite(u.hostname, domain);
  } catch {
    return false;
  }
}

/** The help page or blog slug of a public link, or null for a link that is neither. */
export function slugOf(url, { helpSlugs = [], blogSlugs = [], domain = SITE_DOMAIN } = {}) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!onSite(u.hostname, domain)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if (['ar', 'en', 'he'].includes(parts[0])) parts.shift();
  if (parts[0] === 'help' && parts[1] && helpSlugs.includes(parts[1])) return { kind: 'help', slug: parts[1] };
  if (parts[0] === 'blog' && parts[1] && blogSlugs.includes(parts[1])) return { kind: 'blog', slug: parts[1] };
  return null;
}

/**
 * Appends the approvals the record lacks (by decisionId), dated by their approval day, oldest first, never rewriting an
 * entry. Only consented names reach the record (the export sends `reviewer` null otherwise); an approval without one is
 * reported, not written, since a byline needs a name. Unknown links are reported too.
 */
export function mergeApproved(reviews, approved, { helpSlugs = [], blogSlugs = [], languagesOf = () => ['ar', 'en', 'he'], domain = SITE_DOMAIN } = {}) {
  const known = new Set(reviews.map((r) => r.decisionId).filter(Boolean));
  const added = [];
  const skipped = [];
  const lastDate = reviews.reduce((d, r) => (r.date > d ? r.date : d), '');
  for (const a of [...approved].sort((x, y) => x.approvedAt.localeCompare(y.approvedAt))) {
    if (known.has(a.decisionId)) continue;
    const target = a.contextUrl ? slugOf(a.contextUrl, { helpSlugs, blogSlugs, domain }) : null;
    if (!target) {
      skipped.push({ decisionId: a.decisionId, reason: 'unknown_link', contextUrl: a.contextUrl });
      continue;
    }
    if (!a.reviewer || !Object.keys(a.reviewer.names ?? {}).length) {
      skipped.push({ decisionId: a.decisionId, reason: 'no_consented_name' });
      continue;
    }
    const date = a.approvedAt.slice(0, 10);
    if (date < lastDate) {
      skipped.push({ decisionId: a.decisionId, reason: 'older_than_record' });
      continue;
    }
    added.push({
      page: target.slug,
      ...(target.kind === 'blog' ? { kind: 'blog' } : {}),
      languages: languagesOf(target.slug),
      date,
      reviewer: 'review-desk',
      ticket: a.ticketKey ?? 'MUT-2250',
      note: `Review desk approval of version ${a.versionN}`,
      decisionId: a.decisionId,
      versionHash: a.versionHash,
      reviewerName: a.reviewer.names,
      ...(a.reviewer.titles && Object.keys(a.reviewer.titles).length ? { reviewerTitle: a.reviewer.titles } : {}),
    });
    known.add(a.decisionId);
  }
  return { reviews: [...reviews, ...added], added, skipped };
}

/** Prints decisions for agents: one block per item, newest decision last, withdrawn ones left out. */
export function formatAnswers(items) {
  const out = [];
  for (const it of items) {
    out.push(`${it.ticketKey ?? '-'} · ${it.title.en ?? it.title.he ?? it.title.ar} · ${it.status}`);
    for (const d of it.decisions.filter((x) => !x.withdrawn)) {
      const option = d.optionKey ? ` [${d.optionKey}]` : '';
      out.push(`  v${d.versionN} ${d.outcome} (${d.source}${d.saidOn ? `, said ${d.saidOn}` : ''}) ${d.at.slice(0, 16).replace('T', ' ')}${option}${d.text ? `: ${d.text}` : ''}`);
    }
    if (!it.decisions.some((x) => !x.withdrawn)) out.push('  no decision yet');
  }
  return out.join('\n');
}

export function arg(argv, name, fallback = null) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback;
}

export function adminToken(env = process.env) {
  if (env.MTB3A_ADMIN_TOKEN) return env.MTB3A_ADMIN_TOKEN;
  try {
    return execFileSync('security', ['find-generic-password', '-s', 'release-kit', '-a', 'mtb3a-admin-token', '-w'], { encoding: 'utf8' }).trim();
  } catch {
    throw new Error('No admin token: add it to the Keychain (service release-kit, account mtb3a-admin-token) or set MTB3A_ADMIN_TOKEN');
  }
}

export function api({ baseUrl = process.env.MTB3A_API_URL, token, fetchImpl = fetch } = {}) {
  if (!baseUrl) throw new Error('Set MTB3A_API_URL (the API origin)');
  const origin = baseUrl.replace(/\/+$/, '');
  return async (method, path, body) => {
    const res = await fetchImpl(`${origin}${path}`, { method, headers: { 'X-Admin-Token': token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw Object.assign(new Error(`${method} ${path}: ${res.status} ${json?.error?.code ?? ''} ${json?.error?.message ?? ''}`.trim()), { status: res.status, body: json });
    return json;
  };
}
