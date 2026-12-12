import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../__tests__/harness';

/**
 * MUT-434 (D15): You › Account › Connect Claude (`?connectClaude=true`): the MCP address to copy, the two how-tos, and
 * Connected apps with an in-row Disconnect confirm (AC3). MUT-1158: for everyone, with the person's own "Allow Claude"
 * switch at the top (`me.agentAccess`).
 */
const MCP_URL = 'https://app.example.test/mcp';
const CLAUDE = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', clientName: 'Claude', clientKind: 'DCR', trust: 'VERIFIED', scopes: ['read', 'write'], connectedAt: '2026-10-20T09:00:00.000Z', lastUsedAt: null, expiresAt: '2027-04-18T09:00:00.000Z' };
const CODE = { ...CLAUDE, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', clientName: 'Claude Code', trust: 'LOOPBACK', scopes: ['read'], lastUsedAt: '2026-10-24T09:00:00.000Z' };

function withAgentAccess(on = true) {
  const person = me([profile()]);
  person.agentAccess = { on };
  person.user.features = on ? ['agent_access'] : [];
  return person;
}

function portal(path: string, options: { flag?: boolean; items?: unknown[]; routes?: Record<string, Handler> } = {}) {
  let items = [...(options.items ?? [CLAUDE, CODE])];
  let on = options.flag !== false;
  const api = stubApi({
    'GET /v1/me': () => ok(withAgentAccess(on)),
    'PUT /v1/me/agent-access': (req) => {
      on = (req.body as { on: boolean }).on;
      const gone = on ? 0 : items.length;
      if (!on) items = [];
      return ok({ on, agentGrantsRevoked: gone });
    },
    ...emptyProfileRoutes(),
    'GET /v1/oauth/grants': () => ok({ items, mcpUrl: MCP_URL }),
    ...Object.fromEntries(
      [CLAUDE.id, CODE.id].map((id) => [
        `DELETE /v1/oauth/grants/${id}`,
        () => {
          items = items.filter((g) => (g as { id: string }).id !== id);
          return new Response(null, { status: 204 });
        },
      ]),
    ),
    ...options.routes,
  });
  return { ...renderPortal(path), api };
}
const calls = (all: StubRequest[], method: string, path: string) => all.filter((c) => c.method === method && c.url.pathname === path);

describe('Connect Claude (MUT-434)', () => {
  it('is a You › Account row for everyone, saying how many are connected, and opens as a drawer', async () => {
    const { user, router } = portal(`/p/${ORG_A}/settings/security`);
    const row = await screen.findByRole('button', { name: /^Connect Claude/ });
    await waitFor(() => expect(row).toHaveTextContent('On · 2 connected'));
    await user.click(row);
    expect(await screen.findByRole('dialog', { name: 'Connect Claude' })).toBeInTheDocument();
    expect(locationOf(router)).toBe(`/p/${ORG_A}/settings/security?connectClaude=true`);
  });

  it('with the switch off the row says Off and the drawer shows only the switch', async () => {
    const { api } = portal(`/p/${ORG_A}/settings/security?connectClaude=true`, { flag: false });
    const dialog = await screen.findByRole('dialog', { name: 'Connect Claude' });
    expect(within(dialog).getByRole('switch', { name: 'Allow Claude' })).toHaveAttribute('aria-checked', 'false');
    expect(within(dialog).queryByLabelText('MCP address')).toBeNull();
    expect(screen.getByRole('button', { name: /^Connect Claude.*Off$/ })).toBeInTheDocument();
    expect(calls(api.calls, 'GET', '/v1/oauth/grants')).toHaveLength(0);
  });

  it('turns on from off, and the address and steps come back with an empty list', async () => {
    const { user, api } = portal(`/p/${ORG_A}/settings/security?connectClaude=true`, { flag: false, items: [] });
    await user.click(await screen.findByRole('switch', { name: 'Allow Claude' }));
    expect(await screen.findByLabelText('MCP address')).toHaveValue(MCP_URL);
    expect(calls(api.calls, 'PUT', '/v1/me/agent-access').map((c) => c.body)).toEqual([{ on: true }]);
    expect(await screen.findByText('No apps connected yet.')).toBeInTheDocument();
  });

  it('turning off with agents connected asks once, naming how many, and Cancel changes nothing', async () => {
    const { user, api } = portal(`/p/${ORG_A}/settings/security?connectClaude=true`);
    await user.click(await screen.findByRole('switch', { name: 'Allow Claude' }));
    const confirm = screen.getByRole('group', { name: /Turn off\?/ });
    expect(confirm).toHaveTextContent('Turn off? 2 connected apps lose access now.');
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('switch', { name: 'Allow Claude' })).toHaveAttribute('aria-checked', 'true');
    expect(calls(api.calls, 'PUT', '/v1/me/agent-access')).toHaveLength(0);
  });

  it('confirming turns it off: only the switch is left, the row says Off, and the agents are gone', async () => {
    const { user, api } = portal(`/p/${ORG_A}/settings/security?connectClaude=true`);
    await user.click(await screen.findByRole('switch', { name: 'Allow Claude' }));
    await user.click(within(screen.getByRole('group', { name: /Turn off\?/ })).getByRole('button', { name: 'Turn off' }));
    expect(await screen.findByText('Claude is off')).toBeInTheDocument();
    expect(calls(api.calls, 'PUT', '/v1/me/agent-access').map((c) => c.body)).toEqual([{ on: false }]);
    await waitFor(() => expect(screen.queryByLabelText('MCP address')).toBeNull());
    expect(screen.getByRole('switch', { name: 'Allow Claude' })).toHaveAttribute('aria-checked', 'false');
  });

  it('with no agent connected it goes off at once, and Undo turns it back on', async () => {
    const { user, api } = portal(`/p/${ORG_A}/settings/security?connectClaude=true`, { items: [] });
    await user.click(await screen.findByRole('switch', { name: 'Allow Claude' }));
    expect(screen.queryByRole('group', { name: /Turn off\?/ })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls(api.calls, 'PUT', '/v1/me/agent-access').map((c) => c.body)).toEqual([{ on: false }, { on: true }]));
    expect(await screen.findByLabelText('MCP address')).toBeInTheDocument();
  });

  it('says so when turning off fails, and the switch stays on', async () => {
    const { user } = portal(`/p/${ORG_A}/settings/security?connectClaude=true`, { routes: { 'PUT /v1/me/agent-access': () => fail(500, 'INTERNAL') } });
    await user.click(await screen.findByRole('switch', { name: 'Allow Claude' }));
    await user.click(within(screen.getByRole('group', { name: /Turn off\?/ })).getByRole('button', { name: 'Turn off' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t turn off');
    expect(screen.getByRole('switch', { name: 'Allow Claude' })).toHaveAttribute('aria-checked', 'true');
  });

  it('while the server has OAuth off (503 OAUTH_NOT_CONFIGURED), says it isn’t switched on yet instead of an error', async () => {
    portal(`/p/${ORG_A}/settings/security?connectClaude=true`, { routes: { 'GET /v1/oauth/grants': () => fail(503, 'OAUTH_NOT_CONFIGURED') } });
    const dialog = await screen.findByRole('dialog', { name: 'Connect Claude' });
    expect(await within(dialog).findByText(/Connecting Claude isn’t available yet/, {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('MCP address')).toBeNull();
  });

  it('shows the MCP address to copy and both how-tos', async () => {
    const { user } = portal(`/p/${ORG_A}/settings/security?connectClaude=true`);
    const field = await screen.findByLabelText('MCP address');
    expect(field).toHaveValue(MCP_URL);
    expect(field).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText(`claude mcp add --transport http mtb3a ${MCP_URL}`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    // userEvent stands in for the system clipboard.
    expect(await navigator.clipboard.readText()).toBe(MCP_URL);
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  it('lists connected apps with their trust, dates and scope', async () => {
    portal(`/p/${ORG_A}/settings/security?connectClaude=true`);
    const list = (await screen.findByRole('button', { name: 'Disconnect Claude' })).closest('ul')!;
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^ClaudeClaude · Connected .* · Not used yet · Can read and addDisconnect$/),
      expect.stringMatching(/^Claude CodeAn app on your computer · Connected .* · Last used .* · Can readDisconnect$/),
    ]);
  });

  it('disconnects after an in-row confirm, and Cancel returns to the button', async () => {
    const { user, api } = portal(`/p/${ORG_A}/settings/security?connectClaude=true`);
    await user.click(await screen.findByRole('button', { name: 'Disconnect Claude' }));
    const confirm = screen.getByRole('group');
    expect(confirm).toHaveTextContent('Disconnect Claude? It loses access right away.');
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Disconnect Claude' })).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Disconnect Claude' }));
    await user.click(within(screen.getByRole('group')).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByText('Claude disconnected')).toBeInTheDocument();
    expect(calls(api.calls, 'DELETE', `/v1/oauth/grants/${CLAUDE.id}`)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Disconnect Claude' })).toBeNull());
  });

  it('says so when disconnecting fails, and keeps the row', async () => {
    const { user } = portal(`/p/${ORG_A}/settings/security?connectClaude=true`, { routes: { [`DELETE /v1/oauth/grants/${CLAUDE.id}`]: () => fail(500, 'INTERNAL') } });
    await user.click(await screen.findByRole('button', { name: 'Disconnect Claude' }));
    await user.click(within(screen.getByRole('group')).getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t disconnect');
  });

  it('has an empty state', async () => {
    portal(`/p/${ORG_A}/settings/security?connectClaude=true`, { items: [] });
    expect(await screen.findByText('No apps connected yet.')).toBeInTheDocument();
  });
});
