import type { CollectionLevel, CollectionSequence, CollectionStage, Currency, HostedProfile, HomeCard, HomeCollectionStep } from '../api/client';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay } from '../format/dates';
import { canAddClient } from './incomeAffordances';
import { offers } from './jurisdiction';
import { remindersOn, sumDecimals, type MessageLanguage } from './reminderRules';

/**
 * MUT-2324 (epic MUT-2321): the rules of Collections that need no screen, so the phone (MUT-2325) and the portal stay
 * comparable line by line. The server decides every step, date and level; this only says what to draw.
 */

/** `collections` in /v1/me.features (flag COLLECTIONS). Off: nothing of it is drawn and Remind is as before. */
export const collectionsOn = (features: readonly string[] | undefined): boolean => features?.includes('collections') === true;

/** Collections is a business profile's thing: a personal profile shows none of it. */
export const collectionsFor = (profile: Pick<HostedProfile, 'business' | 'jurisdiction'>, features: readonly string[] | undefined): boolean =>
  profile.business === true && collectionsOn(features) && remindersOn(features) && offers(profile, 'COLLECTIONS');

/** Who may start, send, log, pause, resume and stop: owners, co-owners and bookkeepers (the server's `canIssueOn`). */
export const canChase = (profile: HostedProfile, writable: boolean): boolean => writable && (profile.role === 'BOOKKEEPER' || canAddClient(profile, writable));

export const STAGES: readonly CollectionStage[] = ['friendly', 'firm', 'final', 'prelegal'];
export const stageLabelKey = (stage: CollectionStage): string => `hosted.collections.stage.${stage}`;

/** 1-based place of a stage among the steps the customer's level runs; a stage it leaves out counts after them. */
export function stageNumber(stages: readonly CollectionStage[], stage: CollectionStage): { n: number; total: number } {
  const at = stages.indexOf(stage);
  return { n: at < 0 ? stages.length : at + 1, total: stages.length };
}

export type NodeState = 'done' | 'next' | 'todo';
export interface TrackNode {
  stage: CollectionStage;
  state: NodeState;
}

/** The track's nodes: what was sent is done, the next step is marked, the rest wait. */
export function trackNodes(stages: readonly CollectionStage[], sent: readonly CollectionStage[], next: CollectionStage | null): TrackNode[] {
  return stages.map((stage) => ({ stage, state: sent.includes(stage) ? 'done' : stage === next ? 'next' : 'todo' }));
}

/** The step the track's spoken name points at: the next one, else the last one sent. */
export function currentStage(stages: readonly CollectionStage[], sent: readonly CollectionStage[], next: CollectionStage | null): CollectionStage | null {
  return next ?? [...stages].reverse().find((s) => sent.includes(s)) ?? stages[0] ?? null;
}

export const allSent = (stages: readonly CollectionStage[], sent: readonly CollectionStage[]): boolean => stages.length > 0 && stages.every((s) => sent.includes(s));

/** A To collect row's state for one customer and currency, from the profile's list of runs. */
export interface RunView {
  state: 'ACTIVE' | 'PAUSED';
  stage: CollectionStage | null;
  dueOn: string | null;
  stages: readonly CollectionStage[];
  sent: readonly CollectionStage[];
  pauseReason: string | null;
  promisedOn: string | null;
  level: CollectionLevel;
  /** Once every step is sent: the collection file, where the customer has one. */
  file?: { ready: boolean; missing: number } | null;
}

export type RowAction = 'send' | 'start' | 'open';

/** Send when a step is due, Remind in steps when nothing runs, Open otherwise (a closed file too). `today` is the profile's day. */
export function rowAction(run: RunView | null | undefined, today: string, closed = false): RowAction {
  if (!run) return closed ? 'open' : 'start';
  return run.state === 'ACTIVE' && run.stage !== null && run.dueOn !== null && run.dueOn <= today ? 'send' : 'open';
}

export const runKey = (customerId: string, currency: string): string => `${customerId}:${currency}`;

/** `?chase=<customerId>:<currency>`; anything else opens nothing. */
export function parseChase(value: unknown): { customerId: string; currency: Currency } | null {
  if (typeof value !== 'string') return null;
  const match = /^([0-9a-f-]{36}):([A-Z]{3})$/i.exec(value);
  return match ? { customerId: match[1]!, currency: match[2] as Currency } : null;
}

/** The nodes of a run a sequence draws (before it starts: what the level would run). */
export const stagesOfLevel = (level: CollectionLevel): CollectionStage[] => (level === 'REMINDERS' ? ['friendly', 'firm'] : [...STAGES]);

/** The next step the box offers: due now, upcoming, or nothing. */
export type NextBox = 'not_started' | 'due' | 'upcoming' | 'paused' | 'all_sent' | 'closed';

export function nextBoxOf(sequence: CollectionSequence | null, closed: boolean): NextBox {
  if (closed) return 'closed';
  if (!sequence || sequence.state === 'ENDED') return 'not_started';
  if (sequence.state === 'PAUSED') return 'paused';
  if (!sequence.nextStep) return 'all_sent';
  return sequence.nextStep.due ? 'due' : 'upcoming';
}

/** The Home cards Collections reads: the grouped due item and the ready files. */
export function dueCardOf(cards: readonly HomeCard[] | undefined): { items: readonly HomeCollectionStep[] } | null {
  const card = cards?.find((c) => c.type === 'collection_steps_due');
  return card?.items?.length ? { items: card.items } : null;
}

export function readyFilesOf(cards: readonly HomeCard[] | undefined, overflow: readonly { type: string; count: number }[] | undefined): { count: number; first: HomeCard } | null {
  const ready = cards?.filter((c) => c.type === 'collection_case_ready') ?? [];
  const first = ready[0];
  if (!first) return null;
  return { count: ready.length + (overflow?.find((o) => o.type === 'collection_case_ready')?.count ?? 0), first };
}

/* ---- The message of a step (copy deck §1; a draft until the lawyer, MUT-2326). ---- */

/** The deck's pay-by days for the firm step, used only when the server names none (its data has none for it). */
export const FIRM_DEADLINE_DAYS = 7;

const TEMPLATES: Readonly<Record<MessageLanguage, Readonly<Record<CollectionStage, string>>>> = {
  ar: {
    friendly: 'مرحبًا {first}،\nتذكير ودّي من {business}: المبلغ {amount} كان موعد دفعه {due}، وربما فاتكم الأمر.\nكشف الحساب وطرق الدفع: {link}\nإذا سبق أن دفعتم، تجاهلوا هذه الرسالة. شكرًا لكم.',
    firm: 'مرحبًا {first}،\nالمبلغ {amount} ما زال غير مدفوع منذ {due}.\nنرجو الدفع، أو تحديد موعد للدفع، حتى {deadline}.\nكشف الحساب وطرق الدفع: {link}\nإذا كان هناك ما يؤخّر الدفع، يسعدنا أن نتحدث معكم.\n{business}',
    final: '{first}،\nهذا تذكير أخير بالمبلغ {amount} غير المدفوع منذ {due}، بعد تذكيراتنا السابقة.\nإذا لم يُدفع حتى {deadline}، سنتخذ الخطوات المناسبة لتحصيله.\nكشف الحساب: {link}\n{business}',
    prelegal: 'إلى {first}،\nالموضوع: إنذار قبل اتخاذ إجراءات قانونية\nيستحق لـ{business} مبلغ {amount}، غير مدفوع منذ {due}، مقابل خدمات قُدّمت لكم، رغم تواصلنا معكم.\nإذا لم يُدفع المبلغ حتى {deadline}، ننوي اتخاذ إجراءات قانونية لتحصيله دون إنذار آخر.\nكشف الحساب: {link}\n{business}',
  },
  en: {
    friendly: "Hello {first},\nA friendly reminder from {business}: {amount} was due on {due}, and it may have slipped past.\nStatement and ways to pay: {link}\nIf you've already paid, please ignore this message. Thank you.",
    firm: "Hello {first},\n{amount} has been unpaid since {due}.\nPlease pay, or tell us a date you will pay, by {deadline}.\nStatement and ways to pay: {link}\nIf something is holding the payment up, we're happy to talk.\n{business}",
    final: '{first},\nThis is a final reminder about {amount}, unpaid since {due}, after our earlier reminders.\nIf it is not paid by {deadline}, we will take the appropriate steps to collect it.\nStatement: {link}\n{business}',
    prelegal: 'To {first},\nSubject: Notice before legal action\n{business} is owed {amount} since {due} for services provided to you, unpaid despite our reminders.\nIf the amount is not paid by {deadline}, we intend to start legal proceedings to collect it without further notice.\nStatement: {link}\n{business}',
  },
  he: {
    friendly: 'שלום {first},\nתזכורת ידידותית מ{business}: הסכום {amount} היה לתשלום ב-{due}, ואולי זה פשוט התפספס.\nדף החשבון ודרכי התשלום: {link}\nאם כבר שילמתם, אפשר להתעלם מההודעה. תודה.',
    firm: 'שלום {first},\nהסכום {amount} עדיין לא שולם מאז {due}.\nנבקש לשלם, או לקבוע מועד תשלום, עד {deadline}.\nדף החשבון ודרכי התשלום: {link}\nאם משהו מעכב את התשלום, נשמח לדבר.\n{business}',
    final: '{first},\nזו תזכורת אחרונה לגבי הסכום {amount}, שלא שולם מאז {due}, אחרי התזכורות הקודמות.\nאם הסכום לא ישולם עד {deadline}, נפעל בדרכים המתאימות לגבייתו.\nדף החשבון: {link}\n{business}',
    prelegal: 'לכבוד {first},\nהנדון: התראה לפני נקיטת הליכים משפטיים\nל{business} מגיע סכום של {amount} מאז {due} עבור שירותים שניתנו לכם, והוא לא שולם למרות פניותינו.\nאם הסכום לא ישולם עד {deadline}, בכוונתנו לפתוח בהליכים משפטיים לגבייתו, ללא התראה נוספת.\nדף החשבון: {link}\n{business}',
  },
};

export interface StepMessageFacts {
  stage: CollectionStage;
  language: MessageLanguage;
  firstName: string;
  business: string;
  currency: Currency;
  items: readonly { outstanding: string; dueDate: string }[];
  statementUrl: string;
  /** The server's pay-by day for this step, or null; `today` (YYYY-MM-DD) stands in for the firm step's. */
  deadlineOn: string | null;
  today: string;
}

const addDaysIso = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function composeStepMessage(facts: StepMessageFacts): string {
  const values: Record<string, string> = {
    first: facts.firstName,
    business: facts.business,
    amount: formatDecimal(sumDecimals(facts.items.map((i) => i.outstanding)), facts.currency, facts.language),
    due: formatDay(facts.items.map((i) => i.dueDate).sort()[0] ?? facts.today, facts.language),
    deadline: formatDay(facts.deadlineOn ?? addDaysIso(facts.today, FIRM_DEADLINE_DAYS), facts.language),
    link: facts.statementUrl,
  };
  return TEMPLATES[facts.language][facts.stage].replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}
