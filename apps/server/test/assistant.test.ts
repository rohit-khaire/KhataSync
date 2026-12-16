import { describe, it, expect } from 'vitest';
import { setup, loginAs, SHARMA, GUPTA } from './helpers';
import type { ChatMessage, Llm, LlmTurn } from '../src/integrations/groq';
import { ASSISTANT_TOOLS, runAssistantTool, runAssistant, REFUSAL, systemPrompt } from '../src/assistant';
import { ttsVoiceFor } from '../src/integrations/voice';
import { rupees } from '@khatasync/shared';

/** An LLM that plays back scripted turns and records what it was sent. */
function scripted(turns: LlmTurn[]) {
  const seen: ChatMessage[][] = [];
  const llm: Llm = async (messages) => { seen.push(structuredClone(messages)); return turns.shift() ?? { content: 'done', toolCalls: [] }; };
  return { llm, seen };
}

describe('assistant tools (read-only, this shop only)', () => {
  it('every tool only reads', () => {
    for (const t of ASSISTANT_TOOLS) expect(t.function.name).toMatch(/^(get|list|compare)_/);
  });

  it('business summary matches the analytics KPIs', async () => {
    const { deps, app } = setup();
    const kpis = (await (await loginAs(app, SHARMA)).get('/api/analytics?period=last_7_days')).body.kpis;
    const out = runAssistantTool({ deps, merchantId: 'm_sharma' }, 'get_business_summary', { period: 'last_7_days' }) as { sales: string };
    expect(out.sales).toBe(rupees(kpis.sales));
  });

  it("finds a customer by part of the name, never another shop's customer", () => {
    const { deps } = setup();
    const found = runAssistantTool({ deps, merchantId: 'm_sharma' }, 'get_customer', { name: 'ramesh' }) as { name: string; totalDue: string };
    expect(found.name).toBe('Ramesh Yadav');
    expect(found.totalDue).toMatch(/^₹/);
    const other = runAssistantTool({ deps, merchantId: 'm_gupta' }, 'get_customer', { name: 'ramesh' }) as { error?: string };
    expect(other.error).toBeDefined();
  });

  it('lists low stock and compares two periods', () => {
    const { deps } = setup();
    const low = runAssistantTool({ deps, merchantId: 'm_sharma' }, 'get_stock', { filter: 'low' }) as { items: { name: string }[] };
    expect(low.items.map((i) => i.name).sort()).toEqual(['Parle-G 100g', 'Sunflower Oil 1L', 'Toor Dal']);
    const cmp = runAssistantTool({ deps, merchantId: 'm_sharma' }, 'compare_periods', { a: 'last_7_days', b: 'previous_7_days' }) as { changePct: number };
    expect(typeof cmp.changePct).toBe('number');
  });

  it('an unknown tool returns an error instead of throwing', () => {
    const { deps } = setup();
    expect(runAssistantTool({ deps, merchantId: 'm_sharma' }, 'delete_everything', {})).toEqual({ error: expect.any(String) });
  });
});

describe('assistant loop', () => {
  it('calls a tool, then answers in the chosen language', async () => {
    const { deps } = setup();
    const { llm, seen } = scripted([
      { content: null, toolCalls: [{ id: 't1', name: 'get_business_summary', args: '{"period":"today"}' }] },
      { content: 'आज की बिक्री ₹2,183 रही।', toolCalls: [] },
    ]);
    const res = await runAssistant({ deps, merchantId: 'm_sharma', llm }, { message: 'aaj ki sale?', lang: 'hi', history: [] });
    expect(res.reply).toBe('आज की बिक्री ₹2,183 रही।');
    expect(res.toolsUsed).toEqual(['get_business_summary']);
    expect(res.outOfScope).toBe(false);
    expect(seen[0][0].content).toContain('हिंदी');
    const toolMsg = seen[1].find((m) => m.role === 'tool')!;
    expect(toolMsg.content).toContain('sales');
  });

  it('every language prompt carries its exact refusal sentence, and a refusal is flagged', async () => {
    for (const lang of ['en', 'hi', 'mr', 'hinglish'] as const) expect(systemPrompt(lang, 'Sharma Kirana Store')).toContain(REFUSAL[lang]);
    const { deps } = setup();
    const { llm } = scripted([{ content: REFUSAL.mr, toolCalls: [] }]);
    const res = await runAssistant({ deps, merchantId: 'm_sharma', llm }, { message: 'Who won the cricket match?', lang: 'mr', history: [] });
    expect(res.outOfScope).toBe(true);
    expect(res.toolsUsed).toEqual([]);
  });

  it('strips markdown emphasis and headings, which would be shown raw and read aloud', async () => {
    const { deps } = setup();
    const { llm } = scripted([{ content: '## Summary\nSabse zyada **Kowshik** ko, __₹4,191__.\n- **Tip:** remind them', toolCalls: [] }]);
    const res = await runAssistant({ deps, merchantId: 'm_sharma', llm }, { message: 'who owes most?', lang: 'en', history: [] });
    expect(res.reply).toBe('Summary\nSabse zyada Kowshik ko, ₹4,191.\n- Tip: remind them');
  });

  it('sends recent history and falls back politely when the model fails', async () => {
    const { deps } = setup();
    const { llm, seen } = scripted([{ content: 'ok', toolCalls: [] }]);
    await runAssistant({ deps, merchantId: 'm_sharma', llm }, {
      message: 'and yesterday?', lang: 'en', history: [{ role: 'user', content: 'sales today?' }, { role: 'assistant', content: '₹2,183' }],
    });
    expect(seen[0].map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    const broken: Llm = async () => { throw new Error('down'); };
    const res = await runAssistant({ deps, merchantId: 'm_sharma', llm: broken }, { message: 'sales?', lang: 'mr', history: [] });
    expect(res.reply).toMatch(/[ऀ-ॿ]/);
  });

  it('HTTP: validates input and answers', async () => {
    const { app } = setup({ ai: { llm: async () => ({ content: 'Sales were ₹10.', toolCalls: [] }), stt: { primary: async () => '', fallback: async () => '' }, tts: async () => Buffer.from('') } });
    const agent = await loginAs(app, GUPTA);
    expect((await agent.post('/api/assistant').send({ message: '', lang: 'en' })).status).toBe(400);
    expect((await agent.post('/api/assistant').send({ message: 'hi', lang: 'fr' })).status).toBe(400);
    const ok = await agent.post('/api/assistant').send({ message: 'sales?', lang: 'en' });
    expect(ok.body.reply).toBe('Sales were ₹10.');
  });
});

describe('voice by language', () => {
  it('selects free Indian neural voices for English, Hindi, Marathi, and Hinglish', () => {
    expect(ttsVoiceFor('en')).toBe('en-IN-NeerjaNeural');
    expect(ttsVoiceFor('hi')).toBe('hi-IN-SwaraNeural');
    expect(ttsVoiceFor('mr')).toBe('mr-IN-AarohiNeural');
    expect(ttsVoiceFor('hinglish')).toBe('hi-IN-SwaraNeural');
  });

  it('/voice/speak passes the language to TTS; /voice/transcribe passes it to STT', async () => {
    const calls: unknown[] = [];
    const { app } = setup({ ai: {
      llm: async () => ({ content: '', toolCalls: [] }),
      stt: { primary: async (_a, _m, lang) => { calls.push(['stt', lang]); return 'namaskar'; }, fallback: async () => '' },
      tts: async (text, opts) => { calls.push(['tts', opts?.lang, text.length]); return Buffer.from('mp3'); },
    } });
    const agent = await loginAs(app, SHARMA);
    await agent.post('/api/voice/speak').send({ text: 'x'.repeat(400), lang: 'mr', long: true });
    await agent.post('/api/voice/transcribe').field('lang', 'hinglish').attach('audio', Buffer.alloc(2000), { filename: 'a.webm', contentType: 'audio/webm' });
    expect(calls).toEqual([['tts', 'mr', 400], ['stt', 'hinglish']]);
  });
});
