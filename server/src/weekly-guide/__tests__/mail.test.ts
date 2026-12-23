import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pngHeader } from '../../email/__tests__/png.js';
import { renderMail } from '../../email/templates/index.js';
import type { UserLocale } from '../../repositories/ports.js';
import { guideMailOf, guideTextOf, WEEKLY_GUIDE_ORDER } from '../catalog.js';
import ART_HASHES from './guide-art.sha256.json' with { type: 'json' };

/** MUT-2055 (epic MUT-2048): every guide of the order renders in the picked layout (M1, the guide card), in each language it is written in. */
const ART_DIR = new URL('../../../../src/hosted/public/mail/v2/', import.meta.url);
const FRAME = { to: 'sara@example.test', artOrigin: 'https://app.example.test', websiteOrigin: 'https://www.example.test' };
const OFF = 'https://app.example.test/mail-off?mail=weekly-guide#tok_ABC123def';
const LOCALES: UserLocale[] = ['ar', 'en', 'he'];
const cases = WEEKLY_GUIDE_ORDER.flatMap(({ guideId }) => LOCALES.filter((l) => guideTextOf(guideId, l)).map((locale) => ({ guideId, locale })));
const render = (guideId: (typeof WEEKLY_GUIDE_ORDER)[number]['guideId'], locale: UserLocale) =>
  renderMail('weekly-guide', locale, { guideId, link: `https://app.example.test/?guide=${guideId}`, offLink: OFF }, FRAME);

describe('weekly guide mail', () => {
  it('has a subject and a button for every language a guide is written in, and none for another', () => {
    for (const { guideId } of WEEKLY_GUIDE_ORDER) for (const locale of LOCALES) expect(guideMailOf(guideId, locale) !== null, `${guideId} ${locale}`).toBe(guideTextOf(guideId, locale) !== null);
  });

  it.each(cases)('renders $guideId in $locale: subject up to 60 characters, one button, the picture, the way out, no advertisement label', ({ guideId, locale }) => {
    const mail = render(guideId, locale);
    const words = guideMailOf(guideId, locale)!;
    expect(mail.subject).toBe(words.subject);
    expect([...mail.subject].length).toBeLessThanOrEqual(60);
    expect(mail.subject).not.toMatch(/[!]|\p{Extended_Pictographic}/u);
    expect(mail.html.match(/<a [^>]*font-weight:700;color:#FFFFFF/g)).toHaveLength(1);
    expect(mail.html).toContain(`>${words.button}</a>`);
    expect(mail.html).toContain(`${FRAME.artOrigin}/mail/v2/${words.hero}${locale === 'en' ? '' : '-rtl'}-2x.png`);
    expect(mail.html).toContain(OFF);
    expect(mail.html).toContain('www.example.test/privacy?lang=' + locale);
    expect(mail.text).toContain(OFF);
    expect(mail.html).toContain('data-sender');
    expect(mail.html + mail.text).not.toMatch(/promotional|פרסומת|إعلان|ترويج|advertis|שיווקית/i);
    expect(mail.html).toContain('color-scheme" content="light only"');
  });

  it('closes with the recipient line, the sender and the way out', () => {
    const mail = render('receipts-by-email', 'en');
    expect(mail.html).toContain('Sent to <bdi dir="ltr">sara@example.test</bdi>');
    expect(mail.html).toContain('Stop the weekly guide');
    expect(mail.html).toContain('Barmajiyat Ltd, 65 London Wall');
    expect(mail.html).toContain('info@mtb3a.com');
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
