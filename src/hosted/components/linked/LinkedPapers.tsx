import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { listVisibility, type LinkedRowModel, type PaperKind } from '../../data/linkedPapers';
import { performLink, refreshTarget, relinkPaper, unlinkPaper, type LinkRequest, type Target } from '../../data/linkedPapersQueries';
import { useOnline } from '../../data/useOnline';
import { formatDay } from '../../format/dates';
import { RowButton, RowGroup } from '../YouRows';
import { useToast } from '../Toast';
import { LinkPane, type TargetContext } from './LinkPane';
import { PaperKindGlyph } from './PaperKindGlyph';
import { PaperTitle } from './PaperTitle';
import { paperTitleText } from './paperTitleText';
import { PaperViewer } from './PaperViewer';

/**
 * MUT-2178 (epic MUT-2175, ADR-643; ux-refined §1, §2): Linked documents with outside papers, on an issued document, a bill
 * and an expense: the rows, the Link a document row last, the drop target, the link pane and the paper viewer that swap in
 * where the list was. Papers carry no money: rows show date · file type, never an amount. The caller renders nothing
 * when LINKED_PAPERS is off; this component is the flag-on view.
 */
export interface LinkedPapersProps {
  profileId: string;
  target: Target;
  /** Rows the server derived, in order (money rows and papers). */
  rows: readonly LinkedRowModel[];
  /** Already-built rows that come first (an issued document's chain), and how many are not the current one. */
  leadRows?: ReactNode;
  leadCount?: number;
  context: TargetContext;
  canWrite: boolean;
  /** A money row was tapped (a payment receipt, a credit, the bill's file). */
  onOpenMoney?: (row: LinkedRowModel, position: number) => void;
  /** After a link whose outcome is Apply: the caller opens its credit pane. */
  onApply?: () => void;
  /** Re-read the target (the caller's own query). */
  onReread: () => void;
}

interface Pending {
  id: string;
  title: string;
  phase: 'uploading' | 'failed';
  retry: () => void;
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export function LinkedPapers({ profileId, target, rows, leadRows, leadCount = 0, context, canWrite, onOpenMoney, onApply, onReread }: LinkedPapersProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const online = useOnline();
  const [view, setView] = useState<{ t: 'list' } | { t: 'link'; files: File[]; index: number; via: LinkRequest['via'] } | { t: 'paper'; row: LinkedRowModel }>({ t: 'list' });
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const [live, setLive] = useState('');
  const linkRow = useRef<HTMLButtonElement>(null);
  const seen = useRef<Set<string> | null>(null);

  // The rows that arrive after a link or an Undo tint once.
  useEffect(() => {
    const keys = new Set(rows.map((r) => r.key));
    if (seen.current) {
      const fresh = rows.filter((r) => !seen.current!.has(r.key));
      if (fresh.length > 0) {
        setFlash(new Set(fresh.map((r) => r.key)));
        setLive(fresh.map((r) => paperTitleText(t, r.kind, r.number)).join(', '));
        const timer = window.setTimeout(() => setFlash(new Set()), 700);
        seen.current = keys;
        return () => window.clearTimeout(timer);
      }
    }
    seen.current = keys;
    return undefined;
  }, [rows, t]);

  const others = rows.filter((r) => !r.current).length + leadCount;
  const visibility = listVisibility({ canWrite, rowsOtherThanCurrent: others });
  const allow = canWrite && online;

  if (visibility === 'none' && pending.length === 0) return null;

  const back = () => {
    setView({ t: 'list' });
    window.requestAnimationFrame(() => linkRow.current?.focus());
  };
  const done = () => setView({ t: 'list' });

  const run = async (request: LinkRequest, wait: boolean): Promise<void> => {
    const id = crypto.randomUUID();
    const title = request.source.from === 'upload' ? `${t(request.source.file.type === 'application/pdf' ? 'hosted.linkedDocs.fileType.pdf' : 'hosted.linkedDocs.fileType.photo')} · ${hhmm(new Date())}` : request.source.receipt.filename;
    const attempt = async (): Promise<void> => {
      const result = await performLink(request);
      setPending((list) => list.filter((p) => p.id !== id));
      refreshTarget(queryClient, profileId, target);
      onReread();
      if (request.resolved.outcome === 'apply_credit' && result.receiptId) onApply?.();
    };
    if (!wait) {
      const add = (phase: Pending['phase']) => setPending((list) => [...list.filter((p) => p.id !== id), { id, title, phase, retry: () => { add('uploading'); void attempt().catch(() => add('failed')); } }]);
      add('uploading');
      done();
      void attempt().catch(() => add('failed'));
      return;
    }
    await attempt();
    done();
  };

  const advance = () => {
    if (view.t !== 'link') return;
    if (view.index + 1 < view.files.length) setView({ ...view, index: view.index + 1 });
    else done();
  };

  const submit = async (request: LinkRequest, wait: boolean) => {
    await run(request, wait);
    if (view.t === 'link' && view.files.length > 1 && view.index + 1 < view.files.length) setView({ ...view, index: view.index + 1 });
  };

  const unlink = async (row: LinkedRowModel) => {
    if (!row.fileId) return;
    const fileId = row.fileId;
    setView({ t: 'list' });
    try {
      await unlinkPaper(profileId, target, fileId);
    } catch {
      showToast(t('hosted.linkedDocs.linkFailed'));
      return;
    }
    void trackPortal('paper_unlinked', { target: target.type, kind: (row.kind ?? 'other').toString().toLowerCase() });
    refreshTarget(queryClient, profileId, target);
    onReread();
    showToast(t('hosted.linkedDocs.unlinked'), {
      tone: 'info',
      motion: 'undo',
      action: {
        label: t('hosted.linkedDocs.undo'),
        onAction: () => {
          void relinkPaper(profileId, target, fileId).then(() => {
            void trackPortal('paper_linked', { target: target.type, kind: (row.kind ?? 'other').toString().toLowerCase(), via: 'undo', source: 'none', outcome: 'linked', reader_kind_kept: 'unread' });
            refreshTarget(queryClient, profileId, target);
            onReread();
          });
        },
      },
    });
  };

  const openRow = (row: LinkedRowModel, position: number) => {
    void trackPortal('linked_documents_opened', { target: target.type, row: row.row === 'chain' ? 'paper' : row.row, kind: row.kind ? row.kind.toLowerCase() : 'unread', position });
    if (row.row === 'paper') setView({ t: 'paper', row });
    else onOpenMoney?.(row, position);
  };

  if (view.t === 'link' && canWrite) {
    const file = view.files[view.index];
    return (
      <div data-testid="linked-documents">
        <LinkPane
          key={`${view.index}-${file?.name ?? ''}`}
          profileId={profileId}
          target={target}
          context={context}
          linkedFileIds={new Set(rows.map((r) => r.fileId).filter((id): id is string => !!id))}
          initialFile={file}
          via={view.via}
          progress={view.files.length > 1 ? { n: view.index + 1, total: view.files.length } : undefined}
          onBack={advance}
          onClose={done}
          onSubmit={submit}
        />
      </div>
    );
  }
  if (view.t === 'paper') {
    return (
      <div data-testid="linked-documents">
        <PaperViewer profileId={profileId} target={target} row={view.row} canUnlink={allow} onBack={back} onUnlink={() => void unlink(view.row)} />
      </div>
    );
  }

  const dropFiles = (event: DragEvent) => {
    if (!allow) return;
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) setView({ t: 'link', files, index: 0, via: 'drop' });
  };
  const dragOver = (event: DragEvent) => {
    if (!allow) return;
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault();
      setDragging(true);
    }
  };

  return (
    <div
      data-testid="linked-documents"
      className={`hp-linked${dragging ? ' hp-linked--drop' : ''}`}
      onDragOver={dragOver}
      onDragEnter={dragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={dropFiles}
    >
      <p className="sr-only" role="status" aria-live="polite">
        {live}
      </p>
      {dragging && <span className="hp-linked-drop-label">{t('hosted.linkedDocs.drop')}</span>}
      <RowGroup label={visibility === 'link-only' && pending.length === 0 ? undefined : t('hosted.issueFirst.linkedDocuments')}>
        {leadRows}
        {rows.map((row, index) => {
          const paper = row.row === 'paper';
          const fileLabel = row.fileType ? t(row.fileType === 'PDF' ? 'hosted.linkedDocs.fileType.pdf' : 'hosted.linkedDocs.fileType.photo') : null;
          const sub = row.sub ?? [row.date ? formatDay(row.date, language) : null, fileLabel].filter(Boolean).join(' · ');
          return (
            <RowButton
              key={row.key}
              lead={<PaperKindGlyph kind={row.kind} />}
              label={<PaperTitle kind={row.kind} number={row.number} />}
              sub={sub || undefined}
              current={row.current && !paper}
              className={flash.has(row.key) ? 'row-flash' : undefined}
              onClick={() => openRow(row, leadCount + index + 1)}
            />
          );
        })}
        {pending.map((p) => (
          <RowButton
            key={p.id}
            lead={<PaperKindGlyph kind={null} />}
            label={p.title}
            sub={p.phase === 'failed' ? <span className="hp-link-error">{t('hosted.linkedDocs.uploadFailed')}</span> : t('hosted.receipts.uploading')}
            onClick={() => p.phase === 'failed' && p.retry()}
            inert={p.phase !== 'failed'}
          />
        ))}
        {visibility !== 'list-no-link' && (
          <button
            ref={linkRow}
            type="button"
            className="hp-you-row hp-you-row--action press"
            aria-disabled={!allow || undefined}
            onClick={() => allow && setView({ t: 'link', files: [], index: 0, via: 'page' })}
          >
            <span className="hp-you-row-text">
              <span className="hp-you-row-label">{t('hosted.linkedDocs.add')}</span>
            </span>
          </button>
        )}
      </RowGroup>
    </div>
  );
}

export type { PaperKind };
