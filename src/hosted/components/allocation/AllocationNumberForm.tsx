import { useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { CopyIcon } from '../../../components/icons/generated/CopyIcon';
import { ExternalLinkIcon } from '../../../components/icons/generated/ExternalLinkIcon';
import { useLanguage } from '../../../lib/i18n/core';
import { copyToClipboard } from '../../../lib/utils';
import { ApiError } from '../../api/client';
import { useRecordAllocation, type MissingAllocationItem } from '../../data/afterIssue';
import { useOnline } from '../../data/useOnline';
import { formatDay } from '../../format/dates';
import { formatDecimal } from '../../format/DecimalAmount';
import { useToast } from '../Toast';
import './allocation.css';

/**
 * MUT-2799: the body of "Add number": what the Tax Authority's page asks for, its link, and the number. The drawer owns
 * Save, which submits this form by `formId`.
 */
export function AllocationNumberForm({ profileId, item, requestUrl, formId, onSaved }: { profileId: string; item: MissingAllocationItem; requestUrl: string | null; formId: string; onSaved: () => void }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const online = useOnline();
  const record = useRecordAllocation(profileId);
  const [number, setNumber] = useState('');
  const [taxId, setTaxId] = useState('');
  const [invalid, setInvalid] = useState(false);
  const money = (amount: string) => formatDecimal(amount, item.currency, language);
  const [y, m, d] = item.documentDate.split('-');
  const rows: { key: string; label: string; shown: string; copy: string }[] = [
    ...(item.customerTaxId ? [{ key: 'taxId', label: t('hosted.issue.allocation.customerTaxId'), shown: item.customerTaxId, copy: item.customerTaxId }] : []),
    { key: 'number', label: t('hosted.issue.allocation.invoiceNumber'), shown: String(item.number), copy: String(item.number) },
    { key: 'date', label: t('hosted.issue.allocation.date'), shown: formatDay(item.documentDate, language), copy: `${d}/${m}/${y}` },
    { key: 'net', label: t('hosted.issue.allocation.net'), shown: money(item.net), copy: item.net },
    { key: 'vat', label: t('hosted.issue.fx.treatment'), shown: money(item.vat), copy: item.vat },
  ];
  const copyAll = async () => {
    const all = rows.map((r) => `${r.label}: ${r.copy}`);
    if (!item.customerTaxId && taxId.trim()) all.unshift(`${t('hosted.issue.allocation.customerTaxId')}: ${taxId.trim()}`);
    toast((await copyToClipboard(all.join('\n'))) ? t('hosted.copyField.copied') : t('hosted.copyField.failed'));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!online || record.isPending) return;
    const digits = number.replace(/[\s-]/g, '');
    if (!/^\d{9}$/.test(digits)) return setInvalid(true);
    record.mutate(
      { documentId: item.id, body: { allocationNumber: digits, ...(!item.customerTaxId && taxId.trim() ? { customerTaxId: taxId.trim() } : {}) } },
      {
        onSuccess: () => {
          toast(t('hosted.savedFlash.saved'));
          onSaved();
        },
        onError: (error) => {
          const reason = error instanceof ApiError ? (error.details as { reason?: string } | undefined)?.reason : undefined;
          if (reason === 'ALLOCATION_NUMBER_INVALID') setInvalid(true);
          else toast(reason === 'VAT_ID_INVALID' ? t('hosted.invoicing.details.invalid') : t('hosted.issue.failed'));
        },
      },
    );
  };

  return (
    <form id={formId} className="hp-alloc-form" onSubmit={submit} noValidate data-testid="allocation-form">
      {!item.customerTaxId && (
        <div className="form-group">
          <label className="form-label" htmlFor={`${formId}-tax`}>
            {t('hosted.issue.allocation.customerTaxId')}
          </label>
          <input id={`${formId}-tax`} className="form-input" dir="ltr" inputMode="numeric" autoComplete="off" maxLength={20} value={taxId} onChange={(e) => setTaxId(e.target.value)} data-testid="allocation-tax-id" />
        </div>
      )}
      <dl className="hp-alloc-rows">
        {rows.map((r) => (
          <div key={r.key}>
            <dt>{r.label}</dt>
            <dd>
              <bdi>{r.shown}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      <div>
        <Button type="button" variant="secondary" size="sm" onClick={() => void copyAll()} data-testid="allocation-copy-all">
          <CopyIcon /> {t('hosted.issue.allocation.copyAll')}
        </Button>
      </div>
      {requestUrl &&
        (online ? (
          <a className="btn btn-secondary btn-sm hp-alloc-link" href={requestUrl} target="_blank" rel="noopener noreferrer" data-testid="allocation-link">
            {t('hosted.issue.allocation.open')} <ExternalLinkIcon />
            <span className="sr-only">{t('common.opensInNewTab')}</span>
          </a>
        ) : (
          <Button type="button" variant="secondary" size="sm" disabled>
            {t('hosted.issue.allocation.open')}
          </Button>
        ))}
      <div className="form-group">
        <label className="form-label" htmlFor={`${formId}-number`}>
          {t('hosted.issue.allocation.label')}
        </label>
        <input
          id={`${formId}-number`}
          className="form-input"
          dir="ltr"
          inputMode="numeric"
          autoComplete="off"
          maxLength={20}
          value={number}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${formId}-error` : undefined}
          onChange={(e) => {
            setNumber(e.target.value);
            setInvalid(false);
          }}
          data-testid="allocation-input"
        />
        {invalid && (
          <p className="form-error" id={`${formId}-error`} role="alert">
            {t('hosted.issue.allocation.invalid')}
          </p>
        )}
      </div>
      {!online && (
        <p className="hp-muted" role="status">
          {t('hosted.invoicing.design.offline')}
        </p>
      )}
    </form>
  );
}
