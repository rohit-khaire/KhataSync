import { draftSchema, rupees, type CopilotRequest, type Draft, type VoiceLang } from '@khatasync/shared';
import type { Deps } from '../deps';
import type { CustomerRow } from '../db/types';
import type { ChatMessage, Llm, ToolDef } from '../integrations/groq';
import { applyTool, TOOL_DEFS } from '../agent/tools';
import { draftContext } from '../agent/prompt';
import { ASSISTANT_TOOLS, plainText, REFUSAL, runAssistantTool } from '../assistant';
import { istDate } from '../services/analytics';
import { merchantOf } from '../services/customers';
import { listReminders, type ReminderDraftView } from '../services/reminders';
import type { CopilotSession, CopilotTurn } from './memory';
import { COPILOT_EXTRA_TOOLS, runExtraCopilotTool } from './tools';

const MAX_ROUNDS = 8;

const compactTool = (t: ToolDef): ToolDef => ({
  type: 'function',
  function: {
    name: t.function.name,
    description: t.function.description.split('.')[0].slice(0, 80),
    parameters: t.function.parameters,
  },
});

export const COPILOT_TOOLS: ToolDef[] = [
  ...TOOL_DEFS.map(compactTool),
  ...ASSISTANT_TOOLS.map(compactTool),
  ...COPILOT_EXTRA_TOOLS.map(compactTool),
];

const BILLING_TOOL_NAMES = new Set(TOOL_DEFS.map((t) => t.function.name));
const ASSISTANT_TOOL_NAMES = new Set(ASSISTANT_TOOLS.map((t) => t.function.name));
const EXTRA_TOOL_NAMES = new Set(COPILOT_EXTRA_TOOLS.map((t) => t.function.name));

const CORE_TOOL_NAMES = new Set([
  'find_customer',
  'get_customer',
  'get_business_summary',
  'prepare_payment_reminder',
  'confirm_draft',
]);

const CUSTOMER_TOOL_NAMES = new Set(['find_customer', 'get_customer', 'list_customers', 'create_customer', 'update_customer', 'get_customer_credit']);
const STOCK_TOOL_NAMES = new Set(['get_stock', 'search_products', 'check_stock', 'add_product', 'update_product', 'delete_product']);
const POOL_TOOL_NAMES = new Set(['get_pools', 'get_supplier_catalogue', 'get_nearby_merchants', 'create_pool', 'join_pool', 'close_pool']);
const CLAIM_TOOL_NAMES = new Set(['get_pending_claims', 'confirm_payment_claim', 'reject_payment_claim']);
const REMINDER_TOOL_NAMES = new Set(['get_pending_reminders', 'prepare_payment_reminder', 'prepare_bulk_reminders', 'edit_payment_reminder', 'approve_payment_reminder', 'reject_payment_reminder']);
const SETTINGS_TOOL_NAMES = new Set(['get_shop_settings', 'update_shop_settings', 'run_notification_job']);

const BILLING_HINT = /\b(bill|add|remove|clear|cash|upi|udhaar|pay|paid|diye|jama|confirm|save|pakka|kilo|kg|gram|gm|litre|liter|pack|packet|piece|ek|do|don|teen|char|paanch|paach|chhe|sah|saat|aath|nau|das|daha|aadha|ardha|dedh|dhai|chawal|rice|atta|dal|sugar|cheeni|oil|tel|parle|maggi|milk|doodh|tea|chai|soap|sabun|onion|potato)\b|[\u0900-\u097F]/i;
const QA_HINT = /\?|kya|kitn|kaun|kab|kais|why|how|who|what|which|when|sale|sales|trend|top|best|categor|overview|score|band|owe|baaki|stock|low|pool|compar|week|month|today|yesterday|aaj|kal|mahine|hafte|transaction|history|बिक्री|उधार|उधारी|स्टॉक|कितना|कोणाची|विक्री|आहे|सांगा/i;
const REMINDER_HINT = /remind|reminder|yaad|alert|overdue|due|bhejo|taiyar|prepare|edit|approve|reject|रिमाइंडर|पाठवा|तयार/i;
const CUSTOMER_HINT = /customer|grahak|client|phone|mobile|number|address|limit|interest|byaj|vyaj|create|new customer|update customer|ग्राहक|नया|ब्याज|व्याज/i;
const STOCK_HINT = /stock|product|item|inventory|price|rate|reorder|restock|delete|remove|add item|add product|माल|स्टॉक|भाव|कीमत|दाम/i;
const POOL_HINT = /pool|supplier|wholesale|distribut|nearby|shop|map|join|close|start pool|पूल|सप्लायर|दुकान/i;
const CLAIM_HINT = /claim|paid|mil gaye|nahi mile|confirm.*pay|reject.*pay|upi.*pay|दावा/i;
const SETTINGS_HINT = /setting|upi|threshold|telegram|report|weekly|monthly|dues|job|contact|सेटिंग|रिपोर्ट/i;

/** Scope tools per turn to stay well under free-tier LLM TPM limits while supporting any merchant operation. */
export function selectCopilotTools(message: string, session: CopilotSession, pendingCount: number): ToolDef[] {
  const hasDraft = session.draft.lines.length > 0 || session.draft.kind === 'payment';
  const wantBilling = hasDraft || BILLING_HINT.test(message);
  const wantQa = QA_HINT.test(message);
  const wantRem = pendingCount > 0 || REMINDER_HINT.test(message);
  const wantCustomer = CUSTOMER_HINT.test(message);
  const wantStock = STOCK_HINT.test(message);
  const wantPool = POOL_HINT.test(message);
  const wantClaim = CLAIM_HINT.test(message);
  const wantSettings = SETTINGS_HINT.test(message);

  if (!wantBilling && !wantQa && !wantRem && !wantCustomer && !wantStock && !wantPool && !wantClaim && !wantSettings) {
    return COPILOT_TOOLS;
  }

  const picked = new Map<string, ToolDef>();
  for (const t of COPILOT_TOOLS) {
    const n = t.function.name;
    if (
      CORE_TOOL_NAMES.has(n) ||
      (wantBilling && BILLING_TOOL_NAMES.has(n)) ||
      (wantQa && ASSISTANT_TOOL_NAMES.has(n)) ||
      (wantRem && REMINDER_TOOL_NAMES.has(n)) ||
      (wantCustomer && CUSTOMER_TOOL_NAMES.has(n)) ||
      (wantStock && STOCK_TOOL_NAMES.has(n)) ||
      (wantPool && POOL_TOOL_NAMES.has(n)) ||
      (wantClaim && CLAIM_TOOL_NAMES.has(n)) ||
      (wantSettings && SETTINGS_TOOL_NAMES.has(n))
    ) {
      picked.set(n, t);
    }
  }
  return [...picked.values()];
}

const LANG_LABEL: Record<VoiceLang, string> = {
  en: 'English',
  hi: 'हिंदी (Hindi, Devanagari script)',
  mr: 'मराठी (Marathi, Devanagari script)',
  hinglish: 'Hinglish (natural mix of Hindi and English in Roman script)',
};

const FAILED: Record<VoiceLang, string> = {
  en: 'KhataSync could not complete that right now. Please try again.',
  hi: 'खातासिंक अभी जवाब नहीं दे पाया। कृपया थोड़ी देर में फिर कोशिश करें।',
  mr: 'खातासिंक आत्ता उत्तर देऊ शकले नाही. कृपया थोड्या वेळाने पुन्हा प्रयत्न करा.',
  hinglish: 'KhataSync abhi jawab nahi de paya. Dobara boliye ya type karein.',
};

export function copilotSystemPrompt(
  lang: VoiceLang,
  shop: string,
  session: CopilotSession,
  pendingReminders: ReminderDraftView[],
  today = istDate(Date.now()),
) {
  const activeCustomerLine = session.activeCustomerId
    ? `Active customer in this session: ${session.activeCustomerName} (customerId: ${session.activeCustomerId}).`
    : 'No customer selected yet in this session.';
  const reminderLine = pendingReminders.length
    ? `Pending payment reminder drafts awaiting merchant approval (${pendingReminders.length}): ${pendingReminders.map((r) => `${r.id} for ${r.customerName} (${rupees(r.totalDue)})`).join(', ')}.`
    : 'No pending payment reminder drafts.';

  return `You are KhataSync, the all-in-one voice and chat AI partner for "${shop}" (Indian kirana store). Today is ${today} IST.

CAPABILITIES & RULES:
- Use tools for ALL shop operations and data; never invent numbers, IDs, or results.
- Billing & repayments: build/edit drafts with add_items, add_line, set_customer, set_payment_mode, start_payment, etc. Only call confirm_draft when the merchant explicitly asks to confirm/save/finalize the draft; otherwise leave it as a draft so the merchant can review and tap Confirm.
- Hindi/Marathi numbers: ek=1, do/don=2, teen=3, char=4, paanch/paach=5, chhe/sah=6, saat=7, aath=8, nau=9, das/daha=10, aadha/ardha=0.5, dedh/deed=1.5, dhai/adich=2.5.
- Customers: create_customer and update_customer (name, 10-digit phone, address, creditLimitRupees, interestRatePct 0..5).
- Stock: get_stock, add_product, update_product (exact stockQty or relative stockDelta, priceRupees, reorderLevel), delete_product (only when asked).
- Payment claims: get_pending_claims, confirm_payment_claim, reject_payment_claim.
- Reminders: call prepare_payment_reminder, prepare_bulk_reminders, or edit_payment_reminder FIRST. Never say a reminder is sent unless approve_payment_reminder succeeded (only call approve_payment_reminder when the merchant explicitly asks to approve/send).
- Pools & nearby shops: get_pools, get_supplier_catalogue, get_nearby_merchants, create_pool, join_pool, close_pool.
- Settings & jobs: get_shop_settings, update_shop_settings, run_notification_job (dues, lowstock, weekly, monthly, closepools).
- Use session context for follow-ups ("uska score", "remind him", "add 2 more", "confirm it"):
  * ${draftContext(session.draft)}
  * ${activeCustomerLine}
  * ${reminderLine}
- Off-topic queries (outside this shop's business) must return EXACTLY: ${REFUSAL[lang]}
- Reply in ${LANG_LABEL[lang]} only, plain text (no markdown), concise (<90 words), money as ₹.`;
}

export interface CopilotCtx {
  deps: Deps;
  merchantId: string;
  llm?: Llm;
}

export interface CopilotResponse {
  sessionId: string;
  reply: string;
  lang: VoiceLang;
  outOfScope: boolean;
  mutated: boolean;
  toolsUsed: string[];
  draft: Draft;
  reminders: ReminderDraftView[];
  activeCustomer: { id: string; name: string } | null;
  history: CopilotTurn[];
}

export async function runCopilot(ctx: CopilotCtx, req: CopilotRequest): Promise<CopilotResponse> {
  const { deps, merchantId } = ctx;
  const llm = ctx.llm ?? deps.ai.llm;
  const lang: VoiceLang = req.lang ?? 'hinglish';
  const session = deps.copilotMemory.getOrCreate(merchantId, req.sessionId, lang);
  session.lang = lang;
  if (req.draft) {
    session.draft = draftSchema.parse(req.draft);
  }
  if (session.draft.customerId && session.draft.customerName) {
    session.activeCustomerId = session.draft.customerId;
    session.activeCustomerName = session.draft.customerName;
  }

  const shop = merchantOf(deps.db, merchantId).name;
  const pendingBefore = listReminders(deps, merchantId, 'pending', session.sessionId);

  const messages: ChatMessage[] = [
    { role: 'system', content: copilotSystemPrompt(lang, shop, session, pendingBefore, istDate(deps.now().getTime())) },
    ...session.messages.slice(-8).map((m) => ({ role: m.role, content: m.content }) as ChatMessage),
    { role: 'user', content: req.message },
  ];

  const turnTools = selectCopilotTools(req.message, session, pendingBefore.length);
  const toolsUsed: string[] = [];
  let mutated = false;
  let replyText = '';

  try {
    let finished = false;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const turn = await llm(messages, turnTools);
      if (!turn.toolCalls.length) {
        replyText = plainText(turn.content ?? '') || FAILED[lang];
        finished = true;
        break;
      }
      messages.push({
        role: 'assistant',
        content: turn.content,
        tool_calls: turn.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: t.args } })),
      });
      for (const call of turn.toolCalls) {
        let args: Record<string, unknown>;
        try {
          args = JSON.parse(call.args || '{}') as Record<string, unknown>;
        } catch {
          args = {};
        }
        toolsUsed.push(call.name);
        let result: unknown;

        if (BILLING_TOOL_NAMES.has(call.name)) {
          const out = applyTool({ deps, merchantId, message: req.message }, session.draft, call.name, args);
          session.draft = out.draft;
          result = out.result;
          if (session.draft.customerId && session.draft.customerName) {
            session.activeCustomerId = session.draft.customerId;
            session.activeCustomerName = session.draft.customerName;
          } else if (call.name === 'find_customer' && Array.isArray(result) && result.length === 1) {
            const first = result[0] as { customerId?: string; name?: string };
            if (first.customerId && first.name) {
              session.activeCustomerId = first.customerId;
              session.activeCustomerName = first.name;
            }
          }
        } else if (ASSISTANT_TOOL_NAMES.has(call.name)) {
          result = runAssistantTool({ deps, merchantId }, call.name, args);
          if (call.name === 'get_customer' && typeof result === 'object' && result && 'name' in result && !('error' in result)) {
            const name = String((result as { name: string }).name);
            const row = deps.db.get<CustomerRow>('SELECT id, name FROM customers WHERE merchantId = ? AND name = ?', merchantId, name);
            if (row) {
              session.activeCustomerId = row.id;
              session.activeCustomerName = row.name;
            }
          }
        } else if (EXTRA_TOOL_NAMES.has(call.name)) {
          try {
            const out = await runExtraCopilotTool({ deps, merchantId, session, lang }, call.name, args);
            result = out.result;
            if (out.mutated) mutated = true;
          } catch (e) {
            result = { error: (e as Error).message };
          }
        } else {
          result = { error: `Unknown tool ${call.name}` };
        }

        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
      }
    }

    if (!finished) {
      replyText = plainText((await llm(messages)).content ?? '') || FAILED[lang];
    }
  } catch (e) {
    console.warn('[copilot] model call failed:', (e as Error).message);
    replyText = FAILED[lang];
  }

  const outOfScope = Object.values(REFUSAL).some((r) => replyText.includes(r));
  const nowMs = deps.now().getTime();
  deps.copilotMemory.appendTurn(session, { role: 'user', content: req.message, lang, timestamp: nowMs });
  deps.copilotMemory.appendTurn(session, {
    role: 'assistant',
    content: replyText,
    lang,
    timestamp: nowMs + 1,
    toolsUsed: toolsUsed.length ? [...new Set(toolsUsed)] : undefined,
    outOfScope,
  });

  return {
    sessionId: session.sessionId,
    reply: replyText,
    lang,
    outOfScope,
    mutated,
    toolsUsed: [...new Set(toolsUsed)],
    draft: session.draft,
    reminders: listReminders(deps, merchantId, 'pending', session.sessionId),
    activeCustomer: session.activeCustomerId && session.activeCustomerName
      ? { id: session.activeCustomerId, name: session.activeCustomerName }
      : null,
    history: session.messages,
  };
}
