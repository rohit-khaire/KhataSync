/** Manual smoke test against real Groq LLM + local faster-whisper STT + Free Neural TTS. Run: npm run smoke:ai -w apps/server */
import { emptyDraft } from '@khatasync/shared';
import { Db } from '../src/db/client';
import { seed } from '../src/seed';
import { makeDeps } from '../src/deps';
import { runAgent } from '../src/agent/billingAgent';
import { runCopilot } from '../src/copilot';
import { transcribe } from '../src/integrations/voice';
import { closeLocalStt } from '../src/integrations/localStt';

const db = new Db(':memory:');
seed(db, new Date());
const deps = makeDeps(db);
const ctx = { deps, merchantId: 'm_sharma' };

for (const msg of ['do kilo chawal aur teen parle g', 'दो किलो चावल, एक तेल और Ramesh के उधार में डाल दो', 'Anita ne 300 rupaye diye']) {
  const t0 = Date.now();
  const out = await runAgent(ctx, emptyDraft(), msg);
  console.log(`\n> ${msg}  (${Date.now() - t0} ms)\n  reply: ${out.reply}\n  draft:`, JSON.stringify({ ...out.draft, credit: out.draft.credit?.band }));
}

for (const [lang, sample] of [
  ['en', 'Two kilos of rice and one Parle-G added to your draft bill.'],
  ['hi', 'दो किलो चावल और एक पार्ले-जी बिल में जोड़ दिया है।'],
  ['mr', 'दोन किलो तांदूळ आणि एक पार्ले-जी बिलात जोडले आहे.'],
  ['hinglish', 'Do kilo chawal aur ek Parle-G, total 134 rupees. Confirm karein?'],
] as const) {
  const audio = await deps.ai.tts(sample, { lang });
  console.log(`\nTTS [${lang}] bytes:`, audio.length);
  console.log(`STT [${lang}]:`, await transcribe(deps.ai.stt, audio, 'audio/mpeg', 60_000, lang));
}

const c1 = await runCopilot(ctx, { message: 'do kilo chawal aur ek Parle-G Ramesh ke udhaar mein', lang: 'hinglish' });
console.log('\nCopilot Turn 1:', c1.reply, '| tools:', c1.toolsUsed, '| lines:', c1.draft.lines.length);
const c2 = await runCopilot(ctx, { sessionId: c1.sessionId, message: 'uska credit score kya hai?', lang: 'hinglish' });
console.log('Copilot Turn 2:', c2.reply, '| tools:', c2.toolsUsed);
const c3 = await runCopilot(ctx, { sessionId: c1.sessionId, message: 'usko Hindi mein payment reminder prepare karo', lang: 'hi' });
console.log('Copilot Turn 3:', c3.reply, '| tools:', c3.toolsUsed, '| pending reminders:', c3.reminders.length);
closeLocalStt();
