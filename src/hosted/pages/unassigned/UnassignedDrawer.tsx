import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { api, type HostedProfile } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { ReceiptPreview } from '../../components/ReceiptPreview';
import { unassignedKey, type AssignTo, type FileResult, type Unassigned, type UnassignedFile } from '../../data/unassignedQueries';
import { formatDay } from '../../format/dates';
import { NewParty, PickParty } from './PartyPanes';
import { arrivedOn, moveTargets, readParty, refusalKey, sharedAbilities, usableSuggestion } from './unassignedRules';
import { amountOf, reasonOf } from './unassignedWords';

export type Pane = 'file' | 'pick' | 'newSupplier' | 'newCustomer' | 'move';
const FORM_ID = 'hosted-unassigned-new';

export interface UnassignedDrawerProps {
  profile: HostedProfile;
  list: Unassigned;
  /** One file, or the selected ones (then it opens on a choice, never on a file). */
  files: readonly UnassignedFile[];
  start?: Pane;
  writable: boolean;
  refusal?: FileResult;
  onClose: () => void;
  onAccept: () => void;
  onAssign: (to: AssignTo, way: 'chosen' | 'new') => void;
  onMove: (target: { id: string; name: string }) => void;
  onDelete: () => void;
}

/** MUT-2547: one file with what was read, whose it probably is and why, and everything that can be done with it. */
export function UnassignedDrawer({ profile, list, files, start = 'file', writable, refusal, onClose, onAccept, onAssign, onMove, onDelete }: UnassignedDrawerProps) {
  const { t } = useLanguage();
  const [pane, setPane] = useState<Pane>(start);
  const [file] = files;
  const can = sharedAbilities(files);
  const targets = can.move ? moveTargets(list, files) : [];
  const suggestion = usableSuggestion(file);
  const back = pane === start ? onClose : () => setPane(start);

  const titles: Record<Pane, string> = {
    file: file.filename,
    pick: t('hosted.unassigned.choose'),
    newSupplier: t('hosted.unassigned.newSupplier'),
    newCustomer: t('hosted.unassigned.newCustomer'),
    move: t('hosted.unassigned.move'),
  };
  const adding = pane === 'newSupplier' || pane === 'newCustomer';
  const footer: ReactNode =
    pane === 'file' ? (
      writable && suggestion ? (
        <div className="hp-review-drawer-foot">
          <Button onClick={onAccept}>{t(suggestion.kind === 'BUSINESS' ? 'hosted.receipts.move.moveTo' : 'hosted.unassigned.assignTo', { name: suggestion.name })}</Button>
        </div>
      ) : undefined
    ) : (
      <div className="hp-review-drawer-foot">
        <Button variant="secondary" onClick={back}>
          {t(pane === start ? 'common.cancel' : 'common.back')}
        </Button>
        {adding && (
          <Button type="submit" form={FORM_ID}>
            {t('common.save')}
          </Button>
        )}
      </div>
    );

  const addButtons = can.addNew && (
    <>
      {can.supplier && (
        <Button variant="secondary" onClick={() => setPane('newSupplier')}>
          {t('hosted.unassigned.newSupplier')}
        </Button>
      )}
      {can.customer && (
        <Button variant="secondary" onClick={() => setPane('newCustomer')}>
          {t('hosted.unassigned.newCustomer')}
        </Button>
      )}
    </>
  );

  return (
    <Drawer size={pane === 'file' ? 'wide' : undefined} title={titles[pane]} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      {pane === 'file' && (
        <div className="hp-review-drawer-grid">
          <div className="hp-review-original">
            <Original profileId={profile.id} file={file} />
          </div>
          <div className="hp-review-drawer-read">
            <Facts file={file} timezone={profile.timezone} />
            <SuggestionBox file={file} />
            {refusal && (
              <p className="form-error" role="alert">
                {t(refusalKey(refusal))}
              </p>
            )}
            {writable && (
              <div className="hp-una-actions">
                {(can.customer || can.supplier) && (
                  <Button variant="secondary" onClick={() => setPane('pick')}>
                    {t('hosted.unassigned.choose')}
                  </Button>
                )}
                {addButtons}
                {targets.length > 0 && (
                  <Button variant="secondary" onClick={() => setPane('move')}>
                    {t('hosted.unassigned.move')}
                  </Button>
                )}
                <Button variant="secondary" onClick={onDelete}>
                  {t('common.delete')}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
      {pane === 'pick' && (
        <>
          <PickParty profileId={profile.id} can={can} matches={files.length === 1 ? file.matches : []} onPick={({ kind, id }) => onAssign(kind === 'CUSTOMER' ? { kind, id } : { kind: 'SUPPLIER', id }, 'chosen')} />
          {start === 'pick' && <div className="hp-una-actions">{addButtons}</div>}
        </>
      )}
      {adding && <NewParty key={pane} kind={pane === 'newSupplier' ? 'SUPPLIER' : 'CUSTOMER'} initial={readParty(files)} formId={FORM_ID} onSubmit={(to) => onAssign(to, 'new')} />}
      {pane === 'move' && (
        <ul className="hp-una-parties">
          {targets.map((target) => (
            <li key={target.id}>
              <button type="button" className="hp-una-party press" onClick={() => onMove(target)}>
                <span dir="auto">{target.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}

/** What was read, a line each; what wasn't read is left out. */
function Facts({ file, timezone }: { file: UnassignedFile; timezone: string }) {
  const { t, language } = useLanguage();
  const amount = amountOf(file, language);
  const rows: Array<[string, string | null, boolean?]> = [
    ['hosted.unassigned.cameFrom', `${t(`hosted.review.source.${file.source}`)} · ${formatDay(arrivedOn(file, timezone), language)}`],
    ['hosted.client.business.name', file.read.party],
    ['hosted.billing.vat.total', amount],
    ['hosted.receivables.columns.date', file.read.date ? formatDay(file.read.date, language) : null],
    ['hosted.linkedDocs.number', file.read.number, true],
    ['hosted.vendorPage.taxId', file.read.taxNumber, true],
    ['hosted.vendorPage.phone', file.read.phone, true],
  ];
  return (
    <dl className="hp-facts hp-una-facts">
      {rows.map(
        ([label, value, ltr]) =>
          value && (
            <div key={label}>
              <dt>{t(label)}</dt>
              <dd>
                {ltr ? <bdi dir="ltr">{value}</bdi> : <bdi>{value}</bdi>}
              </dd>
            </div>
          ),
      )}
      {file.readState !== 'READ' && (
        <div>
          <dd>{t(file.readState === 'READING' ? 'hosted.review.chip.reading' : 'hosted.review.chip.failed')}</dd>
        </div>
      )}
    </dl>
  );
}

function SuggestionBox({ file }: { file: UnassignedFile }) {
  const { t } = useLanguage();
  const tp = useTp();
  const suggestion = usableSuggestion(file);
  if (file.readState === 'READING') return null;
  if (!suggestion) return <p className="hp-una-none">{t(file.none === 'TIE' ? 'hosted.unassigned.tie' : 'hosted.unassigned.noneFile')}</p>;
  return (
    <div className="hp-una-suggestion">
      <b dir="auto">{suggestion.name}</b>
      <span>{reasonOf(suggestion, t, tp)}</span>
    </div>
  );
}

function Original({ profileId, file }: { profileId: string; file: UnassignedFile }) {
  const shown = { id: file.opens.id, filename: file.filename, mimeType: file.mimeType as 'application/pdf' };
  if (file.opens.kind === 'FILE') return <PlainFile profileId={profileId} file={file} />;
  return <ReceiptPreview profileId={profileId} receipt={shown} source={file.opens.kind === 'INVOICE_COPY' ? 'invoice' : 'receipt'} />;
}

/** A file on nothing is an attachment, served as a download (as PaperViewer has it): a photo shows, a PDF is saved. */
function PlainFile({ profileId, file }: { profileId: string; file: UnassignedFile }) {
  const { t } = useLanguage();
  const download = useQuery({ queryKey: unassignedKey(profileId, 'file', file.opens.id), queryFn: () => api.attachmentDownload(profileId, file.opens.id), staleTime: 60_000, retry: false });
  if (download.isError) return <p className="hp-muted" role="alert">{t('hosted.receipts.errors.previewFailed')}</p>;
  if (!download.data) return null;
  return (
    <figure className="hp-receipt-preview">
      <div className="hp-receipt-preview-toolbar">
        <a className="hp-link-button press" href={download.data.url} download>
          {t('hosted.receipts.preview.download')}
        </a>
      </div>
      {file.mimeType !== 'application/pdf' && (
        <div className="hp-receipt-preview-frame">
          <img src={download.data.url} alt={t('hosted.receipts.preview.label', { name: file.filename })} />
        </div>
      )}
    </figure>
  );
}
