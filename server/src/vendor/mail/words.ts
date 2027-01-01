import type { Locale } from '../brand/index.js';

/** The design's own words, as approved (docs/bar-357/legal-wording.md). Every other word is the sender's. */
export interface MailWords {
  maker: string;
  by: string;
  signature(app: string): string;
  addedBy(name: string): string;
  privacy: string;
  stop: string;
  report: string;
  ad: string;
}

export const WORDS: Record<Locale, MailWords> = {
  ar: { maker: 'برمجيات', by: 'من برمجيات', signature: (app) => `${app} من برمجيات`, addedBy: (n) => `أُضيف هذا العنوان بطلب من ${n}`, privacy: 'الخصوصية', stop: 'لا أريد هذه الرسائل', report: 'إبلاغ عن الطلب', ad: 'إعلان' },
  en: { maker: 'Barmajiyat', by: 'by Barmajiyat', signature: (app) => `${app} by Barmajiyat`, addedBy: (n) => `${n} added this address`, privacy: 'Privacy', stop: 'Stop these emails', report: 'Report this request', ad: 'Ad' },
  he: { maker: 'Barmajiyat', by: 'מבית Barmajiyat', signature: (app) => `${app} מבית Barmajiyat`, addedBy: (n) => `הכתובת נוספה על ידי ${n}`, privacy: 'פרטיות', stop: 'הפסקת המיילים האלה', report: 'דיווח על הבקשה', ad: 'פרסומת' },
};

export const COMPANY = 'Barmajiyat Ltd · 65 London Wall, London, UK';
export const CONTACT = 'salam@brmajiyat.com';
/** Served by `apps/id` from its `public/` folder; `scripts/assets.mjs` draws them. */
export const ASSETS = 'https://id.brmajiyat.com/mail/v1/';
