import base64
import io
import json
import os
import sys
import traceback

# Force UTF-8 on Windows stdio and avoid slow HF Hub Xet/telemetry overhead
sys.stdin.reconfigure(encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

import av
import numpy as np
from faster_whisper import WhisperModel

MODEL_NAME = os.environ.get("LOCAL_STT_MODEL", "base")
COMPUTE_TYPE = os.environ.get("LOCAL_STT_COMPUTE", "int8")
CPU_THREADS = int(os.environ.get("LOCAL_STT_THREADS", "4"))

PROMPTS = {
    "en": "KhataSync kirana shop billing, inventory, udhaar and payment reminders in Indian English.",
    "hi": "खातासिंक किराना दुकान बिलिंग, उधार, चावल, आटा, दाल, चीनी, तेल, पार्ले-जी, पेमेंट रिमाइंडर।",
    "mr": "खातासिंक किराणा दुकान बिलिंग, उधारी, तांदूळ, पीठ, डाळ, साखर, तेल, पेमेंट रिमाइंडर.",
    "hinglish": "KhataSync kirana shop Hinglish: do kilo chawal, ek Parle-G, Ramesh ke udhaar mein, payment reminder bhejo.",
}

model = None


def get_model():
    global model
    if model is None:
        try:
            # Prefer cached model on disk so voice requests never stall waiting on HuggingFace Hub checks.
            model = WhisperModel(
                MODEL_NAME,
                device="cpu",
                compute_type=COMPUTE_TYPE,
                cpu_threads=CPU_THREADS,
                local_files_only=True,
            )
        except Exception:
            model = WhisperModel(
                MODEL_NAME,
                device="cpu",
                compute_type=COMPUTE_TYPE,
                cpu_threads=CPU_THREADS,
            )
    return model


def decode_to_16k_mono(audio_bytes: bytes) -> np.ndarray:
    """Decode webm/mp3/ogg/wav/m4a bytes directly to 16kHz mono float32 PCM via PyAV."""
    resampler = av.AudioResampler(format="flt", layout="mono", rate=16000)
    chunks = []
    with av.open(io.BytesIO(audio_bytes), mode="r") as container:
        stream = next((s for s in container.streams if s.type == "audio"), None)
        if stream is None:
            raise ValueError("No audio stream found in recording")
        for frame in container.decode(stream):
            for out_frame in resampler.resample(frame):
                chunks.append(out_frame.to_ndarray().reshape(-1))
        for out_frame in resampler.resample(None):
            chunks.append(out_frame.to_ndarray().reshape(-1))
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks).astype(np.float32)


def handle_line(line: str):
    req = json.loads(line)
    req_id = req["id"]
    if req.get("cmd") == "ping":
        get_model()
        return {"id": req_id, "ok": True}

    audio_bytes = base64.b64decode(req["audioBase64"])
    audio_pcm = decode_to_16k_mono(audio_bytes)
    if audio_pcm.size == 0:
        return {"id": req_id, "text": ""}

    lang = req.get("lang") or "hinglish"
    whisper_lang = None if lang == "hinglish" else lang
    prompt = PROMPTS.get(lang, PROMPTS["hinglish"])

    m = get_model()
    segments, _info = m.transcribe(
        audio_pcm,
        language=whisper_lang,
        initial_prompt=prompt,
        beam_size=1,
        vad_filter=True,
    )
    text = " ".join(seg.text.strip() for seg in segments).strip()
    return {"id": req_id, "text": text}


def main():
    try:
        get_model()
        sys.stdout.write(json.dumps({"ready": True, "model": MODEL_NAME}) + "\n")
        sys.stdout.flush()
    except Exception as e:
        sys.stdout.write(json.dumps({"ready": False, "error": str(e)}) + "\n")
        sys.stdout.flush()
        return

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            res = handle_line(line)
        except Exception as e:
            res = {"id": json.loads(line).get("id"), "error": f"{e}", "trace": traceback.format_exc()}
        sys.stdout.write(json.dumps(res, ensure_ascii=False) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
