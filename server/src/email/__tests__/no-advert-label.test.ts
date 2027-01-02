import { describe, expect, it } from 'vitest';
import { decoded } from '../../test/mail-html.js';
import { TEMPLATE_IDS, type MailTemplateId } from '../ports.js';
import { renderMail } from '../templates/index.js';
import type { UserLocale } from '../../repositories/ports.js';
import { SAMPLE, VARIANTS } from '../../scripts/mail-preview.js';

/** MUT-2050 (ADR-602): no mail subject carries the advertisement label, in any template or language; a new mail can't add it back. */
const LOCALES: readonly UserLocale[] = ['ar', 'en', 'he'];
const FRAME = { to: 'rana@example.com', websiteOrigin: 'https://example.test' };
const LABELS = ['פרסומת', 'إعلان:', 'Advertisement:', 'Advertisement'];

const cases = [
  ...TEMPLATE_IDS.map((id) => ({ name: id as string, id, vars: SAMPLE[id] as unknown })),
  ...VARIANTS.map((v) => ({ name: v.name, id: v.id as MailTemplateId, vars: v.vars as unknown })),
  ...(['day-30', 'day-90'] as const).map((stage) => ({ name: `comeback-offer-${stage}`, id: 'comeback-offer' as MailTemplateId, vars: { ...(SAMPLE['comeback-offer'] as object), stage } as unknown })),
];

describe('no advertisement label in any mail', () => {
  it('covers every template id', () => {
    for (const id of TEMPLATE_IDS) expect(cases.some((c) => c.id === id)).toBe(true);
  });

  for (const { name, id, vars } of cases) {
    for (const locale of LOCALES) {
      it(`${name} (${locale}): subject and page title have no label, and no label opens the text`, () => {
        const mail = renderMail(id, locale, vars as never, FRAME);
        for (const label of LABELS) expect(mail.subject).not.toContain(label);
        // MUT-2881: a browser tab or a saved copy shows the title: the subject, no more.
        expect(decoded(mail.html.match(/<title>([\s\S]*?)<\/title>/)![1]!)).toBe(mail.subject);
        for (const label of ['פרסומת', 'إعلان:', 'Advertisement:']) expect(mail.text).not.toContain(label);
      });
    }
  }
});
