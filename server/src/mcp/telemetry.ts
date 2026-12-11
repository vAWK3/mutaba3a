import type { Logger } from '../logger.js';

/**
 * MUT-1390: `mcp_tool_called`, one per MCP tool call. Counts and enums only, never a vendor, an amount or a name. The
 * API has no PostHog client (observability/telemetry-gate.ts), so the default sink is a structured log line with the
 * event's name, the pattern of receipts/ai/telemetry.ts; a PostHog sink plugs in here behind the server telemetry gate.
 */
export interface McpToolCalledEvent {
  tool: string;
  /** `ok` or `error` for every tool; a tool may name a finer outcome (`answered`, `empty`). */
  outcome: string;
  /** Lines the call carried (suggest_profiles). */
  lines?: number;
  /** Lines that got a suggestion (suggest_profiles). */
  suggested?: number;
}

export interface McpTelemetry {
  toolCalled(event: McpToolCalledEvent): void;
}

export function loggedMcpTelemetry(logger: Logger): McpTelemetry {
  return { toolCalled: (event) => logger.info({ event: 'mcp_tool_called', ...event }, 'mcp_tool_called') };
}
