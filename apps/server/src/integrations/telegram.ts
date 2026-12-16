export interface BotMessage {
  text: string;
  /** PNG to send as a photo, with `text` as its caption. */
  photo?: Buffer;
  /** Inline buttons: `url` opens a link, `data` comes back as a callback (max 64 bytes). */
  buttons?: ({ text: string; url: string } | { text: string; data: string })[][];
}
export interface BotUpdate {
  chatId: string; text: string; firstName: string;
  /** Set when the user pressed an inline button instead of typing. */
  callbackData?: string; callbackId?: string;
}

export interface Bot {
  send(chatId: string, msg: BotMessage): Promise<void>;
  start(onUpdate: (u: BotUpdate) => Promise<void>): void;
  stop(): void;
}

/** Minimal Telegram Bot API client using long polling (no public URL needed). */
export function telegramBot(token: string, name: string): Bot {
  const api = (method: string) => `https://api.telegram.org/bot${token}/${method}`;
  let running = false;
  let offset = 0;

  async function call(method: string, body: Record<string, unknown> | FormData, timeoutMs = 10_000) {
    const isForm = body instanceof FormData;
    const res = await fetch(api(method), {
      method: 'POST',
      headers: isForm ? undefined : { 'Content-Type': 'application/json' },
      body: isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json()) as { ok: boolean; result?: unknown; description?: string };
    if (!json.ok) throw new Error(`Telegram ${method}: ${json.description}`);
    return json.result;
  }

  return {
    async send(chatId, msg) {
      const reply_markup = msg.buttons
        ? { inline_keyboard: msg.buttons.map((row) => row.map((b) => ('url' in b ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data }))) }
        : undefined;
      if (msg.photo) {
        const form = new FormData();
        form.append('chat_id', chatId);
        form.append('caption', msg.text.slice(0, 1024));
        form.append('photo', new Blob([new Uint8Array(msg.photo)], { type: 'image/png' }), 'pay.png');
        if (reply_markup) form.append('reply_markup', JSON.stringify(reply_markup));
        await call('sendPhoto', form);
      } else {
        await call('sendMessage', { chat_id: chatId, text: msg.text, reply_markup, link_preview_options: { is_disabled: true } });
      }
    },
    start(onUpdate) {
      if (running) return;
      running = true;
      (async () => {
        await call('deleteWebhook', {}).catch(() => {});
        while (running) {
          try {
            const updates = (await call('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, 35_000)) as {
              update_id: number; message?: { chat: { id: number }; text?: string; from?: { first_name?: string } };
              callback_query?: { id: string; data?: string; from?: { first_name?: string }; message?: { chat: { id: number } } };
            }[];
            for (const u of updates) {
              offset = u.update_id + 1;
              const cq = u.callback_query;
              if (cq?.data && cq.message) {
                call('answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {}); // stops the button spinner
                onUpdate({ chatId: String(cq.message.chat.id), text: '', firstName: cq.from?.first_name ?? '', callbackData: cq.data, callbackId: cq.id })
                  .catch((e) => console.error(`[${name}] handler error`, e));
                continue;
              }
              if (!u.message?.text) continue;
              onUpdate({ chatId: String(u.message.chat.id), text: u.message.text, firstName: u.message.from?.first_name ?? '' })
                .catch((e) => console.error(`[${name}] handler error`, e));
            }
          } catch (e) {
            console.warn(`[${name}] polling error: ${(e as Error).message}`);
            await new Promise((r) => setTimeout(r, 5000));
          }
        }
      })();
      console.log(`[${name}] polling Telegram`);
    },
    stop() { running = false; },
  };
}
