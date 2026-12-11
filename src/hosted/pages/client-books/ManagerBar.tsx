import { useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../components/Toast';
import { useReassignClients } from '../../data/clientManagerQueries';
import type { ManagerScope } from './managerRules';

/**
 * MUT-1552 (epic MUT-1368, ADR-512 d4, wireframe A): above the desk, My clients | All clients, and for a partner one
 * row to move every client one member manages to another (or back to the partners). Staff see only the chips.
 */
interface ManagerBarProps {
  scope: ManagerScope;
  onScope: (scope: ManagerScope) => void;
  /** Partners only: the people a client can move to. */
  reassign: { choices: ReadonlyArray<{ userId: string; name: string }> } | null;
}

const OWNERS = '';

export function ManagerBar({ scope, onScope, reassign }: ManagerBarProps) {
  const { t } = useLanguage();
  return (
    <div className="hp-desk-chips hp-manager-bar" role="group" aria-label={t('hosted.desk.manager.label')} data-testid="manager-bar">
      {(['mine', 'all'] as const).map((key) => (
        <button key={key} type="button" className="hp-chip" aria-pressed={scope === key} onClick={() => onScope(key)}>
          {t(`hosted.desk.manager.${key}`)}
        </button>
      ))}
      {reassign && reassign.choices.length > 1 && <Reassign choices={reassign.choices} />}
    </div>
  );
}

function Reassign({ choices }: { choices: ReadonlyArray<{ userId: string; name: string }> }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const move = useReassignClients();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(choices[0]?.userId ?? '');
  const [to, setTo] = useState(OWNERS);
  if (!open) {
    return (
      <button type="button" className="hp-link-button press" onClick={() => setOpen(true)} data-testid="manager-reassign-open">
        {t('hosted.desk.manager.reassign')}
      </button>
    );
  }
  const apply = () =>
    move.mutate(
      { fromUserId: from, toUserId: to === OWNERS ? null : to },
      {
        onSuccess: (done) => {
          showToast(t('hosted.desk.manager.moved', { count: String(done.moved) }));
          setOpen(false);
        },
        onError: () => showToast(t('hosted.members.failed'), { tone: 'error' }),
      },
    );
  return (
    <span className="hp-manager-reassign" data-testid="manager-reassign">
      <select value={from} aria-label={t('hosted.desk.manager.from')} onChange={(e) => setFrom(e.target.value)}>
        {choices.map((c) => (
          <option key={c.userId} value={c.userId}>
            {c.name}
          </option>
        ))}
      </select>
      <select value={to} aria-label={t('hosted.desk.manager.to')} onChange={(e) => setTo(e.target.value)}>
        <option value={OWNERS}>{t('hosted.desk.manager.partners')}</option>
        {choices
          .filter((c) => c.userId !== from)
          .map((c) => (
            <option key={c.userId} value={c.userId}>
              {c.name}
            </option>
          ))}
      </select>
      <Button type="button" size="sm" disabled={move.isPending || to === from} onClick={apply}>
        {t('hosted.desk.manager.apply')}
      </Button>
    </span>
  );
}
