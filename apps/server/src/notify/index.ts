import type { Deps } from '../deps';
import { newId } from '../db/client';
import type { CustomerRow, MerchantRow, NotificationRow } from '../db/types';
import type { BotMessage } from '../integrations/telegram';
import { withTimeout } from '../timeout';

export interface NotifyInput {
  audience: 'merchant' | 'customer';
  merchantId: string;
  customerId?: string;
  kind: string;
  text: string;
  photo?: Buffer;
  buttons?: BotMessage['buttons'];
  /** Same key twice → second call is skipped. */
  dedupeKey?: string;
}

/** Record a notification and deliver it over Telegram if the recipient linked a chat. Never throws for delivery problems. */
export async function notify(deps: Deps, n: NotifyInput, opts: { timeoutMs?: number } = {}): Promise<NotificationRow | null> {
  const { db } = deps;
  if (n.dedupeKey && db.get('SELECT id FROM notifications WHERE dedupeKey = ?', n.dedupeKey)) return null;

  const chatId = n.audience === 'merchant'
    ? db.get<MerchantRow>('SELECT telegramChatId FROM merchants WHERE id = ?', n.merchantId)?.telegramChatId
    : db.get<CustomerRow>('SELECT telegramChatId FROM customers WHERE id = ?', n.customerId ?? '')?.telegramChatId;
  const bot = n.audience === 'merchant' ? deps.bots.merchant : deps.bots.customer;

  const id = newId('n');
  db.insert('notifications', {
    id, audience: n.audience, merchantId: n.merchantId, customerId: n.customerId ?? null, kind: n.kind, text: n.text,
    status: 'logged', dedupeKey: n.dedupeKey ?? null, createdAt: deps.now().getTime(),
  });

  if (chatId && bot) {
    try {
      await withTimeout(bot.send(chatId, { text: n.text, photo: n.photo, buttons: n.buttons }), opts.timeoutMs ?? 12_000, 'Telegram send');
      db.run("UPDATE notifications SET status = 'sent' WHERE id = ?", id);
    } catch (e) {
      console.warn(`[notify] ${n.kind} delivery failed: ${(e as Error).message}`);
      db.run("UPDATE notifications SET status = 'failed' WHERE id = ?", id);
    }
  }
  return db.get<NotificationRow>('SELECT * FROM notifications WHERE id = ?', id)!;
}

/** yyyy-mm-dd in India time, for dedupe keys. */
export const istDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
