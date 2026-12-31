/* eslint-disable react-refresh/only-export-components */
import { useState } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { AttachExternalInvoiceDrawer } from './AttachExternalInvoiceDrawer';
import { useOfferIssue } from './IssueOffer';
import { useNavigate } from '@tanstack/react-router';
import type { Currency, ExternalInvoice, HostedProfile, SettleReceivableResponse, UndocumentedAmount } from '../api/client';
import { EntryDocumentAction } from './documentFirst/EntryDocumentAction';
import { canWriteOff, incomeAffordancesFor, redateAffordancesFor } from '../data/incomeAffordances';
import type { IncomeDrawerSearch } from '../data/filters';
import { IncomeCaptureDrawer } from './IncomeCaptureDrawer';
import { YouIncomeDrawer } from './moneyIn/YouIncomeDrawer';
import { useMoneyInOn } from '../data/moneyIn';
import { RecordPaymentDrawer } from './RecordPaymentDrawer';
import { SettleClientDrawer } from './SettleClientDrawer';
import { WriteOffDrawer } from './WriteOffDrawer';
import { useWriteOffOn } from '../data/writeOffQueries';
import { useMe, useWritableFor } from '../session/me';
import { RedateDrawer } from './RedateDrawer';

/**
 * The income drawers a page owns (MUT-133, eng review R1): Receivables,
 * Payments and Client detail each mount this once, beside their list, and pass
 * the drawer half of their URL search. A link that asks for a drawer the gate
 * doesn't offer (a Malafat-fed profile, someone else's profile) renders
 * nothing.
 */

export const SETTLE_BUTTON_ATTR = 'data-settle-id';
/** Marks the page header's Add income button, the one that never unmounts. */
export const ADD_BUTTON_ATTR = 'data-income-add';

/**
 * After Add income, focus goes to the header's Add button, which always stays mounted. The drawer
 * would otherwise restore its trigger, and an empty state's Add button is replaced by the first row
 * as soon as the list re-reads (review #4).
 */
export function focusAfterAdd(): void {
  document.querySelector<HTMLElement>(`[${ADD_BUTTON_ATTR}]`)?.focus();
}

/**
 * Where focus goes after a payment, decided before the drawer closes
 * (eng re-review A1, ADR-055 §6). The drawer gives focus back to its trigger on
 * unmount unless something outside already holds it, and a payment that
 * clears the entry removes that trigger with the next refetch. So a full
 * payment moves focus now: to the next row's Record payment, else the page
 * heading. A partial payment leaves the trigger in place and lets the drawer
 * restore it.
 */
export function focusAfterSettle(receivableId: string, result: SettleReceivableResponse): void {
  if (result.receivable.status !== 'PAID') return;
  const buttons = Array.from(document.querySelectorAll<HTMLElement>(`[${SETTLE_BUTTON_ATTR}]`));
  const index = buttons.findIndex((button) => button.getAttribute(SETTLE_BUTTON_ATTR) === receivableId);
  const next = index >= 0 ? buttons[index + 1] : undefined;
  if (next) {
    next.focus();
    return;
  }
  const heading = document.querySelector<HTMLElement>('.hp-page-header h1');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus();
  }
}

export interface IncomeDrawerHostProps {
  profile: HostedProfile;
  drawer: IncomeDrawerSearch;
  onClose: () => void;
  /** Client detail prefills the client. */
  defaultCustomerId?: string;
  /** MUT-224: replace the drawer state, e.g. a settled entry's payment line opens `?payment=`. */
  onOpen: (next: IncomeDrawerSearch) => void;
  /** MUT-224: where "See this client's payments" goes; default: the client's Payments tab. */
  /** MUT-1025: the currencies the client owes in, for Record payment for several entries (client detail only). */
  settleCurrencies?: readonly Currency[];
  /** MUT-1777: the office working in a client's book: its writer lines say "Added" whoever made the row. */
  officeView?: boolean;
  /** MUT-1777: a new income saved (its id), for the saved-row flash in a client's book. */
  onIncomeSaved?: (id: string) => void;
  /** MUT-2387: the undocumented entry opened from Income's list; its drawer offers to issue or attach its document. */
  documentFor?: UndocumentedAmount | undefined;
}

/**
 * One drawer at a time, first match wins when a link carries several: settle, then Add income, then the re-date
 * drawers (eng review: precedence). A drawer the gate doesn't offer here renders nothing.
 */
export function IncomeDrawerHost({ profile, drawer, onClose, defaultCustomerId, onOpen, settleCurrencies = [], officeView = false, onIncomeSaved, documentFor }: IncomeDrawerHostProps) {
  const { t } = useLanguage();
  const [attaching, setAttaching] = useState<{ entry: UndocumentedAmount; existing: ExternalInvoice[] } | null>(null);
  // MUT-361: a read-only profile opens none of these (a link included); the page offers none either.
  const writable = useWritableFor(profile);
  const { kinds, canSettle } = incomeAffordancesFor(profile, writable);
  const redate = redateAffordancesFor(profile, writable);
  const navigate = useNavigate();
  const userId = useMe().user.id;
  const writeOffOn = useWriteOffOn();
  const writesOff = writeOffOn && canWriteOff(profile);
  // MUT-648: the save toast's "Issue …" opens the issue drawer for the entry just saved. The profile's layout owns that
  // drawer (IssueOfferProvider), so the button still works after this page is left inside the toast's six seconds.
  const onOfferIssue = useOfferIssue() ?? undefined;
  const moneyIn = useMoneyInOn(profile);
  if (drawer.settle && canSettle) {
    const receivableId = drawer.settle;
    return (
      <RecordPaymentDrawer
        // One drawer state per receivable: an amount typed for one row never carries to another.
        key={receivableId}
        profile={profile}
        receivableId={receivableId}
        onClose={onClose}
        onOfferIssue={onOfferIssue}
        onSettled={(result) => {
          focusAfterSettle(receivableId, result);
          onClose();
        }}
      />
    );
  }
  // MUT-1662: Won't be paid, opened from the owed item drawer's footer; closes back to the list. Off with WRITE_OFF.
  if (drawer.writeOff && canSettle && writesOff) return <WriteOffDrawer key={drawer.writeOff} profile={profile} receivableId={drawer.writeOff} onClose={onClose} />;
  // MUT-1025: one payment for several of this client's entries; closes back to the header's Record payment.
  if (drawer.settleClient && canSettle && defaultCustomerId) {
    const currency = drawer.settleClient;
    return (
      <SettleClientDrawer
        profile={profile}
        customerId={defaultCustomerId}
        currency={currency}
        currencies={settleCurrencies.includes(currency) ? settleCurrencies : [...settleCurrencies, currency]}
        onCurrencyChange={(next) => onOpen({ settleClient: next })}
        // MUT-412: money received earlier as the source (`applyPayment`); switching it keeps the currency.
        applyPaymentId={drawer.applyPayment}
        onSourceChange={(paymentId) => onOpen({ settleClient: currency, ...(paymentId ? { applyPayment: paymentId } : {}) })}
        onClose={onClose}
        onSaved={onClose}
        onRecordExtra={() => onOpen({ newIncome: 'received' })}
        onIssueReceipt={(receivableId) => onOpen({ settle: receivableId })}
      />
    );
  }
  if (drawer.newIncome && kinds.length > 0) {
    const capture = (
      <IncomeCaptureDrawer profile={profile} initialKind={drawer.newIncome} initialMethod={drawer.by} defaultCustomerId={defaultCustomerId} defaultProjectId={drawer.forProject} onClose={onClose} onSaved={(saved) => {
          focusAfterAdd();
          onIncomeSaved?.(saved.id);
        }} onOfferIssue={onOfferIssue} onSetUpInvoicing={(step) => void navigate({ to: `/p/${profile.id}/you/invoicing`, search: { step } } as never)} writable={writable} />
    );
    // MUT-2622: on You, money received asks its kind. A cheque, a client's or a project's entry keeps the form it has.
    if (!moneyIn || drawer.newIncome !== 'received' || drawer.by || defaultCustomerId || drawer.forProject || !kinds.includes('received')) return capture;
    return <YouIncomeDrawer profile={profile} canOwe={kinds.includes('owed')} owed={<IncomeCaptureDrawer profile={profile} initialKind="owed" onClose={onClose} onSaved={() => focusAfterAdd()} onOfferIssue={onOfferIssue} writable={writable} />} onClose={onClose} onSaved={focusAfterAdd} />;
  }
  const redateTarget = drawer.income && redate.owed ? { kind: 'owed' as const, id: drawer.income } : drawer.payment && redate.payments ? { kind: 'payment' as const, id: drawer.payment } : null;
  if (redateTarget) {
    return (
      <>
      <RedateDrawer
        // One drawer state per record: a date typed for one row never carries to another.
        key={`${redateTarget.kind}:${redateTarget.id}`}
        kind={redateTarget.kind}
        profile={profile}
        id={redateTarget.id}
        userId={userId}
        officeView={officeView}
        onRecordPayment={canSettle ? (receivableId) => onOpen({ settle: receivableId }) : undefined}
        onWriteOff={canSettle && writesOff ? (receivableId) => onOpen({ writeOff: receivableId }) : undefined}
        onClose={onClose}
        onOpenPayment={(paymentId) => onOpen({ payment: paymentId })}
        documentAction={documentFor && documentFor.id === redateTarget.id ? <EntryDocumentAction profile={profile} entry={documentFor} onIssuing={onClose} onAttach={(existing = []) => setAttaching({ entry: documentFor, existing })} /> : undefined}
      />
      {/* Beside the record's drawer, never inside it: its form's submit would reach the record's form. */}
      {attaching?.entry.id === redateTarget.id && (
        <AttachExternalInvoiceDrawer
          profile={profile}
          entry={{ kind: attaching.entry.source === 'owed' ? 'OWED' : 'RECEIVED', id: attaching.entry.id, client: attaching.entry.client ?? t('hosted.documentsDue.noClient'), amount: attaching.entry.amount, currency: attaching.entry.currency }}
          existing={attaching.existing}
          onClose={() => setAttaching(null)}
        />
      )}
      </>
    );
  }
  return null;
}
