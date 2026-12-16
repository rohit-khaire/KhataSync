import { describe, it, expect } from 'vitest';
import { emptyDraft } from '@khatasync/shared';
import { setup, loginAs, SHARMA } from './helpers';
import { runAgent } from '../src/agent/billingAgent';
import type { Llm, LlmTurn } from '../src/integrations/groq';
import { transcribe, synthesizeSpeech } from '../src/integrations/voice';

/** A fake model that plays back scripted turns and records what it was shown. */
function scripted(turns: LlmTurn[]) {
  const seen: unknown[][] = [];
  const llm: Llm = async (messages) => {
    seen.push(structuredClone(messages));
    const t = turns.shift();
    if (!t) return { content: 'done', toolCalls: [] };
    return t;
  };
  return { llm, seen };
}
const call = (name: string, args: object, id = name) => ({ id, name, args: JSON.stringify(args) });

describe('billing agent', () => {
  it('builds a draft line from "2 kilo chawal"', async () => {
    const { deps } = setup();
    const { llm, seen } = scripted([
      { content: null, toolCalls: [call('search_products', { query: 'chawal' })] },
      { content: null, toolCalls: [call('add_line', { productId: 'p_sharma_rice', qty: 2 })] },
      { content: '2 kg chawal — ₹124', toolCalls: [] },
    ]);
    const out = await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), '2 kilo chawal');
    expect(JSON.stringify(seen[1])).toContain('p_sharma_rice');
    expect(out.draft.lines).toEqual([expect.objectContaining({ productId: 'p_sharma_rice', qty: 2, unitPrice: 6200 })]);
    expect(out.reply).toBe('2 kg chawal — ₹124');
  });

  it('add_items matches and adds several items in one call, reporting misses', async () => {
    const { deps } = setup();
    const { llm, seen } = scripted([
      { content: null, toolCalls: [call('add_items', { items: [{ query: 'चावल', qty: 2 }, { query: 'tel', qty: 1 }, { query: 'unicorn', qty: 1 }] })] },
      { content: 'ok', toolCalls: [] },
    ]);
    const out = await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), 'do kilo chawal, ek tel, ek unicorn');
    expect(out.draft.lines.map((l) => [l.productId, l.qty])).toEqual([['p_sharma_rice', 2], ['p_sharma_oil', 1]]);
    expect(JSON.stringify(seen[1])).toContain('unicorn');
  });

  it('add_items reads a spoken quantity left inside the item text', async () => {
    const { deps } = setup();
    const { llm } = scripted([
      { content: null, toolCalls: [call('add_items', { items: [{ query: 'do kilo chawal', qty: 1 }, { query: 'teen parle g' }, { query: 'दो किलो चीनी', qty: 1 }, { query: '2 tel', qty: 1 }] })] },
      { content: 'ok', toolCalls: [] },
    ]);
    const out = await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), 'x');
    expect(out.draft.lines.map((l) => [l.productId, l.qty])).toEqual([
      ['p_sharma_rice', 2], ['p_sharma_parle', 3], ['p_sharma_sugar', 2], ['p_sharma_oil', 2],
    ]);
  });

  it('add_items recovers a quantity the model dropped, from the original sentence', async () => {
    const { deps } = setup();
    const { llm } = scripted([
      { content: null, toolCalls: [call('add_items', { items: [{ query: 'kilo chawal', qty: 1 }, { query: 'Parle-G', qty: 1 }] })] },
      { content: 'ok', toolCalls: [] },
    ]);
    const out = await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), 'do kilo chawal, ek Parle-G aur Ramesh ke udhaar mein daal do');
    expect(out.draft.lines.map((l) => [l.productId, l.qty])).toEqual([['p_sharma_rice', 2], ['p_sharma_parle', 1]]);
  });

  it('search matches Hindi-script aliases', async () => {
    const { deps } = setup();
    const { llm, seen } = scripted([
      { content: null, toolCalls: [call('search_products', { query: 'चावल' })] },
      { content: 'ok', toolCalls: [] },
    ]);
    await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), 'दो किलो चावल');
    expect(JSON.stringify(seen[1])).toContain('p_sharma_rice');
  });

  it('leaves the draft unchanged for an unknown product or zero quantity', async () => {
    const { deps } = setup();
    const { llm, seen } = scripted([
      { content: null, toolCalls: [call('add_line', { productId: 'p_nope', qty: 1 }, 'a'), call('add_line', { productId: 'p_sharma_rice', qty: 0 }, 'b')] },
      { content: 'Yeh item nahi mila', toolCalls: [] },
    ]);
    const out = await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), 'ek unicorn');
    expect(out.draft.lines).toEqual([]);
    const toolMsgs = JSON.stringify(seen[1]);
    expect(toolMsgs).toContain('not found');
    expect(toolMsgs).toContain('more than zero');
  });

  it("cannot add another merchant's product", async () => {
    const { deps } = setup();
    const { llm } = scripted([
      { content: null, toolCalls: [call('add_line', { productId: 'p_gupta_rice', qty: 1 })] },
      { content: 'x', toolCalls: [] },
    ]);
    const out = await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), 'rice');
    expect(out.draft.lines).toEqual([]);
  });

  it('attaches the credit summary when a risky customer is set', async () => {
    const { deps, db } = setup();
    const ramesh = db.get<{ id: string }>("SELECT id FROM customers WHERE name='Ramesh Yadav'")!;
    const { llm } = scripted([
      { content: null, toolCalls: [call('find_customer', { query: 'ramesh' })] },
      { content: null, toolCalls: [call('set_customer', { customerId: ramesh.id }), call('set_payment_mode', { mode: 'udhaar' })] },
      { content: 'Ramesh ka score 300 hai, dhyan rakhein', toolCalls: [] },
    ]);
    const out = await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), 'Ramesh ke udhaar mein');
    expect(out.draft.customerName).toBe('Ramesh Yadav');
    expect(out.draft.paymentMode).toBe('udhaar');
    expect(out.draft.credit?.band).toBe('risky');
  });

  it('can propose a payment draft', async () => {
    const { deps, db } = setup();
    const ramesh = db.get<{ id: string }>("SELECT id FROM customers WHERE name='Ramesh Yadav'")!;
    const { llm } = scripted([
      { content: null, toolCalls: [call('start_payment', { customerId: ramesh.id, amountRupees: 500 })] },
      { content: 'Ramesh se ₹500 mile', toolCalls: [] },
    ]);
    const out = await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), 'Ramesh ne 500 diye');
    expect(out.draft).toMatchObject({ kind: 'payment', amount: 50000, customerId: ramesh.id });
  });

  it('never writes to the database', async () => {
    const { deps, db } = setup();
    const count = () => db.get<{ n: number }>('SELECT COUNT(*) n FROM bills')!.n;
    const before = count();
    const { llm } = scripted([
      { content: null, toolCalls: [call('add_line', { productId: 'p_sharma_rice', qty: 2 })] },
      { content: 'ok', toolCalls: [] },
    ]);
    await runAgent({ deps, merchantId: 'm_sharma', llm }, emptyDraft(), '2 rice');
    expect(count()).toBe(before);
    expect(db.get<{ stockQty: number }>("SELECT stockQty FROM products WHERE id='p_sharma_rice'")!.stockQty).toBe(55);
  });

  it('degrades gracefully when the model is down', async () => {
    const { deps } = setup();
    const llm: Llm = async () => { throw new Error('503'); };
    const draft = { ...emptyDraft(), lines: [{ productId: 'p_sharma_rice', name: 'Sona Masoori Rice', qty: 1, unitPrice: 6200 }] };
    const out = await runAgent({ deps, merchantId: 'm_sharma', llm }, draft, 'kuch bhi');
    expect(out.draft).toEqual(draft);
    expect(out.reply).toMatch(/dobara/i);
  });
});

describe('agent route', () => {
  it('POST /api/agent/bill returns draft and reply', async () => {
    const { llm } = scripted([
      { content: null, toolCalls: [call('add_line', { productId: 'p_sharma_parle', qty: 3 })] },
      { content: '3 Parle-G, ₹30', toolCalls: [] },
    ]);
    const { app } = setup({ ai: { llm, stt: { primary: async () => 'x', fallback: async () => 'y' }, tts: async () => Buffer.from('') } });
    const agent = await loginAs(app, SHARMA);
    const res = await agent.post('/api/agent/bill').send({ message: 'teen parle g' });
    expect(res.status).toBe(200);
    expect(res.body.draft.lines[0]).toMatchObject({ productId: 'p_sharma_parle', qty: 3 });
    expect(res.body.reply).toBe('3 Parle-G, ₹30');
  });
});

describe('speech to text', () => {
  it('falls back to secondary local STT model when primary fails', async () => {
    const out = await transcribe(
      { primary: async () => { throw new Error('worker error'); }, fallback: async () => 'do kilo chawal' },
      Buffer.from('fake'), 'audio/webm',
    );
    expect(out).toEqual({ text: 'do kilo chawal', provider: 'local-fallback' });
  });

  it('falls back when primary local STT hangs past the timeout', async () => {
    const out = await transcribe(
      { primary: () => new Promise(() => {}), fallback: async () => 'ek maggi' },
      Buffer.from('fake'), 'audio/webm', 50,
    );
    expect(out.provider).toBe('local-fallback');
  });

  it('uses primary local Whisper when it works', async () => {
    const out = await transcribe(
      { primary: async () => 'ek parle g', fallback: async () => { throw new Error('unused'); } },
      Buffer.from('fake'), 'audio/webm',
    );
    expect(out.provider).toBe('local-whisper');
  });
});

describe('text to speech', () => {
  it('uses Edge TTS when it works and falls back to Google TTS on failure', async () => {
    const ok = await synthesizeSpeech(
      { primary: async () => Buffer.from('mp3'), fallback: async () => { throw new Error('unused'); } },
      'Namaste', { lang: 'hi' },
    );
    expect(ok.provider).toBe('edge-tts');

    const fb = await synthesizeSpeech(
      { primary: async () => { throw new Error('ws down'); }, fallback: async () => Buffer.from('gtts') },
      'Namaste', { lang: 'mr' },
    );
    expect(fb.provider).toBe('google-tts');
    expect(fb.audio.toString()).toBe('gtts');
  });
});
