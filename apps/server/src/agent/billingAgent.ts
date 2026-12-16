import { draftSchema, rupees, type Draft } from '@khatasync/shared';
import type { Deps } from '../deps';
import type { ChatMessage, Llm } from '../integrations/groq';
import { applyTool, TOOL_DEFS, total } from './tools';
import { SYSTEM_PROMPT, draftContext } from './prompt';

const MAX_ROUNDS = 8;

export interface AgentCtx { deps: Deps; merchantId: string; llm?: Llm }

/** Runs the tool-calling loop over a draft. Reads the DB; never writes (ADR 0002). */
export async function runAgent(ctx: AgentCtx, draft: Draft, message: string): Promise<{ draft: Draft; reply: string }> {
  const llm = ctx.llm ?? ctx.deps.ai.llm;
  let current = draftSchema.parse(draft);
  const messages: ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'system', content: draftContext(current) },
    { role: 'user', content: message },
  ];

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const turn = await llm(messages, TOOL_DEFS);
      if (!turn.toolCalls.length) {
        return { draft: current, reply: (turn.content ?? '').trim() || fallbackReply(current) };
      }
      messages.push({
        role: 'assistant', content: turn.content,
        tool_calls: turn.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: t.args } })),
      });
      for (const call of turn.toolCalls) {
        let args: unknown;
        try { args = JSON.parse(call.args || '{}'); } catch { args = {}; }
        const out = applyTool({ ...ctx, message }, current, call.name, args);
        current = out.draft;
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(out.result) });
      }
    }
    return { draft: current, reply: fallbackReply(current) };
  } catch (e) {
    console.warn('[agent] model call failed:', (e as Error).message);
    return { draft: current, reply: 'AI abhi jawab nahi de pa raha, dobara boliye ya type karein.' };
  }
}

function fallbackReply(d: Draft) {
  if (d.kind === 'payment') return `${d.customerName} se ${rupees(d.amount ?? 0)} — confirm karein.`;
  return d.lines.length ? `${d.lines.length} item, total ${rupees(total(d))}. Confirm karein?` : 'Kya likhna hai? Item ka naam boliye.';
}
