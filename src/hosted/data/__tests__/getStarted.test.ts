import { describe, expect, it } from 'vitest';
import { ORG_A, ORG_B, me, profile } from '../../__tests__/harness';
import type { Me } from '../../api/client';
import { GET_STARTED_GUIDES, cardVisible, progressOf, targetOf, type GetStartedStepView } from '../getStarted';

/**
 * MUT-676 (ADR-345): the Get started card's rules, pure. Progress, when the card shows, and where a row goes: its
 * guide when a guide file exists, else the feature on the right profile.
 */

const step = (id: GetStartedStepView['id'], done = false): GetStartedStepView => ({ id, done });
const ALL_GUIDES = () => true;
const NO_GUIDES = () => false;

const personal = profile({ id: ORG_A, name: 'Personal', owned: true, type: 'PERSONAL', writerOfRecord: null });
const studio = profile({ id: ORG_B, name: 'Nour Studio', owned: true, type: 'BUSINESS', writerOfRecord: null });
const withFeatures = (account: Me, features: string[], clients = true): Me => ({ ...account, ...(clients ? { clients: [] } : {}), user: { ...account.user, features } });

describe('progressOf', () => {
  it('counts the done steps against the steps that apply', () => {
    expect(progressOf([step('invoicing', true), step('tax_authority'), step('scan', true), step('claude')])).toEqual({ done: 2, total: 4 });
  });
  it('is 0 of 0 for no steps', () => {
    expect(progressOf([])).toEqual({ done: 0, total: 0 });
  });
});

describe('cardVisible', () => {
  const steps = [step('invoicing', true), step('scan')];
  it('shows for a signed-in person with open steps who has not dismissed', () => {
    expect(cardVisible({ steps, dismissed: false, local: false })).toBe(true);
  });
  it('is gone once dismissed', () => {
    expect(cardVisible({ steps, dismissed: true, local: false })).toBe(false);
  });
  it('is gone when there are no steps (an accountant with a grant)', () => {
    expect(cardVisible({ steps: [], dismissed: false, local: false })).toBe(false);
  });
  it('is gone when every step is done', () => {
    expect(cardVisible({ steps: [step('invoicing', true), step('scan', true)], dismissed: false, local: false })).toBe(false);
  });
  it('is gone on this device signed out', () => {
    expect(cardVisible({ steps, dismissed: false, local: true })).toBe(false);
  });
  it('is gone before the state is known', () => {
    expect(cardVisible({ steps: undefined, dismissed: undefined, local: false })).toBe(false);
  });
});

describe('targetOf', () => {
  const account = withFeatures(me([personal, studio]), ['invoicing', 'accountant_access']);

  it('opens the guide when a guide file exists', () => {
    expect(targetOf(step('tax_authority'), { me: account, profile: studio, hasGuide: ALL_GUIDES })).toEqual({ kind: 'guide', id: 'tax-authority' });
    expect(targetOf(step('invoicing'), { me: account, profile: studio, hasGuide: ALL_GUIDES })).toEqual({ kind: 'guide', id: 'issue-first-invoice' });
    expect(targetOf(step('accountant'), { me: account, profile: studio, hasGuide: ALL_GUIDES })).toEqual({ kind: 'guide', id: 'accountant-access' });
  });

  it('MUT-672: the expense and Claude steps open their guides', () => {
    expect(targetOf(step('expense'), { me: account, profile: studio, hasGuide: ALL_GUIDES })).toEqual({ kind: 'guide', id: 'record-income-and-expenses' });
    expect(targetOf(step('claude'), { me: account, profile: studio, hasGuide: ALL_GUIDES })).toEqual({ kind: 'guide', id: 'connect-claude' });
  });

  it('a step with no portal guide of its own (scan: phone-only, client) never names one, even when every file exists', () => {
    expect(GET_STARTED_GUIDES.scan).toBeUndefined();
    expect(GET_STARTED_GUIDES.client).toBeUndefined();
    expect(targetOf(step('scan'), { me: account, profile: studio, hasGuide: ALL_GUIDES })).toEqual({ kind: 'route', to: `/p/${ORG_B}/expenses/receipts` });
  });

  it('falls back to the feature when the guide file does not exist', () => {
    expect(targetOf(step('invoicing'), { me: account, profile: studio, hasGuide: NO_GUIDES })).toEqual({ kind: 'route', to: `/p/${ORG_B}/you/invoicing` });
    expect(targetOf(step('tax_authority'), { me: account, profile: studio, hasGuide: NO_GUIDES })).toEqual({ kind: 'route', to: `/p/${ORG_B}/you/invoicing` });
    expect(targetOf(step('accountant'), { me: account, profile: studio, hasGuide: NO_GUIDES })).toEqual({ kind: 'route', to: `/p/${ORG_B}/you/sharing` });
  });

  it('Claude opens the Connect Claude drawer over the current page when its guide file does not exist', () => {
    expect(targetOf(step('claude'), { me: account, profile: studio, hasGuide: NO_GUIDES })).toEqual({ kind: 'overlay', key: 'connectClaude' });
  });

  it('takes the first profile that can do it when the open one cannot (a personal profile never issues)', () => {
    expect(targetOf(step('invoicing'), { me: account, profile: personal, hasGuide: NO_GUIDES })).toEqual({ kind: 'route', to: `/p/${ORG_B}/you/invoicing` });
  });

  it('takes the first profile for the receipts when there is no open profile (the profile-less You page)', () => {
    expect(targetOf(step('scan'), { me: account, profile: null, hasGuide: NO_GUIDES })).toEqual({ kind: 'route', to: `/p/${ORG_A}/expenses/receipts` });
  });

  it('MUT-788: "Add a client" and "Record an expense" open their drawers on the person\'s own business, from any page', () => {
    expect(targetOf(step('client'), { me: account, profile: studio, hasGuide: ALL_GUIDES })).toEqual({ kind: 'route', to: `/p/${ORG_B}/clients`, search: { newClient: true } });
    expect(targetOf(step('expense'), { me: account, profile: personal, hasGuide: NO_GUIDES })).toEqual({ kind: 'route', to: `/p/${ORG_B}/expenses`, search: { newExpense: true } });
    expect(targetOf(step('client'), { me: account, profile: null, hasGuide: NO_GUIDES })).toEqual({ kind: 'route', to: `/p/${ORG_B}/clients`, search: { newClient: true } });
  });

  it('MUT-788: with no business of their own, the business steps have nowhere to go', () => {
    const personalOnly = withFeatures(me([personal]), []);
    expect(targetOf(step('client'), { me: personalOnly, profile: personal, hasGuide: NO_GUIDES })).toBeNull();
    expect(targetOf(step('expense'), { me: personalOnly, profile: personal, hasGuide: NO_GUIDES })).toBeNull();
  });

  it('is null when no profile qualifies for a feature route', () => {
    const noInvoicing = withFeatures(me([personal]), []);
    expect(targetOf(step('invoicing'), { me: noInvoicing, profile: personal, hasGuide: NO_GUIDES })).toBeNull();
    const noSharing = withFeatures(me([studio]), ['invoicing'], false);
    expect(targetOf(step('accountant'), { me: noSharing, profile: studio, hasGuide: NO_GUIDES })).toBeNull();
  });
});
