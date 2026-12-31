import type { FakeApi } from './portalApi';

/** MUT-2622 (ADR-795): a You's regular amounts as the server answers them, in memory. The dates are a fixture; the server's rules are tested there. */
type Json = Record<string, unknown>;
const reply = (json: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(json) });
const month = () => new Date().toISOString().slice(0, 7);
export const SALARY = '7d000000-0000-4000-8000-000000000001';

export class MoneyInStub {
  items: Json[] = [];
  answered = false;
  readonly sent: Json[] = [];

  /** A salary already set up, its month still asked about. */
  withSalary(): this {
    this.items = [{ id: SALARY, kind: 'INCOME', currency: 'ILS', amount: '11400.00', intervalMonths: 1, startMonth: month(), name: 'Al-Madar', moneyKind: 'SALARY', payDay: 1, businessId: null, answer: null, version: 1 }];
    return this;
  }

  private view(): Json {
    const item = this.items[0];
    return {
      month: month(),
      suggestions: [],
      yearly: [],
      items: this.items.map((i) => ({ ...i, answer: this.answered ? { state: 'RECEIVED', amount: i.amount, paymentId: null, withdrawalId: null } : null })),
      questions: item && !this.answered ? [{ itemId: SALARY, month: month(), dueOn: `${month()}-01`, amount: item.amount, currency: 'ILS', statement: null }] : [],
    };
  }

  async install(api: FakeApi): Promise<void> {
    // MUT-2782: what came in, which the page reads from the profile's feed; these flows start with none.
    await api.stub('**/v1/profile-entries?*', (route) => route.fulfill(reply({ items: [], nextCursor: null })));
    await api.stub('**/v1/regular-items', (route) => {
      if (route.request().method() !== 'POST') return route.fulfill(reply(this.view()));
      const body = route.request().postDataJSON() as Json;
      this.sent.push(body);
      this.items = [{ id: SALARY, ...body, businessId: null, version: 1 }];
      return route.fulfill(reply({ item: this.items[0] }, 201));
    });
    await api.stub(`**/v1/regular-items/${SALARY}/months/*`, (route) => {
      this.answered = route.request().method() === 'PUT';
      if (this.answered) this.sent.push(route.request().postDataJSON() as Json);
      return route.fulfill(reply({ answer: this.answered ? { state: 'RECEIVED', amount: '11400.00', paymentId: null, withdrawalId: null } : null }));
    });
  }
}
