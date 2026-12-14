import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api, ApiError, type Me } from '../api/client';
import { ME_KEY, useMe } from '../session/me';
import { acceptedNow, RECEIPT_AI_AGREEMENT } from './catalog';
import { ConsentAsk } from './ConsentAsk';

type ConsentStateRow = NonNullable<Me['consents']>[number];

/**
 * MUT-1253 (ADR-386, ADR-371): the agreement turning AI receipt reading on needs, asked through the consent engine.
 *
 * `request(turnOn)`: with a yes to the current `receipt_ai` already in /v1/me `consents`, turns on at once; otherwise
 * opens the agreement. "Agree and turn on" records the yes (PUT /v1/me/consents/receipt_ai, from `source`) and then
 * turns on; "Not now" closes it and sends nothing (a person-scope answer is a yes or a no to the ask, and this "Not now"
 * is neither). `refused(turnOn)`: the server answered 409 AI_AGREEMENT_REQUIRED (the wording changed, or the cache was
 * stale): forget the cached yes and ask again. `sheet` is the agreement to render while it is open.
 */
export function useReceiptAiAgreement({ source, onError }: { source: 'prompt' | 'settings'; onError: () => void }) {
  const queryClient = useQueryClient();
  const agreed = acceptedNow(RECEIPT_AI_AGREEMENT, useMe().consents);
  const [pending, setPending] = useState<(() => void) | null>(null);

  const writeAgreement = (state: ConsentStateRow) => writeConsentInMe(queryClient, state);

  const agree = useMutation({
    mutationFn: () => api.answerConsent(RECEIPT_AI_AGREEMENT.id, { version: RECEIPT_AI_AGREEMENT.version, choice: 'yes', source, surface: 'portal' }),
    onSuccess: (state) => {
      writeAgreement(state);
      const turnOn = pending;
      setPending(null);
      turnOn?.();
    },
    onError: () => {
      setPending(null);
      onError();
    },
  });

  const request = (turnOn: () => void) => (agreed ? turnOn() : setPending(() => turnOn));
  const refused = (turnOn: () => void) => {
    writeAgreement({ id: RECEIPT_AI_AGREEMENT.id, version: RECEIPT_AI_AGREEMENT.version, answer: null, ask: true });
    setPending(() => turnOn);
  };
  const answer = (accepted: boolean) => (accepted ? agree.mutate() : setPending(null));

  const sheet: ReactNode =
    pending && typeof document !== 'undefined' ? createPortal(<ConsentAsk entry={RECEIPT_AI_AGREEMENT} onAnswer={answer} over busy={agree.isPending} />, document.body) : null;
  return { request, refused, sheet };
}

/** The person's answer to a consent written into the cached /v1/me, so every reader agrees at once. */
export function writeConsentInMe(queryClient: QueryClient, state: ConsentStateRow): void {
  queryClient.setQueryData<Me>(ME_KEY, (me) => (me ? { ...me, consents: [...(me.consents ?? []).filter((consent) => consent.id !== state.id), state] } : me));
}

/** The server refused to turn AI reading on for want of the agreement (MUT-1253). */
export function isAgreementRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'AI_AGREEMENT_REQUIRED';
}
