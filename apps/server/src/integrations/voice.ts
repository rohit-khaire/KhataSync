import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { VoiceLang } from '@khatasync/shared';
import { localWhisperFallbackStt, localWhisperStt } from './localStt';
import { withTimeout } from '../timeout';

export type { VoiceLang };
export type SttFn = (audio: Buffer, mime: string, lang?: VoiceLang) => Promise<string>;
/** `long` allows a full assistant answer; the default keeps billing replies short. */
export type TtsFn = (text: string, opts?: { lang?: VoiceLang; long?: boolean }) => Promise<Buffer>;

export interface Stt { primary: SttFn; fallback: SttFn }
export interface Tts { primary: TtsFn; fallback: TtsFn }

const EDGE_VOICES: Record<VoiceLang, string> = {
  en: process.env.EDGE_TTS_VOICE_EN ?? 'en-IN-NeerjaNeural',
  hi: process.env.EDGE_TTS_VOICE_HI ?? 'hi-IN-SwaraNeural',
  mr: process.env.EDGE_TTS_VOICE_MR ?? 'mr-IN-AarohiNeural',
  hinglish: process.env.EDGE_TTS_VOICE_HINGLISH ?? 'hi-IN-SwaraNeural',
};

const GOOGLE_LANGS: Record<VoiceLang, string> = {
  en: 'en-IN',
  hi: 'hi',
  mr: 'mr',
  hinglish: 'hi',
};

export const ttsVoiceFor = (lang?: VoiceLang) => EDGE_VOICES[lang ?? 'hinglish'];

/** Clean text for spoken output so raw URLs or markup aren't read aloud awkwardly. */
export function prepareSpeechText(text: string, long = false): string {
  const cleaned = text
    .replace(/upi:\/\/\S+/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[*_#`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, long ? 900 : 220);
}

/** Split text into <= maxLen chunks at sentence or word boundaries (needed for chunked free TTS). */
export function splitTtsChunks(text: string, maxLen = 180): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > maxLen) {
    let cut = -1;
    for (const sep of ['।', '.', '!', '?', ',', ';', ' ']) {
      const idx = rest.lastIndexOf(sep, maxLen);
      if (idx > Math.floor(maxLen * 0.4)) { cut = idx + (sep === ' ' ? 0 : 1); break; }
    }
    if (cut <= 0) cut = maxLen;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}

/** Free Microsoft Edge Neural TTS (no API key required). Supports Indian English, Hindi, Marathi, and Hinglish. */
export const edgeTts: TtsFn = async (text, opts = {}) => {
  const spoken = prepareSpeechText(text, opts.long);
  if (!spoken) return Buffer.alloc(0);
  const voice = ttsVoiceFor(opts.lang);
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(spoken);
    const chunks: Buffer[] = [];
    for await (const c of audioStream) {
      chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    }
    const buf = Buffer.concat(chunks);
    if (!buf.length) throw new Error('Edge TTS returned empty audio');
    return buf;
  } finally {
    tts.close();
  }
};

/** Free Google Translate TTS fallback (no API key required). */
export const googleTranslateTts: TtsFn = async (text, opts = {}) => {
  const spoken = prepareSpeechText(text, opts.long);
  if (!spoken) return Buffer.alloc(0);
  const tl = GOOGLE_LANGS[opts.lang ?? 'hinglish'];
  const chunks = splitTtsChunks(spoken, 180);
  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(chunk)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`Google TTS ${res.status}`);
    buffers.push(Buffer.from(await res.arrayBuffer()));
  }
  const buf = Buffer.concat(buffers);
  if (!buf.length) throw new Error('Google TTS returned empty audio');
  return buf;
};

/** Local faster-whisper STT primary; local fallback model on failure. Keeps Groq quota 100% free for LLM reasoning. */
export async function transcribe(
  stt: Stt,
  audio: Buffer,
  mime: string,
  timeoutMs = 60_000,
  lang?: VoiceLang,
): Promise<{ text: string; provider: 'local-whisper' | 'local-fallback' }> {
  try {
    return { text: await withTimeout(stt.primary(audio, mime, lang), timeoutMs, 'Local Whisper STT'), provider: 'local-whisper' };
  } catch (e) {
    console.warn('[stt] Primary local STT failed, falling back:', (e as Error).message);
    return { text: await stt.fallback(audio, mime, lang), provider: 'local-fallback' };
  }
}

/** Edge Neural TTS primary; Google Translate TTS fallback. */
export async function synthesizeSpeech(
  tts: Tts,
  text: string,
  opts: { lang?: VoiceLang; long?: boolean } = {},
  timeoutMs = 10_000,
): Promise<{ audio: Buffer; provider: 'edge-tts' | 'google-tts' }> {
  try {
    return { audio: await withTimeout(tts.primary(text, opts), timeoutMs, 'Edge TTS'), provider: 'edge-tts' };
  } catch (e) {
    console.warn('[tts] Edge TTS failed, falling back to Google TTS:', (e as Error).message);
    return { audio: await withTimeout(tts.fallback(text, opts), timeoutMs, 'Google TTS'), provider: 'google-tts' };
  }
}

export const defaultStt: Stt = { primary: localWhisperStt, fallback: localWhisperFallbackStt };
export const defaultTtsPair: Tts = { primary: edgeTts, fallback: googleTranslateTts };
export const freeTts: TtsFn = async (text, opts = {}) => (await synthesizeSpeech(defaultTtsPair, text, opts)).audio;
