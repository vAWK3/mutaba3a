import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { api, type OperatorAccount, type OperatorProvisioningApproval } from '../../api/client';
import { Skeleton } from '../../components/QueryView';
import { RowButton, RowGroup, RowSwitch } from '../../components/YouRows';
import { operatorProvisioningKey, useOperatorProvisioning } from '../../data/operatorQueries';
import { OperatorConfirm, StepUpFailureBanner, useOperatorRun } from '../../operator/OperatorStepUp';
import { isolated } from '../../operator/text';

/**
 * Operator › Accounts › one account: whether the person (an accountant) may create customer accounts, and their two
 * daily limits (design operator-accountant-approval, wireframes 1–9). The server holds the rules (MUT-764): approving
 * is a full replace with the limits, withdrawing keeps them, and every change is audited on the person's own profile.
 *
 * Approving acts at once (the passkey sheet opens only when the step-up has lapsed); withdrawing takes something
 * away, so it confirms in the row first. A limit is a whole number from 1 to 1000; blank is the default. The
 * operator's own account shows the switch but does not toggle (the server's E10 rule for the console).
 */
const LIMIT_MIN = 1;
const LIMIT_MAX = 1000;

type LimitKey = 'createLimitPerDay' | 'lookupLimitPerDay';

/** A blank box is the default (null); anything else must be a whole number from 1 to 1000. `undefined` = invalid. */
function parseLimit(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return undefined;
  // A request count, not an amount: the portal's no-Number rule is about money.
  // eslint-disable-next-line no-restricted-syntax
  const value = Number.parseInt(trimmed, 10);
  return value >= LIMIT_MIN && value <= LIMIT_MAX ? value : undefined;
}

export function OperatorProvisioningSection({ account, stepUpUntil, own }: { account: OperatorAccount; stepUpUntil: string | null; own: boolean }) {
  const t = useT();
  const query = useOperatorProvisioning(account.id);
  return (
    <RowGroup label={t('hosted.operator.provisioning.title')}>
      {query.data ? <Rows approval={query.data} account={account} stepUpUntil={stepUpUntil} own={own} /> : query.isError ? <p className="hp-you-row hp-you-row--note">{t('hosted.operator.failed')}</p> : <Skeleton rows={2} />}
    </RowGroup>
  );
}

function Rows({ approval, account, stepUpUntil, own }: { approval: OperatorProvisioningApproval; account: OperatorAccount; stepUpUntil: string | null; own: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const run = useOperatorRun(stepUpUntil);
  const [confirmingWithdraw, setConfirmingWithdraw] = useState(false);
  const [editing, setEditing] = useState<LimitKey | null>(null);

  const keep = (next: OperatorProvisioningApproval) => queryClient.setQueryData(operatorProvisioningKey(account.id), next);

  /** One write; resolves true when it went through (a lapsed step-up or a failure leaves the row as it was). */
  async function save(action: () => Promise<OperatorProvisioningApproval>): Promise<boolean> {
    try {
      const next = await run.run(action);
      if (!next) return false;
      keep(next);
      return true;
    } catch {
      run.setFailure('failed');
      return false;
    }
  }

  const approve = (limits: { createLimitPerDay: number | null; lookupLimitPerDay: number | null }) => save(() => api.approveOperatorProvisioning(account.id, limits));

  if (confirmingWithdraw) {
    return (
      <div className="hp-operator-confirm">
        <OperatorConfirm
          text={t('hosted.operator.provisioning.withdrawQ', { email: isolated(account.email) })}
          labels={{ plain: t('hosted.operator.provisioning.withdraw'), passkey: t('hosted.operator.provisioning.withdrawWithPasskey') }}
          variant="danger"
          run={run}
          onConfirm={() => void save(() => api.withdrawOperatorProvisioning(account.id)).then((done) => done && setConfirmingWithdraw(false))}
          onCancel={() => {
            run.clear();
            setConfirmingWithdraw(false);
          }}
        />
      </div>
    );
  }

  const sub = approval.enabled
    ? t('hosted.operator.provisioning.today', {
        created: approval.createdToday,
        createLimit: approval.createLimitPerDay ?? approval.defaults.createLimitPerDay,
        lookups: approval.lookupsToday,
        lookupLimit: approval.lookupLimitPerDay ?? approval.defaults.lookupLimitPerDay,
      })
    : t('hosted.operator.provisioning.notApproved');

  return (
    <>
      <RowSwitch
        label={t('hosted.operator.provisioning.approve')}
        sub={sub}
        on={approval.enabled}
        busy={run.busy}
        inert={own}
        onToggle={() => (approval.enabled ? setConfirmingWithdraw(true) : void approve({ createLimitPerDay: approval.createLimitPerDay, lookupLimitPerDay: approval.lookupLimitPerDay }))}
      />
      {run.failure && editing === null && <StepUpFailureBanner failure={run.failure} error={run.failureError} />}
      {approval.enabled && (['createLimitPerDay', 'lookupLimitPerDay'] as const).map((key) =>
        editing === key ? (
          <LimitEditor
            key={key}
            limit={key}
            current={approval[key]}
            busy={run.busy}
            failure={run.failure && <StepUpFailureBanner failure={run.failure} error={run.failureError} />}
            onCancel={() => {
              run.clear();
              setEditing(null);
            }}
            onSave={(value) => void approve({ createLimitPerDay: approval.createLimitPerDay, lookupLimitPerDay: approval.lookupLimitPerDay, [key]: value }).then((done) => done && setEditing(null))}
          />
        ) : (
          <RowButton
            key={key}
            label={t(`hosted.operator.provisioning.${key === 'createLimitPerDay' ? 'createLimit' : 'lookupLimit'}`)}
            onClick={() => setEditing(key)}
            tail={
              <span className="hp-you-row-value">
                {approval[key] === null ? t('hosted.operator.provisioning.defaultValue', { count: approval.defaults[key] }) : approval[key]}
                <span className="hp-you-row-edit"> · {t('hosted.operator.provisioning.edit')}</span>
              </span>
            }
          />
        ),
      )}
    </>
  );
}

function LimitEditor({ limit, current, busy, failure, onSave, onCancel }: { limit: LimitKey; current: number | null; busy: boolean; failure: ReactNode; onSave: (value: number | null) => void; onCancel: () => void }) {
  const t = useT();
  const label = t(`hosted.operator.provisioning.${limit === 'createLimitPerDay' ? 'createLimit' : 'lookupLimit'}`);
  const [text, setText] = useState(current === null ? '' : String(current));
  const [invalid, setInvalid] = useState(false);
  return (
    <form
      className="hp-operator-confirm hp-operator-limit"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const value = parseLimit(text);
        if (value === undefined) setInvalid(true);
        else onSave(value);
      }}
    >
      <div className="hp-field">
        <label htmlFor={`limit-${limit}`}>{label}</label>
        <input
          id={`limit-${limit}`}
          className="input"
          type="number"
          inputMode="numeric"
          min={LIMIT_MIN}
          max={LIMIT_MAX}
          value={text}
          aria-invalid={invalid}
          aria-describedby={`limit-${limit}-note`}
          autoFocus
          onChange={(event) => {
            setText(event.target.value);
            setInvalid(false);
          }}
        />
        <p id={`limit-${limit}-note`} className={invalid ? 'hp-field-error' : 'hp-field-hint'} role={invalid ? 'alert' : undefined}>
          {invalid ? t('hosted.operator.provisioning.invalid') : t('hosted.operator.provisioning.hint')}
        </p>
      </div>
      {failure}
      <span className="hp-passkey-actions">
        <Button type="submit" size="sm" isLoading={busy}>
          {t('hosted.operator.provisioning.save')}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </span>
    </form>
  );
}
