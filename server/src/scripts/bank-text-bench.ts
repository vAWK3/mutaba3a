import { onlyElsewhere } from '../bank-statements/other-profiles.js';
import { historyOf } from '../bank-statements/person-history.js';
import { profilePicks } from '../bank-statements/profile-picks.js';
import type { SuggestContext } from '../bank-statements/suggest.js';
import type { StatementReading } from '../bank-statements/types.js';
import type { VendorCharge } from '../expenses/profile-suggestion.js';
import type { LedgerStore } from '../repositories/ports.js';
import { readBankText } from '../vendors/bank-text.js';
import { vendorNameKey } from '../vendors/keys.js';

/**
 * MUT-2768: how often the profile, the vendor and "already in books" come out right, on 300 invented rows (100 per
 * language; every name, amount and number is made up, the public billing names apart). A third of the rows have no
 * right answer. The last 100 are kept aside: never tune a rule against them. Invented rows show that the rules work,
 * not how often real banks print these forms.
 *
 *   npm run bank-text:bench        fails below a target
 */
const WRITABLE = ['A', 'B', 'C'];
const CLOSED = 'Z';
type Language = 'he' | 'ar' | 'en';

const VENDORS: Record<Language, string[]> = {
  en: ['Blue Kettle', 'Northfield Print', 'Cedar Tools', 'Lumen Desk', 'Harbor Cafe', 'Quill Studio', 'Maple Courier', 'Orchard Supply', 'Pinewave Host', 'Copper Lane'],
  he: ['מאפיית השקד', 'דפוס הנחל', 'חנות הדס', 'קפה הגבעה', 'נגריית אלון', 'משלוחי רימון', 'ציוד התמר', 'סטודיו כנרת', 'מוסך הברוש', 'פרחי נורית'],
  ar: ['مكتبة النور', 'مطبعة الزيتون', 'مخبز السنابل', 'مقهى الياسمين', 'ورشة الأرز', 'توصيل الرمان', 'أدوات النخيل', 'استوديو الميناء', 'كراج السرو', 'أزهار الندى'],
};

/** How a bank prints a vendor. `wraps` it in what the rules take off; `city` adds what they don't. */
const PRINTS: ReadonlyArray<(v: string, n: number) => string> = [
  (v) => v,
  (v, n) => `${v} ${100000 + n * 37}`,
  (v, n) => `${v}#INV${4000 + n}`,
  (v) => `PAYPAL *${v}`,
  (v, n) => `${v} *${7000 + n}`,
  (v) => `SQ *${v}`,
];
const CITY: Record<Language, string> = { en: 'HAIFA IL', he: 'חיפה', ar: 'الناصرة' };
const KNOWN: ReadonlyArray<readonly [string, string]> = [['MICROSOFT#G1417983 MSBILL.INFO', 'Microsoft'], ['NETFLIX.COM 8663001', 'Netflix'], ['OPENAI *CHATGPT', 'OpenAI'], ['FACEBK *9XK22LM', 'Meta'], ['APPLE.COM/BILL', 'Apple']];
const ALONE: Record<Language, string[]> = { en: ['PAYPAL', 'CHEQUE 000481', 'ATM 552913'], he: ['ביט', 'פייבוקס', 'העברה 88213'], ar: ['سحب 44120', 'شيك 000912', 'باي بال'] };

interface Case {
  language: Language;
  kind: string;
  text: string;
  amountMinor: bigint;
  date: string;
  cardTail: string | null;
  charges: VendorCharge[];
  papers: Array<{ organizationId: string; number: string; vendor: string; amountMinor: string }>;
  /** Profiles whose books hold an expense of this purchase. */
  holds: Array<{ profileId: string; vendor: string }>;
  profile: string | null;
  vendor: string | null;
  inBooks: string | null;
}

function caseOf(language: Language, i: number): Case {
  const n = i + 1;
  const vendor = VENDORS[language][i % 10]!;
  const known = i % 7 === 3 ? KNOWN[i % KNOWN.length]! : null;
  const name = known ? known[1] : vendor;
  const key = vendorNameKey(name);
  const text = known ? known[0] : PRINTS[i % PRINTS.length]!(vendor, n);
  const amountMinor = BigInt(1000 + n * 13);
  const p = (offset: number) => WRITABLE[(i + offset) % 3]!;
  // The statement is in A: "another profile" is B or C.
  const other = WRITABLE[1 + (i % 2)]!;
  const charge = (profileId: string, date: string, over: Partial<VendorCharge> = {}): VendorCharge => ({ profileId, vendorKeys: [key], date, amountMinor: amountMinor + 500n, currency: 'ILS', categoryId: null, cardTail: null, ...over });
  const base: Case = { language, kind: '', text, amountMinor, date: '2027-03-10', cardTail: null, charges: [], papers: [], holds: [], profile: null, vendor: name, inBooks: null };
  const some = (profile: string, count: number) => Array.from({ length: count }, (_, k) => charge(profile, `2027-0${1 + (k % 2)}-${String(3 + k * 4).padStart(2, '0')}`));
  const mixed = [charge(p(0), '2027-02-03'), charge(p(1), '2027-02-21')];
  const number = `R${90000 + n}`;
  const referenced = known ? known[0] : `${vendor} ${number}`;
  const carried = known ? (readBankText(known[0]).reference ?? null) : number;

  // Two of every three have one right answer.
  const clear: Array<() => Case> = [
    () => ({ ...base, kind: 'last', charges: some(p(0), 1 + (i % 5)), profile: p(0) }),
    () => ({ ...base, kind: 'last-after-move', charges: [charge(p(1), '2026-03-01'), ...some(p(0), 5)], profile: p(0) }),
    () => ({ ...base, kind: 'monthly', charges: [charge(p(0), '2027-01-09', { amountMinor }), charge(p(0), '2027-02-11', { amountMinor }), charge(p(1), '2027-02-20'), charge(p(2), '2027-02-22')], profile: p(0) }),
    () => ({ ...base, kind: 'card', cardTail: '4411', charges: [...['01-05', '01-19', '02-02'].map((d) => charge(p(0), `2027-${d}`, { cardTail: '4411' })), charge(p(1), '2027-02-25', { cardTail: '9000' })], profile: p(0) }),
    () => ({ ...base, kind: 'already', holds: [{ profileId: other, vendor: name }], charges: mixed, profile: other, inBooks: other }),
    () =>
      carried
        ? { ...base, kind: 'number', text: referenced, charges: mixed, papers: [{ organizationId: p(1), number: carried, vendor: name, amountMinor: '99900' }], profile: p(1) }
        : { ...base, kind: 'last', charges: some(p(0), 3), profile: p(0) },
    // Right answer there is, but the bank adds what no rule takes off.
    () => (i % 5 === 0 ? { ...base, kind: 'city', text: `${vendor} ${CITY[language]}`, vendor, charges: some(p(0), 3), profile: p(0) } : { ...base, kind: 'last', charges: some(p(0), 3), profile: p(0) }),
  ];
  const none: Array<() => Case> = [
    () => ({ ...base, kind: 'first-time' }),
    () => ({ ...base, kind: 'mixed', charges: mixed }),
    () => ({ ...base, kind: 'alone', text: ALONE[language][i % 3]!, vendor: null, charges: some(p(0), 3) }),
    () => ({ ...base, kind: 'habits-differ', charges: [charge(p(0), '2026-11-10', { amountMinor }), charge(p(0), '2026-12-10', { amountMinor }), ...some(p(1), 5)] }),
    () => ({ ...base, kind: 'closed-only', charges: some(CLOSED, 4) }),
    () => ({ ...base, kind: 'two-hold-it', holds: [{ profileId: 'B', vendor: name }, { profileId: 'C', vendor: name }] }),
    () => ({ ...base, kind: 'other-vendor-holds', holds: [{ profileId: other, vendor: 'Somebody Else Entirely' }] }),
  ];
  const turn = Math.floor(i / 3) % 7;
  return i % 3 === 2 ? none[turn]!() : clear[(turn + (i % 3) * 3) % 7]!();
}

const emptyContext = (candidates: SuggestContext['candidates']): SuggestContext => ({ priorKeys: new Map(), ownTails: new Set(), candidates, vendors: [], customers: [], payments: [], malafat: false });

async function answer(c: Case, at: number) {
  const history = historyOf([], c.charges);
  const row = { page: 1, rowKey: `r${at}`, date: c.date, description: c.text, amountMinor: (-c.amountMinor).toString(), currency: 'ILS' as const, original: null, installment: null, category: null, balanceMinor: null };
  const reading: StatementReading = { kind: c.cardTail ? 'card' : 'bank', accountTail: c.cardTail, statementDate: null, currency: 'ILS', transactions: [row], unreadable: [], undecided: [], checks: [] };
  const profiles = WRITABLE.slice(1).map((id) => ({
    id,
    context: emptyContext(c.holds.filter((h) => h.profileId === id).map((h, k) => ({ id: `e-${at}-${id}-${k}`, amountMinor: c.amountMinor, currency: 'ILS', occurredOn: c.date as never, vendor: h.vendor, categoryId: null }))),
  }));
  // The row sits in A: what A itself holds is the statement's ordinary match, not "another profile".
  const found = onlyElsewhere(reading, [row], profiles, (_, vendor) => history.vendorOf(vendor).vendorKey === history.vendorOf(c.text).vendorKey).get(row.rowKey) ?? null;
  const store = {
    expenseReceipts: {
      papersCarrying: async (ids: readonly string[]) =>
        c.papers.filter((p) => ids.includes(p.organizationId)).map((p) => ({ organizationId: p.organizationId, expenseId: `x-${at}`, documentKind: 'BILL', buyer: [], suggested: { readerVersion: '1', documentNumber: { value: p.number, confidence: 0.9 }, vendorName: { value: p.vendor, confidence: 0.9 }, totalMinor: { value: p.amountMinor, confidence: 0.9 }, currency: { value: 'ILS', confidence: 0.9 } } })),
    },
    expenses: { getById: async () => null },
  } as unknown as LedgerStore;
  const picks = await profilePicks(store, WRITABLE, [{ key: row.rowKey, text: c.text, date: c.date, amountMinor: c.amountMinor, currency: 'ILS', cardTail: c.cardTail, alreadyIn: found?.profileId ?? null }], history);
  const vendor = history.vendorOf(c.text);
  return { profile: picks.get(row.rowKey)?.id ?? null, vendorKey: vendor.vendorKey || null, inBooks: found?.profileId ?? null };
}

interface Tally {
  given: number;
  right: number;
  clear: number;
  clearRight: number;
  onNone: number;
  unwritable: number;
  named: number;
  namedRight: number;
  booked: number;
  bookedRight: number;
}
const empty = (): Tally => ({ given: 0, right: 0, clear: 0, clearRight: 0, onNone: 0, unwritable: 0, named: 0, namedRight: 0, booked: 0, bookedRight: 0 });

const tallies = new Map<string, Tally>();
const wrong = new Map<string, number>();
const TOTAL = 300;
for (let at = 0; at < TOTAL; at += 1) {
  const language = (['he', 'ar', 'en'] as const)[Math.floor(at / 100)]!;
  const c = caseOf(language, at % 100);
  // Every third row of each language is kept aside: 100 in all.
  const aside = (at % 100) % 9 >= 6;
  const got = await answer(c, at);
  for (const name of ['all', language, aside ? 'kept aside' : 'tuning']) {
    const t = tallies.get(name) ?? tallies.set(name, empty()).get(name)!;
    if (c.profile) t.clear += 1;
    if (got.profile) {
      t.given += 1;
      if (got.profile === c.profile) {
        t.right += 1;
        t.clearRight += 1;
      } else if (!c.profile) t.onNone += 1;
      if (!WRITABLE.includes(got.profile)) t.unwritable += 1;
    }
    if (got.vendorKey) {
      t.named += 1;
      if (c.vendor && got.vendorKey === vendorNameKey(c.vendor)) t.namedRight += 1;
    }
    if (got.inBooks) {
      t.booked += 1;
      if (got.inBooks === c.inBooks) t.bookedRight += 1;
    }
  }
  if ((got.profile && got.profile !== c.profile) || (got.inBooks && got.inBooks !== c.inBooks)) wrong.set(c.kind, (wrong.get(c.kind) ?? 0) + 1);
}

const share = (a: number, b: number) => (b === 0 ? 1 : a / b);
const percent = (a: number, b: number) => `${(100 * share(a, b)).toFixed(1)}%`;
const failures: string[] = [];
process.stdout.write('rows        right of given   given of clear   on none   unwritable   vendor right   in books right   score\n');
for (const [name, t] of tallies) {
  const score = t.right - 5 * (t.given - t.right);
  process.stdout.write(`${name.padEnd(11)} ${`${percent(t.right, t.given)} (${t.right}/${t.given})`.padEnd(16)} ${`${percent(t.clearRight, t.clear)} (${t.clearRight}/${t.clear})`.padEnd(16)} ${String(t.onNone).padEnd(9)} ${String(t.unwritable).padEnd(12)} ${percent(t.namedRight, t.named).padEnd(14)} ${`${percent(t.bookedRight, t.booked)} (${t.booked})`.padEnd(16)} ${score}\n`);
  const floor = name === 'all' ? 0.97 : 0.95;
  if (share(t.right, t.given) < floor) failures.push(`${name}: right of given under ${floor}`);
  if (share(t.clearRight, t.clear) < 0.65) failures.push(`${name}: given of clear under 0.65`);
  if (t.onNone > 0) failures.push(`${name}: a profile on a row with no answer`);
  if (t.unwritable > 0) failures.push(`${name}: a profile the person can't write to`);
  if (share(t.namedRight, t.named) < 0.98) failures.push(`${name}: vendors right under 0.98`);
  if (share(t.bookedRight, t.booked) < 1) failures.push(`${name}: already in books not all right`);
}
if (wrong.size > 0) process.stdout.write(`wrong by kind: ${JSON.stringify(Object.fromEntries(wrong))}\n`);
if (failures.length > 0) {
  process.stderr.write(`${failures.join('\n')}\n`);
  process.exit(1);
}
