import type { QueryClient } from '@tanstack/react-query';
import type { Me } from '../api/client';
import { ME_KEY } from '../session/me';

/** MUT-1011: what `/v1/me` says of AI receipt reading (MUT-1013). */
export type ReceiptAiState = NonNullable<Me['receiptAi']>;

/** The server's answer to a change (the switch, the offer's two buttons) written into the cached person, so every reader of `me` agrees at once. */
export function setReceiptAiInMe(queryClient: QueryClient, answer: ReceiptAiState): void {
  queryClient.setQueryData<Me>(ME_KEY, (me) => (me ? { ...me, receiptAi: answer } : me));
}
