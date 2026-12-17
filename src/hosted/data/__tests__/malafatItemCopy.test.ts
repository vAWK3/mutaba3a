import { describe, expect, it } from 'vitest';
import ar from '../../i18n/ar.json';
import en from '../../i18n/en.json';
import he from '../../i18n/he.json';

/** A missing item the server names (server/src/issuing/malafat-brand.ts `MissingItem.item`) needs a label in every portal language, or the list shows the raw key. */
const ITEMS = ['firmName', 'address', 'contact', 'vatId', 'dealerType', 'numbering', 'footer', 'taxIdentity'];

describe('the missing-item labels', () => {
  for (const [name, bundle] of [['en', en], ['ar', ar], ['he', he]] as const) {
    it(`${name} labels every item the server can name`, () => {
      const labels = (bundle as { hosted: { malafat: { item: Record<string, string> } } }).hosted.malafat.item;
      for (const item of ITEMS) expect(labels[item], item).toEqual(expect.any(String));
    });
  }
});
