import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { Button } from '../../../components/ui/Button';
import { DateField } from '../../../components/ui/DateField';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type ExpenseReceipt } from '../../api/client';
import { RECEIPT_MIME_TYPES, checkReceiptFile } from '../../data/receiptFileRules';
import { uploadLibraryReceipt } from '../../data/receiptUpload';
import { PAPER_KINDS, linkRefusalOf, resolveOutcome, type LinkRefusal, type PaperKind, type WaitingPayment } from '../../data/linkedPapers';
import { useLinkMatches, useReadKind, type LinkRequest, type LinkSource, type Target } from '../../data/linkedPapersQueries';
import { profileKey } from '../../session/me';
import { useOnline } from '../../data/useOnline';
import { formatDay } from '../../format/dates';
import { ErrorIcon } from '../../../components/icons/generated';
import { RowGroup } from '../YouRows';
import { FilePreview } from './FilePreview';

/**
 * MUT-2178 (ux-refined §2.1): the two steps of linking a paper: the file (upload, From To review with Matches on top,
 * From Documents), then its kind and details. The primary names what will happen (the outcome resolver). It swaps in
 * where the list was, so there is no drawer on a drawer. Matching only orders the choices; a tap links.
 */
export interface TargetContext {
  creditsOn: boolean;
  billOpen: boolean;
  waiting: readonly WaitingPayment[];
  expenseNeedsReceipt: boolean;
}

type ReceiptRow = Pick<ExpenseReceipt, 'id' | 'filename' | 'mimeType' | 'filingStatus' | 'documentKind' | 'receivedOn' | 'suggested'>;

export interface LinkPaneProps {
  profileId: string;
  target: Target;
  context: TargetContext;
  /** Files already linked to this target (shown disabled). */
  linkedFileIds: ReadonlySet<string>;
  initialFile?: File | undefined;
  initialReceipt?: ReceiptRow | undefined;
  via: LinkRequest['via'];
  /** Several dropped files: "1 of 3". */
  progress?: { n: number; total: number } | undefined;
  onBack: () => void;
  onClose: () => void;
  /** Runs the link. `wait` true: the pane stays busy until it ends (a refusal comes back here). False: it closes at once. */
  onSubmit: (request: LinkRequest, wait: boolean) => Promise<void>;
}

const FILE_ACCEPT = RECEIPT_MIME_TYPES.join(',');
const typeOf = (mime: string) => (mime === 'application/pdf' ? 'PDF' : 'IMAGE');

export function LinkPane({ profileId, target, context, linkedFileIds, initialFile, initialReceipt, via, progress, onBack, onClose, onSubmit }: LinkPaneProps) {
  const { t, language } = useLanguage();
  const online = useOnline();
  const [picked, setPicked] = useState<LinkSource | null>(() => (initialReceipt ? { from: 'to_review', receipt: initialReceipt } : null));
  const [chosen, setChosen] = useState<PaperKind | null>(null);
  const [number, setNumber] = useState('');
  const [date, setDate] = useState('');
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  // MUT-429: the banner names why an expense refused the link; `true` = the generic line.
  const [banner, setBanner] = useState<LinkRefusal | false>(false);
  const [rank, setRank] = useState<number | null>(null);
  const [uploadedId, setUploadedId] = useState<string | null>(null);
  const [uploadFailed, setUploadFailed] = useState(false);
  const started = useRef(false);

  const pickFile = (file: File) => {
    const problem = checkReceiptFile(file);
    if (problem) {
      setBanner('other');
      return;
    }
    // A bill or an expense takes the file through the library, so the upload starts now and the reader can answer while the kind is chosen.
    const library = target.type === 'issued' ? null : uploadLibraryReceipt(profileId, file, crypto.randomUUID());
    if (library) {
      library.then((r) => setUploadedId(r.id), () => setUploadFailed(true));
    }
    setPicked({ from: 'upload', file, library });
    setRank(null);
  };
  useEffect(() => {
    if (initialFile && !started.current) {
      started.current = true;
      pickFile(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const read = useReadKind(profileId, picked?.from === 'upload' ? uploadedId : picked ? picked.receipt.id : null);
  const matchKind = picked && picked.from !== 'upload' ? ((picked.receipt.documentKind as PaperKind | null) ?? null) : null;
  const readerKind = read.kind ?? matchKind;
  const kind = chosen ?? readerKind;
  const resolved = useMemo(
    () => resolveOutcome({ target: target.type, kind, creditsOn: context.creditsOn, expenseNeedsReceipt: context.expenseNeedsReceipt, billOpen: context.billOpen, waiting: context.waiting, paymentId }),
    [target.type, kind, context, paymentId],
  );
  const showPayments = target.type === 'bill' && resolved.outcome === 'attached_payment' && context.waiting.length > 1;

  const submit = async () => {
    if (!picked || !kind) return;
    setBusy(true);
    setBanner(false);
    const request: LinkRequest = {
      profileId,
      target,
      source: picked,
      kind,
      number: target.type === 'issued' && number.trim() ? number.trim() : read.number,
      date: target.type === 'issued' && date ? date : read.date,
      resolved,
      via,
      matchRank: rank,
      readerKind,
    };
    // Pressing Link on an upload doesn't wait for it: the list's row carries the rest (§2.1.5). A redirect outcome waits.
    const background = resolved.outcome === 'linked' && picked.from === 'upload' && (target.type === 'issued' || uploadedId === null);
    const wait = !background;
    try {
      await onSubmit(request, wait);
    } catch (error) {
      const refusal = linkRefusalOf(error, target.type);
      // The expense is gone: the list of places to link to drops it.
      if (refusal === 'expenseGone') void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'link-targets') });
      setBanner(refusal);
      setBusy(false);
    }
  };

  const labelOf = () => {
    const key = `hosted.linkedDocs.${resolved.labelKey}`;
    return resolved.payment ? t(key, { date: formatDay(resolved.payment.paidOn, language) }) : t(key);
  };
  const kindGroupId = useId();
  const title = t('hosted.linkedDocs.add');

  return (
    <section className="hp-link-pane" aria-label={title} data-testid="link-pane">
      <header className="hp-link-pane-head">
        <Button type="button" variant="ghost" size="sm" onClick={() => (picked && !initialFile && !initialReceipt ? setPicked(null) : onBack())}>
          {t('common.back')}
        </Button>
        <h3>{title}</h3>
        {progress && (
          <span className="hp-link-pane-count" aria-live="polite">
            {t('hosted.linkedDocs.dropCount', { n: progress.n, total: progress.total })}
          </span>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label={t('common.close')}>
          ✕
        </Button>
      </header>
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(banner === 'other' ? 'hosted.linkedDocs.linkFailed' : `hosted.linkedDocs.refused.${banner}`)}</span>
        </div>
      )}
      {!picked ? (
        <FileStep profileId={profileId} target={target} linkedFileIds={linkedFileIds} online={online} onFile={pickFile} onReceipt={(receipt, source, matchRank) => { setPicked({ from: source, receipt }); setRank(matchRank); }} />
      ) : (
        <div className="hp-link-kind">
          {picked.from === 'upload' && <FilePreview file={picked.file} />}
          <p className="hp-link-file" dir="auto">
            {picked.from === 'upload' ? picked.file.name : picked.receipt.filename}
            <small> · {t(`hosted.linkedDocs.fileType.${typeOf(picked.from === 'upload' ? picked.file.type : picked.receipt.mimeType) === 'PDF' ? 'pdf' : 'photo'}`)}</small>
          </p>
          <span id={kindGroupId} className="hp-link-label">
            {t('hosted.linkedDocs.kind')}
          </span>
          <SegmentedControl
            layout="chips"
            labelledBy={kindGroupId}
            options={PAPER_KINDS.map((k) => ({ value: k, label: t(`hosted.receipts.kind.${k}`) }))}
            value={(kind ?? '') as PaperKind}
            onChange={setChosen}
          />
          {target.type === 'issued' && (
            <div className="hp-link-fields">
              <label>
                <span>{t('hosted.linkedDocs.number')}</span>
                <input className="hp-input" dir="ltr" value={number} placeholder={read.number ?? ''} onChange={(e) => setNumber(e.target.value)} maxLength={80} />
              </label>
              <label>
                <span>{t('hosted.linkedDocs.date')}</span>
                <DateField value={date} onValueChange={setDate} />
              </label>
            </div>
          )}
          {showPayments && (
            <fieldset className="hp-link-payments">
              <legend>{t('hosted.linkedDocs.payment')}</legend>
              {context.waiting.map((p) => (
                <label key={p.billPaymentId}>
                  <input type="radio" name="link-payment" checked={resolved.payment?.billPaymentId === p.billPaymentId} onChange={() => setPaymentId(p.billPaymentId)} />
                  <span>{formatDay(p.paidOn, language)}</span>
                </label>
              ))}
            </fieldset>
          )}
          {uploadFailed && <p className="hp-link-error">{t('hosted.linkedDocs.uploadFailed')}</p>}
          <p className="sr-only" role="status" aria-live="polite">
            {kind ? labelOf() : ''}
          </p>
          <Button type="button" disabled={!kind || !online || uploadFailed} aria-busy={busy || undefined} onClick={() => void submit()}>
            {kind ? labelOf() : t('hosted.linkedDocs.link')}
          </Button>
        </div>
      )}
    </section>
  );
}

interface FileStepProps {
  profileId: string;
  target: Target;
  linkedFileIds: ReadonlySet<string>;
  online: boolean;
  onFile: (file: File) => void;
  onReceipt: (receipt: ReceiptRow, source: 'to_review' | 'documents', matchRank: number | null) => void;
}

function FileStep({ profileId, target, linkedFileIds, online, onFile, onReceipt }: FileStepProps) {
  const { t } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<'to_review' | 'documents' | null>(null);
  const [search, setSearch] = useState('');
  const toReview = useQuery({ queryKey: profileKey(profileId, 'receipts', 'link-source', 'TO_REVIEW'), queryFn: () => api.listReceipts(profileId, { filingStatus: 'TO_REVIEW', limit: 24 }), staleTime: 15_000 });
  const documents = useQuery({ queryKey: profileKey(profileId, 'receipts', 'link-source', 'FILED'), queryFn: () => api.listReceipts(profileId, { filingStatus: 'FILED', limit: 24 }), enabled: open === 'documents', staleTime: 15_000 });
  const matches = useLinkMatches(profileId, target, open === 'to_review');
  const waiting = toReview.data?.items ?? [];
  const matchRows = matches.data?.items ?? [];
  const matchIds = new Set(matchRows.map((m) => m.receipt.id));
  const rest = waiting.filter((r) => !matchIds.has(r.id));
  const shown = (documents.data?.items ?? []).filter((r) => search.trim() === '' || r.filename.toLowerCase().includes(search.trim().toLowerCase()));

  const rowOf = (r: ReceiptRow, source: 'to_review' | 'documents', rank: number | null) => {
    const already = linkedFileIds.has(r.id);
    return (
      <li key={r.id}>
        <button type="button" className="hp-link-file-row press" disabled={already} onClick={() => onReceipt(r, source, rank)}>
          <span dir="auto">{r.filename}</span>
          <small>{already ? t('hosted.linkedDocs.already') : r.documentKind ? t(`hosted.receipts.kind.${r.documentKind}`) : ''}</small>
        </button>
      </li>
    );
  };

  return (
    <div className="hp-link-files">
      <input ref={input} type="file" accept={FILE_ACCEPT} hidden data-testid="link-file-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      <RowGroup>
        <button type="button" className="hp-you-row press" disabled={!online} onClick={() => input.current?.click()}>
          <span className="hp-you-row-text"><span className="hp-you-row-label">{t('hosted.linkedDocs.source.upload')}</span></span>
        </button>
        <button type="button" className="hp-you-row press" aria-expanded={open === 'to_review'} aria-disabled={waiting.length === 0 || undefined} onClick={() => waiting.length > 0 && setOpen(open === 'to_review' ? null : 'to_review')}>
          <span className="hp-you-row-text"><span className="hp-you-row-label">{t('hosted.linkedDocs.source.toReview', { count: waiting.length })}</span></span>
        </button>
        {open === 'to_review' && (
          <div className="hp-link-list">
            {matchRows.length > 0 && (
              <>
                <h4>{t('hosted.linkedDocs.matches')}</h4>
                <ul>{matchRows.map((m, i) => rowOf(m.receipt, 'to_review', i + 1))}</ul>
              </>
            )}
            <ul>{rest.map((r) => rowOf(r, 'to_review', null))}</ul>
          </div>
        )}
        <button type="button" className="hp-you-row press" aria-expanded={open === 'documents'} onClick={() => setOpen(open === 'documents' ? null : 'documents')}>
          <span className="hp-you-row-text"><span className="hp-you-row-label">{t('hosted.linkedDocs.source.documents')}</span></span>
        </button>
        {open === 'documents' && (
          <div className="hp-link-list">
            <input className="hp-input" type="search" value={search} aria-label={t('hosted.linkedDocs.search')} placeholder={t('hosted.linkedDocs.search')} onChange={(e) => setSearch(e.target.value)} />
            {shown.length === 0 && !documents.isLoading && <p className="hp-link-empty">{t('hosted.linkedDocs.noResults')}</p>}
            <ul>{shown.map((r) => rowOf(r, 'documents', null))}</ul>
          </div>
        )}
      </RowGroup>
    </div>
  );
}
