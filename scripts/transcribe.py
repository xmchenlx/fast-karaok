#!/usr/bin/env python
"""
Simple transcribe script using faster-whisper to output word-level timestamps as JSON.

Usage:
  python transcribe.py /path/to/input.wav

Requirements:
  pip install faster-whisper

This script writes a JSON array to stdout like:
[
  {"word":"hello","start":0.12,"end":0.45},
  ...
]

Note: faster-whisper may require torch; install instructions depend on your platform.
"""
import sys
import json
import os
from pathlib import Path


MODEL_ALIASES = {
    "tiny": "faster-whisper-tiny",
    "base": "faster-whisper-base",
    "small": "faster-whisper-small",
    "medium": "faster-whisper-medium",
    "large-v2": "faster-whisper-large-v2",
    "large-v3": "faster-whisper-large-v3",
}


def resolve_model_name(model_name, model_dir):
    if not model_dir:
        return model_name

    root = Path(model_dir)
    candidates = [
        root / model_name,
        root / MODEL_ALIASES.get(model_name, model_name),
    ]

    for candidate in candidates:
        if (candidate / "model.bin").exists() and (candidate / "config.json").exists():
            return str(candidate)

    return model_name

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error":"missing input path"}))
        sys.exit(1)

    wav = sys.argv[1]
    p = Path(wav)
    if not p.exists():
        print(json.dumps({"error":"file not found"}))
        sys.exit(1)

    try:
        # Import here to fail fast if missing
        from faster_whisper import WhisperModel

        os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

        root = Path(__file__).resolve().parents[1]
        model_name = os.environ.get("FAST_KARAOK_WHISPER_MODEL", "small")
        model_dir = os.environ.get("FAST_KARAOK_MODEL_DIR", str(root / "models"))
        resolved_model = resolve_model_name(model_name, model_dir)
        model_kwargs = {
            "device": "cpu",
            "compute_type": "int8_float32",
        }
        if model_dir and resolved_model == model_name:
            Path(model_dir).mkdir(parents=True, exist_ok=True)
            model_kwargs["download_root"] = model_dir

        model = WhisperModel(resolved_model, **model_kwargs)

        # transcribe with word-level timestamps
        segments, info = model.transcribe(str(p), word_timestamps=True)

        words = []
        for seg in segments:
            # seg.words is a list of dicts with 'word','start','end'
            for w in getattr(seg, 'words', []) or []:
                words.append({
                    'word': w.get('word') if isinstance(w, dict) else getattr(w, 'word', ''),
                    'start': float(w.get('start') if isinstance(w, dict) else getattr(w, 'start', 0.0)),
                    'end': float(w.get('end') if isinstance(w, dict) else getattr(w, 'end', 0.0)),
                })

        print(json.dumps(words, ensure_ascii=False))
    except Exception as e:
        # Print full traceback to stderr for the main process to capture
        import traceback
        traceback.print_exc(file=sys.stderr)
        print(json.dumps({"error": str(e)}))
        sys.exit(1)

if __name__ == '__main__':
    main()
