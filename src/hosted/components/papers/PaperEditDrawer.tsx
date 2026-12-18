import { useId, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { DateInput } from '../../../components/ui/DateInput';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, type BusinessPaperRow } from '../../api/client';
import { paperFileProblem, paperLabel, PAPER_ACCEPT } from '../../data/paperRules';
import { useRemovePaper, useRestorePaper, useSavePaper } from '../../data/paperQueries';
import { useOnline } from '../../data/useOnline';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import './papers.css';

/**
 * MUT-2224 (W3 final): add or replace one paper. A file (drag-drop or pick; PDF, JPG, PNG), the dates, Save. An existing
 * paper's dates change without a new file; Remove sits in the footer and its toast offers Undo (the server keeps it 30 days).
 */
export function PaperEditDrawer({ profileId, row, onClose }: { profileId: string; row: BusinessPaperRow; onClose: () => void }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const online = useOnline();
  const ids = useId();
  const input = useRef<HTMLInputElement>(null);
  const existing = row.paper;
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [issuedOn, setIssuedOn] = useState(existing?.issuedOn ?? '');
  const [expiresOn, setExpiresOn] = useState(existing?.expiresOn ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = useSavePaper(profileId);
  const remove = useRemovePaper(profileId);
  const restore = useRestorePaper(profileId);
  const label = paperLabel(row, language);

  const choose = (next: File | undefined) => {
    if (!next) return;
    const problem = paperFileProblem(next);
    setError(problem === 'type' ? t('hosted.papers.errType') : problem === 'size' ? t('hosted.papers.errSize') : null);
    setFile(problem ? null : next);
  };

  const canSave = online && !save.isPending && (file !== null || existing !== null);
  const submit = () => {
    if (!canSave) return;
    save.mutate(
      { row, ...(file ? { file } : {}), issuedOn: issuedOn || null, expiresOn: expiresOn || null },
      { onSuccess: onClose, onError: (e) => setError(e instanceof ApiError ? e.message : t('hosted.papers.saveErr')) },
    );
  };

  const onRemove = () =>
    remove.mutate(row.kind, {
      onSuccess: () => {
        showToast(t('hosted.papers.removed', { paper: label }), { tone: 'info', motion: 'undo', action: { label: t('hosted.papers.undo'), onAction: () => restore.mutate(row.kind) } });
        onClose();
      },
      onError: (e) => setError(e instanceof ApiError ? e.message : t('hosted.papers.saveErr')),
    });

  const footer = (
    <div className="drawer-footer-right">
      {existing && (
        <Button type="button" variant="ghost" onClick={onRemove} isLoading={remove.isPending} data-testid="paper-remove">
          {t('hosted.papers.remove')}
        </Button>
      )}
      <Button type="button" onClick={submit} isLoading={save.isPending} disabled={!canSave} data-testid="paper-save">
        {t('common.save')}
      </Button>
    </div>
  );

  const dates = (
    <>
      <div className="form-group">
        <label className="form-label" htmlFor={`${ids}-exp`}>
          {t('hosted.papers.expiresOn')}
        </label>
        <DateInput id={`${ids}-exp`} className="input" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor={`${ids}-iss`}>
          {t('hosted.papers.issuedOn')}
        </label>
        <DateInput id={`${ids}-iss`} className="input" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
      </div>
    </>
  );

  return (
    <Drawer title={t('hosted.papers.editTitle', { paper: label })} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      <div className="hp-paper-form" data-testid="paper-drawer">
        <label
          className="hp-paper-drop"
          data-over={over}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            choose(e.dataTransfer.files[0]);
          }}
        >
          <input ref={input} type="file" accept={PAPER_ACCEPT} aria-label={t('hosted.papers.file')} onChange={(e) => choose(e.target.files?.[0])} data-testid="paper-file" />
          <span dir="auto">{file ? file.name : existing?.file ? existing.file.name : t('hosted.papers.drop')}</span>
          <span className="hp-paper-sub">{file || existing ? t('hosted.papers.replaceFile') : t('hosted.papers.fileTypes')}</span>
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {dates}
      </div>
    </Drawer>
  );
}
