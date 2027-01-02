import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pngHeader } from '../../email/__tests__/png.js';
import { renderMail } from '../../email/templates/index.js';
import type { UserLocale } from '../../repositories/ports.js';
import { guideMailOf, guideTextOf, WEEKLY_GUIDE_ORDER } from '../catalog.js';
import ART_HASHES from './guide-art.sha256.json' with { type: 'json' };
import { SENDER_LINE, WORDS, buttonsOf, linksOf, seen } from '../../test/mail-html.js';

/** MUT-2055 (epic MUT-2048): every guide of the order renders in the picked layout (M1, the guide card), in each language it is written in. */
const ART_DIR = new URL('../../../../src/hosted/public/mail/v2/', import.meta.url);
const FRAME = { to: 'sara@example.test', artOrigin: 'https://app.example.test', websiteOrigin: 'https://www.example.test' };
const OFF = 'https://app.example.test/mail-off?mail=weekly-guide#tok_ABC123def';
const LOCALES: UserLocale[] = ['ar', 'en', 'he'];
const PROMOTIONAL = { en: 'This is a promotional email from MTB3A', ar: 'هذه رسالة إعلانية من متابعة', he: 'זוהי הודעה שיווקית מ-MTB3A' };
const cases = WEEKLY_GUIDE_ORDER.flatMap(({ guideId }) => LOCALES.filter((l) => guideTextOf(guideId, l)).map((locale) => ({ guideId, locale })));
const render = (guideId: (typeof WEEKLY_GUIDE_ORDER)[number]['guideId'], locale: UserLocale) =>
  renderMail('weekly-guide', locale, { guideId, link: `https://app.example.test/?guide=${guideId}`, offLink: OFF }, FRAME);

describe('weekly guide mail', () => {
  it('has a subject and a button for every language a guide is written in, and none for another', () => {
    for (const { guideId } of WEEKLY_GUIDE_ORDER) for (const locale of LOCALES) expect(guideMailOf(guideId, locale) !== null, `${guideId} ${locale}`).toBe(guideTextOf(guideId, locale) !== null);
  });

  it.each(cases)('renders $guideId in $locale: subject up to 60 characters, one button, the way out, the sender, no advertisement label', ({ guideId, locale }) => {
    const mail = render(guideId, locale);
    const words = guideMailOf(guideId, locale)!;
    expect(mail.subject).toBe(words.subject);
    expect([...mail.subject].length).toBeLessThanOrEqual(60);
    expect(mail.subject).not.toMatch(/[!]|\p{Extended_Pictographic}/u);
    expect(buttonsOf(mail.html)).toEqual([{ label: words.button, href: `https://app.example.test/?guide=${guideId}` }]);
    expect(linksOf(mail.html)).toContainEqual({ label: WORDS[locale].stop, href: OFF });
    expect(mail.text).toContain(`${WORDS[locale].stop}\n${OFF}`);
    for (const part of [seen(mail.html), mail.text]) {
      expect(part).toContain(SENDER_LINE);
      // MUT-2877 (Basel, 2027-01-02): the footer's one line says it is promotional; no advertisement wording anywhere else.
      expect(part).toContain(PROMOTIONAL[locale]);
      expect(part.replace(PROMOTIONAL[locale], '')).not.toMatch(/promotional|פרסומת|إعلان|ترويج|advertis|שיווקית/i);
    }
  });

  it('closes with the signature, the way out and the sender, and no recipient or Privacy line (BAR-358)', () => {
    const mail = render('receipts-by-email', 'en');
    expect(mail.text.trim().split('\n\n').at(-1)).toBe(`${WORDS.en.signature('MTB3A')}\n${WORDS.en.stop}\n${OFF}\n${PROMOTIONAL.en}\n${SENDER_LINE}`);
    expect(mail.html).not.toContain('sara@example.test');
    expect(mail.html).not.toContain('/privacy');
    expect(mail.html).not.toContain('Narabnd');
  });

  it('refuses a guide that is not written in the person’s language', () => {
    expect(() => render('scan-a-receipt', 'he')).toThrow(/not written in he/);
  });

  it('ships each guide’s hero as a pinned 8-bit RGBA PNG under 40 KB, mirrored for right to left', () => {
    const files = Object.keys(ART_HASHES);
    expect(files).toHaveLength(WEEKLY_GUIDE_ORDER.length * 2);
    for (const file of files) {
      const bytes = readFileSync(new URL(file, ART_DIR));
      expect(pngHeader(bytes), file).toMatchObject({ width: 320, height: 256, bitDepth: 8, colourType: 6, interlace: 0 });
      expect(bytes.length, file).toBeLessThan(40_000);
      expect(createHash('sha256').update(bytes).digest('hex'), file).toBe((ART_HASHES as Record<string, string>)[file]);
    }
    for (const { guideId } of WEEKLY_GUIDE_ORDER) for (const locale of LOCALES) if (guideMailOf(guideId, locale)) expect(files, guideId).toContain(`${guideMailOf(guideId, locale)!.hero}${locale === 'en' ? '' : '-rtl'}-2x.png`);
  });
});
