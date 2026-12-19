import { useState } from 'react';
import { ChevronIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { showsPayMethods, summaryKinds } from '../../data/payMethodRules';
import { usePayMethods } from '../../data/payMethodQueries';
import { useMe } from '../../session/me';
import { Drawer } from '../Drawer';
import { PayMethodsPane } from './PayMethodsPane';
import './payMethods.css';

/** MUT-2277: the pane in a drawer, opened from Business details' "Ways to pay" row. */
export function PayMethodsDrawer({ profile, onClose }: { profile: HostedProfile; onClose: () => void }) {
  const { t } = useLanguage();
  return (
    <Drawer title={t('hosted.payMethods.title')} onClose={onClose} closeLabel={t('common.close')}>
      <PayMethodsPane profile={profile} />
    </Drawer>
  );
}

/**
 * MUT-2277 (pick B): Business details holds one row, "Ways to pay · Bank transfer · Phone ›", which opens the drawer.
 * It shows only while the ways exist for this profile (flag on, a business): the read answers 404 otherwise.
 */
export function WaysToPayRow({ profile }: { profile: HostedProfile }) {
  const { t } = useLanguage();
  const features = useMe().user.features;
  const list = usePayMethods(profile.id, showsPayMethods(profile, features));
  const [open, setOpen] = useState(false);
  if (!list.isSuccess) return null;
  const kinds = summaryKinds(list.data);
  return (
    <>
      <button type="button" className="hp-ways-row" onClick={() => setOpen(true)} data-testid="ways-to-pay-row">
        <span>
          {t('hosted.payMethods.title')}
          <br />
          <small>{kinds.length > 0 ? kinds.map((kind) => t(`hosted.payMethods.kind.${kind}`)).join(' · ') : t('hosted.payMethods.none')}</small>
        </span>
        <ChevronIcon className="hp-ways-chevron" />
      </button>
      {open && <PayMethodsDrawer profile={profile} onClose={() => setOpen(false)} />}
    </>
  );
}
