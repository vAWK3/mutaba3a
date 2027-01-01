import { numberKeys, numbersOf, vendorOwnNumbers, carriesNumber } from '../expenses/identifiers.js';
import { pickProfile, type PickInput, type SuggestedProfile } from '../expenses/profile-suggestion.js';
import type { ExpensePaperRead, LedgerStore } from '../repositories/ports.js';
import { registrationKey } from '../vendors/keys.js';
import type { PersonHistory } from './person-history.js';

/**
 * MUT-2768 (ADR-825): the profile of each line, from the person's history, the purchase already being in a profile, and
 * the line's reference being on a document there. `profileIds` are the profiles the person writes expenses in; only
 * they are read and only they are ever named.
 */
export interface PickLine {
  key: string;
  /** The bank's text, or the vendor an agent named. */
  text: string;
  /** A vendor's clean name the AI stored; used only when the text names none. */
  aiName?: string | null;
  date: string;
  amountMinor: bigint;
  currency: string;
  cardTail: string | null;
  alreadyIn?: string | null;
}

/** The buyer's number on a paper tells two profiles apart when it is one of theirs. */
type RegistrationOf = (profileId: string) => Promise<string | null>;

type Numbered = NonNullable<PickInput['numbered']>;

async function numberedLines(store: LedgerStore, profileIds: readonly string[], lines: ReadonlyArray<{ key: string; vendorKey: string; reference: string }>, history: PersonHistory, registrationOf: RegistrationOf | null): Promise<Map<string, Numbered>> {
  const out = new Map<string, Numbered>();
  const wanted = lines.flatMap((l) => {
    const keys = numberKeys([{ kind: 'DOCUMENT', value: l.reference, sure: true }]);
    return keys.length > 0 ? [{ ...l, keys }] : [];
  });
  if (wanted.length === 0) return out;
  const papers = await store.expenseReceipts.papersCarrying(profileIds, [...new Set(wanted.flatMap((l) => l.keys))]);
  if (papers.length === 0) return out;
  const vendors = new Map<string, string>();
  const vendorOfPaper = async (p: ExpensePaperRead): Promise<string> => {
    const printed = p.suggested?.vendorName?.value;
    if (printed) return history.vendorOf(printed).vendorKey;
    const known = vendors.get(p.expenseId);
    if (known !== undefined) return known;
    const key = history.vendorOf((await store.expenses.getById(p.organizationId, p.expenseId))?.vendor).vendorKey;
    vendors.set(p.expenseId, key);
    return key;
  };
  const read = await Promise.all(papers.map(async (p) => ({ paper: p, vendor: await vendorOfPaper(p) })));
  // MUT-2093: a number printed on bills of different totals is the vendor's own.
  const own = vendorOwnNumbers(read.map(({ paper, vendor }) => ({ vendor, currency: paper.suggested?.currency?.value ?? '', amountMinor: BigInt(paper.suggested?.totalMinor?.value ?? '0'), numbers: numbersOf(paper.suggested, paper.documentKind) })));
  for (const line of wanted) {
    const key = line.keys[0]!;
    if (!line.vendorKey || own.has(`${line.vendorKey}|${key}`)) continue;
    const mine = read.filter((r) => r.vendor === line.vendorKey && carriesNumber(r.paper.suggested, new Set(line.keys)));
    let found = [...new Set(mine.map((r) => r.paper.organizationId))];
    if (found.length > 1 && registrationOf) {
      const registered = await Promise.all(found.map(async (id) => ({ id, number: await registrationOf(id) })));
      const bought = registered.filter(({ id, number }) => number && mine.some((r) => r.paper.organizationId === id && r.paper.buyer.some((b) => registrationKey(b) === number)));
      if (bought.length === 1) found = [bought[0]!.id];
    }
    if (found.length > 0) out.set(line.key, { profileIds: found, number: line.reference });
  }
  return out;
}

export async function profilePicks(store: LedgerStore, profileIds: readonly string[], lines: readonly PickLine[], history: PersonHistory, options: { registrationOf?: RegistrationOf; numbers?: ReadonlyMap<string, string> } = {}): Promise<Map<string, SuggestedProfile>> {
  const read = lines.map((line) => {
    const vendor = history.vendorOf(line.text);
    const vendorKey = vendor.vendorKey || (line.aiName ? history.vendorOf(line.aiName).vendorKey : '');
    return { line, vendorKey, reference: options.numbers?.get(line.key) ?? vendor.reference };
  });
  const numbered = await numberedLines(store, profileIds, read.flatMap((r) => (r.reference ? [{ key: r.line.key, vendorKey: r.vendorKey, reference: r.reference }] : [])), history, options.registrationOf ?? null);
  const allowed = new Set(profileIds);
  const charges = history.charges.filter((c) => allowed.has(c.profileId));
  const out = new Map<string, SuggestedProfile>();
  for (const { line, vendorKey } of read) {
    const pick = pickProfile({
      row: { vendorKey, date: line.date, amountMinor: line.amountMinor, currency: line.currency, cardTail: line.cardTail },
      charges, alreadyIn: line.alreadyIn ?? null, numbered: numbered.get(line.key) ?? null,
    });
    if (pick && allowed.has(pick.id)) out.set(line.key, pick);
  }
  return out;
}
