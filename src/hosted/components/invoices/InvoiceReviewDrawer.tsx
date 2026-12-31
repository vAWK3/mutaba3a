import { offeredCurrencies } from '../../data/currencyChoice';
import { useId, useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { DateInput } from '../../../components/ui/DateInput';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, IncomeInvoice, UpdateIncomeInvoiceRequest } from '../../api/client';
import { useQueries } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useCustomerDirectory } from '../../data/queries';
import { basisPointsToPercent, percentToBasisPoints } from '../../lib/expenseVat';
import { useApproveIncomeInvoices, useDiscardIncomeInvoice, useIncomeInvoice, useMoveIncomeInvoice } from '../../data/incomeInvoiceQueries';
import { approveItemOf, entryLinkOf, nextInvoiceId, outcomeKeyOf, refusalTarget, type InboxChoice } from '../../data/invoiceInbox';
import { formatDecimal } from '../../format/DecimalAmount';
import { decimalToMinorString, minorStringToDecimal } from '../../format/minor';
import { profileKey, useProfile, useWriteGate } from '../../session/me';
import { ClientPicker } from '../ClientPicker';
import { Drawer, ReadOnlyFields } from '../Drawer';
import { InPlaceConfirm } from '../InPlaceConfirm';
import { Skeleton } from '../QueryView';
import { RadioCards } from '../RadioCards';
import { ReceiptPreview } from '../ReceiptPreview';
import { useToast } from '../Toast';
import { markQuickEntrySaved } from '../../analytics/quickEntryAnalytics';

/**
 * MUT-509 (AC5, AC6, §5.4): one invoice beside its original, in a wide drawer (`?invoice=<id>`). The fields as read,
 * each marked «From the invoice» until changed; Owed or Received; the matches; the client (a new one is created with
 * the approval, never before); then Approve (or Attach) and next. A refusal keeps every typed value and says why where
 * it applies. A bill to you only moves to Receipts. Registered rows open read-only, with what became of them.
 */
export interface InvoiceReviewDrawerProps {
  id: string;
  /** The current view's invoices, in the sheet's order: the pager's and "next"'s queue. */
  queue: readonly { id: string }[];
  onNavigate: (id: string) => void;
  onClose: () => void;
  /** The item as the list holds it, shown at once while it is read fresh. */
  initial?: IncomeInvoice;
  /** MUT-1941: a fixed batch (the Add invoices drawer's drop): "next" after the last one ends the walk instead of going back to the first. */
  batch?: boolean;
}

export function InvoiceReviewDrawer(props: InvoiceReviewDrawerProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const one = useIncomeInvoice(profile.id, props.id);
  const item = one.data ?? (props.initial?.id === props.id ? props.initial : undefined);
  if (!item) {
    return (
      <Drawer size="wide" title={t('hosted.invoices.review.title')} onClose={props.onClose} closeLabel={t('common.close')}>
        <Skeleton rows={6} />
      </Drawer>
    );
  }
  return <ReviewOf key={`${item.id}:${item.version}`} {...props} item={item} />;
}

type FieldKey = 'number' | 'documentDate' | 'dueDate' | 'currency' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'vatRateBasisPoints';
type Values = Record<FieldKey, string>;
type ErrorPlace = FieldKey | 'client' | 'matches' | 'switch';
const AMOUNTS: readonly FieldKey[] = ['netMinor', 'vatMinor', 'grossMinor'];
const NEW_ENTRY = 'new';

function valuesOf(item: IncomeInvoice): Values {
  const f = item.fields;
  const currency = f.currency ?? 'ILS';
  const amount = (minor: string | null) => (minor === null ? '' : minorStringToDecimal(minor, currency));
  return {
    number: f.number ?? '',
    documentDate: f.documentDate ?? '',
    dueDate: f.dueDate ?? '',
    currency: f.currency ?? '',
    netMinor: amount(f.netMinor),
    vatMinor: amount(f.vatMinor),
    grossMinor: amount(f.grossMinor),
    vatRateBasisPoints: f.vatRateBasisPoints === null ? '' : basisPointsToPercent(f.vatRateBasisPoints),
  };
}

/** The fields the person changed, as the approval's `fields` (amounts in minor units). Null when one can't be read. */
function changedFields(read: Values, now: Values): UpdateIncomeInvoiceRequest | null {
  const out: UpdateIncomeInvoiceRequest = {};
  const currency = (now.currency || 'ILS') as Currency;
  for (const key of Object.keys(now) as FieldKey[]) {
    if (now[key] === read[key]) continue;
    const value = now[key].trim();
    if (AMOUNTS.includes(key)) {
      const minor = value === '' ? null : decimalToMinorString(value, currency);
      if (value !== '' && minor === null) return null;
      out[key as 'netMinor'] = minor;
    } else if (key === 'vatRateBasisPoints') {
      const basisPoints = value === '' ? null : percentToBasisPoints(value);
      if (value !== '' && basisPoints === null) return null;
      out.vatRateBasisPoints = basisPoints;
    } else if (key === 'currency') {
      out.currency = value as Currency;
    } else {
      out[key as 'number'] = value === '' ? null : value;
    }
  }
  return out;
}

const naturalKind = (item: IncomeInvoice): 'owed' | 'received' => (item.fields.docType === 'TAX_INVOICE' || item.fields.docType === null ? 'owed' : 'received');

function ReviewOf({ item, queue, onNavigate, onClose, batch = false }: InvoiceReviewDrawerProps & { item: IncomeInvoice }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  const { writable } = useWriteGate();
  const ids = useId();
  const approve = useApproveIncomeInvoices(profile.id);
  const discard = useDiscardIncomeInvoice(profile.id);
  const move = useMoveIncomeInvoice(profile.id);
  const [attempt] = useState(() => crypto.randomUUID());

  const read = valuesOf(item);
  const [values, setValues] = useState<Values>(read);
  const [kind, setKind] = useState(naturalKind(item));
  const action = item.suggestion?.action;
  const matchable = action === 'attach' || action === 'settle' || action === 'credit';
  const candidates = matchable ? (item.suggestion?.candidates ?? []) : [];
  const [match, setMatch] = useState(candidates[0]?.entryId ?? NEW_ENTRY);
  const labels = useCandidateLabels(candidates);
  const [clientId, setClientId] = useState(item.matchedCustomer?.id ?? '');
  const [newClient, setNewClient] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<ErrorPlace, string>>>({});
  const [banner, setBanner] = useState<{ text: string; tone: 'error' | 'warning' | 'info' } | null>(null);
  const [duplicate, setDuplicate] = useState(action === 'duplicate' || item.duplicateOf !== null);
  const [confirming, setConfirming] = useState(false);

  const status = item.status;
  const reviewing = status === 'TO_REVIEW';
  const busy = approve.isPending || discard.isPending || move.isPending;
  const docType = item.fields.docType;
  const showKind = docType !== 'CREDIT_NOTE' && docType !== 'DAILY_SUMMARY';
  const attaching = match !== NEW_ENTRY;
  const position = queue.findIndex((q) => q.id === item.id);
  const title = t(item.billToYou ? 'hosted.invoices.review.billTitle' : 'hosted.invoices.review.title');

  const goNext = () => {
    const at = queue.findIndex((q) => q.id === item.id);
    const next = batch ? queue[at + 1]?.id : nextInvoiceId(queue, item.id);
    if (next) onNavigate(next);
    else onClose();
  };
  const showEntry = (outcome: IncomeInvoice['outcome']) => {
    const link = entryLinkOf(profile.id, outcome, docType);
    return link ? { label: t('hosted.invoices.toast.show'), onAction: () => void navigate({ to: link.to as never, search: link.search as never }) } : undefined;
  };

  const choiceNow = (): InboxChoice => {
    if (attaching && matchable) return action;
    return kind === 'owed' ? 'addOwed' : 'addReceived';
  };

  const send = async (choice: InboxChoice, allowDuplicate = false) => {
    const fields = changedFields(read, values);
    if (fields === null) {
      setErrors({ grossMinor: t('hosted.invoices.refusal.AMOUNT_INVALID') });
      return;
    }
    setErrors({});
    setBanner(null);
    const candidate = candidates.find((c) => c.entryId === match);
    const client = newClient ? { name: newClient } : clientId && clientId !== item.matchedCustomer?.id ? { id: clientId } : null;
    const body = approveItemOf(item, choice, { fields, candidate, client, allowDuplicate });
    const run = await approve.mutateAsync({ requests: [{ items: [body] }], moves: [] });
    const result = run.results[0];
    if (run.error || !result) return setBanner({ text: t('hosted.invoices.refusal.general'), tone: 'error' });
    if (result.status !== 'refused') {
      if (result.status === 'approved') {
        // MUT-1941: the ✦ Invoice entry counts as saved once an invoice is approved (not at the upload).
        markQuickEntrySaved();
        showToast(t(`hosted.invoices.toast.${toastOf(choice, kind)}`), { tone: 'info', action: showEntry(result.outcome) });
      }
      return goNext();
    }
    const reason = result.reason ?? 'general';
    const words = t(`hosted.invoices.refusal.${reason}`);
    const target = refusalTarget(reason, result.details);
    if (target.place === 'field' && target.field) setErrors({ [target.field]: words });
    else if (target.place === 'client' || target.place === 'matches' || target.place === 'switch') setErrors({ [target.place]: words });
    else if (target.place === 'duplicate') setDuplicate(true);
    else setBanner({ text: words, tone: reason === 'NOT_SCANNED' ? 'info' : reason === 'STALE' ? 'warning' : 'error' });
  };

  const onMove = async () => {
    try {
      const moved = await move.mutateAsync({ id: item.id, idempotencyKey: attempt });
      showToast(t('hosted.invoices.toast.moved'), { tone: 'info', action: showEntry({ action: 'moved', receiptId: moved.receiptId } as IncomeInvoice['outcome']) });
      goNext();
    } catch (error) {
      const reason = (error as { details?: { reason?: string } }).details?.reason;
      setBanner({ text: t(reason === 'FILE_INFECTED' || reason === 'NOT_BILL_TO_YOU' ? `hosted.invoices.refusal.${reason}` : 'hosted.invoices.refusal.moveFailed'), tone: 'error' });
    }
  };

  const onDiscard = async () => {
    try {
      await discard.mutateAsync({ id: item.id, idempotencyKey: attempt });
      showToast(t('hosted.invoices.toast.discarded'), { tone: 'info' });
      goNext();
    } catch {
      setConfirming(false);
      setBanner({ text: t('hosted.invoices.refusal.discardFailed'), tone: 'error' });
    }
  };

  const set = (key: FieldKey) => (value: string) => setValues((current) => ({ ...current, [key]: value }));
  const fromInvoice = (key: FieldKey) => item.reading === 'done' && read[key] !== '' && values[key] === read[key] && !item.editedFields.includes(key);

  const field = (key: FieldKey, label: string, input: (props: { id: string; value: string; onChange: (value: string) => void; invalid: boolean }) => ReactNode) => {
    const id = `${ids}-${key}`;
    const error = errors[key];
    return (
      <div className="form-group" key={key}>
        <label htmlFor={id}>{label}</label>
        {input({ id, value: values[key], onChange: set(key), invalid: Boolean(error) })}
        {error ? <p className="form-error">{error}</p> : fromInvoice(key) && <p className="hp-invoice-read-mark">{t('hosted.invoices.review.fromInvoice')}</p>}
      </div>
    );
  };
  const text = (key: FieldKey, label: string, extra: { dir?: 'ltr'; inputMode?: 'decimal' } = {}) =>
    field(key, label, ({ id, value, onChange, invalid }) => <input id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} {...extra} />);
  const date = (key: FieldKey, label: string) =>
    field(key, label, ({ id, value, onChange, invalid }) => <DateInput id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} />);

  const primary = item.billToYou ? (
    <Button variant="primary" onClick={() => void onMove()} disabled={busy} aria-busy={move.isPending || undefined}>
      {t('hosted.invoices.action.move')}
    </Button>
  ) : (
    <Button variant="primary" onClick={() => void send(choiceNow())} disabled={busy} aria-busy={approve.isPending || undefined}>
      {t(attaching ? 'hosted.invoices.review.attachNext' : 'hosted.invoices.review.approveNext')}
    </Button>
  );

  const footer = reviewing ? (
    confirming ? (
      <InPlaceConfirm
        message={t('hosted.invoices.review.discardConfirm')}
        cancelLabel={t('common.cancel')}
        confirmLabel={t('hosted.invoices.review.discard')}
        busy={discard.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void onDiscard()}
      />
    ) : (
      <div className="hp-invoice-footer">
        <Button variant="danger" onClick={() => setConfirming(true)} disabled={busy}>
          {t('hosted.invoices.review.discard')}
        </Button>
        <span className="hp-invoice-footer-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          {primary}
        </span>
      </div>
    )
  ) : undefined;

  return (
    <Drawer size="wide" title={title} onClose={onClose} closeLabel={t('common.close')} footer={footer} readOnly={reviewing && !writable}>
      {position >= 0 && queue.length > 1 && (
        <nav className="hp-invoice-pager" aria-label={title}>
          <Button variant="ghost" size="sm" onClick={() => onNavigate(queue[position - 1]!.id)} disabled={position === 0} aria-label={t('hosted.invoices.review.previous')}>
            ‹
          </Button>
          <span>{t('hosted.invoices.review.pager', { n: position + 1, total: queue.length })}</span>
          <Button variant="ghost" size="sm" onClick={() => onNavigate(queue[position + 1]!.id)} disabled={position === queue.length - 1} aria-label={t('hosted.invoices.review.next')}>
            ›
          </Button>
        </nav>
      )}
      <div className="hp-receipt-review hp-invoice-review">
        <ReceiptPreview profileId={profile.id} receipt={item} source="invoice" />
        <div className="hp-invoice-form">
          {!reviewing ? (
            <Registered item={item} />
          ) : (
            <ReadOnlyFields readOnly={!writable}>
              {banner ? (
                <div className={`hp-banner hp-banner-${banner.tone}`} role="alert">
                  <p>{banner.text}</p>
                </div>
              ) : duplicate && !item.billToYou ? (
                <div className="hp-banner hp-banner-warning" role="alert">
                  <p>{t('hosted.invoices.banner.duplicate', { number: item.fields.number ?? item.filename })}</p>
                  <div className="hp-lapse-banner-actions">
                    {(item.suggestion?.candidates.length ?? 0) > 0 && (
                      <Button variant="secondary" size="sm" onClick={() => void send('attachExisting', true)} disabled={busy}>
                        {t('hosted.invoices.action.attachExisting')}
                      </Button>
                    )}
                    <Button variant="secondary" size="sm" onClick={() => void send('registerAnyway', true)} disabled={busy}>
                      {t('hosted.invoices.action.registerAnyway')}
                    </Button>
                  </div>
                </div>
              ) : item.draft ? (
                <div className="hp-banner hp-banner-warning" role="note">
                  <p>{t('hosted.invoices.banner.draft')}</p>
                </div>
              ) : item.billToYou ? (
                <div className="hp-banner hp-banner-info" role="note">
                  <p>{item.issuer.name ? t('hosted.invoices.banner.bill', { issuer: item.issuer.name }) : t('hosted.invoices.banner.billNoIssuer')}</p>
                </div>
              ) : item.reading === 'pending' ? (
                <p className="hp-muted" role="status">
                  {t('hosted.invoices.review.reading')}
                </p>
              ) : item.reading === 'failed' && item.readFailReason === 'no_attachment' ? (
                <p className="hp-muted" role="note">
                  {t('hosted.invoices.state.noAttachment')}
                </p>
              ) : null}
              {!item.billToYou && (
                <>
                  {showKind && !attaching && (
                    <div className="form-group">
                      <SegmentedTabs
                        label={t('hosted.invoices.review.kind')}
                        options={[
                          { value: 'owed' as const, label: t('hosted.invoices.as.owed') },
                          { value: 'received' as const, label: t('hosted.invoices.as.received') },
                        ]}
                        value={kind}
                        onChange={setKind}
                      />
                      {errors.switch && <p className="form-error">{errors.switch}</p>}
                    </div>
                  )}
                  {candidates.length > 0 && (
                    <div className="form-group">
                      <span id={`${ids}-matches`} className="hp-invoice-label">
                        {t('hosted.invoices.review.matches')}
                      </span>
                      <RadioCards
                        name={`${ids}-match`}
                        labelledBy={`${ids}-matches`}
                        invalid={Boolean(errors.matches)}
                        value={match}
                        onChange={setMatch}
                        options={[...candidates.map((c) => ({ value: c.entryId, label: labels.get(c.entryId) ?? t(c.entryKind === 'OWED' ? 'hosted.invoices.as.owed' : 'hosted.invoices.as.received') })), { value: NEW_ENTRY, label: t('hosted.invoices.review.addNew') }]}
                      />
                      {errors.matches && <p className="form-error">{errors.matches}</p>}
                    </div>
                  )}
                  {!attaching && (
                    <div className="form-group">
                      <label htmlFor={`${ids}-client`}>{t('hosted.invoices.review.client')}</label>
                      <ClientPicker
                        id={`${ids}-client`}
                        profileId={profile.id}
                        value={clientId}
                        initialText={item.matchedCustomer ? '' : (item.fields.billedToName ?? '')}
                        onChange={(next) => {
                          setClientId(next);
                          if (next) setNewClient(null);
                        }}
                        onCreateDeferred={setNewClient}
                      />
                      {!clientId && (newClient ?? item.fields.billedToName) && <span className="hp-chip hp-invoice-new">{t('hosted.invoices.review.newClient')}</span>}
                      {errors.client && <p className="form-error">{errors.client}</p>}
                    </div>
                  )}
                  {text('number', t('hosted.invoices.review.number'), { dir: 'ltr' })}
                  {date('documentDate', t('hosted.invoices.review.date'))}
                  {kind === 'owed' && !attaching && date('dueDate', t('hosted.invoices.review.due'))}
                  {field('currency', t('hosted.invoices.review.currency'), ({ id, value, onChange }) => (
                    <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
                      {!value && <option value="" />}
                      {offeredCurrencies(profile, value).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ))}
                  {text('netMinor', t('hosted.invoices.review.net'), { inputMode: 'decimal' })}
                  {text('vatMinor', t('hosted.invoices.review.vat'), { inputMode: 'decimal' })}
                  {text('grossMinor', t('hosted.invoices.review.gross'), { inputMode: 'decimal' })}
                  {(item.rateUnusual || errors.vatRateBasisPoints) && text('vatRateBasisPoints', t('hosted.invoices.review.rate'), { inputMode: 'decimal' })}
                </>
              )}
            </ReadOnlyFields>
          )}
        </div>
      </div>
    </Drawer>
  );
}

type Candidate = NonNullable<IncomeInvoice['suggestion']>['candidates'][number];

/** Each match's card words, «Owed · client · amount», from the entry itself (≤ 5, read as the Owed drawer reads them). */
function useCandidateLabels(candidates: readonly Candidate[]): Map<string, string> {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const { data: customers } = useCustomerDirectory(profile.id);
  const entries = useQueries({
    queries: candidates.map((c) =>
      c.entryKind === 'OWED'
        ? { queryKey: profileKey(profile.id, 'receivable', c.entryId), queryFn: () => api.receivable(profile.id, c.entryId), staleTime: 0 }
        : { queryKey: profileKey(profile.id, 'payment', c.entryId), queryFn: () => api.payment(profile.id, c.entryId), staleTime: 0 },
    ),
  });
  const labels = new Map<string, string>();
  candidates.forEach((c, i) => {
    const entry = entries[i]?.data as { customerId?: string | null; currency: Currency; gross?: string; amount?: string } | undefined;
    if (!entry) return;
    const client = (entry.customerId && customers?.get(entry.customerId)?.name) || '—';
    const amount = formatDecimal(entry.gross ?? entry.amount ?? '', entry.currency, language);
    labels.set(c.entryId, t(c.entryKind === 'OWED' ? 'hosted.invoices.review.matchOwed' : 'hosted.invoices.review.matchReceived', { client, amount }));
  });
  return labels;
}

/** The outcome toast's words for the choice approved. */
function toastOf(choice: InboxChoice, kind: 'owed' | 'received'): string {
  switch (choice) {
    case 'attach':
    case 'attachExisting':
      return 'attached';
    case 'settle':
      return 'settled';
    case 'credit':
      return 'credited';
    case 'addOwed':
      return 'addedOwed';
    case 'addReceived':
      return 'addedReceived';
    default:
      return kind === 'owed' ? 'addedOwed' : 'addedReceived';
  }
}

/** A registered invoice: what became of it, and where its entry is. */
function Registered({ item }: { item: IncomeInvoice }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const outcome = outcomeKeyOf(item);
  const link = entryLinkOf(profile.id, item.outcome, item.fields.docType);
  return (
    <div className="hp-invoice-outcome">
      <p>{outcome ? t(`hosted.invoices.outcome.${outcome}`) : t('hosted.invoices.state.notApproved')}</p>
      {link && (
        <Link to={link.to as never} search={link.search as never} className="hp-link">
          {t('hosted.invoices.review.openEntry')}
        </Link>
      )}
    </div>
  );
}
