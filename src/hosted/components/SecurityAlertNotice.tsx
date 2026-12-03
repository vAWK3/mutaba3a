import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getLocale, useLanguage } from '../../lib/i18n/core';
import { api, type Schemas } from '../api/client';
import { ME_KEY, useMe } from '../session/me';
import { useAccountDrawers } from '../shell/AccountDrawers';
import { AlertIcon } from './Icons';

type SecurityAlert = Schemas['SecurityAlert'];

/** The kinds this portal has a line for; a kind a newer server adds is not shown (MUT-1151 schema: plain string). */
const KNOWN = new Set(['locked_out', 'two_factor_failed', 'new_device', 'two_factor_off', 'two_factor_reset', 'tax_authority_connected', 'tax_authority_disconnected', 'tax_authority_refresh_refused']);

/**
 * MUT-1152 (MUT-1151, ADR-420; SHAAM security appendix §20): the newest unseen security alert from Me, first among the
 * home notices. No new layout: the page-notice banner in its warning tone (DESIGN.md "The banner slot"). One line, what
 * happened and when; "Change password" opens the drawer, "It was me" marks every shown alert seen on every device.
 */
export function SecurityAlertNotice() {
  const me = useMe();
  const alerts = (me.securityAlerts ?? []).filter((a) => KNOWN.has(a.kind));
  const newest = alerts[0];
  return newest ? <Notice key={newest.id} alert={newest} through={newest.at} /> : null;
}

function Notice({ alert, through }: { alert: SecurityAlert; through: string }) {
  const { t, language } = useLanguage();
  const { open: openChangePassword } = useAccountDrawers();
  const queryClient = useQueryClient();
  const [gone, setGone] = useState(false);
  const seen = useMutation({
    mutationFn: () => api.securityAlertsSeen(through),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ME_KEY }),
    onError: () => setGone(false),
  });
  if (gone) return null;

  const at = new Date(alert.at);
  const locale = getLocale(language);
  const when = `${at.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ${at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`;
  const line = t(`hosted.securityAlert.${alert.kind}`, {
    device: alert.device ?? t('hosted.securityAlert.unnamedDevice'),
    profile: alert.profileName ?? t('hosted.securityAlert.unnamedProfile'),
    when,
  });

  return (
    <div className="hp-banner hp-banner-warning" role="alert">
      <AlertIcon />
      <span>
        {line}{' '}
        <button type="button" className="hp-link-button" onClick={openChangePassword}>
          {t('hosted.securityAlert.changePassword')}
        </button>{' '}
        <button
          type="button"
          className="hp-link-button"
          onClick={() => {
            setGone(true);
            seen.mutate();
          }}
        >
          {t('hosted.securityAlert.itWasMe')}
        </button>
      </span>
    </div>
  );
}
