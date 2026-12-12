import { useLanguage } from '../../../lib/i18n/core';
import { useChequePhoto } from '../../data/chequeQueries';
import './cheques.css';

/**
 * MUT-1827 (ux.md §14.5 AC6): the cheque's photo, small, on its payment's row; it opens the full photo in a new tab.
 * Nothing shows while the cheque has no photo or the link has not arrived (the row never waits for it).
 */
export function ChequeThumb({ profileId, imageFileId }: { profileId: string; imageFileId: string | null | undefined }) {
  const { t } = useLanguage();
  const photo = useChequePhoto(profileId, imageFileId);
  if (!photo.data) return null;
  return (
    <a className="hp-cheque-thumb-link" href={photo.data.url} target="_blank" rel="noopener noreferrer" data-testid="cheque-thumb">
      <img className="hp-cheque-thumb" src={photo.data.url} alt={t('hosted.cheques.photoAlt')} width={56} height={32} />
    </a>
  );
}
