import type { VoiceLang } from '@khatasync/shared';

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: { error?: string; details?: { message?: string }[] } | undefined;
  try {
    data = text ? (JSON.parse(text) as { error?: string; details?: { message?: string }[] }) : undefined;
  } catch {
    data = undefined;
  }
  if (!res.ok) {
    const detailMsg = Array.isArray(data?.details) && data.details[0]?.message ? data.details[0].message : undefined;
    const msg = data?.error === 'Invalid request' && detailMsg ? detailMsg : data?.error ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, data?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  patch: <T>(p: string, b: unknown) => request<T>('PATCH', p, b),
  del: <T>(p: string) => request<T>('DELETE', p),
};

export type Lang = VoiceLang;

const SPEECH_LOCALE: Record<Lang, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
  hinglish: 'hi-IN',
};

/** Free browser Web Speech Synthesis fallback when server TTS is unavailable. */
export function browserSpeak(text: string, lang: Lang = 'hinglish'): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/upi:\/\/\S+/gi, '').replace(/[*_#`~]+/g, '').trim());
    u.lang = SPEECH_LOCALE[lang];
    const voices = window.speechSynthesis.getVoices();
    const match = voices.find((v) => v.lang.toLowerCase().startsWith(SPEECH_LOCALE[lang].toLowerCase()))
      ?? voices.find((v) => v.lang.toLowerCase().startsWith(lang === 'en' ? 'en' : lang === 'mr' ? 'mr' : 'hi'));
    if (match) u.voice = match;
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    return false;
  }
}

/** Fetch TTS audio from server (Edge Neural TTS + Google fallback); falls back to browser speechSynthesis. */
export async function speak(text: string, lang: Lang = 'hinglish', long = false): Promise<HTMLAudioElement | null> {
  try {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, long }),
    });
    if (res.status === 200) {
      const url = URL.createObjectURL(await res.blob());
      const audio = new Audio(url);
      audio.addEventListener('ended', () => URL.revokeObjectURL(url));
      await audio.play().catch(() => {});
      return audio;
    }
  } catch {
    // Fall through to browser synthesis
  }
  browserSpeak(text, lang);
  return null;
}

/** Long-form speech in a language; resolves an object URL for an <audio>, or null if server TTS was unavailable. */
export async function speechUrl(text: string, lang: Lang): Promise<string | null> {
  try {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, long: true }),
    });
    if (res.status !== 200) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}

export async function transcribeIn(blob: Blob, lang: Lang): Promise<{ text: string; provider: string }> {
  const form = new FormData();
  form.append('lang', lang);
  form.append('audio', blob, 'speech.webm');
  return request<{ text: string; provider: string }>('POST', '/voice/transcribe', form);
}

/** Check if the browser supports Web Speech Recognition as a zero-key client-side dictation option. */
export function hasBrowserSpeechRecognition(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/** One-shot browser Web Speech Recognition in the chosen language. */
export function browserDictate(lang: Lang): Promise<string> {
  return new Promise((resolve, reject) => {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string; interimResults: boolean; maxAlternatives: number;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: (e: { error: string }) => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string; interimResults: boolean; maxAlternatives: number;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: (e: { error: string }) => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return reject(new Error('Browser speech recognition is unavailable'));
    const rec = new Ctor();
    rec.lang = SPEECH_LOCALE[lang];
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let settled = false;
    rec.onresult = (e) => {
      settled = true;
      resolve((e.results?.[0]?.[0]?.transcript ?? '').trim());
    };
    rec.onerror = (e) => {
      if (!settled) { settled = true; reject(new Error(e.error || 'Speech recognition failed')); }
    };
    rec.onend = () => {
      if (!settled) { settled = true; resolve(''); }
    };
    rec.start();
  });
}
