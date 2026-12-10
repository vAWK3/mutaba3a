import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { OperatorAccount } from '../../api/client';
import { QueryView, Skeleton } from '../../components/QueryView';
import { RowGroup, RowNavLink } from '../../components/YouRows';
import { useOperatorAccount } from '../../data/operatorQueries';
import { useSaveSupportName, useSupportName } from '../../data/operatorSupportQueries';
import { useStepUpUntil } from '../../operator/OperatorStepUp';
import { agoText, clockText, dayText } from '../../operator/time';
import { useMe } from '../../session/me';
import { OperatorFeaturesSection } from './OperatorFeaturesSection';

const SKELETON_ROWS = 4;

/**
 * MUT-527 (Basel 2026-10-31): the console's own settings tab. That you're an operator and since when; your passkeys,
 * with the way to manage them (a deep link to You › Account › Passkeys: the passkey screens live there, not here);
 * whether this session is confirmed with your passkey and until when; and your own feature switches, the same rows
 * as on your account page, behind the same step-up (the E10 amendment).
 */
export function OperatorYouPage() {
  const userId = useMe().user.id;
  const query = useOperatorAccount(userId);
  return (
    <QueryView queries={[query]} data={query.data} loading={<Skeleton rows={SKELETON_ROWS} />}>
      {(view) => <YouSettings account={view.account} stepUpUntil={view.stepUpUntil} />}
    </QueryView>
  );
}

function YouSettings({ account, stepUpUntil }: { account: OperatorAccount; stepUpUntil: string | null }) {
  const t = useT();
  const tp = useTp();
  const { language } = useLanguage();
  const now = new Date();
  const until = useStepUpUntil(stepUpUntil);
  const confirmedUntil = until !== null && Date.parse(until) > now.getTime() ? until : null;
  const confirmed = confirmedUntil !== null;
  const passkeyUse = account.passkeyLastUsedAt ? t('hosted.operator.you.lastUsed', { time: agoText(account.passkeyLastUsedAt, now, language) }) : t('hosted.operator.you.neverUsed');
  return (
    <div className="hp-operator-account">
      <RowGroup label={t('hosted.operator.you.title')}>
        <StaticRow
          label={account.operatorSince ? t('hosted.operator.you.operatorSince', { date: dayText(account.operatorSince, language) }) : t('hosted.operator.you.operator')}
        />
      </RowGroup>
      <RowGroup label={t('hosted.operator.you.passkeys')}>
        <StaticRow
          label={account.passkeyCount > 0 ? tp('hosted.operator.you.passkeyCount', account.passkeyCount) : t('hosted.operator.you.noPasskeys')}
          sub={account.passkeyCount > 0 ? passkeyUse : undefined}
        />
        <RowNavLink label={t('hosted.operator.you.managePasskeys')} to="/settings/security" search={{ passkeys: true }} />
      </RowGroup>
      <RowGroup label={t('hosted.operator.you.confirmation')}>
        <div data-step-up={confirmed ? 'confirmed' : 'not-confirmed'}>
          <StaticRow
            label={confirmedUntil ? t('hosted.operator.you.confirmedUntil', { time: clockText(confirmedUntil, language) }) : t('hosted.operator.you.notConfirmed')}
          />
        </div>
      </RowGroup>
      <OperatorFeaturesSection account={account} stepUpUntil={stepUpUntil} label={t('hosted.operator.you.yourFeatures')} />
      <SupportNameGroup />
    </div>
  );
}

/** A row that states something (no action), in the You rows' look. */
function StaticRow({ label, sub }: { label: ReactNode; sub?: ReactNode }) {
  return (
    <div className="hp-you-row hp-operator-static">
      <span className="hp-you-row-text">
        <span className="hp-you-row-label">{label}</span>
        {sub && <small>{sub}</small>}
      </span>
    </div>
  );
}

/**
 * MUT-1385 (S1d, AC5): the name people see on your support replies when the desk names staff (Desk settings › Name on
 * replies); empty = your first or full name. Under the team name (the default) nobody sees it, and the console still does.
 */
function SupportNameGroup() {
  const t = useT();
  const name = useSupportName();
  if (!name.data) return null;
  return (
    <RowGroup label={t('hosted.operator.support.yourName')}>
      <SupportNameForm initial={name.data.supportName ?? ''} />
    </RowGroup>
  );
}

function SupportNameForm({ initial }: { initial: string }) {
  const t = useT();
  const save = useSaveSupportName();
  const [value, setValue] = useState(initial);
  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(value.trim() || null);
  }
  return (
    <form className="hp-operator-support-name" onSubmit={submit}>
      <Input id="operator-support-name" label={t('hosted.operator.support.yourName')} value={value} maxLength={80} dir="auto" onChange={(e) => setValue(e.target.value)} />
      <Button type="submit" variant="secondary" size="sm" disabled={save.isPending || value.trim() === initial.trim()}>
        {t('hosted.operator.support.yourNameSave')}
      </Button>
      {save.isError && (
        <span className="hp-field-error" role="alert">
          {t('hosted.operator.support.notSaved')}
        </span>
      )}
    </form>
  );
}
