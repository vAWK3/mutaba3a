import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import type { ExpenseReceipt, LinkTarget } from '../../api/client';
import { useBill } from '../../data/billQueries';
import { useExpense } from '../../data/expenseQueries';
import { expenseNeedsReceipt, linkRefusalOf, waitingPayments } from '../../data/linkedPapers';
import { performLink, refreshTarget, useLinkTargets, type LinkRequest } from '../../data/linkedPapersQueries';
import { useSupplierCreditsOn } from '../../data/supplierCreditQueries';
import { useOnline } from '../../data/useOnline';
import { formatDay } from '../../format/dates';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import { useQueryClient } from '@tanstack/react-query';
import { LinkPane, type TargetContext } from './LinkPane';

/**
 * MUT-2178 (ux-refined §2.3): Link to… on a To-review file. A search over where it could go, Matches first, then the same
 * kind step as Link a document (one component). One drawer: the review page is a page, not a drawer. Done says where it
 * went with Show; the file leaves To review.
 */
export interface LinkToDrawerProps {
  profileId: string;
  receipt: Pick<ExpenseReceipt, 'id' | 'filename' | 'mimeType' | 'filingStatus' | 'documentKind' | 'receivedOn' | 'suggested'>;
  onClose: () => void;
  /** After a link: the review page moves on to the next waiting file. */
  onLinked?: () => void;
}

const GROUP_KEYS = { bills: 'hosted.linkedDocs.groups.bills', expenses: 'hosted.linkedDocs.groups.expenses', issued: 'hosted.linkedDocs.groups.issued' } as const;

export function LinkToDrawer({ profileId, receipt, onClose, onLinked }: LinkToDrawerProps) {
  const { t, language } = useLanguage();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [chosen, setChosen] = useState<{ target: LinkTarget; rank: number | null } | null>(null);
  const [more, setMore] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(q.trim()), 150);
    return () => window.clearTimeout(id);
  }, [q]);
  const targets = useLinkTargets(profileId, receipt.id, debounced);
  const online = useOnline();

  if (chosen) {
    return (
      <Drawer title={t('hosted.linkedDocs.linkTo')} onClose={onClose} closeLabel={t('common.close')}>
        <ChosenTarget profileId={profileId} receipt={receipt} chosen={chosen} onBack={() => setChosen(null)} onClose={onClose} onLinked={onLinked} />
      </Drawer>
    );
  }
  const data = targets.data;
  const titleOf = (x: LinkTarget) => (x.type === 'bill' ? `${t('hosted.linkedDocs.billWord')} ${x.number ?? ''}`.trim() : x.type === 'issued' && x.docType ? `${t(`hosted.issue.types.${x.docType}`)} ${x.number ?? ''}`.trim() : (x.title ?? ''));
  const rowOf = (x: LinkTarget, rank: number | null) => (
    <li key={`${x.type}-${x.id}`}>
      <button type="button" className="hp-link-file-row press" disabled={!online} onClick={() => setChosen({ target: x, rank })}>
        <span dir="auto">{titleOf(x)}</span>
        <small>
          {[x.title && x.type !== 'expense' ? x.title : null, formatDay(x.date, language), `${x.amount} ${x.currency}`].filter(Boolean).join(' · ')}
        </small>
      </button>
    </li>
  );
  const empty = data && data.matches.length + data.bills.length + data.expenses.length + data.issued.length === 0;
  return (
    <Drawer title={t('hosted.linkedDocs.linkTo')} onClose={onClose} closeLabel={t('common.close')}>
      <input className="hp-input" type="search" autoFocus value={q} aria-label={t('hosted.linkedDocs.search')} placeholder={t('hosted.linkedDocs.search')} onChange={(e) => setQ(e.target.value)} />
      <p className="sr-only" role="status" aria-live="polite">
        {data ? t('hosted.linkedDocs.results', { count: data.matches.length + data.bills.length + data.expenses.length + data.issued.length }) : ''}
      </p>
      {empty && <p className="hp-link-empty">{t('hosted.linkedDocs.noResults')}</p>}
      {data && data.matches.length > 0 && (
        <section>
          <h3>{t('hosted.linkedDocs.matches')}</h3>
          <ul className="hp-link-list">{data.matches.map((m, i) => rowOf(m, i + 1))}</ul>
        </section>
      )}
      {data &&
        (['bills', 'expenses', 'issued'] as const).map((group) =>
          data[group].length === 0 ? null : (
            <section key={group}>
              <h3>{t(GROUP_KEYS[group])}</h3>
              <ul className="hp-link-list">{(more[group] ? data[group] : data[group].slice(0, 20)).map((x) => rowOf(x, null))}</ul>
              {!more[group] && data[group].length >= 20 && (
                <button type="button" className="hp-link-button press" onClick={() => setMore({ ...more, [group]: true })}>
                  {t('hosted.linkedDocs.more')}
                </button>
              )}
            </section>
          ),
        )}
    </Drawer>
  );
}

function ChosenTarget({ profileId, receipt, chosen, onBack, onClose, onLinked }: { profileId: string; receipt: LinkToDrawerProps['receipt']; chosen: { target: LinkTarget; rank: number | null }; onBack: () => void; onClose: () => void; onLinked?: (() => void) | undefined }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const creditsOn = useSupplierCreditsOn();
  const { target } = chosen;
  const bill = useBill(profileId, target.type === 'bill' ? target.id : undefined);
  const expense = useExpense(profileId, target.type === 'expense' ? target.id : '');
  const loading = (target.type === 'bill' && !bill.data) || (target.type === 'expense' && !expense.data);
  if (loading) return null;
  const context: TargetContext = {
    creditsOn,
    billOpen: bill.data ? bill.data.status === 'OPEN' && /[1-9]/.test(bill.data.outstanding) : false,
    waiting: bill.data ? waitingPayments(bill.data) : [],
    expenseNeedsReceipt: expense.data ? expenseNeedsReceipt(expense.data) : false,
  };
  const submit = async (request: LinkRequest) => {
    try {
      await performLink(request);
    } catch (error) {
      // MUT-429: the file was filed meanwhile: say so, and move on as a link would.
      if (linkRefusalOf(error, request.target.type) !== 'alreadyFiled') throw error;
      void queryClient.invalidateQueries({ queryKey: ['p', profileId, 'receipts'] });
      showToast(t('hosted.linkedDocs.refused.alreadyFiled'));
      onLinked?.();
      onClose();
      return;
    }
    refreshTarget(queryClient, profileId, request.target);
    void queryClient.invalidateQueries({ queryKey: ['p', profileId, 'receipts'] });
    const where = target.type === 'bill' ? 'hosted.linkedDocs.billWord' : target.type === 'expense' ? 'hosted.linkedDocs.expenseWord' : `hosted.issue.types.${target.docType}`;
    showToast(t('hosted.linkedDocs.linkedTo', { type: t(where), number: target.number ?? target.title ?? '' }), {
      tone: 'info',
      action: {
        label: t('hosted.linkedDocs.show'),
        onAction: () => {
          if (target.type === 'bill') void navigate({ to: `/p/${profileId}/expenses/bills`, search: { bill: target.id } as never });
          else if (target.type === 'expense') void navigate({ to: `/p/${profileId}/expenses`, search: { expense: target.id } as never });
          else void navigate({ to: `/p/${profileId}/documents/issued/${target.id}` as never });
        },
      },
    });
    onLinked?.();
    onClose();
  };
  return (
    <LinkPane
      profileId={profileId}
      target={{ type: target.type, id: target.id }}
      context={context}
      linkedFileIds={new Set()}
      initialReceipt={receipt}
      via="link_to"
      onBack={onBack}
      onClose={onClose}
      onSubmit={submit}
    />
  );
}

