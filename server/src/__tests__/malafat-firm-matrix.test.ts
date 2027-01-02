import { describe, expect, it } from 'vitest';
import { matrixWorld, OPERATIONS, type Door, type RoleName } from './helpers/malafat-matrix.js';

/**
 * MUT-1894: who may do what on a firm connected to Malafat, through each door, with the "MTB3A owns the money" switch
 * (`moneyOwnerMtb3aAt`) off and on. A cell is the answer: a status, or the refusal's name. `a > b` is off > on; one value
 * means the switch changes nothing. Changing a cell is changing a rule: say so in the ticket and in DECISIONS.
 *
 * READ_ONLY = READ_ONLY_PROFILE, ROLE = ROLE_NOT_PERMITTED, NOT_OWNER = READ_ONLY_PROFILE for an owner's act,
 * DOOR = PRINCIPAL_NOT_ACCEPTED (the operation is not open to this credential). The phone calls the portal's routes with
 * a device session, which each route declares beside `session`.
 */
//                 portal: Partner, Bookkeeper, Submitter     as the person, through Malafat: the same three     Malafat's firm key
type Row = readonly [readonly [string, string, string], readonly [string, string, string], string];
const EXPECTED: Record<string, Row> = {
  'add a client': [['READ_ONLY > 201', 'READ_ONLY > 201', 'READ_ONLY > ROLE'], ['DOOR', 'DOOR', 'DOOR'], '201'],
  'edit a client Malafat made': [['READ_ONLY > 200', 'READ_ONLY > 200', 'READ_ONLY > ROLE'], ['DOOR', 'DOOR', 'DOOR'], '200'],
  'add a matter': [['READ_ONLY > 201', 'READ_ONLY > 201', 'READ_ONLY > ROLE'], ['DOOR', 'DOOR', 'DOOR'], '201'],
  'create an agreement': [['DOOR', 'DOOR', 'DOOR'], ['201', 'READ_ONLY', 'ROLE'], '201'],
  'cancel an agreement': [['READ_ONLY', 'READ_ONLY', 'READ_ONLY'], ['AGREEMENT_HAS_POSTED_RECEIVABLES', 'READ_ONLY', 'READ_ONLY'], 'AGREEMENT_HAS_POSTED_RECEIVABLES'],
  'create a retainer': [['DOOR', 'DOOR', 'DOOR'], ['201', 'READ_ONLY', 'ROLE'], '201'],
  'add to an agreement': [['READ_ONLY', 'READ_ONLY', 'READ_ONLY'], ['200', 'READ_ONLY', 'READ_ONLY'], '200'],
  'lower an agreement': [['DOOR', 'DOOR', 'DOOR'], ['200', 'READ_ONLY', 'ROLE'], '200'],
  'change a retainer': [['DOOR', 'DOOR', 'DOOR'], ['201', 'READ_ONLY', 'ROLE'], '201'],
  'end a retainer': [['READ_ONLY', 'READ_ONLY', 'READ_ONLY'], ['200', 'READ_ONLY', 'READ_ONLY'], '200'],
  'record income received': [['201', '201', 'READ_ONLY > ROLE'], ['201', '201', 'READ_ONLY > ROLE'], 'DOOR'],
  'record income owed': [['201', 'READ_ONLY > 201', 'READ_ONLY > ROLE'], ['201', 'READ_ONLY > 201', 'READ_ONLY > ROLE'], 'DOOR'],
  'record a payment on an installment (Malafat’s form)': [['DOOR', 'DOOR', 'DOOR'], ['201', '201', 'ROLE'], '201'],
  'apply a capture to an installment (Malafat’s form)': [['DOOR', 'DOOR', 'DOOR'], ['200', '200', 'ROLE'], '200'],
  'settle an owed': [['201', '201', 'READ_ONLY > ROLE'], ['201', '201', 'READ_ONLY > ROLE'], 'DOOR'],
  'settle an installment': [['404 > 201', '404 > 201', 'READ_ONLY > ROLE'], ['404 > 201', '404 > 201', 'READ_ONLY > ROLE'], 'DOOR'],
  'settle several installments': [['404 > 201', '404 > 201', 'READ_ONLY > ROLE'], ['DOOR', 'DOOR', 'DOOR'], 'DOOR'],
  'apply an own capture to an installment': [['404 > 200', '404 > 200', 'READ_ONLY > ROLE'], ['DOOR', 'DOOR', 'READ_ONLY > ROLE'], 'DOOR'],
  'credit an owed': [['201', 'READ_ONLY > NOT_OWNER', 'READ_ONLY > ROLE'], ['201', 'READ_ONLY > NOT_OWNER', 'READ_ONLY > ROLE'], '201'],
  'credit an installment': [['404 > 201', 'READ_ONLY > NOT_OWNER', 'READ_ONLY > ROLE'], ['201', 'READ_ONLY > NOT_OWNER', 'READ_ONLY > ROLE'], '201'],
  'write off an owed': [['200', 'READ_ONLY > NOT_OWNER', 'READ_ONLY > ROLE'], ['200', 'READ_ONLY > NOT_OWNER', 'READ_ONLY > ROLE'], 'DOOR'],
  'write off an installment': [['404 > 200', 'READ_ONLY > NOT_OWNER', 'READ_ONLY > ROLE'], ['404 > 200', 'READ_ONLY > NOT_OWNER', 'READ_ONLY > ROLE'], 'DOOR'],
  'reverse a capture': [['200', '200', 'READ_ONLY > ROLE'], ['200', '200', 'READ_ONLY > ROLE'], '200'],
  'reverse a payment made in Malafat': [['200', '200', 'READ_ONLY > ROLE'], ['200', '200', 'READ_ONLY > ROLE'], '200'],
  'reverse a capture applied to an installment': [['200', '200', 'READ_ONLY > ROLE'], ['200', '200', 'READ_ONLY > ROLE'], '200'],
  'correct a payment made in Malafat': [['DOOR', 'DOOR', 'DOOR'], ['200', '200', 'ROLE'], '200'],
  'correct a capture': [['DOOR', 'DOOR', 'DOOR'], ['PAYMENT_NOT_CORRECTABLE > 200', 'PAYMENT_NOT_CORRECTABLE > 200', 'ROLE'], 'PAYMENT_NOT_CORRECTABLE'],
  'set what was withheld on a capture': [['READ_ONLY > 200', 'READ_ONLY > 200', 'READ_ONLY > ROLE'], ['READ_ONLY > 200', 'READ_ONLY > 200', 'READ_ONLY > ROLE'], 'DOOR'],
  'read the firm’s expenses': [['200', '200', '200'], ['200', '200', '200'], '200'],
  'add an expense': [['201', '201', '201'], ['201', '201', '201'], 'DOOR'],
  'look up a save': [['200', '200', '200'], ['200', '200', '200'], '200'],
  'change the date of a capture': [['200', '200', 'READ_ONLY > ROLE'], ['200', '200', 'READ_ONLY > ROLE'], 'DOOR'],
  'change the date of a payment made in Malafat': [['200', '200', 'READ_ONLY > ROLE'], ['200', '200', 'READ_ONLY > ROLE'], 'DOOR'],
  'change the date of an owed': [['200', '404', 'READ_ONLY > ROLE'], ['200', '404', 'READ_ONLY > ROLE'], 'DOOR'],
  'change the date of an owed they recorded': [['200', 'READ_ONLY > 200', 'READ_ONLY > ROLE'], ['200', 'READ_ONLY > 200', 'READ_ONLY > ROLE'], 'DOOR'],
  'change the date of received income': [['200', '200', 'READ_ONLY > ROLE'], ['200', '200', 'READ_ONLY > ROLE'], 'DOOR'],
  'undo income they recorded': [['204', '204', 'READ_ONLY > ROLE'], ['204', '204', 'READ_ONLY > ROLE'], 'DOOR'],
  'link income saved with no client': [['200', '200', 'READ_ONLY > ROLE'], ['200', '200', 'READ_ONLY > ROLE'], 'DOOR'],
  'undo income they recorded with no client': [['204', '204', 'READ_ONLY > ROLE'], ['204', '204', 'READ_ONLY > ROLE'], 'DOOR'],
  'link a client to income that was undone': [['ALREADY_REVERSED', 'ALREADY_REVERSED', 'READ_ONLY > ROLE'], ['ALREADY_REVERSED', 'ALREADY_REVERSED', 'READ_ONLY > ROLE'], 'DOOR'],
  'apply an own capture to an owed': [['404 > 200', '404 > 200', 'READ_ONLY > ROLE'], ['DOOR', 'DOOR', 'READ_ONLY > ROLE'], 'DOOR'],
};

const SHORT: Record<string, string> = { READ_ONLY_PROFILE: 'READ_ONLY', ROLE_NOT_PERMITTED: 'ROLE', PRINCIPAL_NOT_ACCEPTED: 'DOOR', NOT_FOUND: '404' };
const PEOPLE: readonly RoleName[] = ['Partner', 'Bookkeeper', 'Submitter'];
const COLUMNS: ReadonlyArray<{ door: Door; role: RoleName; cell: (row: Row) => string }> = [
  ...PEOPLE.map((role, i) => ({ door: 'portal' as const, role, cell: (row: Row) => row[0][i]! })),
  ...PEOPLE.map((role, i) => ({ door: 'malafat' as const, role, cell: (row: Row) => row[1][i]! })),
  { door: 'key', role: 'Partner', cell: (row) => row[2] },
];

async function answerOf(res: Response): Promise<string> {
  if (res.status < 400) return String(res.status);
  const { error } = (await res.json()) as { error: { code: string; details?: { reason?: string } } };
  return error.details?.reason ?? SHORT[error.code] ?? error.code;
}

describe('the connected-firm matrix (MUT-1894)', () => {
  it('has a row for every operation', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(Object.keys(OPERATIONS).sort());
  });

  for (const { door, role, cell } of COLUMNS) {
    for (const on of [false, true]) {
      it(`${door === 'key' ? 'Malafat’s key' : `${role}, ${door}`}, switch ${on ? 'on' : 'off'}`, { timeout: 60_000 }, async () => {
        const world = await matrixWorld({ door, role, on });
        const answers: Record<string, string> = {};
        for (const [name, run] of Object.entries(OPERATIONS)) answers[name] = await answerOf(await run(world));
        const expected = Object.fromEntries(Object.entries(EXPECTED).map(([name, row]) => [name, cell(row).split(' > ').at(on ? -1 : 0)]));
        expect(answers).toEqual(expected);
      });
    }
  }
});
