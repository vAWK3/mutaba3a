import { useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { Switch } from '../../../components/ui/Switch';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, type HostedProfile, type PayMethodInput, type PaymentAccount } from '../../api/client';
import { trackPayMethodsChanged } from '../../analytics/payMethodsAnalytics';
import { usePaymentAccounts } from '../../data/paymentAccountQueries';
import { inputOn, inputsOf, canEditPayMethods, isPayLinkUrl, moved, rowsOf, type PayKind, type WayRow } from '../../data/payMethodRules';
import { usePayMethods, usePutPayMethods } from '../../data/payMethodQueries';
import { bankLabel, isPrinted, transferAccountsOf } from '../../data/transferRules';
import { useOnline } from '../../data/useOnline';
import { profilePagePath } from '../../shell/youRoutes';
import { InPlaceConfirm } from '../InPlaceConfirm';
import { InfoToggleHint } from '../InfoToggleHint';
import { useToast } from '../Toast';
import { PayMethodIcon } from './PayMethodIcon';
import './payMethods.css';

/**
 * MUT-2277 (epic MUT-2274, Basel's pick B, 2026-12-19): the business's ways to pay, one pane for Business details and for
 * Remind's "+ Ways to pay". Six rows in the business's order, each with a switch; every change saves on its own with an
 * Undo toast (a PUT of the set before). Bank transfer shows the account printed on invoices and, the first time it is
 * turned on, an in-place confirm that lists exactly what customers will see. Phone and Office read Business details.
 * Owners and co-owners edit; everyone else reads. The server's 404 (flag off, personal profile) shows nothing.
 */
export function PayMethodsPane({ profile }: { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const online = useOnline();
  const showToast = useToast();
  const list = usePayMethods(profile.id);
  const accounts = usePaymentAccounts(profile.id);
  const put = usePutPayMethods(profile.id);
  const [asking, setAsking] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [linkProblem, setLinkProblem] = useState(false);
  const consented = useRef(false);
  const editable = canEditPayMethods(profile);
  const writes = editable && online;

  if (list.isPending) return <p className="hp-muted" aria-live="polite">{t('common.loading')}</p>;
  if (list.isError) {
    if (list.error instanceof ApiError && list.error.status === 404) return null;
    return (
      <div className="hp-banner hp-banner-error" role="alert">
        <span>{t('hosted.payMethods.loadErr')}</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => void list.refetch()}>
          {t('hosted.remind.retry')}
        </Button>
      </div>
    );
  }

  const data = list.data;
  const rows = rowsOf(data);
  const printed: PaymentAccount | null = transferAccountsOf(accounts.data).find(isPrinted) ?? null;
  const printedId = data.printedAccount?.id ?? printed?.id ?? null;
  const kindName = (kind: PayKind) => t(`hosted.payMethods.kind.${kind}`);

  const save = (methods: PayMethodInput[], toastKey: 'toastOn' | 'toastOff' | 'none', kind?: PayKind) => {
    const before = inputsOf(rows, printedId);
    put.mutate(
      { version: data.version, methods },
      {
        onSuccess: (next) => {
          trackPayMethodsChanged({ scope: 'business', count: next.methods.length, hasBank: next.methods.some((m) => m.kind === 'BANK_TRANSFER') });
          if (toastKey === 'none' || !kind) return;
          showToast(t(`hosted.payMethods.${toastKey}`, { way: kindName(kind) }), {
            tone: 'info',
            motion: 'undo',
            action: { label: t('hosted.remind.undo'), onAction: () => put.mutate({ version: next.version, methods: before }) },
          });
        },
        onError: () => showToast(t('hosted.payMethods.saveErr'), { tone: 'error' }),
      },
    );
  };

  const switchOn = (kind: PayKind) => {
    if (kind === 'PAY_LINK') {
      setLinkOpen(true);
      return;
    }
    if (kind === 'BANK_TRANSFER' && !consented.current) {
      setAsking(true);
      return;
    }
    const input = inputOn(kind, printedId);
    if (input) save([...inputsOf(rows, printedId), input], 'toastOn', kind);
  };

  const switchOff = (kind: PayKind) => {
    if (kind === 'PAY_LINK') {
      setLinkOpen(false);
      setLinkText('');
      setLinkProblem(false);
    }
    const remaining = rows.map((row) => (row.kind === kind ? { ...row, method: null } : row));
    save(inputsOf(remaining, printedId), 'toastOff', kind);
  };

  const confirmBank = () => {
    consented.current = true;
    setAsking(false);
    const input = inputOn('BANK_TRANSFER', printedId);
    if (input) save([...inputsOf(rows, printedId), input], 'toastOn', 'BANK_TRANSFER');
  };

  const saveLink = () => {
    if (!isPayLinkUrl(linkText)) {
      setLinkProblem(true);
      return;
    }
    setLinkProblem(false);
    const input = inputOn('PAY_LINK', printedId, { url: linkText });
    if (input) {
      setLinkOpen(false);
      save([...inputsOf(rows, printedId), input], 'toastOn', 'PAY_LINK');
    }
  };

  const reorder = (index: number, step: -1 | 1) => save(inputsOf(moved(rows, index, step), printedId), 'none');

  const editField = (kind: 'CHEQUE' | 'OFFICE', value: string) => {
    const next = rows.map((row) => (row.kind === kind && row.method ? { ...row, method: { ...row.method, ...(kind === 'CHEQUE' ? { chequePayee: value.trim() || null } : { officeHours: value.trim() || null }) } } : row));
    save(inputsOf(next, printedId), 'none');
  };

  const businessPath = profilePagePath(profile.id, profile.id, 'business');
  const accountsPath = profilePagePath(profile.id, profile.id, 'accounts');

  return (
    <div className="hp-ways" data-testid="pay-methods-pane">
      {!online && <p className="hp-banner hp-banner-info" role="status">{t('hosted.remind.offline')}</p>}
      <div className="hp-ways-head">
        <InfoToggleHint line={t('hosted.payMethods.info')} label={t('hosted.settings.info.a11y')}>
          {(info) => (
            <>
              <h2>{t('hosted.payMethods.title')}</h2>
              {info}
            </>
          )}
        </InfoToggleHint>
        {!editable && <span className="hp-ways-readonly">{t('hosted.payMethods.readOnly')}</span>}
      </div>
      <ul className="hp-ways-list">
        {rows.map((row, index) => (
          <WayItem
            key={row.kind}
            row={row}
            index={index}
            name={kindName(row.kind)}
            writes={writes}
            canMove={writes && row.method !== null}
            on={row.method !== null || (row.kind === 'PAY_LINK' && linkOpen)}
            onToggle={(next) => (next ? switchOn(row.kind) : switchOff(row.kind))}
            onMove={reorder}
            asking={row.kind === 'BANK_TRANSFER' && asking}
            printed={printed}
            printedMissing={row.kind === 'BANK_TRANSFER' && printedId === null && !accounts.isPending}
            accountsPath={accountsPath}
            businessPath={businessPath}
            language={language}
            onConfirmBank={confirmBank}
            onCancelBank={() => setAsking(false)}
            busy={put.isPending}
            link={{ open: linkOpen, text: linkText, problem: linkProblem, set: setLinkText, save: saveLink }}
            onField={editField}
          />
        ))}
      </ul>
    </div>
  );
}

interface WayItemProps {
  row: WayRow;
  index: number;
  name: string;
  writes: boolean;
  canMove: boolean;
  on: boolean;
  onToggle: (next: boolean) => void;
  onMove: (index: number, step: -1 | 1) => void;
  asking: boolean;
  printed: PaymentAccount | null;
  printedMissing: boolean;
  accountsPath: string;
  businessPath: string;
  language: 'ar' | 'en' | 'he';
  onConfirmBank: () => void;
  onCancelBank: () => void;
  busy: boolean;
  link: { open: boolean; text: string; problem: boolean; set: (value: string) => void; save: () => void };
  onField: (kind: 'CHEQUE' | 'OFFICE', value: string) => void;
}

function WayItem({ row, index, name, writes, canMove, on, onToggle, onMove, asking, printed, printedMissing, accountsPath, businessPath, language, onConfirmBank, onCancelBank, busy, link, onField }: WayItemProps) {
  const { t } = useLanguage();
  const { kind, method } = row;
  const incomplete = method !== null && !method.complete;
  const sub = subLineOf(kind, method, t, businessPath, accountsPath, incomplete);
  // The payee defaults to the legal name: the server resolves it into `shows` while none is typed.
  const payeeShown = method?.chequePayee ?? (method?.shows.kind === 'CHEQUE' ? method.shows.payee : '');
  const bankNeedsAccount = kind === 'BANK_TRANSFER' && printedMissing && method === null;
  return (
    <li className="hp-way" data-kind={kind} data-state={on ? 'on' : 'off'}>
      <div className="hp-way-row">
        <span className="hp-way-icon" aria-hidden="true">
          <PayMethodIcon kind={kind} />
        </span>
        <span className="hp-way-main">
          <span className="hp-way-name">{name}</span>
          {bankNeedsAccount ? (
            <Link className="hp-link hp-way-sub" to={accountsPath}>
              {t('hosted.payMethods.addBank')}
            </Link>
          ) : (
            sub && <span className="hp-way-sub">{sub}</span>
          )}
          {kind === 'PAY_LINK' && link.open && method === null && <span className="hp-chip">{t('hosted.payMethods.needsLink')}</span>}
        </span>
        {canMove && (
          <span className="hp-way-moves">
            <Button type="button" variant="ghost" size="sm" aria-label={`${t('hosted.payMethods.moveUp')}: ${name}`} onClick={() => onMove(index, -1)} disabled={busy || index === 0}>
              ↑
            </Button>
            <Button type="button" variant="ghost" size="sm" aria-label={`${t('hosted.payMethods.moveDown')}: ${name}`} onClick={() => onMove(index, 1)} disabled={busy}>
              ↓
            </Button>
          </span>
        )}
        {!bankNeedsAccount && <Switch checked={on} onChange={onToggle} ariaLabel={name} disabled={!writes || busy || asking} />}
      </div>
      {asking && printed && (
        <InPlaceConfirm
          variant="primary"
          message={
            <>
              <strong>{t('hosted.payMethods.bankAsk')}</strong>
              <dl className="hp-way-card">
                <Fact label={t('hosted.payMethods.fBank')} value={bankLabel(printed, language)} />
                <Fact label={t('hosted.payMethods.fBranch')} value={printed.branchCode} />
                <Fact label={t('hosted.payMethods.fAcc')} value={printed.accountNumber} />
                <Fact label={t('hosted.payMethods.fHolder')} value={printed.holderName} />
                <Fact label={t('hosted.payMethods.fIban')} value={printed.iban} />
              </dl>
            </>
          }
          cancelLabel={t('common.cancel')}
          confirmLabel={t('hosted.payMethods.show')}
          onCancel={onCancelBank}
          onConfirm={onConfirmBank}
        />
      )}
      {kind === 'PAY_LINK' && on && (
        <div className="hp-way-fields">
          {method === null ? (
            <Input
              label={name}
              value={link.text}
              dir="ltr"
              inputMode="url"
              placeholder="https://"
              error={link.problem ? t('hosted.payMethods.urlErr') : undefined}
              onChange={(e) => link.set(e.target.value)}
              onBlur={() => link.text.trim() && link.save()}
              onKeyDown={(e) => e.key === 'Enter' && link.save()}
            />
          ) : (
            <bdi dir="ltr" className="hp-way-sub">
              {method.url}
            </bdi>
          )}
        </div>
      )}
      {kind === 'CHEQUE' && method && (
        <div className="hp-way-fields">
          <Input label={t('hosted.payMethods.payableTo')} defaultValue={payeeShown} disabled={!writes} onBlur={(e) => e.target.value.trim() !== payeeShown && onField('CHEQUE', e.target.value)} />
        </div>
      )}
      {kind === 'OFFICE' && method && (
        <div className="hp-way-fields">
          <Input label={t('hosted.payMethods.hours')} defaultValue={method.officeHours ?? ''} disabled={!writes} onBlur={(e) => e.target.value.trim() !== (method.officeHours ?? '') && onField('OFFICE', e.target.value)} />
        </div>
      )}
    </li>
  );
}

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <bdi>{value}</bdi>
      </dd>
    </div>
  );
}

/** The line under a way: what it shows (from Business details), or the quiet link that adds what is missing. */
function subLineOf(kind: PayKind, method: WayRow['method'], t: (key: string) => string, businessPath: string, accountsPath: string, incomplete: boolean) {
  if (!method) return null;
  if (incomplete) {
    if (kind === 'PHONE') return <Link className="hp-link" to={businessPath}>{t('hosted.payMethods.addPhone')}</Link>;
    if (kind === 'OFFICE') return <Link className="hp-link" to={businessPath}>{t('hosted.payMethods.addAddress')}</Link>;
    if (kind === 'BANK_TRANSFER') return <Link className="hp-link" to={accountsPath}>{t('hosted.payMethods.addBank')}</Link>;
    return null;
  }
  const shows = method.shows;
  if (shows.kind === 'PHONE') return <bdi dir="ltr">{shows.phone}</bdi>;
  if (shows.kind === 'OFFICE') return shows.city ? `${shows.address}, ${shows.city}` : shows.address;
  if (shows.kind === 'BANK_TRANSFER') return <bdi dir="ltr">{shows.accountNumber ? `••${shows.accountNumber.slice(-4)}` : ''}</bdi>;
  return null;
}
