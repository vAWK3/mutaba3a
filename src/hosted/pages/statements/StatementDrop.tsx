import { useRef, useState, type DragEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { PlanLimitNotice } from '../../components/PlanLimitNotice';
import { useOnline } from '../../data/useOnline';
import { useStatementUpload } from '../../data/useStatementUpload';
import './statements.css';

/** Where a statement's PDF is dropped or picked: on Statements, and in the + menu's drawer. `writable`: the person may upload here. */
export function StatementDrop({ profileId, writable }: { profileId: string; writable: boolean }) {
  const { t } = useLanguage();
  const online = useOnline();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const { onFiles, uploading, planLimit, byHand, continueWithGift, acceptingGift } = useStatementUpload(profileId);
  const disabled = !writable || !online || uploading;

  const take = (files: File[]) => {
    if (files.length > 0) void onFiles(files);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (!disabled) take(Array.from(event.dataTransfer.files));
  };

  return (
    <>
      {planLimit && <PlanLimitNotice limit={planLimit} onByHand={byHand} onContinue={continueWithGift} continuing={acceptingGift} />}
      {writable && (
        <div
          className={`hp-home-drop hp-stmt-drop${over ? ' hp-home-drop-over' : ''}`}
          data-testid="statement-drop"
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <strong>{t('hosted.statements.drop')}</strong>
          <span>{online ? t('hosted.statements.dropHint') : t('hosted.statements.offline')}</span>
          <Button variant="primary" size="sm" onClick={() => inputRef.current?.click()} disabled={disabled}>
            {t(uploading ? 'hosted.statements.uploading' : 'hosted.statements.chooseFile')}
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="application/pdf,.pdf"
            hidden
            data-testid="statement-input"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              take(files);
            }}
          />
        </div>
      )}
    </>
  );
}
