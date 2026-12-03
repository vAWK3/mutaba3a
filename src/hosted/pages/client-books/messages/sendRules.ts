import type { CreateMessageSendRequest, MessageContent, MessageFilter, MessageLocale, MessageRecipient, MessageStarter, MessageTemplate } from '../../../api/client';
import { bodiesOf, MESSAGE_LOCALES, sendableIds } from './messageRules';

/**
 * MUT-983: the send flow's state and the numbers Check and Send show. Pure, so a test pins "nothing is sent before step 4",
 * "the count in Check is the count sent to" and the Send body.
 */
export type Step = 1 | 2 | 3 | 4;
export type WhoKind = 'all' | 'pick' | 'period' | 'noReceipts';
export type PeriodKind = 'MONTHLY' | 'BIMONTHLY' | 'YEARLY';
export type Source = { kind: 'template'; id: string } | { kind: 'starter'; key: string } | { kind: 'write' };

export interface SendState {
  step: Step;
  source: Source | null;
  texts: Record<MessageLocale, string>;
  who: WhoKind;
  picked: string[];
  periodKind: PeriodKind;
  sendAnyway: string[];
  when: 'now' | 'schedule';
  day: string;
  time: string;
}

export const initialSend = (source: Source | null = null): SendState => ({
  step: source ? 2 : 1,
  source,
  texts: { ar: '', en: '', he: '' },
  who: 'all',
  picked: [],
  periodKind: 'MONTHLY',
  sendAnyway: [],
  when: 'now',
  day: '',
  time: '09:00',
});

export type SendAction =
  | { type: 'go'; step: Step }
  | { type: 'source'; source: Source }
  | { type: 'text'; locale: MessageLocale; text: string }
  | { type: 'who'; who: WhoKind }
  | { type: 'pick'; id: string }
  | { type: 'periodKind'; kind: PeriodKind }
  | { type: 'anyway'; id: string }
  | { type: 'when'; when: 'now' | 'schedule' }
  | { type: 'day'; day: string }
  | { type: 'time'; time: string };

export function sendReducer(state: SendState, action: SendAction): SendState {
  switch (action.type) {
    case 'go':
      return { ...state, step: action.step };
    case 'source':
      return { ...state, source: action.source, sendAnyway: [] };
    case 'text':
      return { ...state, texts: { ...state.texts, [action.locale]: action.text }, sendAnyway: [] };
    case 'who':
      return { ...state, who: action.who, sendAnyway: [] };
    case 'pick':
      return { ...state, picked: state.picked.includes(action.id) ? state.picked.filter((id) => id !== action.id) : [...state.picked, action.id], sendAnyway: [] };
    case 'periodKind':
      return { ...state, periodKind: action.kind, sendAnyway: [] };
    case 'anyway':
      return { ...state, sendAnyway: state.sendAnyway.includes(action.id) ? state.sendAnyway.filter((id) => id !== action.id) : [...state.sendAnyway, action.id] };
    case 'when':
      return { ...state, when: action.when };
    case 'day':
      return { ...state, day: action.day };
    case 'time':
      return { ...state, time: action.time };
  }
}

export function filterOf(state: SendState): MessageFilter | null {
  if (state.who === 'all') return { kind: 'all' };
  if (state.who === 'noReceipts') return { kind: 'noReceipts' };
  if (state.who === 'period') return { kind: 'vatPeriod', periodKind: state.periodKind };
  return state.picked.length > 0 ? { kind: 'pick', profileIds: state.picked } : null;
}

/** The message as the API takes it: a template by id, a ready-made one or a one-off by its bodies. Null while there is none. */
export function contentOf(state: SendState, starters: readonly MessageStarter[], templates: readonly MessageTemplate[]): MessageContent | null {
  const source = state.source;
  if (!source) return null;
  if (source.kind === 'template') return templates.some((t) => t.id === source.id) ? { templateId: source.id } : null;
  if (source.kind === 'starter') {
    const starter = starters.find((s) => s.key === source.key);
    return starter ? { bodies: starter.bodies } : null;
  }
  const bodies = bodiesOf(state.texts);
  return Object.keys(bodies).length > 0 ? { bodies } : null;
}

/** Who goes: the recipients the cadence leaves in, minus those missing a detail the accountant did not say Send anyway to. */
export function goingIds(recipients: readonly MessageRecipient[], sendAnyway: readonly string[]): string[] {
  const anyway = new Set(sendAnyway);
  return recipients.filter((r) => r.excluded === null && (r.missing.length === 0 || anyway.has(r.profileId))).map((r) => r.profileId);
}

/** The Send body. `confirmedIds` are every client book the resolver listed (cadence-excluded ones aside), as the server compares them. */
export function sendBody(content: MessageContent, filter: MessageFilter, recipients: readonly MessageRecipient[], sendAnyway: readonly string[], scheduledFor: string | undefined): CreateMessageSendRequest {
  const missing = new Set(recipients.filter((r) => r.missing.length > 0).map((r) => r.profileId));
  return {
    message: content,
    filter,
    confirmedIds: sendableIds(recipients),
    sendAnyway: sendAnyway.filter((id) => missing.has(id)),
    ...(scheduledFor ? { scheduledFor } : {}),
    whatsapp: false,
  };
}

/** The first non-empty language a one-off needs: Step 1's Next needs at least one. */
export const hasText = (state: SendState): boolean => MESSAGE_LOCALES.some((locale) => state.texts[locale].trim() !== '');
