import { describe, it, expect } from 'vitest';
import { rupees } from '@khatasync/shared';
import { setup, loginAs, SHARMA } from './helpers';
import type { ChatMessage, Llm, LlmTurn } from '../src/integrations/groq';
import type { Bot, BotMessage } from '../src/integrations/telegram';
import { prepareSpeechText, splitTtsChunks, ttsVoiceFor } from '../src/integrations/voice';
import { handleCustomerUpdate, handleMerchantUpdate } from '../src/notify/bots';
import { REFUSAL } from '../src/assistant';
import { selectCopilotTools } from '../src/copilot';
import { SessionMemoryStore } from '../src/copilot/memory';
import { createClaim } from '../src/services/claims';
import type { CustomerRow } from '../src/db/types';

function scripted(turns: LlmTurn[]) {
  const seen: ChatMessage[][] = [];
  const llm: Llm = async (messages) => {
    seen.push(structuredClone(messages));
    return turns.shift() ?? { content: 'Done.', toolCalls: [] };
  };
  return { llm, seen };
}

function fakeBot() {
  const sent: { chatId: string; msg: BotMessage }[] = [];
  const bot: Bot = {
    async send(chatId, msg) { sent.push({ chatId, msg }); },
    start() {},
    stop() {},
  };
  return { bot, sent };
}

describe('free voice helpers & multilingual support', () => {
  it('cleans speech text and chunks long replies cleanly', () => {
    const cleaned = prepareSpeechText('**Total ₹1,234** upi://pay?pa=demo@upi\nCheck https://example.com', false);
    expect(cleaned).toBe('Total ₹1,234 Check');
    const chunks = splitTtsChunks('First sentence here. Second sentence is longer. Third sentence at end.', 30);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.every((c) => c.length <= 30)).toBe(true);
  });

  it('maps English, Hindi, Marathi, and Hinglish to Indian neural voices', () => {
    expect(ttsVoiceFor('en')).toBe('en-IN-NeerjaNeural');
    expect(ttsVoiceFor('hi')).toBe('hi-IN-SwaraNeural');
    expect(ttsVoiceFor('mr')).toBe('mr-IN-AarohiNeural');
    expect(ttsVoiceFor('hinglish')).toBe('hi-IN-SwaraNeural');
  });
});

describe('unified copilot with session memory & reused tools', () => {
  it('maintains session memory across billing, Q&A follow-ups, and reminder preparation without sending early', async () => {
    const { llm, seen } = scripted([
      // Turn 1: Voice bill in Hinglish -> reuses add_items, find_customer, set_customer, set_payment_mode
      {
        content: null,
        toolCalls: [
          { id: 'c1', name: 'add_items', args: JSON.stringify({ items: [{ query: 'chawal', qty: 2 }, { query: 'Parle-G', qty: 1 }] }) },
          { id: 'c2', name: 'find_customer', args: JSON.stringify({ query: 'ramesh' }) },
        ],
      },
      {
        content: null,
        toolCalls: [
          { id: 'c3', name: 'set_customer', args: JSON.stringify({ customerId: 'c_sharma_ramesh' }) },
        ],
      },
      { content: '2 kg rice aur 1 Parle-G, total ₹134. Confirm karein?', toolCalls: [] },
      // Turn 2: Follow-up pronoun "uska credit score?" -> uses session history & activeCustomer
      {
        content: null,
        toolCalls: [{ id: 'c4', name: 'get_customer', args: JSON.stringify({ name: 'Ramesh Yadav' }) }],
      },
      { content: 'Ramesh Yadav ka credit score 300 (risky) hai aur ₹5,691 baaki hai.', toolCalls: [] },
      // Turn 3: "usko reminder prepare karo" -> prepares reminder draft WITHOUT sending
      {
        content: null,
        toolCalls: [{ id: 'c5', name: 'prepare_payment_reminder', args: JSON.stringify({ lang: 'hi' }) }],
      },
      { content: 'Ramesh ke liye Hindi reminder draft taiyar hai. Review karke Approve & Send dabayein.', toolCalls: [] },
    ]);

    const { app, db } = setup({
      ai: {
        llm,
        stt: { primary: async () => 'do kilo chawal ek Parle-G Ramesh ke liye', fallback: async () => '' },
        tts: async () => Buffer.from('mp3'),
      },
    });
    const ramesh = db.get<{ id: string }>("SELECT id FROM customers WHERE name='Ramesh Yadav'")!;
    // Align scripted customerId with seeded id
    const turn1Calls = seen;
    void turn1Calls;

    const agent = await loginAs(app, SHARMA);

    // Turn 1 (override customerId dynamically by testing find_customer -> let's use real ramesh.id via a fresh script)
    const { llm: llm2, seen: seen2 } = scripted([
      {
        content: null,
        toolCalls: [
          { id: 't1', name: 'add_items', args: JSON.stringify({ items: [{ query: 'chawal', qty: 2 }, { query: 'Parle-G', qty: 1 }] }) },
          { id: 't2', name: 'set_customer', args: JSON.stringify({ customerId: ramesh.id }) },
          { id: 't3', name: 'set_payment_mode', args: JSON.stringify({ mode: 'udhaar' }) },
        ],
      },
      { content: '2 kg rice aur 1 Parle-G Ramesh ke udhaar mein, ₹134. Confirm karein?', toolCalls: [] },
      {
        content: null,
        toolCalls: [{ id: 't4', name: 'get_customer', args: JSON.stringify({ name: 'Ramesh Yadav' }) }],
      },
      { content: 'Ramesh ka score 300 (risky) hai.', toolCalls: [] },
      {
        content: null,
        toolCalls: [{ id: 't5', name: 'prepare_payment_reminder', args: JSON.stringify({ lang: 'hi' }) }],
      },
      { content: 'Reminder draft taiyar hai. Review karke Approve & Send karein.', toolCalls: [] },
    ]);

    const ctx2 = setup({
      ai: {
        llm: llm2,
        stt: { primary: async () => 'ok', fallback: async () => 'ok' },
        tts: async () => Buffer.from('mp3'),
      },
    });
    const ramesh2 = ctx2.db.get<{ id: string }>("SELECT id FROM customers WHERE name='Ramesh Yadav'")!;
    expect(ramesh2.id).toBe(ramesh.id);
    const merchant = await loginAs(ctx2.app, SHARMA);

    const t1 = await merchant.post('/api/copilot/message').send({ message: 'do kilo chawal ek Parle-G Ramesh ke udhaar mein', lang: 'hinglish' });
    expect(t1.status).toBe(200);
    const sid = t1.body.sessionId;
    expect(t1.body.draft.lines).toHaveLength(2);
    expect(t1.body.draft.customerId).toBe(ramesh.id);
    expect(t1.body.activeCustomer).toEqual({ id: ramesh.id, name: 'Ramesh Yadav' });

    const t2 = await merchant.post('/api/copilot/message').send({ sessionId: sid, message: 'uska score kya hai?', lang: 'hinglish' });
    expect(t2.status).toBe(200);
    // Verify Turn 2 LLM received Turn 1 messages in session memory!
    expect(seen2[2].some((m) => m.role === 'assistant' && String(m.content).includes('₹134'))).toBe(true);
    expect(t2.body.toolsUsed).toContain('get_customer');

    const t3 = await merchant.post('/api/copilot/message').send({ sessionId: sid, message: 'usko reminder prepare karo', lang: 'hi' });
    expect(t3.status).toBe(200);
    expect(t3.body.reminders).toHaveLength(1);
    expect(t3.body.reminders[0].status).toBe('pending');
    expect(t3.body.reminders[0].message).toContain('नमस्ते Ramesh');
    // Crucial safety check: NO notification sent before merchant approval!
    expect(ctx2.db.all("SELECT * FROM notifications WHERE kind='dues_reminder'")).toHaveLength(0);

    // Session restore via GET /api/copilot/session
    const snap = await merchant.get(`/api/copilot/session?sessionId=${sid}`);
    expect(snap.status).toBe(200);
    expect(snap.body.history).toHaveLength(6); // 3 user + 3 assistant turns
    expect(snap.body.reminders).toHaveLength(1);

    // Clear session memory
    const cleared = await merchant.post('/api/copilot/clear').send({ sessionId: sid });
    expect(cleared.status).toBe(200);
    expect(cleared.body.history).toHaveLength(0);
    expect(cleared.body.activeCustomer).toBeNull();
  });

  it('refuses off-topic questions in Hinglish and Marathi', async () => {
    const { llm } = scripted([
      { content: REFUSAL.hinglish, toolCalls: [] },
      { content: REFUSAL.mr, toolCalls: [] },
    ]);
    const { app } = setup({ ai: { llm, stt: { primary: async () => '', fallback: async () => '' }, tts: async () => Buffer.from('') } });
    const merchant = await loginAs(app, SHARMA);

    const r1 = await merchant.post('/api/copilot/message').send({ message: 'IPL match kaun jeeta?', lang: 'hinglish' });
    expect(r1.body.outOfScope).toBe(true);
    expect(r1.body.reply).toBe(REFUSAL.hinglish);

    const r2 = await merchant.post('/api/copilot/message').send({ message: 'क्रिकेट सामना कोणी जिंकला?', lang: 'mr' });
    expect(r2.body.outOfScope).toBe(true);
    expect(r2.body.reply).toBe(REFUSAL.mr);
  });
});

describe('two-person end-to-end workflow (Merchant + Customer)', () => {
  it('runs voice billing -> confirm -> reminder prepare/edit/approve -> customer partial pay -> merchant confirm -> receipt', async () => {
    const merchantBot = fakeBot();
    const customerBot = fakeBot();

    const { llm } = scripted([
      {
        content: null,
        toolCalls: [
          { id: 'b1', name: 'add_items', args: JSON.stringify({ items: [{ query: 'chawal', qty: 2 }] }) },
          { id: 'b2', name: 'find_customer', args: JSON.stringify({ query: 'ramesh' }) },
        ],
      },
      {
        content: null,
        toolCalls: [{ id: 'b3', name: 'set_payment_mode', args: JSON.stringify({ mode: 'udhaar' }) }],
      },
      { content: '2 kg chawal Ramesh ke udhaar mein, ₹124. Confirm karein?', toolCalls: [] },
      {
        content: null,
        toolCalls: [{ id: 'r1', name: 'prepare_payment_reminder', args: JSON.stringify({ customerQuery: 'Ramesh', lang: 'mr' }) }],
      },
      { content: 'Rameshसाठी मराठी रिमाइंडर ड्राफ्ट तयार आहे. तपासून Approve & Send दाबा.', toolCalls: [] },
    ]);

    const { app, db, deps } = setup({
      bots: { merchant: merchantBot.bot, customer: customerBot.bot },
      ai: {
        llm,
        stt: {
          primary: async () => 'do kilo chawal Ramesh ke udhaar mein',
          fallback: async () => '',
        },
        tts: async () => Buffer.from('mp3-voice-reply'),
      },
    });

    // Link Person 1 (Merchant) and Person 2 (Customer: Ramesh Yadav) to Telegram bots
    const mRow = db.get<{ id: string; telegramLinkToken: string }>("SELECT id, telegramLinkToken FROM merchants WHERE id='m_sharma'")!;
    const ramesh = db.get<{ id: string; telegramLinkToken: string }>("SELECT id, telegramLinkToken FROM customers WHERE name='Ramesh Yadav'")!;
    await handleMerchantUpdate(deps, { chatId: 'm_chat_1', text: `/start m_${mRow.telegramLinkToken}`, firstName: 'Rajesh' });
    await handleCustomerUpdate(deps, { chatId: 'c_chat_ramesh', text: `/start c_${ramesh.telegramLinkToken}`, firstName: 'Ramesh' });

    const merchantAgent = await loginAs(app, SHARMA);

    // 1. Merchant speaks -> free Groq Whisper STT transcribes
    const sttRes = await merchantAgent
      .post('/api/voice/transcribe')
      .field('lang', 'hinglish')
      .attach('audio', Buffer.alloc(2000), { filename: 'voice.webm', contentType: 'audio/webm' });
    expect(sttRes.status).toBe(200);
    expect(sttRes.body.text).toBe('do kilo chawal Ramesh ke udhaar mein');
    expect(sttRes.body.provider).toBe('local-whisper');

    // 2. Unified Copilot turns speech into a draft bill (DB untouched!)
    const copilotRes = await merchantAgent.post('/api/copilot/message').send({ message: sttRes.body.text, lang: 'hinglish' });
    expect(copilotRes.status).toBe(200);
    expect(copilotRes.body.draft.lines[0].qty).toBe(2);
    const sid = copilotRes.body.sessionId;

    // 3. Free TTS speaks the reply back to the Merchant
    const ttsRes = await merchantAgent.post('/api/voice/speak').send({ text: copilotRes.body.reply, lang: 'hinglish' });
    expect(ttsRes.status).toBe(200);
    expect(ttsRes.headers['content-type']).toMatch(/audio\/mpeg/);

    // 4. Merchant confirms the udhaar bill (attach ramesh.id + confirm)
    const billConfirm = await merchantAgent.post('/api/bills/confirm').send({
      customerId: ramesh.id,
      paymentMode: 'udhaar',
      lines: copilotRes.body.draft.lines.map((l: { productId: string; qty: number }) => ({ productId: l.productId, qty: l.qty })),
    });
    expect(billConfirm.status).toBe(200);
    await new Promise((res) => setTimeout(res, 20));
    // Person 2 (Customer) received the Invoice on Telegram
    expect(customerBot.sent.some((m) => m.chatId === 'c_chat_ramesh' && m.msg.text.includes('Invoice #'))).toBe(true);

    // 5. Merchant asks Copilot to prepare a Marathi payment reminder for Ramesh
    const remTurn = await merchantAgent.post('/api/copilot/message').send({
      sessionId: sid,
      message: 'Rameshसाठी मराठीत पेमेंट रिमाइंडर तयार करा',
      lang: 'mr',
    });
    expect(remTurn.status).toBe(200);
    expect(remTurn.body.reminders).toHaveLength(1);
    const remId = remTurn.body.reminders[0].id as string;
    expect(remTurn.body.reminders[0].message).toContain('नमस्कार Ramesh');

    // Reminder MUST NOT have been sent to Customer yet
    expect(customerBot.sent.some((m) => m.msg.text.includes('UPI द्वारे भरा'))).toBe(false);

    // 6. Merchant edits the prepared reminder and clicks Approve & Send
    const editedMsg = `${remTurn.body.reminders[0].message}\nकृपया आज सायंकाळपर्यंत भरा.`;
    const editRes = await merchantAgent.patch(`/api/reminders/${remId}`).send({ message: editedMsg });
    expect(editRes.status).toBe(200);
    expect(editRes.body.message).toContain('कृपया आज सायंकाळपर्यंत भरा.');

    const approveRes = await merchantAgent.post(`/api/reminders/${remId}/approve`);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.reminder.status).toBe('approved');
    expect(approveRes.body.notification.status).toBe('sent');

    // Person 2 (Customer) now receives the approved reminder with UPI QR + action buttons!
    const custReminder = customerBot.sent.find((m) => m.chatId === 'c_chat_ramesh' && m.msg.text.includes('कृपया आज सायंकाळपर्यंत भरा.'));
    expect(custReminder).toBeDefined();
    expect(custReminder!.msg.photo).toBeInstanceOf(Buffer);
    expect(custReminder!.msg.buttons?.flat().some((b) => 'data' in b && b.data.startsWith(`paid:${ramesh.id}:`))).toBe(true);

    // 7. Person 2 (Customer) replies "500" to pay ₹500 partial amount -> receives ₹500 UPI QR -> clicks "I've paid"
    await handleCustomerUpdate(deps, { chatId: 'c_chat_ramesh', text: '500', firstName: 'Ramesh' });
    const qrMsg = customerBot.sent.at(-1)!;
    expect(qrMsg.msg.text).toContain('₹500');
    expect(qrMsg.msg.photo).toBeInstanceOf(Buffer);

    await handleCustomerUpdate(deps, { chatId: 'c_chat_ramesh', text: '', callbackData: `paid:${ramesh.id}:50000`, firstName: 'Ramesh' });
    const claimAlert = merchantBot.sent.at(-1)!;
    expect(claimAlert.chatId).toBe('m_chat_1');
    expect(claimAlert.msg.text).toContain('Ramesh Yadav');
    const confirmBtn = claimAlert.msg.buttons!.flat().find((b): b is { text: string; data: string } => 'data' in b && b.data.startsWith('cok:'))!;
    const confirmData = confirmBtn.data;

    // 8. Person 1 (Merchant) taps "Mil gaye" (Received) -> payment recorded, Customer gets Receipt!
    const dueBefore = remTurn.body.reminders[0].totalDue as number;
    await handleMerchantUpdate(deps, { chatId: 'm_chat_1', text: '', callbackData: confirmData, firstName: 'Rajesh' });
    await new Promise((res) => setTimeout(res, 20));

    const custReceipt = customerBot.sent.find((m) => m.chatId === 'c_chat_ramesh' && m.msg.text.includes('Receipt #'));
    expect(custReceipt).toBeDefined();
    expect(custReceipt!.msg.text).toContain('₹500');

    const custDetail = await merchantAgent.get(`/api/customers/${ramesh.id}`);
    expect(custDetail.body.totalDue).toBe(dueBefore - 50000);
    expect(rupees(custDetail.body.totalDue)).toBe(rupees(dueBefore - 50000));
  });
});

describe('full merchant toolset in copilot', () => {
  it('selects relevant tools for customer, stock, pool, claim, and settings intents', () => {
    const store = new SessionMemoryStore();
    const session = store.getOrCreate('m_sharma');
    const names = (msg: string) => new Set(selectCopilotTools(msg, session, 0).map((t) => t.function.name));

    expect(names('Add new customer Rahul phone 9876543210').has('create_customer')).toBe(true);
    expect(names('Increase Parle-G stock by 20 packs').has('update_product')).toBe(true);
    expect(names('Join the Parle-G pool with 100 packs').has('join_pool')).toBe(true);
    expect(names('Confirm Ramesh payment claim').has('confirm_payment_claim')).toBe(true);
    expect(names('Update my UPI ID and run weekly report').has('update_shop_settings')).toBe(true);
    expect(names('Update my UPI ID and run weekly report').has('run_notification_job')).toBe(true);
  });

  it('creates/updates customers, manages stock, confirms draft bill, approves reminders, handles claims, pools & settings', async () => {
    const merchantBot = fakeBot();
    const customerBot = fakeBot();

    const { llm } = scripted([
      // 1. Create customer + update customer
      {
        content: null,
        toolCalls: [
          { id: 'f1', name: 'create_customer', args: JSON.stringify({ name: 'Kiran Patel', phone: '9876543210', creditLimitRupees: 8000 }) },
        ],
      },
      {
        content: null,
        toolCalls: [
          { id: 'f2', name: 'update_customer', args: JSON.stringify({ interestRatePct: 2, address: '10th Main' }) },
        ],
      },
      { content: 'Customer Kiran Patel created with ₹8,000 limit and 2% interest.', toolCalls: [] },
      // 2. Add product, update product stockDelta, delete product
      {
        content: null,
        toolCalls: [
          { id: 'f3', name: 'add_product', args: JSON.stringify({ name: 'Jaggery 1kg', category: 'Staples', unit: 'pack', priceRupees: 75, stockQty: 20, reorderLevel: 5 }) },
          { id: 'f4', name: 'update_product', args: JSON.stringify({ query: 'Parle-G', stockDelta: 12 }) },
        ],
      },
      { content: 'Added Jaggery 1kg and increased Parle-G stock by 12.', toolCalls: [] },
      // 3. Build a draft bill & confirm via confirm_draft
      {
        content: null,
        toolCalls: [
          { id: 'f5', name: 'add_items', args: JSON.stringify({ items: [{ query: 'Jaggery 1kg', qty: 2 }] }) },
          { id: 'f6', name: 'confirm_draft', args: JSON.stringify({ paymentMode: 'udhaar', customerQuery: 'Kiran Patel' }) },
        ],
      },
      { content: 'Confirmed udhaar bill of ₹150 for Kiran Patel.', toolCalls: [] },
      // 4. Prepare and explicitly approve reminder
      {
        content: null,
        toolCalls: [{ id: 'f7', name: 'prepare_payment_reminder', args: JSON.stringify({ customerQuery: 'Kiran Patel', lang: 'en' }) }],
      },
      {
        content: null,
        toolCalls: [{ id: 'f8', name: 'approve_payment_reminder', args: JSON.stringify({ customerQuery: 'Kiran Patel' }) }],
      },
      { content: 'Approved and sent reminder to Kiran Patel.', toolCalls: [] },
      // 5. Claims + Pools + Settings + Notification job
      {
        content: null,
        toolCalls: [
          { id: 'f9', name: 'get_pending_claims', args: '{}' },
          { id: 'f10', name: 'confirm_payment_claim', args: JSON.stringify({ customerQuery: 'Ramesh' }) },
          { id: 'f11', name: 'get_supplier_catalogue', args: JSON.stringify({ query: 'rice' }) },
          { id: 'f12', name: 'get_nearby_merchants', args: '{}' },
          { id: 'f13', name: 'join_pool', args: JSON.stringify({ productQuery: 'Parle-G', qty: 50 }) },
          { id: 'f14', name: 'update_shop_settings', args: JSON.stringify({ scoreThreshold: 620 }) },
          { id: 'f15', name: 'run_notification_job', args: JSON.stringify({ job: 'lowstock' }) },
        ],
      },
      { content: 'All shop operations completed.', toolCalls: [] },
    ]);

    const { app, db, deps } = setup({
      bots: { merchant: merchantBot.bot, customer: customerBot.bot },
      ai: { llm, stt: { primary: async () => '', fallback: async () => '' }, tts: async () => Buffer.from('') },
    });

    const ramesh = db.get<CustomerRow>("SELECT * FROM customers WHERE name='Ramesh Yadav'")!;
    await createClaim(deps, ramesh, 25000);

    const agent = await loginAs(app, SHARMA);

    // 1. Customer create + update
    const r1 = await agent.post('/api/copilot/message').send({ message: 'Add customer Kiran Patel 9876543210 with 8000 limit and 2% interest', lang: 'en' });
    expect(r1.status).toBe(200);
    expect(r1.body.mutated).toBe(true);
    expect(r1.body.activeCustomer.name).toBe('Kiran Patel');
    const kiran = db.get<CustomerRow>("SELECT * FROM customers WHERE name='Kiran Patel'")!;
    expect(kiran.creditLimit).toBe(800000);
    expect(kiran.interestRateBps).toBe(200);

    const sid = r1.body.sessionId as string;

    // 2. Stock add + update
    const r2 = await agent.post('/api/copilot/message').send({ sessionId: sid, message: 'Add Jaggery 1kg and add 12 Parle-G to stock', lang: 'en' });
    expect(r2.status).toBe(200);
    expect(r2.body.mutated).toBe(true);
    expect(db.get<{ stockQty: number }>("SELECT stockQty FROM products WHERE id='p_sharma_parle'")!.stockQty).toBe(30); // 18 + 12

    // 3. Confirm bill draft
    const r3 = await agent.post('/api/copilot/message').send({ sessionId: sid, message: 'Bill 2 Jaggery 1kg to Kiran Patel on udhaar and confirm', lang: 'en' });
    expect(r3.status).toBe(200);
    expect(r3.body.mutated).toBe(true);
    expect(r3.body.draft.lines).toHaveLength(0);
    expect(db.get<{ remaining: number }>('SELECT remaining FROM udhaarEntries WHERE customerId = ?', kiran.id)!.remaining).toBe(15000);

    // 4. Prepare + approve reminder
    const r4 = await agent.post('/api/copilot/message').send({ sessionId: sid, message: 'Prepare and send reminder to Kiran Patel', lang: 'en' });
    expect(r4.status).toBe(200);
    expect(r4.body.mutated).toBe(true);
    expect(r4.body.reminders).toHaveLength(0);

    // 5. Claims, pools, settings, job
    const r5 = await agent.post('/api/copilot/message').send({ sessionId: sid, message: 'Confirm Ramesh claim, join Parle-G pool 50, set threshold 620, run lowstock check', lang: 'en' });
    expect(r5.status).toBe(200);
    expect(r5.body.mutated).toBe(true);
    expect(db.get<{ status: string }>("SELECT status FROM paymentClaims WHERE customerId = ?", ramesh.id)!.status).toBe('confirmed');
    expect(db.get<{ scoreThreshold: number }>("SELECT scoreThreshold FROM merchants WHERE id='m_sharma'")!.scoreThreshold).toBe(620);
    expect(db.get<{ qty: number }>("SELECT qty FROM poolShares WHERE poolId='pool_parle' AND merchantId='m_sharma'")!.qty).toBe(50);
  });
});
