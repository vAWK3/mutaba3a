import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import type { AccountantClientWithStats, ClientTaxIdentity } from '../../api/client';
import { trackClientDrawerOpened, trackValueCopied, type CopiedField } from '../../analytics/clientIdentityAnalytics';
import { CopyValueButton } from '../../components/CopyValueButton';
import { ClientConversationRow } from '../../conversations/ClientConversationRow';
import { Drawer } from '../../components/Drawer';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useClientIdentity, useMarkClientIdentitySeen, useRevealClientId } from '../../data/clientIdentityQueries';
import { maskedId } from '../../data/taxIdentityRules';
import { useOnline } from '../../data/useOnline';
import type { DeskRow } from './deskRules';
import { ManagerPicker } from './ManagerPicker';
import { useShownName } from '../../data/businessName';

/** MUT-1552: an office member's drawer names the manager; a partner changes it. */
interface ManagerProps {
  choices: ReadonlyArray<{ userId: string; name: string }>;
  canEdit: boolean;
}

/**
 * MUT-1412 (epic MUT-1400, ADR-474 F3): one client's key facts, on `?client=<profileId>`: names, number, type, income tax
 * track, ID / company number, withholding file, VAT file, phone and email, each with Copy, and one button, Full details,
 * which is the one place to edit. A field the client changed since the accountant last opened them carries «Changed by
 * client». Opening it tells the server the accountant has seen the changes (which also audits the open, once a day).
 * Nothing here asks the accountant to approve or confirm anything.
 */
export function ClientDrawer({ row, onClose, manager }: { row: DeskRow; onClose: () => void; manager?: ManagerProps | null }) {
  const bizName = useShownName();
  const t = useT();
  const client = row.client as AccountantClientWithStats;
  const identity = useClientIdentity(client.profileId);
  return (
    <Drawer title={bizName(row)} onClose={onClose} closeLabel={t('common.close')} footer={<Footer profileId={client.profileId} />}>
      <ClientConversationRow profileId={client.profileId} />
      <QueryView queries={[identity]} data={identity.data} loading={<Skeleton rows={4} />}>
        {(data) => <Loaded client={client} identity={data} manager={manager ?? null} />}
      </QueryView>
    </Drawer>
  );
}

function Footer({ profileId }: { profileId: string }) {
  const t = useT();
  return (
    <div className="drawer-footer-right">
      <Link to="/client-books/$profileId/details" params={{ profileId }} className="btn btn-primary btn-md" data-testid="client-full-details">
        {t('hosted.desk.identity.fullDetails')}
      </Link>
    </div>
  );
}

interface FactProps {
  label: string;
  value: string | null;
  /** Telemetry name of the field when it has a Copy. */
  field?: CopiedField;
  changed?: boolean;
  read?: () => Promise<string | null>;
  copyDisabled?: boolean;
  ltr?: boolean;
}

function Fact({ label, value, field, changed, read, copyDisabled, ltr = true }: FactProps) {
  const t = useT();
  return (
    <div className="hp-client-fact">
      <dt>{label}</dt>
      <dd>
        {value && ltr ? (
          <bdi dir="ltr" className="hp-number">
            {value}
          </bdi>
        ) : value ? (
          <bdi dir="auto" className="hp-number">
            {value}
          </bdi>
        ) : (
          <span className="hp-muted">—</span>
        )}
        {changed && (
          <span className="hp-changed-mark" data-testid={`client-changed-${field ?? label}`}>
            {t('hosted.desk.identity.changedByClient')}
          </span>
        )}
        {value && field && <CopyValueButton label={t('hosted.desk.identity.copyAria', { field: label })} read={read ?? (() => value)} disabled={copyDisabled} onCopied={() => trackValueCopied(field)} />}
      </dd>
    </div>
  );
}

function Loaded({ client, identity, manager }: { client: AccountantClientWithStats; identity: ClientTaxIdentity; manager: ManagerProps | null }) {
  const t = useT();
  const online = useOnline();
  const seen = useMarkClientIdentitySeen(client.profileId);
  const reveal = useRevealClientId(client.profileId);
  // What was marked when the drawer opened stays on screen until it closes; the server clears it for the next read.
  const [changed] = useState<ReadonlySet<string>>(() => new Set(identity.changedByClient));
  const told = useRef(false);
  useEffect(() => {
    if (told.current) return;
    told.current = true;
    trackClientDrawerOpened();
    seen.mutate();
  }, [seen]);

  const phone = client.ownerPhone ?? client.contactPhone ?? null;
  const email = client.ownerEmail ?? null;
  const type = identity.businessType ? t(`hosted.taxIdentity.types.${identity.businessType}`) : null;
  const track = identity.incomeTaxTrack ? t(`hosted.taxIdentity.track.${identity.incomeTaxTrack}`) : null;
    const has = (field: string) => changed.has(field);

  return (
    <dl className="hp-client-facts" data-testid="client-drawer">
      <Fact label={t('hosted.taxIdentity.legalName')} value={identity.legalName} changed={has('legalName')} ltr={false} />
      <Fact label={t('hosted.taxIdentity.tradeName')} value={identity.tradeName ?? null} ltr={false} />
      <Fact label={t('hosted.desk.identity.number')} value={client.clientNumber != null ? String(client.clientNumber) : null} />
      <Fact label={t('hosted.taxIdentity.type')} value={type} changed={has('businessType')} ltr={false} />
      <Fact label={t('hosted.taxIdentity.activity.label')} value={identity.activity ? t(`hosted.taxIdentity.activity.${identity.activity}`) : null} changed={has('activity')} ltr={false} />
      <Fact label={t('hosted.taxIdentity.track.title')} value={track} changed={has('incomeTaxTrack')} ltr={false} />
      <Fact label={t('hosted.taxIdentity.companyNumber')} value={identity.companyNumber} field="company_number" changed={has('companyNumber')} />
      <Fact
        label={t('hosted.taxIdentity.idNumber')}
        value={identity.idNumber ? maskedId(identity.idNumber.last4) : null}
        field="id_number"
        changed={has('idNumber')}
        read={() => reveal.mutateAsync()}
        copyDisabled={!online}
      />
      <Fact label={t('hosted.taxIdentity.withholdingFile')} value={identity.withholdingFileNumber} field="withholding_file" changed={has('withholdingFileNumber')} />
      <Fact label={t('hosted.taxIdentity.vatFile')} value={identity.vatFileNumber} field="vat_file" changed={has('vatFileNumber')} />
      {manager && <ManagerPicker profileId={client.profileId} managerUserId={client.managerUserId} choices={manager.choices} canEdit={manager.canEdit} />}
      <Fact label={t('hosted.desk.contact.title')} value={phone} field="phone" />
      <Fact label={t('hosted.desk.contact.email')} value={email} field="email" />
    </dl>
  );
}

