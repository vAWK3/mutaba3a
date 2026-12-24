import { useState } from 'react';
import { Navigate, useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { Skeleton } from '../../components/QueryView';
import { ADD_BUTTON_ATTR, IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import { IssueDocumentDrawer } from '../../components/IssueDocumentDrawer';
import { IssueFirstActions, IssueFirstActionsSkeleton } from '../../components/IssueFirstActions';
import { ShowUndocumentedSwitch } from '../../components/documentFirst/ShowUndocumentedSwitch';
import { useIncomeAmounts } from '../../data/issuedQueries';
import { isSubmitter } from '../../data/roleAccess';
import { useShowUndocumented } from '../../data/showUndocumented';
import { serverStateOf } from '../views/incomeDocumentRows';
import { useIssueFirstLead } from '../../data/useIssueFirstLead';
import { INCOME_DOC_STATES, splitIncomeDrawer, type DocumentFilters, type DocumentsListSearch, type IncomePageSearch, type IncomeView, type PaymentFilters, type ReceivableFilters } from '../../data/filters';
import { incomeAffordancesFor, redateAffordancesFor } from '../../data/incomeAffordances';
import { useWaitingOn } from '../../data/waitingQueries';
import { useCanIssue } from '../../data/issuingAccess';
import { useBusinessTerms } from '../../i18n/BusinessTerms';
import { useIncomeViewOpened } from '../../analytics/incomeViewOpened';
import { useProfile, useWriteGate } from '../../session/me';
import { DocumentsList } from '../views/DocumentsList';
import { WithoutDocument } from '../../components/documentFirst/WithoutDocument';
import { WrittenOff } from '../../components/documentFirst/WrittenOff';
import { useWriteOffOn } from '../../data/writeOffQueries';
import { DocumentsDuePage } from '../views/DocumentsDuePage';
import { IssuedDocumentsPage } from '../views/IssuedDocuments';
import { PaymentsList } from '../views/PaymentsList';
import { ReceivablesList } from '../views/ReceivablesList';
import { incomeDocumentState, incomeViewAvailable, incomeViewForDocuments, useIncomeViewFacts } from '../views/incomeViews';
import { IncomeDocumentsList, type IncomeListSearch } from '../views/IncomeDocumentsList';
import { PageHeader } from '../views/shared';
import { ReviewLine } from '../review/ReviewLine';
import { ReviewInline } from '../review/ReviewPage';
import { InvoiceCopiesRow } from '../../components/invoices/InvoiceCopiesRow';
import { InvoicesBody } from '../views/InvoicesPage';
import { useIncomeListViewed } from '../../analytics/moneyLists';
import { IncomeStateFilter } from './IncomeStateFilter';
import { IncomeViewSwitch } from './IncomeViewSwitch';
import { OwedStrip } from './OwedStrip';

/**
 * MUT-1413 (ADR-486): Income, one page at `/owed`. Owed · Received · To issue · Documents are its views (`?view=`),
 * each the list it was before, drawn under one header with the two things Income does: Record income and Issue document.
 * The old Receivables, Payments and documents addresses redirect here (router). Invoices (MUT-509) is the inbox's own page.
 */
interface IncomePageProps {
  search: IncomePageSearch;
  setSearch: (next: IncomePageSearch) => void;
}

export function IncomePage({ search, setSearch }: IncomePageProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const facts = useIncomeViewFacts();
  const layoutC = facts.documents === true;
  // MUT-2073 (ADR-603): a business profile's Income opens on Documents; a bare address is All, `?view=owed` (an old link) To collect.
  const requested: IncomeView = search.view ?? (layoutC ? 'documents' : 'owed');
  // MUT-2030 (layout C): on a business profile Owed and Received are Documents on To collect / Collected.
  const view = incomeViewAvailable(incomeViewForDocuments(requested, facts), facts);
  const businessTerms = useBusinessTerms(profile);
  const docState = incomeDocumentState(requested, (INCOME_DOC_STATES as readonly string[]).includes(search.state ?? '') ? (search.state as (typeof INCOME_DOC_STATES)[number]) : undefined);
  const { filters: listSearch, drawer } = splitIncomeDrawer(search);
  const { view: _view, ...filters } = listSearch; // eslint-disable-line @typescript-eslint/no-unused-vars
  // Every write to the URL keeps the view; the shell's keys travel with `setSearch` itself.
  const go = (next: IncomePageSearch) => setSearch({ ...(view === 'owed' ? {} : { view }), ...next });
  // MUT-361: nothing to add, settle or re-date on a read-only profile.
  const { writable } = useWriteGate();
  const writeOffOn = useWriteOffOn();
  const { kinds, canSettle } = incomeAffordancesFor(profile, writable);
  const redate = redateAffordancesFor(profile, writable);
  const canIssue = useCanIssue(profile) && facts.issuing && !facts.issuesElsewhere;
  const [issuing, setIssuing] = useState(false);
  // MUT-2141: with issue first on, Issue document leads the header and Record without document is the text button beside it.
  const first = useIssueFirstLead();
  useIncomeViewOpened(view);
  // MUT-2227: the State filter's To review, in place: the inbox's list (or To review's income view) under the same button.
  const toReview = layoutC && view === 'documents' && search.state === 'to-review';
  // MUT-2542: an old To review address of this filter opens Waiting for you
  const waitsElsewhere = useWaitingOn() && toReview && facts.review;
  useIncomeListViewed('to-review', toReview && !waitsElsewhere);
  // MUT-2387: only on the document-first list, signed in, never for a submitter.
  const documentsShown = layoutC && view === 'documents' && !toReview;
  const undocumented = useShowUndocumented('income', profile.id, documentsShown && !isSubmitter(profile));
  // The entry whose drawer is open from the list, for what that drawer offers (issue or attach).
  const amounts = useIncomeAmounts(profile.id, { state: serverStateOf(docState) }, undocumented.on);
  const openedId = drawer.income ?? drawer.payment;
  const opened = openedId
    ? amounts.data?.pages.flatMap((page) => page.items).find((item) => item.source !== 'document' && item.id === openedId)
    : undefined;

  const openAdd = () => go({ ...filters, newIncome: (view === 'received' || (layoutC && view === 'documents' && docState === 'collected')) && kinds.includes('received') ? 'received' : kinds.includes('owed') ? 'owed' : kinds[0] } as IncomePageSearch);
  // The header copy carries ADD_BUTTON_ATTR (focus returns there after a save); an empty state reuses it without.
  const addButton = (header: boolean) =>
    kinds.length > 0 ? (
      <Button variant="primary" size="sm" onClick={openAdd} {...(header ? { [ADD_BUTTON_ATTR]: '' } : {})}>
        {t('hosted.income.add')}
      </Button>
    ) : undefined;

  // Layout C turns on once the setup read says issuing is here, so a business profile waits for it before drawing Owed or Received.
  const waitsForSetup = (requested === 'to-issue' || (businessTerms && (search.view === undefined || requested === 'owed' || requested === 'received'))) && !facts.ready;
  if (waitsElsewhere) return <Navigate to={`/p/${profile.id}/waiting`} search={{ filter: 'check', view: 'income', ...(search.item ? { item: search.item } : {}) } as never} replace />;
  return (
    <>
      <PageHeader help={view === 'owed' ? 'owed' : 'income'} title={t('hosted.destinations.income')}>
        <span className="hp-page-header-actions">
          {first.loading && <IssueFirstActionsSkeleton />}
          {first.lead && canIssue ? (
            <IssueFirstActions from="income_header" onRecord={() => { if (kinds.length > 0) openAdd(); }} />
          ) : (
            !first.loading && (
              <>
                {canIssue && (
                  <Button variant="secondary" size="sm" onClick={() => setIssuing(true)} data-testid="issue-open">
                    {t('hosted.issue.open')}
                  </Button>
                )}
                {addButton(true)}
              </>
            )
          )}
        </span>
      </PageHeader>
      {layoutC ? (
        <IncomeStateFilter active={view === 'to-issue' ? 'to-issue' : toReview ? 'to-review' : docState} setSearch={setSearch}>
          {undocumented.offered && <ShowUndocumentedSwitch on={undocumented.on} onChange={undocumented.set} />}
        </IncomeStateFilter>
      ) : (
        <IncomeViewSwitch active={view} />
      )}
      {!toReview && <ReviewLine profileId={profile.id} />}
      {waitsForSetup ? (
        <Skeleton />
      ) : toReview ? (
        facts.review ? (
          <ReviewInline open={search.item} setOpen={(item) => go({ state: 'to-review', ...(item ? { item } : {}) } as IncomePageSearch)} />
        ) : (
          <InvoicesBody
            embedded
            search={{ ...(search.filter ? { filter: search.filter } : {}), ...(search.invoice ? { invoice: search.invoice } : {}), ...(search.copies ? { copies: search.copies } : {}) }}
            setSearch={(next) => go({ state: 'to-review', ...next } as IncomePageSearch)}
            top={<InvoiceCopiesRow search={{ ...(search.copies ? { copies: search.copies } : {}) }} setSearch={(next) => go({ state: 'to-review', ...next } as IncomePageSearch)} />}
          />
        )
      ) : view === 'owed' ? (
        <>
          <OwedStrip filters={{ currency: filters.currency }} setFilters={(next) => go({ ...filters, ...next })} />
          <ReceivablesList
            filters={filters as ReceivableFilters}
            setFilters={go}
            addAction={addButton(false)}
            onRecordPayment={canSettle ? (receivableId) => go({ ...filters, settle: receivableId } as IncomePageSearch) : undefined}
            onRedate={redate.owed ? (receivableId) => go({ ...filters, income: receivableId } as IncomePageSearch) : undefined}
          />
          {/* MUT-1662: Owed's last row, what the person will not collect; hidden when empty. */}
          {writeOffOn && (
          <WrittenOff
            profile={profile}
            writable={writable}
            open={filters.writtenOff === true}
            onOpen={() => go({ ...filters, writtenOff: true } as IncomePageSearch)}
            onClose={() => go({ ...filters, writtenOff: undefined } as IncomePageSearch)}
          />
          )}
        </>
      ) : view === 'received' ? (
        <PaymentsList
          filters={filters as PaymentFilters}
          setFilters={go}
          addAction={addButton(false)}
          onRedate={redate.payments ? (paymentId) => go({ ...filters, payment: paymentId } as IncomePageSearch) : undefined}
        />
      ) : view === 'to-issue' ? (
        <DocumentsDuePage profile={profile} />
      ) : layoutC ? (
        <IncomeDocumentsList
          profile={profile}
          state={docState}
          search={filters as IncomeListSearch}
          onChange={(patch) => {
            const kept: IncomeListSearch = { ...(docState !== 'all' ? { state: docState } : {}), ...(filters.doc ? { doc: filters.doc } : {}), ...(filters.withoutDocument ? { withoutDocument: true as const } : {}) };
            const merged = Object.fromEntries(Object.entries({ ...kept, ...patch }).filter(([, v]) => v !== undefined));
            go(merged as IncomePageSearch);
          }}
          stateMenu
          showUndocumented={undocumented.on}
        />
      ) : facts.issuing ? (
        <>
          <IssuedDocumentsPage profile={profile} search={filters as DocumentsListSearch} setSearch={(next) => go({ ...(filters.withoutDocument ? { withoutDocument: true as const } : {}), ...next } as IncomePageSearch)} />
          {/* MUT-1652 (D9): Documents' last row, income marked not for invoice with no document; hidden when empty. */}
          <WithoutDocument
            profile={profile}
            enabled
            open={filters.withoutDocument === true}
            onOpen={() => go({ ...filters, withoutDocument: true } as IncomePageSearch)}
            onClose={() => go({ ...filters, withoutDocument: undefined } as IncomePageSearch)}
          />
        </>
      ) : (
        <FilesView />
      )}
      <IncomeDrawerHost
        profile={profile}
        drawer={drawer}
        documentFor={opened && opened.source !== 'document' ? opened : undefined}
        onClose={() => go(filters as IncomePageSearch)}
        onOpen={(next) => go({ ...filters, ...next } as IncomePageSearch)}
      />
      {issuing && (
        <IssueDocumentDrawer
          profile={profile}
          onClose={() => setIssuing(false)}
          onIssued={(doc) => {
            setIssuing(false);
            void navigate({ to: `/p/${profile.id}/documents/issued/${doc.id}`, search: { issued: true } } as never);
          }}
        />
      )}
    </>
  );
}

/** Where issuing is off, Documents is the profile's files, as it was. */
function FilesView() {
  const [filters, setFilters] = useState<DocumentFilters>({});
  return <DocumentsList filters={filters} setFilters={setFilters} />;
}
