import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CloudflareVerdict, DkimResult, DmarcResult, ResolveTxt } from '../auth.js';
import { checkCopiesSender, decideCopiesSender, type CopiesSenderFacts } from '../copies-sender.js';
import { splitMessage, toBinary } from '../mime.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, 'fixtures-synthetic');
const dns = JSON.parse(readFileSync(join(FIXTURES, 'dns.json'), 'utf8')) as Record<string, string>;
const resolveTxt: ResolveTxt = async (name) => {
  const v = dns[name];
  if (v === undefined) throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
  return [[v]];
};

const cf = (over: Partial<CloudflareVerdict> = {}): CloudflareVerdict => ({ spf: { result: 'none', domain: undefined }, dkim: 'none', dmarc: 'none', arc: undefined, ...over });
const from = { address: 'pos@shop.example', domain: 'shop.example' } as const;
const dmarcOf = (result: DmarcResult['result'], policy = 'none'): DmarcResult => ({ result, policy, dkimAligned: result === 'pass', spfAligned: false });
const dkimPass: DkimResult = { result: 'pass', d: 'mailer.example', h: ['from'] };
const facts = (over: Partial<CopiesSenderFacts>): CopiesSenderFacts => ({ cloudflare: cf(), from, dkim: [], dmarc: dmarcOf('none'), ...over });

describe('MUT-1297 the copies sender rule (ADR-458 decision 7)', () => {
  it('DMARC passing, ours and Cloudflare\'s, is accepted', () => {
    expect(decideCopiesSender(facts({ cloudflare: cf({ dmarc: 'pass' }), dmarc: dmarcOf('pass', 'reject'), dkim: [dkimPass] }))).toEqual({ kind: 'accept' });
  });

  it('no DMARC record: Cloudflare\'s SPF pass, or one DKIM pass for another domain, is accepted', () => {
    expect(decideCopiesSender(facts({ cloudflare: cf({ spf: { result: 'pass', domain: 'pos.example' } }) }))).toEqual({ kind: 'accept' });
    expect(decideCopiesSender(facts({ dkim: [dkimPass] }))).toEqual({ kind: 'accept' });
  });

  it('a DMARC fail under p=none with an SPF pass is accepted', () => {
    expect(decideCopiesSender(facts({ cloudflare: cf({ spf: { result: 'pass', domain: 'pos.example' }, dmarc: 'fail' }), dmarc: dmarcOf('fail', 'none') }))).toEqual({ kind: 'accept' });
  });

  it('a DMARC fail under quarantine or reject is refused', () => {
    for (const policy of ['quarantine', 'reject']) {
      expect(decideCopiesSender(facts({ cloudflare: cf({ spf: { result: 'pass', domain: 'pos.example' }, dmarc: 'fail' }), dmarc: dmarcOf('fail', policy), dkim: [dkimPass] }))).toEqual({ kind: 'refuse', reason: 'dmarc_policy' });
    }
  });

  it('nothing authenticating is refused', () => {
    expect(decideCopiesSender(facts({}))).toEqual({ kind: 'refuse', reason: 'unauthenticated' });
    expect(decideCopiesSender(facts({ dkim: [{ result: 'fail', d: 'x.example', h: [] }] }))).toEqual({ kind: 'refuse', reason: 'unauthenticated' });
  });

  it('no Cloudflare verdict, or two From addresses, is refused', () => {
    expect(decideCopiesSender(facts({ cloudflare: null }))).toEqual({ kind: 'refuse', reason: 'no_cloudflare_verdict' });
    expect(decideCopiesSender(facts({ from: { error: 'from-count' } }))).toEqual({ kind: 'refuse', reason: 'from-count' });
  });

  it('a forged pass below Cloudflare\'s own failing verdict is never read', async () => {
    const msg = splitMessage(toBinary(readFileSync(join(FIXTURES, 'forged-cf-verdict-below.eml'))));
    expect(await checkCopiesSender(msg, resolveTxt)).toMatchObject({ kind: 'refuse' });
  });

  it('two From headers are refused', async () => {
    const msg = splitMessage(toBinary(readFileSync(join(FIXTURES, 'two-from-headers.eml'))));
    expect(await checkCopiesSender(msg, resolveTxt)).toMatchObject({ kind: 'refuse' });
  });

  it('a BCC (To and Cc naming someone else) from a signed sender is accepted: no To/Cc rule', async () => {
    const msg = splitMessage(toBinary(readFileSync(join(FIXTURES, 'manual-gmail.eml'))));
    expect(await checkCopiesSender(msg, resolveTxt)).toEqual({ kind: 'accept' });
  });
});
