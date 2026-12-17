import { useT } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { RowGroup, RowSwitch } from '../../components/YouRows';
import { documentTypeSettingsOf, useSetDocumentType } from '../../data/documentTypes';
import { useIssuingRules } from '../../data/issuingRules';
import { useWritableFor } from '../../session/me';

/**
 * MUT-2171 (epic MUT-2133, ADR-639): «Document types», one switch per switchable type (today only delivery notes) in
 * Profile settings › Invoicing. The value is the server's `enabled` (its own reading until the owner touches it); the
 * owner only turns it, everyone else sees it inert. While saving the switch shows the asked value; a failure returns the
 * server's value and says so in place. No rows (the feature is off) renders nothing.
 */
export function DocumentTypesSection({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const rules = useIssuingRules(profile.id);
  const writable = useWritableFor(profile) && profile.owned === true;
  const set = useSetDocumentType(profile.id);
  const rows = documentTypeSettingsOf(rules.data?.rules);
  if (rows.length === 0) return null;
  return (
    <RowGroup label={t('hosted.documentTypes.section')}>
      {rows.map((row) => {
        const asked = set.isPending && set.variables?.type === row.type ? set.variables.on : row.enabled;
        return (
          <RowSwitch
            key={row.type}
            label={t(`hosted.documentTypes.${row.type}`)}
            on={asked}
            busy={set.isPending}
            inert={!writable}
            onToggle={() => set.mutate({ type: 'DELIVERY_NOTE', on: !row.enabled, was: row.source })}
          />
        );
      })}
      {set.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.documentTypes.failed')}
        </p>
      )}
    </RowGroup>
  );
}
