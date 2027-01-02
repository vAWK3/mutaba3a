import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useLanguage } from '../../../../lib/i18n/core';
import { Badge } from '../../../../components/ui/Badge';
import { Button } from '../../../../components/ui/Button';
import { api, type AccountantClientWithStats, type BusinessPaperKind, type DocumentRequest, type DocumentRequestLink, type RequestedDocument } from '../../../api/client';
import { Drawer } from '../../../components/Drawer';
import { InPlaceConfirm } from '../../../components/InPlaceConfirm';
import { Skeleton, Unreachable } from '../../../components/QueryView';
import { useToast } from '../../../components/Toast';
import { useAttemptKey } from '../../../data/attemptKey';
import { useDocumentRequest, useRefetchRequests, useRequestOptions } from '../../../data/requestQueries';
import { formatDay } from '../../../format/dates';
import { LinkAndCode } from './LinkAndCode';
import { Problem } from './Problem';
import { ReplacePaper } from './ReplacePaper';
import { canAdd, documentTag, fileOpens, forEmptyPlaces, isOpenRequest, REASON_MAX, requestProblem, requestState } from './requestRules';
import { useDocumentName } from './useDocumentName';
import { useShownName } from '../../../data/businessName';

/**
 * MUT-1850: one request. Each document with its state, View, Send back and Add to business papers; Add all for the empty
 * places; Remind (email only), a new link and code (link only) and Cancel. A read-only grant sees and opens.
 */
interface Props {
  client: AccountantClientWithStats;
  requestId: string;
  onClose: () => void;
}

export function RequestDrawer({ client, requestId, onClose }: Props) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const query = useDocumentRequest(client.profileId, requestId);
  if (query.data && !query.isError) return <Request client={client} request={query.data} onClose={onClose} onStale={() => void query.refetch()} />;
  return (
    <Drawer title={bizName(client)} onClose={onClose} closeLabel={t('common.close')}>
      {query.isError ? <Unreachable onRetry={() => void query.refetch()} /> : <Skeleton rows={5} />}
    </Drawer>
  );
}

/** Opens a signed file. The tab is opened on the press, so no browser blocks it while the link is fetched. */
async function openSigned(fetchUrl: () => Promise<{ url: string }>) {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    const { url } = await fetchUrl();
    if (tab) tab.location.href = url;
    else window.location.assign(url);
  } catch (error) {
    tab?.close();
    throw error;
  }
}

function Request({ client, request, onClose, onStale }: { client: AccountantClientWithStats; request: DocumentRequest; onClose: () => void; onStale: () => void }) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const showToast = useToast();
  const clientId = client.profileId;
  const refetch = useRefetchRequests(clientId);
  const attempt = useAttemptKey();
  const nameOf = useDocumentName();
  const [problem, setProblem] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [link, setLink] = useState<DocumentRequestLink | null>(null);
  const [confirming, setConfirming] = useState<'cancel' | 'link' | null>(null);
  // The recipient's phone and language are only needed once there is a link to pass on.
  const options = useRequestOptions(clientId, link !== null);

  const run = useMutation({
    mutationFn: (action: () => Promise<string | void>) => action(),
    onMutate: () => setProblem(null),
    onSuccess: async (done) => {
      attempt.succeeded();
      if (done) showToast(t(done), { tone: 'info' });
      await refetch();
    },
    onError: (error) => {
      setProblem(requestProblem(error));
      // What was on screen is old: read it again.
      onStale();
      void refetch();
    },
  });
  const busy = run.isPending;
  const key = (body: unknown) => attempt.keyFor(body);
  const view = (open: () => Promise<{ url: string }>) => {
    setProblem(null);
    void openSigned(open).catch((error) => setProblem(requestProblem(error)));
  };
  const viewDocument = (doc: RequestedDocument) => view(() => api.requestedDocumentFile(clientId, request.id, doc.id));

  const add = (doc: RequestedDocument) =>
    run.mutate(async () => {
      const body = { submission: doc.submission, replaces: doc.paper?.current?.id ?? null };
      await api.addRequestedToPapers(clientId, request.id, doc.id, body, key(['add', doc.id, body]));
      setReplacing(null);
      return 'hosted.docRequests.added';
    });
  const addAll = () =>
    run.mutate(async () => {
      const result = await api.addAllRequestedToPapers(clientId, request.id, key(['all', request.id, forEmptyPlaces(request.documents).map((d) => d.id)]));
      if (result.skipped.some((s) => s.reason !== 'NO_PLACE' && !request.documents.find((d) => d.id === s.documentId)?.paper?.current)) setProblem('someSkipped');
      return result.added.length > 0 ? 'hosted.docRequests.added' : undefined;
    });
  const sendBack = (doc: RequestedDocument, reason: string, done: () => void) =>
    run.mutate(async () => {
      const body = { submission: doc.submission, reason };
      await api.sendDocumentBack(clientId, request.id, doc.id, body, key(['back', doc.id, body]));
      done();
    });
  const remind = () =>
    run.mutate(async () => {
      await api.remindDocumentRequest(clientId, request.id, key(['remind', request.id, request.remindedAt]));
      return 'hosted.docRequests.reminded';
    });
  const cancel = () =>
    run.mutate(async () => {
      await api.cancelDocumentRequest(clientId, request.id, key(['cancel', request.id]));
      setConfirming(null);
    });
  const newLink = async () => {
    setProblem(null);
    setConfirming(null);
    try {
      setLink(await api.documentRequestLink(clientId, request.id, true));
    } catch (error) {
      setProblem(requestProblem(error));
      onStale();
    }
  };

  const replaced = replacing ? request.documents.find((d) => d.id === replacing) : undefined;
  if (replaced?.paper?.current && canAdd(replaced)) {
    const { kind, current } = replaced.paper;
    return (
      <Drawer
        title={t('hosted.docRequests.replace.title', { paper: nameOf(replaced) })}
        onClose={onClose}
        closeLabel={t('common.close')}
        footer={
          <div className="drawer-footer-right">
            <Button type="button" variant="secondary" onClick={() => setReplacing(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" isLoading={busy} onClick={() => add(replaced)} data-testid="replace-confirm">
              {t('hosted.docRequests.replace.confirm')}
            </Button>
          </div>
        }
      >
        <p className="hp-muted">
          <bdi dir="auto">{bizName(client)}</bdi>
        </p>
        <Problem code={problem} />
        <ReplacePaper
          current={{ at: current.savedAt, onView: () => view(() => api.businessPaperFile(clientId, kind as BusinessPaperKind)) }}
          next={{ at: replaced.receivedAt, onView: () => viewDocument(replaced) }}
        />
      </Drawer>
    );
  }

  if (link) {
    return (
      <Drawer
        title={t('hosted.docRequests.linkAndCode')}
        onClose={onClose}
        closeLabel={t('common.close')}
        footer={
          <Button type="button" onClick={() => setLink(null)}>
            {t('hosted.docRequests.done')}
          </Button>
        }
      >
        <p className="hp-muted">
          <bdi dir="auto">{bizName(client)}</bdi>
        </p>
        {!options.isPending && <LinkAndCode link={link} phone={options.data?.recipient.phone ?? client.contactPhone ?? client.ownerPhone ?? null} language={options.data?.language ?? 'ar'} />}
      </Drawer>
    );
  }

  const open = isOpenRequest(request.status);
  const all = request.canWrite ? forEmptyPlaces(request.documents) : [];
  const state = requestState(request);
  const byEmail = request.delivery === 'EMAIL';
  const footer =
    request.canWrite && (open || all.length > 1) ? (
      confirming ? (
        <InPlaceConfirm
          message={t(confirming === 'cancel' ? 'hosted.docRequests.cancelConfirm' : 'hosted.docRequests.newLinkConfirm')}
          cancelLabel={t('hosted.docRequests.keep')}
          confirmLabel={t(confirming === 'cancel' ? 'hosted.docRequests.cancel' : 'hosted.docRequests.newLink')}
          variant={confirming === 'cancel' ? 'danger' : 'primary'}
          busy={busy}
          onCancel={() => setConfirming(null)}
          onConfirm={() => (confirming === 'cancel' ? cancel() : void newLink())}
        />
      ) : (
        <div className="hp-req-actions">
          {all.length > 1 && (
            <Button type="button" className="hp-req-main" disabled={busy} onClick={addAll} data-testid="request-add-all">
              {t('hosted.docRequests.addAll', { count: all.length })}
            </Button>
          )}
          {open && byEmail && (
            <Button type="button" variant="secondary" disabled={busy} onClick={remind}>
              {t('hosted.docRequests.remind')}
            </Button>
          )}
          {open && !byEmail && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirming('link')}>
              {t('hosted.docRequests.newLink')}
            </Button>
          )}
          {open && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirming('cancel')}>
              {t('hosted.docRequests.cancel')}
            </Button>
          )}
        </div>
      )
    ) : undefined;

  return (
    <Drawer title={bizName(client)} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      <p className="hp-req-sub">
        <span className="hp-muted">
          {request.dueOn ? `${t('hosted.docRequests.dueOn', { date: formatDay(request.dueOn, language) })}` : formatDay(request.createdAt.slice(0, 10), language)}
          {client.ownerName && (
            <>
              {' · '}
              <bdi dir="auto">{client.ownerName}</bdi>
            </>
          )}
        </span>
        {state.tone ? <Badge variant={state.tone}>{t(`hosted.docRequests.state.${state.key}`)}</Badge> : state.key !== 'open' && <span>{t(`hosted.docRequests.state.${state.key}`)}</span>}
      </p>
      {request.declineNote && (
        <p className="hp-req-note" dir="auto">
          {request.declineNote}
        </p>
      )}
      {!request.fresh && <p className="hp-muted" role="status">{t('hosted.docRequests.stale')}</p>}
      {request.emailWaiting && <p className="hp-muted" role="status">{t('hosted.docRequests.emailWaiting')}</p>}
      <Problem code={problem} />
      <ul className="hp-req-documents">
        {request.documents.map((doc) => (
          <Document
            key={doc.id}
            doc={doc}
            status={request.status}
            name={nameOf(doc)}
            canWrite={request.canWrite}
            busy={busy}
            onView={() => viewDocument(doc)}
            onAdd={() => (doc.paper?.current ? setReplacing(doc.id) : add(doc))}
            onSendBack={(reason, done) => sendBack(doc, reason, done)}
          />
        ))}
      </ul>
    </Drawer>
  );
}

interface DocumentProps {
  doc: RequestedDocument;
  status: DocumentRequest['status'];
  name: string;
  canWrite: boolean;
  busy: boolean;
  onView: () => void;
  onAdd: () => void;
  onSendBack: (reason: string, done: () => void) => void;
}

function Document({ doc, status, name, canWrite, busy, onView, onAdd, onSendBack }: DocumentProps) {
  const { t } = useLanguage();
  const id = useId();
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  const tag = documentTag(doc, status);
  // Sent back, a completed request opens again; a cancelled or declined one takes nothing back.
  const canSendBack = canWrite && doc.status === 'SUBMITTED' && !doc.paper?.added && (isOpenRequest(status) || status === 'COMPLETED');
  return (
    <li className="hp-req-document" data-testid="requested-document">
      <div className="hp-req-document-head">
        <strong id={id}>
          <bdi dir="auto">{name}</bdi>
        </strong>
        {tag && <Badge variant={tag.tone}>{t(`hosted.docRequests.doc.${tag.key}`)}</Badge>}
      </div>
      {doc.status === 'REJECTED' && doc.rejectReason && (
        <p className="hp-muted" dir="auto">
          {doc.rejectReason}
        </p>
      )}
      {doc.status === 'PENDING' && doc.problem && <p className="hp-muted">{t('hosted.docRequests.doc.unsafe')}</p>}
      {returning && canSendBack ? (
        <form
          className="hp-req-return"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim()) onSendBack(reason.trim(), () => setReturning(false));
          }}
        >
          <input className="input" dir="auto" autoFocus maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} aria-label={t('hosted.docRequests.reason')} placeholder={t('hosted.docRequests.reason')} data-testid="return-reason" />
          <div className="hp-req-actions">
            <Button type="submit" size="sm" disabled={!reason.trim() || busy}>
              {t('hosted.docRequests.sendBack')}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setReturning(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        (fileOpens(doc) || canSendBack) && (
          <div className="hp-req-actions">
            {fileOpens(doc) && (
              <Button type="button" variant="ghost" size="sm" onClick={onView} aria-describedby={id}>
                {t('hosted.docRequests.view')}
              </Button>
            )}
            {canWrite && canAdd(doc) && (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onAdd} aria-describedby={id}>
                {t('hosted.docRequests.addToPapers')}
              </Button>
            )}
            {canSendBack && (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setReturning(true)} aria-describedby={id}>
                {t('hosted.docRequests.sendBack')}
              </Button>
            )}
          </div>
        )
      )}
    </li>
  );
}
