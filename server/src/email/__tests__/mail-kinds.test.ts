import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE } from '../../scripts/mail-preview.js';
import { MAIL_KINDS, mailKindOf } from '../mail-kinds.js';
import { TEMPLATE_IDS, type MailTemplateId } from '../ports.js';
import { renderMail } from '../templates/index.js';
import { OPT_OUT_MAILS } from '../unsubscribe.js';

/** MUT-2051 (ADR-729): every template has a kind; an optional one has a way out in its footer, an essential one has none. */
const FRAME = { to: 'rana@example.com', websiteOrigin: 'https://example.test' };
const ids = [...TEMPLATE_IDS] as MailTemplateId[];
const kindOfId = (id: MailTemplateId) => mailKindOf(id).kind;
const SRC = join(__dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : sourceFiles(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

describe('the mail kinds registry', () => {
  it('names a kind for every template and nothing else', () => {
    expect(Object.keys(MAIL_KINDS).sort()).toEqual([...ids].sort());
  });

  it('points every optional mail at a mail-off category that exists', () => {
    for (const id of ids) {
      const kind = MAIL_KINDS[id] as { kind: string; optOut?: string };
      if (kind.kind === 'optional') expect(OPT_OUT_MAILS as readonly string[]).toContain(kind.optOut);
    }
  });

  it('gives every optional template an offLink that its footer renders, in ar, en and he', () => {
    for (const id of ids.filter((i) => kindOfId(i) === 'optional')) {
      const kind = MAIL_KINDS[id] as { kind: 'optional'; optOut: string };
      const offLink = `https://app.example.com/mail-off?mail=${kind.optOut}#t`;
      const sample = SAMPLE[id] as unknown as Record<string, unknown>;
      expect('offLink' in sample, `${id} carries an offLink`).toBe(true);
      for (const locale of ['ar', 'en', 'he'] as const) {
        const mail = renderMail(id, locale, { ...sample, offLink } as never, FRAME);
        expect(mail.html, `${id} ${locale} html`).toContain(offLink);
        expect(mail.text, `${id} ${locale} text`).toContain(offLink);
      }
    }
  });

  it('gives no essential or internal template a mail-off link', () => {
    for (const id of ids.filter((i) => kindOfId(i) !== 'optional')) {
      expect('offLink' in (SAMPLE[id] as unknown as Record<string, unknown>), `${id} carries no offLink`).toBe(false);
      expect(renderMail(id, 'en', SAMPLE[id] as never, FRAME).html, id).not.toContain('mail-off');
    }
  });

  it('only sends an optional template from code that signs a one-click header', () => {
    const files = sourceFiles(SRC).filter((f) => !f.includes(join('email', 'templates')) && !f.endsWith('mail-preview.ts') && !f.endsWith('ports.ts') && !f.endsWith('mail-kinds.ts'));
    for (const id of ids.filter((i) => kindOfId(i) === 'optional')) {
      const sending = files.filter((f) => {
        const source = readFileSync(f, 'utf8');
        return source.includes(`'${id}'`) && /\.send\(/.test(source);
      });
      for (const file of sending) expect(readFileSync(file, 'utf8'), `${id} is sent by ${file.replace(SRC, 'src')}, which must pass unsubscribeHeaders`).toContain('unsubscribeHeaders');
    }
  });
});
