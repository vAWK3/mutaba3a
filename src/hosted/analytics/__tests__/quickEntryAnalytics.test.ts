import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const trackPortal = vi.fn();
vi.mock('../portalAnalytics', () => ({ trackPortal: (...args: unknown[]) => trackPortal(...args) }));

const { markQuickEntrySaved, resetQuickEntry, settleQuickEntry, startQuickEntry } = await import('../quickEntryAnalytics');

const P = '/p/11111111-1111-4111-8111-111111111111';

/** MUT-1935 (contract 2.162.0): `quick_entry_completed` once, when the flow a ✦ tile opened closes. */
describe('quick_entry_completed from the portal', () => {
  beforeEach(() => {
    resetQuickEntry();
    trackPortal.mockClear();
  });
  afterEach(() => resetQuickEntry());

  it('sends saved once the drawer that saved closes', () => {
    startQuickEntry('expense');
    settleQuickEntry(`${P}/owed`, { special: 1 });
    expect(trackPortal).not.toHaveBeenCalled();
    settleQuickEntry(`${P}/expenses`, { newExpense: true });
    markQuickEntrySaved();
    settleQuickEntry(`${P}/expenses`, {});
    expect(trackPortal).toHaveBeenCalledExactlyOnceWith('quick_entry_completed', { item: 'expense', outcome: 'saved' });
    settleQuickEntry(`${P}/expenses`, { newExpense: true });
    settleQuickEntry(`${P}/expenses`, {});
    expect(trackPortal).toHaveBeenCalledOnce();
  });

  it('sends cancelled when the drawer closes with nothing saved', () => {
    startQuickEntry('issue_document');
    settleQuickEntry(`${P}/owed`, { issueDocument: true });
    settleQuickEntry(`${P}/owed`, {});
    expect(trackPortal).toHaveBeenCalledExactlyOnceWith('quick_entry_completed', { item: 'issue_document', outcome: 'cancelled' });
  });

  it('a save with no tile behind it sends nothing', () => {
    markQuickEntrySaved();
    settleQuickEntry(`${P}/expenses`, {});
    expect(trackPortal).not.toHaveBeenCalled();
  });

  it('the allocation check counts its hand-over to the expense drawer as the same entry', () => {
    startQuickEntry('allocation_check');
    settleQuickEntry(`${P}/expenses`, { allocationCheck: true });
    settleQuickEntry(`${P}/expenses`, { newExpense: true });
    markQuickEntrySaved();
    settleQuickEntry(`${P}/expenses`, {});
    expect(trackPortal).toHaveBeenCalledExactlyOnceWith('quick_entry_completed', { item: 'allocation_check', outcome: 'saved' });
  });
});
