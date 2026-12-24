import { useQueryClient } from '@tanstack/react-query';
import { useT } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { ElsewhereSwitchRow } from '../../components/ElsewhereSwitchRow';
import { RowGroup, RowNavLink } from '../../components/YouRows';
import { useCopiesMayShow } from '../../data/invoiceCopiesQueries';
import { issuesElsewhere } from '../../data/issuingQueries';
import { useUpdateProfile } from '../../data/profileQueries';
import { usePortalNav } from '../../session/features';
import { ME_KEY, useWritableFor } from '../../session/me';

/**
 * MUT-1296 (ADR-457): «I issue my invoices in another program», the first group of a Business profile's invoicing setup;
 * MUT-1297 adds the copies address's row under the switch while it is on.
 * Owners and co-owners turn it; anyone else sees its state, inert. The answer replaces the profile in `/v1/me`, so
 * every Issue surface reacts at once. While saving the switch shows the asked value; a failure (a stale version
 * included) keeps the server's value, says so in place and reads `/v1/me` again.
 */
export function IssuesElsewhereSection({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const queryClient = useQueryClient();
  const writable = useWritableFor(profile) && profile.owned === true;
  const update = useUpdateProfile(profile.id);
  const saved = issuesElsewhere(profile);
  const copies = useCopiesMayShow(profile);
  // MUT-2539: with the sidebar the address lives on Business
  const nav = usePortalNav();
  const on = update.isPending && update.variables ? update.variables.body.issuesInvoicesElsewhere === true : saved;
  const toggle = () => update.mutate({ body: { issuesInvoicesElsewhere: !saved }, version: profile.version }, { onError: () => void queryClient.invalidateQueries({ queryKey: ME_KEY }) });
  return (
    <RowGroup label={t('hosted.invoicing.elsewhere.section')}>
      <ElsewhereSwitchRow source="settings" on={on} busy={update.isPending} inert={!writable} onToggle={toggle} />
      {/* MUT-1297: the copies address, while the switch is on; it opens on Income › Invoices with its drawer. */}
      {saved && copies && <RowNavLink label={t('hosted.invoiceCopies.title')} to={`/p/${profile.id}/${nav ? 'business' : 'owed/invoices'}`} search={{ copies: 1 }} />}
      {update.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.invoicing.elsewhere.failed')}
        </p>
      )}
    </RowGroup>
  );
}
