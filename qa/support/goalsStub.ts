import type { FakeApi } from './portalApi';

/** MUT-2461 (epic MUT-2445): You's savings goals as the server answers them, in memory. The plan is a fixture; its maths is tested in the server. */
type Json = Record<string, unknown>;
const reply = (json: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(json) });
const today = () => new Date().toISOString().slice(0, 10);
export const TRIP = '7a000000-0000-4000-8000-000000000001';

export const aGoal = (over: Json = {}): Json => ({
  id: TRIP, name: 'Istanbul', kind: 'TRIP', main: true, position: 0, state: 'ACTIVE', currency: 'ILS', amount: '7000.00', opening: '3400.00', saved: '3400.00', remaining: '3600.00', percent: 49, targetDate: null, monthly: '450.00',
  plan: { monthly: '450.00', monthsLeft: 8, finishMonth: '2027-08', expected: '3400.00', behind: '0.00' },
  thisMonth: { setAside: '0.00', done: false, skipped: false, suggested: '450.00', limited: false, basis: 'budget' },
  bought: null, stillSetAsideOn: today(), createdAt: new Date().toISOString(), version: 1, ...over,
});

export class GoalsStub {
  goals: Json[] = [];
  entries: Json[] = [];
  readonly sent: Json[] = [];
  private readonly month = { month: today().slice(0, 7), currency: 'ILS', basis: 'budget', reason: null, monthsUsed: 0, income: '12000.00', spending: '8200.00', setAside: '0.00', left: '3800.00', paidFromGoals: '0.00', rates: null };

  private write(over: Json) {
    this.goals = this.goals.map((g, i) => (i === 0 ? { ...g, ...over, version: Number(g.version) + 1 } : g));
    return { goal: this.goals[0], month: this.month };
  }

  async install(api: FakeApi): Promise<void> {
    await api.stub('**/v1/savings-goals*', (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as Json;
        this.sent.push(body);
        this.goals = [aGoal({ name: body.name, kind: body.kind, amount: body.amount, opening: '0.00', saved: '0.00', remaining: body.amount, percent: 0 }), ...this.goals];
        return route.fulfill(reply({ goal: this.goals[0], month: this.month }, 201));
      }
      return route.fulfill(reply({ goals: this.goals, month: this.month, ...(route.request().url().includes('soFar=true') ? { soFar: [{ currency: 'ILS', cameIn: '12000.00', spent: '5340.00', setAside: '0.00', left: '6660.00' }] } : {}) }));
    });
    await api.stub(`**/v1/savings-goals/${TRIP}`, (route) => route.fulfill(reply({ goal: this.goals[0], month: this.month, entries: this.entries })));
    await api.stub(`**/v1/savings-goals/${TRIP}/entries`, (route) => {
      const body = route.request().postDataJSON() as Json;
      this.sent.push(body);
      this.entries = [{ id: '7b000000-0000-4000-8000-000000000001', kind: body.kind, amount: body.amount ?? '0.00', occurredOn: body.occurredOn, original: null, createdAt: new Date().toISOString() }, ...this.entries];
      return route.fulfill(reply(this.write({ saved: '3850.00', remaining: '3150.00', percent: 55, thisMonth: { ...(this.goals[0]!.thisMonth as Json), setAside: '450.00', done: true, suggested: '0.00' } }), 201));
    });
  }
}
