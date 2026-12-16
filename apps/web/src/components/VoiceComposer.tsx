import { useState } from 'react';
import { Keyboard, Mic, Send, Volume2, VolumeX } from 'lucide-react';
import { browserDictate, hasBrowserSpeechRecognition, transcribeIn, type Lang } from '../lib/api';
import { MicButton } from './MicButton';
import { useToast } from './Toast';

export const VOICE_LANGS: { id: Lang; label: string; htmlLang: string }[] = [
  { id: 'en', label: 'English', htmlLang: 'en' },
  { id: 'hi', label: 'हिंदी', htmlLang: 'hi' },
  { id: 'mr', label: 'मराठी', htmlLang: 'mr' },
  { id: 'hinglish', label: 'Hinglish', htmlLang: 'en-IN' },
];

export interface VoiceComposerProps {
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  voiceOut: boolean;
  onVoiceOutChange: (v: boolean) => void;
  busy: boolean;
  statusText?: string | null;
  heardText?: string | null;
  placeholder: string;
  onSubmitText: (text: string, meta?: { heard?: string; sttProvider?: string }) => Promise<void> | void;
  showLangBar?: boolean;
}

/**
 * Unified voice + text interaction composer used across KhataSync.
 * Supports local faster-whisper STT with automatic browser Web Speech API fallback.
 */
export function VoiceComposer({
  lang,
  onLangChange,
  voiceOut,
  onVoiceOutChange,
  busy,
  statusText,
  heardText,
  placeholder,
  onSubmitText,
  showLangBar = true,
}: VoiceComposerProps) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [inputMode, setInputMode] = useState<'speak' | 'type'>('speak');

  const isBusy = busy || transcribing || dictating;

  async function handleAudio(blob: Blob) {
    setTranscribing(true);
    try {
      const { text: said, provider } = await transcribeIn(blob, lang);
      if (!said.trim()) {
        toast('Did not catch that. Hold the mic and speak clearly.', 'error');
        return;
      }
      await onSubmitText(said.trim(), { heard: said.trim(), sttProvider: provider });
    } catch {
      if (hasBrowserSpeechRecognition()) {
        toast('Server voice busy — tap "Browser mic" or type below.', 'error');
      } else {
        toast('Voice transcription unavailable right now. Please type below.', 'error');
      }
    } finally {
      setTranscribing(false);
    }
  }

  async function handleBrowserDictate() {
    if (isBusy) return;
    setDictating(true);
    try {
      const said = await browserDictate(lang);
      if (!said) {
        toast('Did not catch speech. Try again or type.', 'error');
        return;
      }
      await onSubmitText(said, { heard: said, sttProvider: 'browser-speech' });
    } catch {
      toast('Browser speech permission blocked or unavailable.', 'error');
    } finally {
      setDictating(false);
    }
  }

  async function submitTyped(e: React.FormEvent) {
    e.preventDefault();
    const q = text.trim();
    if (!q || isBusy) return;
    setText('');
    await onSubmitText(q);
  }

  const activeLang = VOICE_LANGS.find((l) => l.id === lang) ?? VOICE_LANGS[3];

  return (
    <div className="composer voice-composer">
      {showLangBar && (
        <div className="composer-toolbar">
          <div className="chip-row" role="group" aria-label="Voice language" style={{ flex: 1 }}>
            {VOICE_LANGS.map((l) => (
              <button
                key={l.id}
                type="button"
                className="chip"
                lang={l.htmlLang}
                aria-pressed={lang === l.id}
                onClick={() => onLangChange(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn ghost small"
            aria-pressed={voiceOut}
            onClick={() => onVoiceOutChange(!voiceOut)}
            title={voiceOut ? 'Spoken replies on' : 'Spoken replies off'}
          >
            {voiceOut ? <Volume2 size={16} /> : <VolumeX size={16} />}
            {voiceOut ? 'Voice on' : 'Muted'}
          </button>
        </div>
      )}

      {(statusText || heardText || transcribing || dictating) && (
        <div className="reply" aria-live="polite" style={{ paddingTop: 0 }}>
          <div>
            {heardText && <div className="heard">Heard: “{heardText}”</div>}
            {(transcribing || dictating || statusText) && (
              <div className="small muted">
                {transcribing ? 'Transcribing audio…' : dictating ? 'Listening via browser mic…' : statusText}
              </div>
            )}
          </div>
        </div>
      )}

      <form className="composer-row" onSubmit={submitTyped}>
        <button
          type="button"
          className="icon-btn"
          aria-label={inputMode === 'speak' ? 'Switch to typing' : 'Switch to voice'}
          title={inputMode === 'speak' ? 'Type message' : 'Speak'}
          onClick={() => setInputMode((m) => (m === 'speak' ? 'type' : 'speak'))}
        >
          {inputMode === 'speak' ? <Keyboard size={20} /> : <Mic size={20} />}
        </button>

        <input
          className="input"
          lang={activeLang.htmlLang}
          aria-label="Message KhataSync"
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={isBusy}
          maxLength={1000}
        />

        {text.trim() ? (
          <button className="mic" aria-label="Send" disabled={isBusy}>
            <Send size={22} />
          </button>
        ) : (
          <MicButton
            busy={isBusy}
            onAudio={handleAudio}
            onError={(m) => {
              if (hasBrowserSpeechRecognition()) handleBrowserDictate();
              else toast(m, 'error');
            }}
          />
        )}
      </form>
    </div>
  );
}
