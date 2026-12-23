/**
 * MUT-1156 (ADR-397): the chart of accounts the uniform file's B110 records and B100 journal share. Keys are unique per
 * profile (1403, 15 wide); none of the fixed keys can collide with a customer key (hex digits or "0"), because each
 * holds a letter beyond f. Trial-balance codes (1405) are this file's own until the accountant confirms the plan
 * (MUT-567 Q2): customers 100, money 110, expense payments 120, withholding 130 (MUT-1322), VAT 200/210, equity 300,
 * income 400, expenses 500.
 */
export interface AccountGroup {
  code: string;
  name: string;
}

export interface BookAccount {
  key: string;
  name: string;
  group: AccountGroup;
  /** MUT-1289: 1417, the account's line in form 6111 (stored books only). */
  form6111?: string | null;
  /** Income and expense accounts: carried into the retained-earnings account at the turn of the year. */
  pnl: boolean;
}

export const GROUPS = {
  customers: { code: '100', name: 'לקוחות' },
  money: { code: '110', name: 'מזומן ובנק' },
  expensePayments: { code: '120', name: 'תשלומי הוצאות' },
  /** MUT-1322 (ADR-705): tax withheld at source by clients, credited against income tax (default until the accountant confirms). */
  withholding: { code: '130', name: 'מקדמות וניכויים' },
  vatOut: { code: '200', name: 'מע״מ עסקאות' },
  vatIn: { code: '210', name: 'מע״מ תשומות' },
  equity: { code: '300', name: 'רווח צבור' },
  income: { code: '400', name: 'הכנסות' },
  expenses: { code: '500', name: 'הוצאות' },
} as const satisfies Record<string, AccountGroup>;

export const WALK_IN_KEY = '0';
export const WALK_IN_NAME = 'לקוח מזדמן';
const CUSTOMER_KEY_WIDTH = 15;

/** The key of a document's customer account: the customer id without dashes, cut to 1403's width; "0" for the walk-in. */
export function customerKeyOf(customerId: string | null): string {
  return customerId ? customerId.replace(/-/g, '').slice(0, CUSTOMER_KEY_WIDTH) : WALK_IN_KEY;
}

const fixed = (key: string, name: string, group: AccountGroup, pnl = false): BookAccount => ({ key, name, group, pnl });

export const CASH = fixed('CASH', 'קופה', GROUPS.money);
export const BANK = fixed('BANK', 'בנק', GROUPS.money);
/** MUT-1273: card money, on its way to the bank through the clearing company. */
export const CARDS = fixed('CARDS', 'כרטיסי אשראי', GROUPS.money);
export const VAT_OUT = fixed('VATOUT', 'מע״מ עסקאות', GROUPS.vatOut);
export const VAT_IN = fixed('VATIN', 'מע״מ תשומות', GROUPS.vatIn);
export const EXPENSE_PAYMENTS = fixed('EXPPAY', 'תשלומי הוצאות', GROUPS.expensePayments);
export const RETAINED = fixed('RETAINED', 'רווח צבור', GROUPS.equity);
/** MUT-1322 (ADR-705): ניכוי במקור a client withheld from a payment (an asset: a credit against income tax). */
export const WITHHOLDING_RECEIVABLE = fixed('WHTREC', 'ניכוי במקור מלקוחות', GROUPS.withholding);
export const UNCATEGORIZED_EXPENSE = fixed('EXPNOCAT', 'הוצאות ללא סיווג', GROUPS.expenses, true);

/** Income per VAT rate: INC1800 for 18%, INC0 for exempt income. */
export const incomeAccount = (rateBasisPoints: number): BookAccount =>
  fixed(`INC${rateBasisPoints}`, rateBasisPoints === 0 ? 'הכנסות פטורות' : `הכנסות ${rateBasisPoints / 100}%`, GROUPS.income, true);

/** One account per expense category: EXP + the first 12 hex digits of the category id (15 wide). */
export const expenseAccount = (categoryId: string, name: string): BookAccount =>
  fixed(`EXP${categoryId.replace(/-/g, '').slice(0, 12)}`, name.trim() || UNCATEGORIZED_EXPENSE.name, GROUPS.expenses, true);

export const customerAccount = (key: string, name: string): BookAccount => fixed(key, name, GROUPS.customers);
