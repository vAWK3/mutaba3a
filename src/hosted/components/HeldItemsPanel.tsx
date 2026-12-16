import { useId, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { PendingIcon } from '../../components/icons/generated';
import { useLanguage } from '../../lib/i18n/core';
import type { Currency, DueItem } from '../api/client';
import { issueRefusalCode, issueRefusalGroup, trackPortal } from '../analytics/portalAnalytics';
import { useCancelHold } from '../data/allocationHolds';
import { accountantOptions, helpTargets } from '../data/issueHelp';
import { ISSUE_REFUSALS } from '../data/issueRefusals';
import { useConversationsOn, useProfileConversations } from '../conversations/useConversations';
import { formatDay } from '../format/dates';
import { formatDecimal } from '../format/DecimalAmount';
import { useSupportEnabled } from '../support/useSupport';
import { Drawer } from './Drawer';
import { InPlaceConfirm } from './InPlaceConfirm';
import { IssueHelpPane } from './issuing/IssueHelpPane';

/**
 * MUT-864 (Basel's pick C, 2026-12-15): Issue all's held items, walked one by one in a side panel. When Issue all ends with
 * items the Tax Authority held, the panel opens at "Held · 1 of n"; the list only marks those rows, and a chip on the
 * group's head reopens the panel. The owner's choices are exactly the issue drawer's (ADR-560): cancel the invoice, ask the
 * accountant (support when there is none), enter a number by hand (the issue drawer, filled in), and, once the accountant
 * approved, issue without a number. Each held item comes from the due list's `hold`, so a reload finds it again.
 */
export interface HeldItemsPanelProps {
  profileId: string;
  /** The group's held items (those with a `hold`), in list order. */
  items: readonly DueItem[];
  clientName: string;
  at: number;
  onAt: (index: number) => void;
  onClose: () => void;
  /** Enter a number by hand: the issue drawer for this item. */
  onManual: (item: DueItem) => void;
  /** Send the approved item again without a number; resolves when the server answered. */
  onIssueWithout: (item: DueItem) => Promise<boolean>;
  /** The list reads again after a cancel. */
  onCancelled: () => void;
}

type Action = 'askAccountant' | 'askHelp' | 'manual' | 'cancel' | 'issueWithout';
type Confirm = 'cancel' | 'issueWithout';

export function HeldItemsPanel({ profileId, items, clientName, at, onAt, onClose, onManual, onIssueWithout, onCancelled }: HeldItemsPanelProps) {
  const { t, language } = useLanguage();
  const formId = `${useId()}-help`;
  const cancelHold = useCancelHold(profileId);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpPending, setHelpPending] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const threadsOn = useConversationsOn();
  const supportOn = useSupportEnabled();
  const conversations = useProfileConversations(profileId);

  const index = Math.min(at, items.length - 1);
  const item = items[index];
  if (!item?.hold) return null;
  const hold = item.hold;
  const entry = ISSUE_REFUSALS.ALLOCATION_HELD!;
  const hasAccountant = threadsOn && accountantOptions(conversations.data).length > 0;
  const canAsk = helpTargets(entry.help, hasAccountant, false, supportOn).length > 0;
  const approved = hold.status === 'CONTINUE_APPROVED';
  const typeWord = t(`hosted.issue.types.${item.kind}`);
  const label = (key: string) => t(`hosted.issue.refusals.actions.${key}`);
  const actions: Action[] = approved ? ['issueWithout', 'cancel'] : [...(canAsk ? [hasAccountant ? ('askAccountant' as const) : ('askHelp' as const)] : []), 'manual', 'cancel'];
  const labelOf = (action: Action) => (action === 'askHelp' ? t('hosted.support.banner.ask') : label(action === 'cancel' ? 'cancelInvoice' : action === 'manual' ? 'manualNumber' : action));
  const amount = formatDecimal(item.amount, item.currency as Currency, language);
  const count = (action: string) => void trackPortal('issue_refusal_action', { code: issueRefusalCode('ALLOCATION_HELD'), group: issueRefusalGroup(entry.group), action });

  const go = (to: number) => {
    setConfirm(null);
    setHelpOpen(false);
    onAt(to);
  };
  const run = (action: Action) => {
    if (action === 'cancel' || action === 'issueWithout') return setConfirm(action);
    if (action === 'manual') {
      count('manual_number');
      return onManual(item);
    }
    if (action === 'askAccountant') count('ask_accountant');
    setHelpOpen(true);
  };
  const doCancel = () =>
    cancelHold.mutate(hold.heldKey, {
      onSuccess: () => {
        count('cancel_invoice');
        void trackPortal('issue_allocation_decision', { choice: 'cancel', by: 'owner', result: 'done', where: 'issue_all' });
        setConfirm(null);
        onCancelled();
      },
      onError: () => void trackPortal('issue_allocation_decision', { choice: 'cancel', by: 'owner', result: 'failed', where: 'issue_all' }),
    });
  const doIssueWithout = () => {
    setIssuing(true);
    void onIssueWithout(item).then((done) => {
      setIssuing(false);
      void trackPortal('issue_allocation_decision', { choice: 'continue', by: 'owner', result: done ? 'done' : 'failed', where: 'issue_all' });
      if (done) {
        count('issue_without');
        setConfirm(null);
      }
    });
  };

  const title = `${t('hosted.documentsDue.held.title')} · ${t('hosted.documentsDue.held.position', { index: index + 1, count: items.length })}`;
  const footer = helpOpen ? (
    <div className="drawer-footer-right">
      <Button type="submit" form={formId} isLoading={helpPending} keepLabelWhileLoading data-testid="held-help-send">
        {t('hosted.issue.send.go')}
      </Button>
    </div>
  ) : (
    <div className="drawer-footer-right">
      <Button type="button" variant="secondary" disabled={index === 0} onClick={() => go(index - 1)} data-testid="held-back">
        {t('common.back')}
      </Button>
      <Button type="button" variant="secondary" disabled={index >= items.length - 1} onClick={() => go(index + 1)} data-testid="held-next">
        {t('hosted.documentsDue.held.next')}
      </Button>
    </div>
  );

  return (
    <Drawer title={title} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      {helpOpen ? (
        <IssueHelpPane
          profileId={profileId}
          code="ALLOCATION_HELD"
          analyticsCode={issueRefusalCode('ALLOCATION_HELD')}
          requestId={null}
          kind={entry.help}
          draft={{ docType: language === 'en' ? typeWord.toLowerCase() : typeWord, customerName: clientName, amount, lines: [] }}
          formId={formId}
          title={title}
          onBack={() => setHelpOpen(false)}
          onPendingChange={setHelpPending}
        />
      ) : (
        <div className="hp-held-panel" data-testid="held-panel">
          <div className="hp-held-card">
            <p className="hp-held-client" dir="auto">
              {clientName}
            </p>
            <p className="hp-muted">
              <Badge variant="accent">{typeWord}</Badge> {t(item.entry.kind === 'owed' ? 'hosted.documentsDue.forOwed' : 'hosted.documentsDue.forReceived', { number: item.entry.number })} · {formatDay(item.date, language)}
            </p>
            <bdi className="hp-held-amount hp-num">{amount}</bdi>
          </div>
          <p className="hp-held-line" role="status">
            <PendingIcon className="hp-banner-icon" />
            <span>
              {approved ? label('approved') : t('hosted.issue.refusals.ALLOCATION_HELD')}
              {!approved && hasAccountant && <span className="hp-muted"> {t('hosted.documentsDue.held.waiting')}</span>}
            </span>
          </p>
          {confirm ? (
            <InPlaceConfirm
              variant={confirm === 'cancel' ? 'danger' : 'primary'}
              message={label('confirm').replace('{action}', labelOf(confirm === 'cancel' ? 'cancel' : 'issueWithout'))}
              cancelLabel={t('hosted.documentsDue.cancel')}
              confirmLabel={labelOf(confirm === 'cancel' ? 'cancel' : 'issueWithout')}
              busy={cancelHold.isPending || issuing}
              onCancel={() => setConfirm(null)}
              onConfirm={confirm === 'cancel' ? doCancel : doIssueWithout}
            />
          ) : (
            <div className="hp-held-actions">
              {actions.map((action, i) => (
                <Button key={action} type="button" variant={i === 0 ? 'primary' : 'secondary'} className="hp-held-action" onClick={() => run(action)} data-testid={`held-${action}`}>
                  {labelOf(action)}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
