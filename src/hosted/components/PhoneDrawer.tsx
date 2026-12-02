import { useQueryClient } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import { api } from '../api/client';
import { ME_KEY, useMe } from '../session/me';
import { Drawer } from './Drawer';
import { PhoneForm } from './PhoneForm';

/** MUT-762: You › Account › Phone (`?phone=true`): the person's own number, which an accountant they share books with sees. */
export function PhoneDrawer({ onClose }: { onClose: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { user } = useMe();
  return (
    <Drawer title={t('hosted.phone.title')} onClose={onClose} closeLabel={t('common.close')}>
      <PhoneForm
        initial={user.phone ?? null}
        onSave={async (phone) => {
          await api.setMyPhone(phone);
          await queryClient.invalidateQueries({ queryKey: ME_KEY });
          onClose();
        }}
      />
    </Drawer>
  );
}
