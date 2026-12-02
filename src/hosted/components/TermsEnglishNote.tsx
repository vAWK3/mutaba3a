import { useLanguage } from '../../lib/i18n/core';

/**
 * MUT-686 (D10, D16): the one Hebrew line under a terms link. The terms themselves are English; a Hebrew reader is told so.
 * Never shown in Arabic or English. The dictionary key is empty in ar and en (the parity test excludes it by name);
 * until he.json carries the sentence (MUT-1033) the constant below is shown, so the note is never blank.
 */
export const TERMS_ENGLISH_ONLY_NOTE_HE = 'תנאי השירות זמינים באנגלית בלבד.';

export function TermsEnglishNote() {
  const { language, t } = useLanguage();
  if (language !== 'he') return null;
  const note = t('hosted.terms.englishOnly').trim() || TERMS_ENGLISH_ONLY_NOTE_HE;
  return (
    <span className="hp-field-hint hp-terms-note" lang="he" style={{ display: 'block' }}>
      {note}
    </span>
  );
}
