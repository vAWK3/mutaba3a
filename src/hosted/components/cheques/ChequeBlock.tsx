import { Fragment, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { isolate } from '../../../lib/utils';
import type { ChequeDirection, Currency } from '../../api/client';
import { useReadCheque } from '../../data/chequeQueries';
import { ChequeDropZone } from './ChequeDropZone';
import { ChequeLine, type ChequeCompare } from './ChequeLine';
import { MAX_CHEQUES, chequeReadGap, draftFromRead, emptyDraft, fillFromReread, nextDraft, type ChequeDraft, type ChequeErrors } from './chequeForm';
import { ReceiptAiLimitLine } from '../ReceiptAiLimitLine';
import { ReceiptAiReviewLine, type ReviewTurnOn } from '../ReceiptAiOffer';
import { receiptAiAskIs } from '../../data/receiptAi';
import { useMeOrNull, useOptionalProfile } from '../../session/me';
import './cheques.css';

export interface ChequeMatch {
  /** The client the reader matched (the account seen on past cheques, else the drawer's name); null when none. */
  customerId: string | null;
  /** The drawer's name as read, for "New customer: {name}". */
  drawerName: string | null;
  /** MUT-1825: the client's oldest open Owed the reader suggests the cheque pays; null when none. */
  receivableId: string | null;
}

export interface ChequeBlockProps {
  profileId: string;
  /** Which way the cheques go: received here (MUT-1415), paid with (MUT-1424, which hands the issued reading its own banner actions). */
  direction: ChequeDirection;
  currency: Currency;
  drafts: ChequeDraft[];
  onChange: Dispatch<SetStateAction<ChequeDraft[]>>;
  /** Each line's refusals, by draft key, after a Save that was refused. */
  errors?: Record<string, ChequeErrors>;
  /** One refusal that belongs to the whole block (a reason the server named without a field). */
  blockError?: string | null;
  /** False where nothing reads a photo (signed out, local mode): typed lines only. */
  reader: boolean;
  /** The profile's receipts address; shown under the drop zone where the email door is on. */
  forwardTo?: string | null;
  disabled?: boolean;
  /** Told after each reading with what it matched, so the host can fill the client when none is chosen yet. */
  onMatch?: (match: ChequeMatch) => void;
  /** Whether the host already has a client: the "New customer" offer shows only while it does not. */
  customerKnown?: boolean;
  /** Creates the client for the drawer's name read from the cheque (one tap). */
  onNewCustomer?: (name: string) => Promise<void> | void;
  /** The own-cheque card's "Record as a payment" (MUT-1424's Out flow); absent while that is not built, then only "It's received" shows. */
  onRecordAsPayment?: (draft: ChequeDraft) => void;
  onOpenDuplicate?: (chequeId: string, opens: { kind: 'BILL' | 'EXPENSE' | 'PAYMENT'; id: string } | null) => void;
  /** MUT-1424: a payment holds one cheque per line only when it can take more (a bill's partial payments). */
  max?: number;
  /** MUT-1424: what the cheques are held against (the amount paid, the supplier); issued only. */
  compare?: ChequeCompare;
  /** MUT-1424: the amount a "+ Next cheque" starts with (what is left to pay); absent, the last cheque's. */
  nextAmount?: (drafts: ChequeDraft[]) => string;
  /** MUT-1424: a photo the reader says is no cheque (`notCheque`, MUT-1827): the host offers it as the receipt and no cheque line is made. Issued only. */
  onNotCheque?: (file: File) => void;
}

let sequence = 0;
const newKey = () => `c${++sequence}`;

/**
 * MUT-1415 (epic MUT-1401, ux.md §13): the cheque block, camera first. A drop zone for the photos (several at once), the
 * profile's receipts address, and "Type it" last; each photo is read in place ("Reading n cheques") and becomes a line
 * with its fields marked and only the unsure ones open. A reading that finds the business's own cheque (C10) shows
 * "Your own cheque" with It's received, and Record as a payment where that flow exists. "+ Next cheque" copies bank,
 * branch, account and drawer, number +1, due +1 month. Signed out there is no reader: typed lines only.
 * The host owns the drafts (`onChange` takes a state updater, so a reading that lands late never overwrites a later edit).
 */
export function ChequeBlock({ profileId, direction, currency, drafts, onChange, errors = {}, blockError, reader, forwardTo, disabled = false, onMatch, customerKnown = false, onNewCustomer, onRecordAsPayment, onOpenDuplicate, max = MAX_CHEQUES, compare, nextAmount, onNotCheque }: ChequeBlockProps) {
  const { t } = useLanguage();
  const tp = useTp();
  const read = useReadCheque(profileId);
  const [reading, setReading] = useState(0);
  const [suggested, setSuggested] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const urls = useRef<string[]>([]);
  // MUT-1647: each read photo by its draft, so the review line can read it again once AI reading is on; and the drafts
  // whose AI fallback was not asked because the reads ran out (`aiSkipped: 'limit'`).
  const [photos, setPhotos] = useState<ReadonlyMap<string, File>>(new Map());
  const [limited, setLimited] = useState<ReadonlySet<string>>(new Set());
  const me = useMeOrNull();
  const profile = useOptionalProfile();
  const reviewAsk = receiptAiAskIs(me, 'review');
  const askOn = reviewAsk ? drafts.find((d) => photos.has(d.key) && chequeReadGap(d))?.key : undefined;
  const rereadWithAi = (key: string) => async (turnOn: ReviewTurnOn) => {
    await turnOn();
    const file = photos.get(key);
    if (!file) return;
    const result = await read.mutateAsync(file);
    const fresh = draftFromRead(result, key, null, direction);
    onChange((current) => current.map((d) => (d.key === key ? fillFromReread(d, fresh) : d)));
  };

  useEffect(() => {
    urls.current = drafts.map((d) => d.photoUrl).filter((u): u is string => !!u);
  });
  useEffect(() => {
    const kept = urls;
    return () => kept.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const room = Math.max(max - drafts.length, 0);

  const readFiles = async (files: File[]) => {
    const taken = files.slice(0, room);
    setReading((n) => n + taken.length);
    for (const file of taken) {
      const photoUrl = URL.createObjectURL(file);
      try {
        const result = await read.mutateAsync(file);
        if (direction === 'ISSUED' && onNotCheque && result.notCheque) {
          URL.revokeObjectURL(photoUrl);
          onNotCheque(file);
          setReading((n) => n - 1);
          continue;
        }
        const draft = draftFromRead(result, newKey(), photoUrl, direction);
        setPhotos((all) => new Map(all).set(draft.key, file));
        if (result.aiSkipped === 'limit') setLimited((keys) => new Set(keys).add(draft.key));
        onChange((current) => [...current, draft]);
        if (result.match.customerId || result.fields.drawerName || result.match.receivableId) onMatch?.({ customerId: result.match.customerId, drawerName: result.fields.drawerName, receivableId: result.match.receivableId });
        if (!result.match.customerId && result.fields.drawerName) setSuggested((name) => name ?? result.fields.drawerName);
      } catch {
        // The photo stays as a typed line with its picture; the person types what the reader could not.
        onChange((current) => [...current, { ...emptyDraft(newKey()), photoUrl, failed: true }]);
      }
      setReading((n) => n - 1);
    }
  };

  const typeIt = () => onChange((current) => (current.length > 0 ? current : [emptyDraft(newKey())]));
  const addNext = () => onChange((current) => (current.length === 0 ? [emptyDraft(newKey())] : [...current, nextDraft(current[current.length - 1]!, newKey(), nextAmount?.(current))]));
  const update = (key: string) => (next: ChequeDraft) => onChange((current) => current.map((d) => (d.key === key ? next : d)));
  const remove = (key: string) => (): void => {
    const gone = drafts.find((d) => d.key === key);
    if (gone?.photoUrl) URL.revokeObjectURL(gone.photoUrl);
    onChange((current) => current.filter((d) => d.key !== key));
  };
  const received = (key: string) => () => onChange((current) => current.map((d) => (d.key === key ? { ...d, own: false } : d)));

  const showName = suggested && !customerKnown && onNewCustomer;

  return (
    <div className="hp-cheque-block" data-testid="cheque-block" data-direction={direction}>
      {drafts.length === 0 && reading === 0 && reader && <ChequeDropZone onFiles={(files) => void readFiles(files)} reading={reading} disabled={disabled} forwardTo={forwardTo} onTypeIt={typeIt} />}
      {drafts.length === 0 && reading > 0 && <ChequeDropZone onFiles={() => undefined} reading={reading} disabled onTypeIt={typeIt} />}
      {drafts.length === 0 && reading === 0 && !reader && <TypedStart onStart={typeIt} />}
      {reading > 0 && drafts.length > 0 && (
        <p className="hp-cheque-drop-line" role="status">
          {tp('hosted.cheques.reading', reading)}
        </p>
      )}
      {drafts.length > 0 && (
        <ul className="hp-cheque-lines">
          {drafts.map((draft, index) => (
            <Fragment key={draft.key}>
              {draft.own && direction === 'RECEIVED' && (
                <li className="hp-cheque-notice hp-cheque-notice-info" data-testid="cheque-own" style={{ listStyle: 'none' }}>
                  <span>{t('hosted.cheques.own', { account: isolate(draft.ownAccount ? `•••• ${draft.ownAccount}` : '') })}</span>
                  {onRecordAsPayment && (
                    <Button type="button" variant="secondary" size="sm" onClick={() => onRecordAsPayment(draft)}>
                      {t('hosted.cheques.recordAsPayment')}
                    </Button>
                  )}
                  <Button type="button" variant="secondary" size="sm" onClick={received(draft.key)} data-testid="cheque-own-received">
                    {t('hosted.cheques.itsReceived')}
                  </Button>
                </li>
              )}
              <ChequeLine draft={draft} index={index} profileId={profileId} currency={currency} direction={direction} errors={errors[draft.key]} onChange={update(draft.key)} onRemove={remove(draft.key)} {...(onOpenDuplicate ? { onOpenDuplicate } : {})} {...(compare ? { compare } : {})} />
              {/* MUT-1647 (b): the AI reading ask on the first cheque the reader left a required field empty on. */}
              {askOn === draft.key && (
                <li style={{ listStyle: 'none' }}>
                  <ReceiptAiReviewLine onRead={rereadWithAi(draft.key)} label={t('hosted.receiptAi.offer')} />
                </li>
              )}
              {limited.has(draft.key) && chequeReadGap(draft) && (
                <li style={{ listStyle: 'none' }}>
                  <ReceiptAiLimitLine profile={profile} />
                </li>
              )}
            </Fragment>
          ))}
        </ul>
      )}
      {blockError && (
        <p className="form-error" role="alert">
          {t(blockError)}
        </p>
      )}
      {showName && (
        <div className="hp-cheque-actions">
          <button
            type="button"
            className="hp-cheque-chip"
            disabled={creating}
            data-testid="cheque-new-customer"
            onClick={() => {
              setCreating(true);
              void Promise.resolve(onNewCustomer(suggested)).finally(() => setCreating(false));
            }}
          >
            {t('hosted.cheques.newCustomer', { name: isolate(suggested) })}
          </button>
        </div>
      )}
      {drafts.length > 0 && room > 0 && (
        <div className="hp-cheque-actions">
          <Button type="button" variant="secondary" size="sm" onClick={addNext} disabled={disabled} data-testid="cheque-next">
            {t('hosted.cheques.next')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Signed out: no reader, so the block opens on one typed cheque. */
function TypedStart({ onStart }: { onStart: () => void }) {
  const { t } = useLanguage();
  return (
    <Button type="button" variant="secondary" size="sm" onClick={onStart} data-testid="cheque-start">
      {t('hosted.cheques.addCheque')}
    </Button>
  );
}
