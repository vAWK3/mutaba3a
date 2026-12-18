/**
 * MUT-2224 (server MUT-2012): the public paper page speaks the visitor's browser language (Arabic first), like the
 * statement link's page. Three short lines of copy; drafts until the MUT-2226 copy deck is approved.
 */
export type PaperLinkLanguage = 'ar' | 'he' | 'en';

export interface PaperLinkCopy {
  dir: 'rtl' | 'ltr';
  download: string;
  downloading: string;
  offTitle: string;
  failed: string;
  retry: string;
  loading: string;
  made: string;
}

export const PAPER_LINK_COPY: Readonly<Record<PaperLinkLanguage, PaperLinkCopy>> = {
  ar: { dir: 'rtl', download: 'تنزيل', downloading: 'يُفتح الملف…', offTitle: 'انتهى هذا الرابط', failed: 'تعذّر فتح الملف.', retry: 'حاول مجدداً', loading: 'يُحمّل…', made: 'عبر MTB3A' },
  he: { dir: 'rtl', download: 'הורדה', downloading: 'הקובץ נפתח…', offTitle: 'הקישור הזה הסתיים', failed: 'לא ניתן לפתוח את הקובץ.', retry: 'נסו שוב', loading: 'טוען…', made: 'באמצעות MTB3A' },
  en: { dir: 'ltr', download: 'Download', downloading: 'Opening the file…', offTitle: 'This link has ended', failed: 'Could not open the file.', retry: 'Try again', loading: 'Loading…', made: 'Via MTB3A' },
};
