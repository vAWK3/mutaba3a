import { DEFAULT_MAX_REQUEST_BODY_SIZE, readRequestBody, requestBodyTooLargeMessage } from '@modelcontextprotocol/sdk/server/requestBody.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Hono, type MiddlewareHandler } from 'hono';
import { authenticateAgent, type AgentAuthOptions } from '../auth/agent-auth.js';
import type { AgentIdentity, AppEnv } from '../auth/middleware.js';
import { auditMcpCall } from '../mcp/audit.js';
import type { McpCallTrace } from '../mcp/context.js';
import { createMcpServer, type McpToolOptions } from '../mcp/server.js';
import type { McpTelemetry } from '../mcp/telemetry.js';
import { ApiError } from '../errors.js';
import type { ErrorReporter } from '../observability/reporter.js';
import type { LedgerStore } from '../repositories/ports.js';

export interface McpRouteOptions extends AgentAuthOptions {
  /** The guarded store tools will read through (the agent guard set by authenticateAgent applies). */
  guardedStore: LedgerStore;
  /** MUT-435: where a tool's unexpected failure goes (the agent only sees a retry message). */
  reporter: ErrorReporter;
  version: string;
  /** MUT-436: what the write and receipt tools need (inbox switch, attachments, the receipts library). */
  tools: McpToolOptions;
  /** MUT-1390: `mcp_tool_called` sink. */
  telemetry?: McpTelemetry;
  /** MUT-2237: the Origins a browser may call /mcp from (the portal's own, plus MCP_ALLOWED_ORIGINS). A call with no Origin (an agent) is never affected. */
  allowedOrigins: readonly string[];
}

/**
 * MUT-2237 (MCP transport spec, DNS rebinding): a request that carries an Origin header must carry an allowed one, else
 * 403 before any token is looked up. Agents are not browsers and send none. Exact string match; `null` never matches.
 */
export function mcpOriginGuard(allowed: readonly string[]): MiddlewareHandler<AppEnv> {
  const set = new Set(allowed.map((o) => o.replace(/\/+$/, '')));
  return async (c, next) => {
    const origin = c.req.header('origin');
    if (origin !== undefined && !set.has(origin)) throw new ApiError('CROSS_SITE_REQUEST', 'This origin may not call the MCP endpoint');
    await next();
  };
}

/**
 * MUT-434: the MCP endpoint (streamable HTTP, stateless, JSON responses). Every request authenticates the agent first;
 * then a fresh server and transport answer it. GET (a server-sent event stream) and DELETE (ending a session) have no
 * meaning without sessions, so they answer 405 (OV9).
 */
export function mcpRoutes(options: McpRouteOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use('/mcp', mcpOriginGuard(options.allowedOrigins));
  app.use('/mcp', authenticateAgent(options));

  app.on(['GET', 'DELETE'], '/mcp', (c) => {
    c.header('Allow', 'POST');
    return c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: this MCP server is stateless; use POST' }, id: null }, 405);
  });

  app.post('/mcp', async (c) => {
    // Review D1: one request is one call. The rate limit counts requests, and protocol 2025-06-18 dropped JSON-RPC
    // batching, so an array body is refused before any tool runs (the SDK would run up to 100 calls at once). The body
    // is read once, under the SDK's own size cap, and handed to the transport parsed (re-review finding 1).
    const read = await readRequestBody(c.req.raw, DEFAULT_MAX_REQUEST_BODY_SIZE);
    if (read.tooLarge) return c.json({ jsonrpc: '2.0', error: { code: -32600, message: requestBodyTooLargeMessage(DEFAULT_MAX_REQUEST_BODY_SIZE) }, id: null }, 413);
    let body: unknown;
    try {
      body = JSON.parse(read.text);
    } catch {
      return c.json({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error: the body is not JSON' }, id: null }, 400);
    }
    if (Array.isArray(body)) {
      return c.json({ jsonrpc: '2.0', error: { code: -32600, message: 'Invalid Request: batching is not supported; send one JSON-RPC message per request' }, id: null }, 400);
    }
    const trace: McpCallTrace = {};
    const server = createMcpServer({
      agent: c.get('agent'),
      store: options.guardedStore,
      gateStore: options.store,
      billingGate: c.get('billingGate') === true,
      reporter: options.reporter,
      now: c.get('now'),
      requestId: c.get('requestId'),
      version: options.version,
      tools: options.tools,
      telemetry: options.telemetry,
      trace,
    });
    // No sessionIdGenerator: stateless mode, a fresh server per request.
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(c.req.raw, { parsedBody: body });
    } finally {
      await auditToolCall(options, c.get('agent'), c.get('requestId'), body, trace);
      await server.close();
    }
  });

  return app;
}

/** MUT-2235: the call's row, written whatever it ended as; a call that never reached a tool (unknown tool, no scope, bad arguments) is `rejected`. */
async function auditToolCall(options: McpRouteOptions, agent: AgentIdentity, requestId: string, body: unknown, trace: McpCallTrace): Promise<void> {
  const call = body as { method?: unknown; params?: { name?: unknown; arguments?: { profileId?: unknown; destination?: { profileId?: unknown } } } };
  if (call.method !== 'tools/call' || typeof call.params?.name !== 'string') return;
  // Every profile-scoped tool takes `profileId`; add_expense takes it inside `destination`.
  const profileId = call.params.arguments?.profileId ?? call.params.arguments?.destination?.profileId;
  try {
    await auditMcpCall(options.store, { agent, tool: call.params.name, requestedProfileId: typeof profileId === 'string' ? profileId : undefined, outcome: trace.outcome ?? 'rejected', requestId });
  } catch (err) {
    options.reporter.captureException(err, { requestId, route: 'mcp:audit' });
  }
}
