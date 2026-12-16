import { useEffect, useRef, useState } from 'react';
import { Mic, Square, LoaderCircle } from 'lucide-react';

type State = 'idle' | 'recording' | 'busy';
const HOLD_MS = 350;
const MAX_MS = 20_000;

/** Hold to talk, or tap to start and tap again to stop. Calls onAudio with the recording. */
export function MicButton({ busy, onAudio, onError }: { busy: boolean; onAudio: (b: Blob) => void; onError: (msg: string) => void }) {
  const [state, setState] = useState<State>('idle');
  const [elapsed, setElapsed] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const timer = useRef<number | null>(null);

  useEffect(() => () => { stop(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) return onError('This browser cannot record audio. Type the bill instead.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: r.mimeType || 'audio/webm' });
        if (blob.size > 1200 && Date.now() - startedAt.current > 500) onAudio(blob);
        else onError('That was too short. Hold the mic and speak.');
      };
      r.start();
      rec.current = r;
      startedAt.current = Date.now();
      setState('recording');
      setElapsed(0);
      timer.current = window.setInterval(() => {
        const ms = Date.now() - startedAt.current;
        setElapsed(ms);
        if (ms > MAX_MS) stop();
      }, 200);
    } catch {
      onError('Microphone permission was blocked. Allow it in the browser, or type the bill.');
    }
  }

  function stop(silent = false) {
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    const r = rec.current;
    rec.current = null;
    if (r && r.state !== 'inactive') {
      if (silent) r.onstop = () => r.stream.getTracks().forEach((t) => t.stop());
      r.stop();
    }
    setState('idle');
  }

  const pressAt = useRef(0);
  const onDown = (e: React.PointerEvent) => {
    if (busy) return;
    e.preventDefault();
    pressAt.current = Date.now();
    if (state === 'idle') start();
  };
  const onUp = () => {
    if (state !== 'recording') return;
    const held = Date.now() - pressAt.current;
    const sinceStart = Date.now() - startedAt.current;
    // A long press is push-to-talk; a quick tap toggles (second tap stops).
    if (held > HOLD_MS || sinceStart > HOLD_MS * 2) stop();
  };

  const cls = busy ? 'mic busy' : state === 'recording' ? 'mic recording' : 'mic';
  const label = busy ? 'Working' : state === 'recording' ? `Recording, ${Math.floor(elapsed / 1000)} seconds. Release or tap to stop` : 'Hold to speak';
  return (
    <button
      type="button" className={cls} aria-label={label} title={label} disabled={busy}
      onPointerDown={onDown} onPointerUp={onUp} onPointerLeave={() => { if (state === 'recording' && Date.now() - pressAt.current > HOLD_MS) stop(); }}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); state === 'idle' ? start() : stop(); } }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {busy ? <LoaderCircle className="spin" size={26} /> : state === 'recording' ? <Square size={22} fill="currentColor" /> : <Mic size={26} />}
    </button>
  );
}
