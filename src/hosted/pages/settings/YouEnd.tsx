import { DeleteIcon, LogoutIcon } from '../../../components/icons/generated';
import { useT } from '../../../lib/i18n/core';
import { RowIcon } from '../../components/RowIcon';
import { RowButton, RowGroup } from '../../components/YouRows';
import { useSignOut } from '../../session/useSignOut';
import { useAccountDrawers } from '../../shell/AccountDrawers';

/**
 * You › Account › Sign out or close (the second screen of the Account part): Sign out and Close my account, kept off
 * the Account part so neither reads as an everyday action. The part's tabs above still say where it is.
 */
export function YouEnd() {
  const t = useT();
  const drawers = useAccountDrawers();
  const { signOut, signingOut } = useSignOut();
  return (
    <>
      <RowGroup>
        <RowButton label={t('hosted.auth.signOut')} lead={<RowIcon icon={LogoutIcon} />} disabled={signingOut} onClick={() => void signOut()} />
      </RowGroup>
      <RowGroup>
        <RowButton tone="danger" lead={<RowIcon icon={DeleteIcon} />} label={t('hosted.closeAccount.menu')} sub={t('hosted.closeAccount.rowSub')} onClick={drawers.openCloseAccount} />
      </RowGroup>
    </>
  );
}
