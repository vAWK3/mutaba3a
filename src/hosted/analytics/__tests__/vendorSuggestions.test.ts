import { describe, it, expect, beforeEach, vi } from 'vitest';

const { trackPortal, local } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}), local: { on: false } }));
vi.mock('../portalAnalytics', () => ({ trackPortal }));
vi.mock('../../session/mode', () => ({ isLocalMode: () => local.on }));

import { modeOfRanking, payeeSourceOf, trackSuggestionAccepted, trackSuggestionShown } from '../vendorSuggestions';

beforeEach(() => {
  trackPortal.mockClear();
  local.on = false;
});

describe('vendor suggestion events (MUT-1031)', () => {
  it('sends shown and accepted with closed values only', () => {
    trackSuggestionShown(3, 'ranked');
    trackSuggestionAccepted(2, 'vendor');
    expect(trackPortal).toHaveBeenNthCalledWith(1, 'suggestion_shown', { place: 'expense_drawer', count: 3, mode: 'ranked' });
    expect(trackPortal).toHaveBeenNthCalledWith(2, 'suggestion_accepted', { place: 'expense_drawer', rank: 2, field: 'vendor' });
  });

  it('sends nothing signed out (ADR-024)', () => {
    local.on = true;
    trackSuggestionShown(3, 'recent');
    trackSuggestionAccepted(1, 'category');
    expect(trackPortal).not.toHaveBeenCalled();
  });

  it('maps the ranking to the contract mode', () => {
    expect(modeOfRanking('context')).toBe('ranked');
    expect(modeOfRanking('recent')).toBe('recent');
    expect(modeOfRanking(undefined)).toBe('recent');
  });

  it('says where the saved vendor came from', () => {
    expect(payeeSourceOf('', null)).toBe('none');
    expect(payeeSourceOf('  ', { source: 'suggestion', name: 'Aroma' })).toBe('none');
    expect(payeeSourceOf('Aroma', { source: 'suggestion', name: 'Aroma' })).toBe('suggestion');
    expect(payeeSourceOf('Aroma', { source: 'picked', name: 'Aroma' })).toBe('picked');
    expect(payeeSourceOf('Aroma cafe', { source: 'suggestion', name: 'Aroma' })).toBe('typed');
    expect(payeeSourceOf('Kiosk', null)).toBe('typed');
  });
});
