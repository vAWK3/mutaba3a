import { EmailInIcon, FileIcon, ScanIcon, UploadIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { useCopiesMayShow, useInvoiceCopies } from '../../data/invoiceCopiesQueries';
import { CopyField } from '../CopyField';
import './documentFirst.css';

/**
 * MUT-1652 (MUT-1650 D9): Income › To attach's ways to bring in an invoice made in another system: scan, photo, file or
 * PDF, forward by email. Titles only (minimal copy). The email way shows the profile's invoice-copies address with Copy
 * where the profile has one and it is on (MUT-1297). Scan uses Basel's `scan` icon from the set.
 */
export function WaysToAttach({ profile }: { profile: HostedProfile }) {
  const { t } = useLanguage();
  const copies = useInvoiceCopies(profile.id, useCopiesMayShow(profile));
  const address = copies.data?.enabled ? copies.data.address : null;
  const ways = [
    { key: 'scan', Icon: ScanIcon },
    { key: 'photo', Icon: UploadIcon },
    { key: 'file', Icon: FileIcon },
    { key: 'email', Icon: EmailInIcon },
  ] as const;
  return (
    <div className="hp-attach-ways" data-testid="ways-to-attach">
      <ul className="hp-attach-ways-list" aria-label={t('hosted.documentFirst.ways.label')}>
        {ways.map(({ key, Icon }) => (
          <li key={key} className="hp-attach-way">
            <Icon size={20} />
            <span>{t(`hosted.documentFirst.ways.${key}`)}</span>
          </li>
        ))}
      </ul>
      {address && <CopyField label={t('hosted.emailIn.addressLabel')} value={address} />}
    </div>
  );
}
