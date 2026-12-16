import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { VoiceLang } from '@khatasync/shared';

const WORKER_PATH = fileURLToPath(new URL('../../scripts/local_stt.py', import.meta.url));

interface WorkerResponse {
  id?: string;
  ready?: boolean;
  text?: string;
  error?: string;
}

class LocalWhisperWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private readyPromise: Promise<void> | null = null;
  private pending = new Map<string, { resolve: (text: string) => void; reject: (err: Error) => void }>();
  private seq = 0;

  constructor(private readonly modelName: string) {}

  private start(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const py = process.env.LOCAL_STT_PYTHON ?? 'python';
      const proc = spawn(py, [WORKER_PATH], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, LOCAL_STT_MODEL: this.modelName },
      });
      this.proc = proc;

      let settled = false;
      const rl = createInterface({ input: proc.stdout });

      const cleanup = (reason: string) => {
        rl.close();
        if (this.proc === proc) {
          this.proc = null;
          this.readyPromise = null;
        }
        for (const [, p] of this.pending) p.reject(new Error(reason));
        this.pending.clear();
        if (!settled) {
          settled = true;
          reject(new Error(reason));
        }
      };

      rl.on('line', (line) => {
        let msg: WorkerResponse;
        try {
          msg = JSON.parse(line) as WorkerResponse;
        } catch {
          return;
        }
        if (!settled && 'ready' in msg) {
          settled = true;
          if (msg.ready) {
            proc.unref();
            resolve();
          } else {
            this.readyPromise = null;
            reject(new Error(msg.error ?? 'Local STT failed to initialize'));
          }
          return;
        }
        if (msg.id && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          if (this.pending.size === 0) proc.unref();
          if (msg.error) entry.reject(new Error(msg.error));
          else entry.resolve((msg.text ?? '').trim());
        }
      });

      proc.stderr.on('data', (d) => {
        const s = String(d).trim();
        if (s && !s.includes('UserWarning') && !s.includes('Xet Storage')) console.warn('[local-stt]', s.slice(0, 200));
      });
      proc.on('error', (err) => cleanup(`Local STT process error: ${err.message}`));
      proc.on('exit', (code) => cleanup(`Local STT process exited (${code ?? 'signal'})`));
    });

    return this.readyPromise;
  }

  async warmup(): Promise<void> {
    await this.start();
  }

  async transcribe(audio: Buffer, lang?: VoiceLang): Promise<string> {
    await this.start();
    const proc = this.proc;
    if (!proc || proc.killed) throw new Error('Local STT worker not running');

    proc.ref();
    const id = `stt_${++this.seq}`;
    return new Promise<string>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const payload = JSON.stringify({
        id,
        audioBase64: audio.toString('base64'),
        lang: lang ?? 'hinglish',
      });
      proc.stdin.write(`${payload}\n`, (err) => {
        if (err) {
          this.pending.delete(id);
          if (this.pending.size === 0) proc.unref();
          reject(err);
        }
      });
    });
  }

  close() {
    if (this.proc && !this.proc.killed) {
      this.proc.kill();
    }
    this.proc = null;
    this.readyPromise = null;
  }
}

let primaryWorker: LocalWhisperWorker | null = null;
let fallbackWorker: LocalWhisperWorker | null = null;

export async function localWhisperStt(audio: Buffer, _mime: string, lang?: VoiceLang): Promise<string> {
  primaryWorker ??= new LocalWhisperWorker(process.env.LOCAL_STT_MODEL ?? 'base');
  return primaryWorker.transcribe(audio, lang);
}

export async function localWhisperFallbackStt(audio: Buffer, _mime: string, lang?: VoiceLang): Promise<string> {
  fallbackWorker ??= new LocalWhisperWorker(process.env.LOCAL_STT_FALLBACK_MODEL ?? 'tiny');
  return fallbackWorker.transcribe(audio, lang);
}

export function warmLocalStt() {
  primaryWorker ??= new LocalWhisperWorker(process.env.LOCAL_STT_MODEL ?? 'base');
  primaryWorker.warmup().catch((e) => {
    console.warn('[local-stt] warmup failed:', (e as Error).message);
  });
}

export function closeLocalStt() {
  primaryWorker?.close();
  fallbackWorker?.close();
}
