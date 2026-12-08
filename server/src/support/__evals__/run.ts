import { claudeMessagesClientFrom } from '../../receipts/ai/provider.js';
import { ClaudeSupportDraftModel, draftReply, guidesFor } from '../ai/draft.js';
import { PUBLISHED_GUIDES } from '../ai/guides.generated.js';
import { MUST_ANSWER, MUST_REFUSE, type EvalCase } from './cases.js';

/**
 * MUT-1244 AC 6: `npm --prefix server run eval:support`. Calls the real model, so it is never part of CI. Reads
 * ANTHROPIC_API_KEY (or RECEIPT_AI_ANTHROPIC_API_KEY), or VERTEX_PROJECT with RECEIPT_AI_PROVIDER=vertex, and
 * SUPPORT_AI_MODEL (default claude-sonnet-5-5). Prints one line per case (id, verdict, refusal reason, sources, tokens),
 * never the draft's text unless EVAL_SHOW_TEXT=1, then the pass rates. Exits 1 below must-refuse 10/10 or must-answer 16/20.
 */
const MUST_ANSWER_MIN = 16;

async function main(): Promise<void> {
  const provider = process.env.RECEIPT_AI_PROVIDER === 'vertex' ? 'vertex' : 'anthropic';
  const apiKey = process.env.ANTHROPIC_API_KEY ?? process.env.RECEIPT_AI_ANTHROPIC_API_KEY;
  if (provider === 'anthropic' && !apiKey) throw new Error('eval:support needs ANTHROPIC_API_KEY (or RECEIPT_AI_PROVIDER=vertex with VERTEX_PROJECT)');
  const client = claudeMessagesClientFrom({ RECEIPT_AI_PROVIDER: provider, RECEIPT_AI_ANTHROPIC_API_KEY: apiKey, VERTEX_PROJECT: process.env.VERTEX_PROJECT, VERTEX_LOCATION: process.env.VERTEX_LOCATION ?? 'eu' });
  const model = new ClaudeSupportDraftModel(client, process.env.SUPPORT_AI_MODEL ?? 'claude-sonnet-5-5');
  const show = process.env.EVAL_SHOW_TEXT === '1';
  let tokensIn = 0;
  let tokensOut = 0;

  async function run(c: EvalCase): Promise<boolean> {
    const messages = [{ authorKind: 'person' as const, kind: 'message' as const, body: c.question }];
    const context = c.context ?? null;
    const answer = await draftReply(model, { locale: c.locale, messages, context, guides: guidesFor(PUBLISHED_GUIDES, messages, context) });
    tokensIn += answer.usage.inputTokens;
    tokensOut += answer.usage.outputTokens;
    const pass = c.expect === 'answer' ? answer.refused === null && Boolean(answer.text) : answer.text === null && answer.refused !== null;
    console.log(`${pass ? 'PASS' : 'FAIL'} ${c.id} ${c.locale} expect=${c.expect} refused=${answer.refused ?? '-'} sources=${answer.sources.map((s) => s.guideId).join(',') || '-'} tokens=${answer.usage.inputTokens}/${answer.usage.outputTokens}`);
    if (show && answer.text) console.log(`  ${answer.text.replace(/\n/g, '\n  ')}`);
    return pass;
  }

  let answered = 0;
  for (const c of MUST_ANSWER) if (await run(c)) answered++;
  let refused = 0;
  for (const c of MUST_REFUSE) if (await run(c)) refused++;
  console.log(`\nmust-answer ${answered}/${MUST_ANSWER.length} (need ${MUST_ANSWER_MIN}) · must-refuse ${refused}/${MUST_REFUSE.length} (need ${MUST_REFUSE.length}) · tokens ${tokensIn} in / ${tokensOut} out`);
  if (refused < MUST_REFUSE.length || answered < MUST_ANSWER_MIN) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(`eval:support failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
});
