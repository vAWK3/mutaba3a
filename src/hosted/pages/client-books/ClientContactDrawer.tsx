import { useLanguage } from '../../../lib/i18n/core';
import type { AccountantClientWithStats } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { PhoneForm } from '../../components/PhoneForm';
import { useSetClientContactPhone } from '../../data/clientBooksQueries';
import type { DeskRow } from './deskRules';
import { useShownName } from '../../data/businessName';

/**
 * MUT-762 (desk v2): one client's contact, on `?contact=`. The email is read-only. The phone is the client's own when
 * they set one (read-only, labelled as theirs); otherwise the accountant's own note, saved or cleared here and seen by
 * nobody else. On a phone-width desk this is where a row's contact opens.
 */
export function ClientContactDrawer({ row, onClose }: { row: DeskRow; onClose: () => void }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const client = row.client as AccountantClientWithStats;
  const save = useSetClientContactPhone();
  const email = client.ownerEmail ?? row.email;
  return (
    <Drawer title={t('hosted.desk.contact.title')} onClose={onClose} closeLabel={t('common.close')}>
      <p>
        <strong dir="auto">{bizName(row)}</strong>
        {row.ownerName && row.ownerName !== row.name && (
          <>
            <br />
            <bdi dir="auto">{row.ownerName}</bdi>
          </>
        )}
      </p>
      <p>
        <span className="hp-muted">{t('hosted.desk.contact.email')}</span>
        <br />
        {email ? <bdi dir="ltr">{email}</bdi> : <span className="hp-muted">{t('hosted.desk.contact.noEmail')}</span>}
      </p>
      {client.ownerPhone ? (
        <p>
          <span className="hp-muted">{t('hosted.desk.contact.ownPhone')}</span>
          <br />
          <bdi dir="ltr">{client.ownerPhone}</bdi>
        </p>
      ) : (
        <PhoneForm
          initial={client.contactPhone ?? null}
          onSave={async (contactPhone) => {
            await save.mutateAsync({ profileId: client.profileId, contactPhone });
            onClose();
          }}
        />
      )}
    </Drawer>
  );
}
