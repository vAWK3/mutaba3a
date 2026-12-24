import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { supportServerEvents, type SupportEvents } from '../support/service.js';

/** MUT-1396: every desk event goes to the server's sink, and the contract names each with exactly these properties. */
const SENT: { [K in Exclude<keyof SupportEvents, 'callPicked'>]: [string, Parameters<SupportEvents[K]>[0]] } = {
  threadOpened: ['support_thread_opened', { channel: 'web', category: 'how_to', has_context: false }],
  firstReply: ['support_first_reply', { working_minutes: 30, within_promise: true, priority: 'P2' }],
  threadClosed: ['support_thread_closed', { outcome: 'guide' }],
  draftRequested: ['support_draft_requested', { refused: false }],
  draftUsed: ['support_draft_used', {}],
  callOffered: ['support_call_offered', { kind: 'online', exception: false }],
  callOutcome: ['support_call_outcome', { kind: 'callback', outcome: 'held' }],
};

const contract = JSON.parse(readFileSync(new URL('../../../docs/analytics/events.json', import.meta.url), 'utf8')) as {
  serverEvents: Record<string, { properties?: Record<string, { values?: string[] }> }>;
};

describe('the support desk’s server events', () => {
  it.each(Object.entries(SENT))('%s reaches the sink as the contract names it', (method, [name, properties]) => {
    const sink = memoryServerEvents();
    (supportServerEvents(sink)[method as keyof SupportEvents] as (e: unknown) => void)(properties);
    const sent = 'priority' in properties ? { ...properties, priority: properties.priority.toLowerCase() } : properties;
    expect(sink.events).toEqual([{ name, properties: sent }]);
    const documented = contract.serverEvents[name]?.properties ?? {};
    expect(Object.keys(documented).sort()).toEqual(Object.keys(properties).sort());
    for (const [key, value] of Object.entries(sent)) {
      if (typeof value === 'string') expect(documented[key]?.values).toContain(value);
    }
  });

  it('leaves a picked callback to the apps, which already send support_call_picked', () => {
    const sink = memoryServerEvents();
    supportServerEvents(sink).callPicked({ kind: 'callback' });
    expect(sink.events).toEqual([]);
    expect(contract.serverEvents.support_call_picked).toBeUndefined();
  });
});
