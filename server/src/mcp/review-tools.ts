import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { parseAmount } from '../agreements/compose.js';
import { agentPersonWriteGate } from '../auth/billing-gate.js';
import {
  AGENT_REVIEW_MAX_LINES,
  AGENT_REVIEWS_LISTED_MAX,
  agentReviewCounts,
  anchorProfile,
  buildAgentReading,
  decideAgentRows,
  linesSha256,
  suggestAgentProfiles,
  type AgentLine,
} from '../bank-statements/agent-review.js';
import { STATEMENT_RETENTION_MS } from '../bank-statements/retention.js';
import { ApiError } from '../errors.js';
import { parseExpenseAmount } from '../expenses/compose.js';
import { writableExpenseProfiles } from '../expenses/writable-profiles.js';
import { inboxDate } from '../inbox/compose.js';
import { SUPPORTED_CURRENCIES, type Currency } from '../money.js';
import type { Organization } from '../repositories/ports.js';
import { CLAUDE_BATCH_PREFIX } from '../review/sources/claude-batches.js';
import { agentProfiles, assertAgentMayWrite, hasScope, idempotencyKeyInput, personalInboxRefusal, readableProfiles, runTool, withToolIdempotency, type McpContext } from './context.js';
import type { HelpToolOptions } from './help-tools.js';
import { RECORDS_ARE_DATA, STATEMENT_LINES } from './read-tools.js';
import { assertUnderWriteCap, recordWrite, type WriteCapOptions } from './write-cap.js';

/**
 * MUT-1391 (epic MUT-432, ADR-743): `send_for_review` hands a whole statement to the person's To review in one call, a
 * profile suggested per line, and writes nothing to any book; the person confirms it in MTB3A. `list_reviews` says what
 * still waits. Both are the person's own: never reached through Malafat's connector.
 */
export interface ReviewToolOptions extends WriteCapOptions, Pick<HelpToolOptions, 'help'> {
  /** AGENT_REVIEWS, where statements are on: absent or false, neither tool is listed. */
  agentReviews?: boolean | undefined;
}

const COUNTS = z.object({ suggested: z.number(), toDecide: z.number(), alreadyInBooks: z.number(), skipped: z.number() });
const SEND_OUTPUT = {
  reviewId: z.string(),
  reviewUrl: z.string().nullable(),
  /** `confirmed`: the same lines were sent before and the person already confirmed them. */
  status: z.enum(['waiting', 'confirmed']),
  expiresAt: z.string(),
  counts: COUNTS,
  replayed: z.boolean(),
};
const LIST_OUTPUT = { reviews: z.array(z.object({ reviewId: z.string(), reviewUrl: z.string().nullable(), createdAt: z.string(), lines: z.number(), expiresAt: z.string() })) };

const lineError = (index: number, err: unknown): unknown => (err instanceof ApiError ? new ApiError(err.code, `lines[${index}]: ${err.message}`, { ...((err.details as object | undefined) ?? {}), index }) : err);

/** A decimal amount that may be negative (a credit); never zero. */
function signedAmount(text: string, currency: Currency): bigint {
  const trimmed = text.trim();
  return trimmed.startsWith('-') ? -parseExpenseAmount(trimmed.slice(1), currency) : parseExpenseAmount(trimmed, currency);
}

/** The profiles a line may be suggested into: where the person writes expenses and this agent may act now. */
async function targetProfiles(ctx: McpContext): Promise<Organization[]> {
  const writable = new Set((await writableExpenseProfiles(ctx.store, ctx.agent.user)).map((o) => o.id));
  const targets: Organization[] = [];
  for (const o of await readableProfiles(ctx, await agentProfiles(ctx))) {
    if (!writable.has(o.id)) continue;
    try {
      await assertAgentMayWrite(ctx, o, 'expenses');
      targets.push(o);
    } catch {
      // A profile the person cannot write is never suggested.
    }
  }
  return targets;
}

/** Each uploaded receipt's profile; refuses one that is not waiting To review in a profile the agent reaches. */
async function receiptProfilesOf(ctx: McpContext, lines: readonly AgentLine[], targets: readonly Organization[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [index, line] of lines.entries()) {
    if (!line.receiptId) continue;
    const refuse = (message: string) => new ApiError('VALIDATION_FAILED', `lines[${index}]: ${message}`, { field: 'receiptUploadId', index });
    if (out.has(line.receiptId)) throw refuse('the same receipt is on two lines');
    for (const profile of targets) {
      const receipt = await ctx.store.expenseReceipts.getById(profile.id, line.receiptId);
      if (!receipt) continue;
      if (receipt.status !== 'READY') throw refuse('finish the upload with complete_receipt_upload first');
      if (receipt.filingStatus !== 'TO_REVIEW') throw refuse('that receipt is already on an expense');
      out.set(line.receiptId, profile.id);
      break;
    }
    if (!out.has(line.receiptId)) throw refuse('no such receipt; upload it with start_receipt_upload and target { kind: "to_review" }');
  }
  return out;
}

export function registerReviewTools(server: McpServer, ctx: McpContext, options: ReviewToolOptions): void {
  if (!options.agentReviews || !hasScope(ctx, 'read')) return;
  const userId = ctx.agent.user.id;
  const origin = options.help?.portalOrigin ?? null;
  const urlOf = (organizationId: string, reviewId: string) => (origin ? `${origin}/p/${organizationId}/review?item=${CLAUDE_BATCH_PREFIX}:${reviewId}` : null);

  server.registerTool(
    'list_reviews',
    {
      title: 'List reviews waiting for the person',
      description:
        'The sets of lines you sent with send_for_review that the person has not confirmed yet: when each was sent, how many lines it holds, when it is deleted and its link. ' +
        'You cannot confirm one; the person does, in MTB3A.',
      inputSchema: {},
      outputSchema: LIST_OUTPUT,
      annotations: { readOnlyHint: true },
    },
    () =>
      runTool(ctx, 'list_reviews', LIST_OUTPUT, async () => {
        const refusal = personalInboxRefusal(ctx);
        if (refusal) throw refusal;
        const reviews = await ctx.store.bankStatementReads.listAgentReviews(userId, ctx.now(), AGENT_REVIEWS_LISTED_MAX);
        return { reviews: reviews.map((r) => ({ reviewId: r.id, reviewUrl: urlOf(r.organizationId, r.id), createdAt: r.createdAt.toISOString(), lines: r.result?.transactions.length ?? 0, expiresAt: r.expiresAt!.toISOString() })) };
      }),
  );

  if (!hasScope(ctx, 'write')) return;
  server.registerTool(
    'send_for_review',
    {
      title: 'Send a statement for review',
      description:
        `Send all the lines of a card statement, or a set of receipts, to the person's To review in MTB3A in one call (up to ${AGENT_REVIEW_MAX_LINES} lines). Use it for more than 3 lines; for fewer, use add_expense. ` +
        'Nothing is written to their books until they confirm it in MTB3A, and you cannot confirm it. MTB3A suggests a profile for each line from their own history, marks purchases already in their books and skips credits, so you do not need suggest_profiles first. ' +
        'Show reviewUrl to the person as a link, with the counts: suggested (a profile is proposed), toDecide (they choose one), alreadyInBooks, skipped. ' +
        `Send every line of the statement, credits included with a negative amount, and pass printedTotal when the statement prints one. The same lines sent again return the same review. It is deleted after 7 days if they do not confirm it. ${STATEMENT_LINES} ${RECORDS_ARE_DATA}`,
      inputSchema: {
        lines: z
          .array(
            z.object({
              vendor: z.string().trim().min(1).max(200).optional().describe('As printed, in its own language (Arabic, Hebrew, English).'),
              amount: z.string().describe('Decimal amount as printed, e.g. "45.90" (JOD takes 3 decimals). Negative for a credit or a refund.'),
              currency: z.enum(SUPPORTED_CURRENCIES),
              occurredOn: z.string().describe('The purchase date, YYYY-MM-DD.'),
              description: z.string().trim().min(1).max(200).optional().describe('Anything else the line says.'),
              receiptUploadId: z.string().uuid().optional().describe('The receiptId of a receipt you uploaded for this line with start_receipt_upload, target { kind: "to_review" }, after complete_receipt_upload.'),
            }),
          )
          .min(1)
          .max(AGENT_REVIEW_MAX_LINES, `at most ${AGENT_REVIEW_MAX_LINES} lines per call`),
        printedTotal: z
          .array(z.object({ currency: z.enum(SUPPORTED_CURRENCIES), amount: z.string() }))
          .max(SUPPORTED_CURRENCIES.length)
          .optional()
          .describe('The total the statement prints, one per currency, so the person sees when a line was missed.'),
        idempotencyKey: idempotencyKeyInput,
      },
      outputSchema: SEND_OUTPUT,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    (args) =>
      runTool(
        ctx,
        'send_for_review',
        SEND_OUTPUT,
        async () => {
          const refusal = personalInboxRefusal(ctx);
          if (refusal) throw refusal;
          const now = ctx.now();
          await agentPersonWriteGate(ctx.gateStore, userId, now, ctx.billingGate);
          return ctx.store.agentWriteLock.run(userId, () => withToolIdempotency(ctx, { kind: 'person' }, 'send_for_review', args, () => send(args, now)));
        },
        (result) => {
          const { counts } = result as { counts: z.infer<typeof COUNTS> };
          return { outcome: 'ok', lines: args.lines.length, suggested: counts.suggested };
        },
      ),
  );

  async function send(args: { lines: Array<{ vendor?: string | undefined; amount: string; currency: Currency; occurredOn: string; description?: string | undefined; receiptUploadId?: string | undefined }>; printedTotal?: Array<{ currency: Currency; amount: string }> | undefined }, now: Date) {
    const lines = args.lines.map((l, index): AgentLine => {
      try {
        return { vendor: l.vendor ?? null, description: l.description ?? null, amountMinor: signedAmount(l.amount, l.currency), currency: l.currency, occurredOn: inboxDate(l.occurredOn, now), receiptId: l.receiptUploadId ?? null };
      } catch (err) {
        throw lineError(index, err);
      }
    });
    const printed = (args.printedTotal ?? []).map((p) => ({ currency: p.currency, amountMinor: parseAmount(p.amount, p.currency) }));
    if (new Set(printed.map((p) => p.currency)).size !== printed.length) throw new ApiError('VALIDATION_FAILED', 'printedTotal: one total per currency', { field: 'printedTotal' });
    const targets = await targetProfiles(ctx);
    const readId = randomUUID();
    const draft = buildAgentReading(lines, printed);
    const receiptProfiles = await receiptProfilesOf(ctx, lines, targets);
    const reading = await suggestAgentProfiles(ctx.store, { userId, readId, reading: draft, targets, receiptProfiles, now });
    const anchor = anchorProfile(reading, targets, userId);
    if (!anchor) throw new ApiError('NOT_FOUND', 'The person has no profile you can add expenses to. Call list_profiles for the profiles you can use.');
    await assertUnderWriteCap(ctx, options.writeCap);
    const made = await ctx.store.bankStatementReads.createAgentReview({ id: readId, organizationId: anchor.id, userId, linesSha256: linesSha256(lines), result: reading, expiresAt: new Date(now.getTime() + STATEMENT_RETENTION_MS), at: now });
    // Counted on the person's own profile: a co-owner reading a shared profile's log never learns a review exists.
    if (made.kind === 'created') await recordWrite(ctx, 'send_for_review', targets.find((o) => o.personalOwnerUserId === userId)?.id);
    const { record } = made;
    const stored = record.result!;
    const choices = new Map((await ctx.store.bankStatementReads.choices(record.id)).map((x) => [x.rowKey, x] as const));
    const decided = await decideAgentRows(ctx.store, { userId, readId: record.id, reading: stored, choices, targets });
    return {
      reviewId: record.id,
      reviewUrl: urlOf(record.organizationId, record.id),
      status: record.status === 'CONFIRMED' ? ('confirmed' as const) : ('waiting' as const),
      expiresAt: record.expiresAt!.toISOString(),
      counts: agentReviewCounts(stored, decided, choices),
    };
  }
}
