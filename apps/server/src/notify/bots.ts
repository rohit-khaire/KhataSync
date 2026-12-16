import { rupees } from '@khatasync/shared';
import type { Deps } from '../deps';
import type { CustomerRow, MerchantRow } from '../db/types';
import type { BotUpdate } from '../integrations/telegram';
import type { BotMessage } from '../integrations/telegram';
import { customerCredit, getCustomerCredit } from '../services/customers';
import { confirmClaim, createClaim, rejectClaim } from '../services/claims';
import { payQrMessage } from './jobs';
import { lowProducts } from '../services/inventory';
import { periodStats, istStartOfDay } from './stats';

const reply = async (deps: Deps, which: 'merchant' | 'customer', chatId: string, text: string | BotMessage) => {
  await deps.bots[which]?.send(chatId, typeof text === 'string' ? { text } : text);
};

type LinkedCustomer = CustomerRow & { shop: string };
const linkedCustomers = (deps: Deps, chatId: string) =>
  deps.db.all<LinkedCustomer>('SELECT c.*, m.name AS shop FROM customers c JOIN merchants m ON m.id = c.merchantId WHERE c.telegramChatId = ?', chatId);
const merchantRow = (deps: Deps, id: string) => deps.db.get<MerchantRow>('SELECT * FROM merchants WHERE id = ?', id)!;

/** "300", "₹300", "/pay 300", "Rs 250.50" → paise. */
export function parseAmount(text: string): number | null {
  const m = text.trim().match(/^(?:\/pay\s*)?(?:₹|rs\.?|inr)?\s*(\d{1,7}(?:\.\d{1,2})?)\s*(?:rs|rupaye|rupees)?$/i);
  return m ? Math.round(Number(m[1]) * 100) : null;
}

/** Check an amount against what the customer owes; returns an error message or null. */
function amountProblem(deps: Deps, c: CustomerRow, amount: number) {
  const due = getCustomerCredit(deps.db, c.id, deps.now())!.totalDue;
  if (due <= 0) return 'Aapka koi udhaar baaki nahi hai 🎉';
  if (amount < 100) return 'Kam se kam ₹1 bhejiye.';
  if (amount > due) return `Aapka kul baaki sirf ${rupees(due)} hai, isse zyada nahi bhej sakte.`;
  return null;
}

async function sendPayQr(deps: Deps, chatId: string, c: CustomerRow, amount: number) {
  const problem = amountProblem(deps, c, amount);
  if (problem) return reply(deps, 'customer', chatId, problem);
  return reply(deps, 'customer', chatId, await payQrMessage(merchantRow(deps, c.merchantId), c, amount));
}

async function handleCustomerCallback(deps: Deps, u: BotUpdate) {
  const [action, customerId, rawAmount] = (u.callbackData ?? '').split(':');
  // Only the chat that this customer linked may act for them.
  const c = linkedCustomers(deps, u.chatId).find((x) => x.id === customerId);
  if (!c) return reply(deps, 'customer', u.chatId, 'Yeh button aapke account ka nahi hai.');
  const amount = Number(rawAmount);
  if (action === 'amt') {
    const due = getCustomerCredit(deps.db, c.id, deps.now())!.totalDue;
    return reply(deps, 'customer', u.chatId, `Kitne rupaye dena chahenge? Sirf amount bhejiye, jaise 300.\nKul baaki: ${rupees(due)}`);
  }
  if (action === 'qr') return sendPayQr(deps, u.chatId, c, amount);
  if (action === 'paid') {
    const problem = amountProblem(deps, c, amount);
    if (problem) return reply(deps, 'customer', u.chatId, problem);
    const { created } = await createClaim(deps, c, amount);
    return reply(deps, 'customer', u.chatId, created
      ? `🙏 ${rupees(amount)} ki jaankari ${c.shop} ko bhej di.\nWoh confirm karte hi aapko rasid yahin milegi.`
      : `${c.shop} ko ${rupees(amount)} ki jaankari pehle hi bhej di hai. Confirm hote hi rasid aayegi.`);
  }
  return reply(deps, 'customer', u.chatId, 'Yeh button ab kaam nahi karta. /balance bhejiye.');
}

export async function handleCustomerUpdate(deps: Deps, u: BotUpdate) {
  const { db } = deps;
  if (u.callbackData) return handleCustomerCallback(deps, u);
  const amount = parseAmount(u.text);
  if (amount !== null) {
    const rows = linkedCustomers(deps, u.chatId);
    if (!rows.length) return reply(deps, 'customer', u.chatId, 'Aapka account abhi juda nahi hai. Dukaan wale se link maangiye.');
    const owing = rows.filter((c) => getCustomerCredit(db, c.id, deps.now())!.totalDue > 0);
    if (owing.length === 1) return sendPayQr(deps, u.chatId, owing[0], amount);
    if (!owing.length) return sendPayQr(deps, u.chatId, rows[0], amount); // explains there is nothing due
    return reply(deps, 'customer', u.chatId, {
      text: `${rupees(amount)} kis dukaan ko dena hai?`,
      buttons: owing.map((c) => [{ text: c.shop, data: `qr:${c.id}:${amount}` }]),
    });
  }
  const [cmd, arg] = u.text.trim().split(/\s+/, 2);
  if (cmd === '/start' && arg?.startsWith('c_')) {
    const c = db.get<CustomerRow & { shop: string }>('SELECT c.*, m.name AS shop FROM customers c JOIN merchants m ON m.id = c.merchantId WHERE c.telegramLinkToken = ?', arg.slice(2));
    if (!c) return reply(deps, 'customer', u.chatId, 'Yeh link purana ya galat hai. Dukaan se naya link maangiye.');
    db.run('UPDATE customers SET telegramChatId = ? WHERE id = ?', u.chatId, c.id);
    return reply(deps, 'customer', u.chatId, `✅ Namaste ${c.name}! Aap ${c.shop} se jud gaye hain.\nAapko udhaar ki yaad aur payment ki rasid yahin milegi.\n/balance — apna baaki dekhein`);
  }
  if (cmd === '/balance') {
    const rows = db.all<CustomerRow & { shop: string; threshold: number }>(
      'SELECT c.*, m.name AS shop, m.scoreThreshold AS threshold FROM customers c JOIN merchants m ON m.id = c.merchantId WHERE c.telegramChatId = ?', u.chatId);
    if (!rows.length) return reply(deps, 'customer', u.chatId, 'Aapka account abhi juda nahi hai. Dukaan wale se link maangiye.');
    const lines = rows.map((c) => {
      const cr = customerCredit(db, c, c.threshold, deps.now());
      const interest = cr.interestDue > 0 ? ` (isme interest ${rupees(cr.interestDue)})` : '';
      return `🏪 ${c.shop}: ${cr.totalDue ? `${rupees(cr.totalDue)} baaki${interest}` : 'koi baaki nahi 🎉'} · Credit score ${cr.score}`;
    });
    return reply(deps, 'customer', u.chatId, `${lines.join('\n')}\n\nKuch amount dena ho to sirf amount bhejiye, jaise 300.`);
  }
  return reply(deps, 'customer', u.chatId, 'Main KhataSync Customer bot hoon.\n/balance — apna baaki dekhein\nAmount bhejiye (jaise 300) — utne ka UPI QR milega');
}

async function handleMerchantCallback(deps: Deps, u: BotUpdate, m: MerchantRow) {
  const [action, claimId] = (u.callbackData ?? '').split(':');
  try {
    if (action === 'cok') {
      const { claim, credit } = confirmClaim(deps, m.id, claimId);
      const name = deps.db.get<{ name: string }>('SELECT name FROM customers WHERE id = ?', claim.customerId)!.name;
      return reply(deps, 'merchant', u.chatId, `✅ ${name} ka ${rupees(claim.amount)} darj ho gaya. Ab baaki ${rupees(credit.totalDue)}.`);
    }
    if (action === 'cno') {
      const { claim } = await rejectClaim(deps, m.id, claimId);
      return reply(deps, 'merchant', u.chatId, `❌ ${rupees(claim.amount)} ka claim reject kiya. Customer ko bata diya.`);
    }
  } catch (e) {
    return reply(deps, 'merchant', u.chatId, (e as Error).message);
  }
  return reply(deps, 'merchant', u.chatId, 'Yeh button ab kaam nahi karta.');
}

export async function handleMerchantUpdate(deps: Deps, u: BotUpdate) {
  const { db } = deps;
  if (u.callbackData) {
    const m = db.get<MerchantRow>('SELECT * FROM merchants WHERE telegramChatId = ?', u.chatId);
    if (!m) return reply(deps, 'merchant', u.chatId, 'Pehle app ke Settings mein "Connect Telegram" dabaiye.');
    return handleMerchantCallback(deps, u, m);
  }
  const [cmd, arg] = u.text.trim().split(/\s+/, 2);
  if (cmd === '/start' && arg?.startsWith('m_')) {
    const m = db.get<MerchantRow>('SELECT * FROM merchants WHERE telegramLinkToken = ?', arg.slice(2));
    if (!m) return reply(deps, 'merchant', u.chatId, 'Yeh link galat hai. App ke Settings se naya link lijiye.');
    db.run('UPDATE merchants SET telegramChatId = ? WHERE id = ?', u.chatId, m.id);
    return reply(deps, 'merchant', u.chatId, `✅ ${m.name} jud gaya!\nYahan milenge: har udhaar aur payment ka update, customer ke payment confirm karne ke button, kam stock alert, pool updates, weekly/monthly report.\n/today · /lowstock · /help`);
  }
  const m = db.get<MerchantRow>('SELECT * FROM merchants WHERE telegramChatId = ?', u.chatId);
  if (!m) return reply(deps, 'merchant', u.chatId, 'Pehle app ke Settings mein "Connect Telegram" dabaiye.');
  if (cmd === '/lowstock') {
    const low = lowProducts(db, m.id);
    return reply(deps, 'merchant', u.chatId, low.length ? `📦 Kam stock:\n${low.map((p) => `• ${p.name}: ${p.stockQty} ${p.unit}`).join('\n')}` : 'Sab stock theek hai 👍');
  }
  if (cmd === '/today') {
    const from = istStartOfDay(deps.now());
    const s = periodStats(deps, m.id, from, deps.now().getTime());
    return reply(deps, 'merchant', u.chatId, `📅 Aaj: sales ${rupees(s.sales)} (${s.bills} bills)\nUdhaar diya ${rupees(s.udhaarGiven)} · Wapas aaya ${rupees(s.collected)}`);
  }
  return reply(deps, 'merchant', u.chatId, '/today — aaj ki sale\n/lowstock — kam stock\nAlerts apne aap aayenge.');
}

export function startBots(deps: Deps) {
  deps.bots.merchant?.start((u) => handleMerchantUpdate(deps, u));
  deps.bots.customer?.start((u) => handleCustomerUpdate(deps, u));
}
