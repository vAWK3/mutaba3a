import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { api } from '../../api/client';
import { docState, type OwnDocument, type OwnRequest } from '../../data/askedRules';
import { isolate } from '../../pages/sharing/sharingRules';

/**
 * The tab opens in the press itself, or the browser blocks it; the address is set once the server gives it, and is never
 * kept in state, history or a log.
 */
async function openWhenReady(address: () => Promise<string>): Promise<boolean> {
  const tab = window.open('about:blank', '_blank');
  if (tab) tab.opener = null;
  try {
    const url = await address();
    if (tab) tab.location.replace(url);
    else window.location.assign(url);
    return true;
  } catch {
    tab?.close();
    return false;
  }
}

/** MUT-2690: a document to sign. The signer's name only when the server sends it; a button only for the signer. */
export function SignAction({ profileId, request, doc, canAct, onFailed }: { profileId: string; request: OwnRequest; doc: OwnDocument; canAct: boolean; onFailed: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const state = docState(doc);
  const sign = state === 'toSign' && request.signerIsYou && canAct;
  const copy = state === 'signed';

  const open = async () => {
    setBusy(true);
    setFailed(false);
    const done = await openWhenReady(async () => (copy ? (await api.ownSignedCopy(profileId, request.id, doc.id)).url : (await api.ownSignLink(profileId, request.id)).url));
    setBusy(false);
    if (done) return;
    setFailed(true);
    onFailed();
  };

  return (
    <>
      {request.signer && <p className="hp-asked-signer">{t('hosted.asked.signer', { name: isolate(request.signer) })}</p>}
      {(sign || copy) && (
        <div className="hp-asked-acts">
          <Button type="button" size="sm" isLoading={busy} onClick={() => void open()}>
            {t(copy ? 'hosted.asked.signedCopy' : 'hosted.asked.readSign')}
          </Button>
        </div>
      )}
      {failed && (
        <p className="hp-asked-error" role="alert">
          {t('hosted.docRequests.problem.unavailable')}
        </p>
      )}
    </>
  );
}
