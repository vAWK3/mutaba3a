import { test, expect } from '../../support/qa';
import { chooseLanguage, liveState } from '../../support/selfService';
import { openYou, youRow } from '../../support/you';
import { catchCallback, connect, exchange, mcpCall, mcpInitialize, person, registerAgent, switchClaude, UNVERIFIED_CALLBACK } from '../../support/agent';

/**
 * MUT-434: an MCP agent signs in with OAuth 2.1, against the live dev API (support/selfservice-live.mjs, with
 * OAUTH_DERIVE_KEY). The spec plays the agent with fetch — registration, PKCE, the token exchange and /mcp — and the
 * person in the browser. The agent's redirect is a loopback address (Claude Code listens on one); the page routes it,
 * so the browser "arrives" there and the spec reads the code from the URL.
 */

test.beforeEach(async ({ page }) => {
  await chooseLanguage(page, 'en');
});

test('An agent signs in through the consent page and initializes /mcp', { tag: '@portal-selfservice.connect.approve' }, async ({ page, step }) => {
  await person(page, { agentAccess: true });
  const agent = await registerAgent();
  const landed = await catchCallback(page);
  await step('The agent registers and opens the sign-in link', async () => {
    await page.goto(agent.authorizeUrl);
    await expect(page).toHaveURL(/\/connect\/approve\?request=/);
  });
  await step('On Connect an app, the agent is named and its reach is listed; press Allow', async () => {
    await expect(page.getByText('This is an app on your own computer, such as Claude Code.')).toBeVisible();
    await expect(page.getByText('Sees your profiles, customers, categories, suppliers and expenses')).toBeVisible();
    await expect(page.getByRole('radio', { name: /Can read and add/ })).toBeChecked();
    await page.getByRole('button', { name: 'Allow' }).click();
  });
  let accessToken = '';
  await step('The browser lands on the agent’s redirect with a code and MTB3A’s issuer', async () => {
    const url = await landed();
    expect(url.searchParams.get('code')).toMatch(/^mac_/);
    expect(url.searchParams.get('state')).toBe('qa-state');
    expect(url.searchParams.get('iss')).toBe(liveState().origin);
    accessToken = await exchange(agent, url.searchParams.get('code') ?? '');
  });
  await step('/mcp answers the agent’s initialize as mtb3a', async () => {
    const res = await mcpInitialize(accessToken);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { result: { serverInfo: { name: string } } }).result.serverInfo.name).toBe('mtb3a');
  });
});

test('With Claude switched off, the consent page refuses and sends the person back to the agent', { tag: '@portal-selfservice.connect.refused' }, async ({ page, step }) => {
  await person(page, { agentAccess: true });
  await switchClaude(page, false);
  const agent = await registerAgent();
  const landed = await catchCallback(page);
  await step('Open the agent’s sign-in link', async () => {
    await page.goto(agent.authorizeUrl);
    await expect(page.getByRole('heading', { name: 'Connecting Claude is off for your account.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Allow' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open Account' })).toBeVisible();
  });
  await step('Press Back to the agent; it receives access_denied', async () => {
    await page.getByRole('button', { name: 'Back to Claude Code' }).click();
    expect((await landed()).searchParams.get('error')).toBe('access_denied');
  });
});

test('Disconnecting from You › Account ends the agent’s access on its next call', { tag: '@portal-selfservice.connect.revoke' }, async ({ page, step }) => {
  await person(page, { agentAccess: true });
  let accessToken = '';
  await step('Connect an agent', async () => {
    accessToken = await connect(page);
    expect((await mcpInitialize(accessToken)).status).toBe(200);
  });
  await step('Open You › Account › Connect Claude: the MCP address and the connected app', async () => {
    await page.goto('/');
    await openYou(page, 'account');
    await youRow(page, 'Connect Claude').click();
    const dialog = page.getByRole('dialog', { name: 'Connect Claude' });
    await expect(dialog.getByLabel('MCP address')).toHaveValue(`${liveState().origin}/mcp`);
    await expect(dialog.getByText('Claude Code', { exact: true })).toBeVisible();
  });
  await step('Press Disconnect and confirm', async () => {
    const dialog = page.getByRole('dialog', { name: 'Connect Claude' });
    await dialog.getByRole('button', { name: 'Disconnect Claude Code' }).click();
    await dialog.getByRole('group').getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByText('Claude Code disconnected')).toBeVisible();
    await expect(dialog.getByText('No apps connected yet.')).toBeVisible();
  });
  await step('The agent’s next call is refused', async () => {
    expect((await mcpInitialize(accessToken)).status).toBe(401);
  });
});

test('A new account has Connect Claude on, with no operator step', { tag: '@portal-selfservice.connect.row-hidden' }, async ({ page, step }) => {
  await person(page, { agentAccess: false });
  await step('Open You › Account: the Connect Claude row says On', async () => {
    await openYou(page, 'account');
    await expect(youRow(page, 'Connect Claude')).toContainText('On');
  });
  await step('Open it: the switch is on and the MCP address is there', async () => {
    await youRow(page, 'Connect Claude').click();
    const dialog = page.getByRole('dialog', { name: 'Connect Claude' });
    await expect(dialog.getByRole('switch', { name: 'Allow Claude' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByLabel('MCP address')).toHaveValue(`${liveState().origin}/mcp`);
  });
});

test('Switching Claude off in Settings disconnects the agent on its next call and refuses a new connect', { tag: '@portal-selfservice.connect.switch-off' }, async ({ page, step }) => {
  await person(page, { agentAccess: true });
  let accessToken = '';
  await step('Connect an agent', async () => {
    accessToken = await connect(page);
    expect((await mcpInitialize(accessToken)).status).toBe(200);
  });
  await step('Open You › Account › Connect Claude and turn Allow Claude off; the confirm names the app', async () => {
    await page.goto('/');
    await openYou(page, 'account');
    await youRow(page, 'Connect Claude').click();
    const dialog = page.getByRole('dialog', { name: 'Connect Claude' });
    await dialog.getByRole('switch', { name: 'Allow Claude' }).click();
    await expect(dialog.getByRole('group')).toContainText('Turn off? 1 connected app loses access now.');
    await dialog.getByRole('group').getByRole('button', { name: 'Turn off' }).click();
    await expect(dialog.getByRole('switch', { name: 'Allow Claude' })).toHaveAttribute('aria-checked', 'false');
    await expect(dialog.getByLabel('MCP address')).toHaveCount(0);
  });
  await step('The agent’s next call is refused', async () => {
    expect((await mcpInitialize(accessToken)).status).toBeGreaterThanOrEqual(401);
  });
  await step('A new connect is refused on the consent page', async () => {
    const agent = await registerAgent();
    await page.goto(agent.authorizeUrl);
    await expect(page.getByRole('heading', { name: 'Connecting Claude is off for your account.' })).toBeVisible();
  });
});

test('Switching Claude back on allows a fresh connect', { tag: '@portal-selfservice.connect.switch-on' }, async ({ page, step }) => {
  await person(page, { agentAccess: true });
  await switchClaude(page, false);
  await step('Open You › Account › Connect Claude: Off, with only the switch', async () => {
    await page.goto('/');
    await openYou(page, 'account');
    await expect(youRow(page, 'Connect Claude')).toContainText('Off');
    await youRow(page, 'Connect Claude').click();
    const dialog = page.getByRole('dialog', { name: 'Connect Claude' });
    await expect(dialog.getByLabel('MCP address')).toHaveCount(0);
    await dialog.getByRole('switch', { name: 'Allow Claude' }).click();
    await expect(dialog.getByLabel('MCP address')).toHaveValue(`${liveState().origin}/mcp`);
    await expect(dialog.getByText('No apps connected yet.')).toBeVisible();
  });
  await step('The agent connects again and /mcp answers', async () => {
    const accessToken = await connect(page);
    expect((await mcpInitialize(accessToken)).status).toBe(200);
  });
});

const toolNames = async (accessToken: string) => ((await mcpCall(accessToken, 'tools/list')).result?.tools as Array<{ name: string }>).map((t) => t.name);

test('Can read connects an agent that can only read', { tag: '@portal-selfservice.connect.read-only' }, async ({ page, step }) => {
  await person(page, { agentAccess: true });
  const agent = await registerAgent();
  const landed = await catchCallback(page);
  await step('The agent opens the sign-in link; Access starts on Can read and add', async () => {
    await page.goto(agent.authorizeUrl);
    await expect(page.getByRole('radiogroup', { name: 'Access' })).toBeVisible();
    await expect(page.getByRole('radio', { name: /Can read and add/ })).toBeChecked();
  });
  await step('Choose Can read and press Allow', async () => {
    await page.getByRole('radio', { name: /^Can read(?! and add)/ }).check();
    await page.getByRole('button', { name: 'Allow' }).click();
  });
  await step('The agent connects and has only the read tools', async () => {
    const accessToken = await exchange(agent, (await landed()).searchParams.get('code') ?? '');
    const names = await toolNames(accessToken);
    expect(names).toContain('list_profiles');
    expect(names).not.toContain('add_expense');
  });
});

test('An unverified app asks whether you started the connection before the consent', { tag: '@portal-selfservice.connect.unverified-step' }, async ({ page, step }) => {
  await person(page, { agentAccess: true });
  const agent = await registerAgent({ name: 'Expense Helper', redirect: UNVERIFIED_CALLBACK });
  const landed = await catchCallback(page, UNVERIFIED_CALLBACK);
  await step('Open the unverified app’s sign-in link: its own step, with no Allow', async () => {
    await page.goto(agent.authorizeUrl);
    await expect(page.getByRole('heading', { name: 'Unverified app' })).toBeVisible();
    await expect(page.getByText(/Sends you back to .?expense-helper\.example/)).toBeVisible();
    await expect(page.getByText('Did you start this connection?')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Allow' })).toHaveCount(0);
  });
  await step('Press Yes, next: the consent card, still marked unverified, starting on Can read', async () => {
    await page.getByRole('button', { name: 'Yes, next' }).click();
    await expect(page.getByRole('heading', { name: 'Connect an app' })).toBeVisible();
    await expect(page.getByText('Unverified app')).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Can read(?! and add)/ })).toBeChecked();
  });
  await step('Press Allow: the app gets its code and can only read', async () => {
    await page.getByRole('button', { name: 'Allow' }).click();
    const accessToken = await exchange(agent, (await landed()).searchParams.get('code') ?? '');
    expect(await toolNames(accessToken)).not.toContain('add_expense');
  });
});

test('No, cancel on the unverified step sends the app access_denied', { tag: '@portal-selfservice.connect.unverified-cancel' }, async ({ page, step }) => {
  await person(page, { agentAccess: true });
  const agent = await registerAgent({ name: 'Expense Helper', redirect: UNVERIFIED_CALLBACK });
  const landed = await catchCallback(page, UNVERIFIED_CALLBACK);
  await step('Open the unverified app’s sign-in link and press No, cancel', async () => {
    await page.goto(agent.authorizeUrl);
    await page.getByRole('button', { name: 'No, cancel' }).click();
  });
  await step('The app receives access_denied', async () => {
    expect((await landed()).searchParams.get('error')).toBe('access_denied');
  });
});
