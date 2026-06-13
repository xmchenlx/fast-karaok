#!/usr/bin/env python
import os
from pathlib import Path

import requests
from faster_whisper import WhisperModel


MODEL_REPOS = {
    "tiny": "Systran/faster-whisper-tiny",
    "base": "Systran/faster-whisper-base",
    "small": "Systran/faster-whisper-small",
    "medium": "Systran/faster-whisper-medium",
    "large-v2": "Systran/faster-whisper-large-v2",
    "large-v3": "Systran/faster-whisper-large-v3",
}

MODEL_FILES = [
    "config.json",
    "model.bin",
    "tokenizer.json",
    "vocabulary.txt",
]


def download_file(url, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.stat().st_size > 0:
        print(f"Exists: {target.name}")
        return

    part = target.with_suffix(target.suffix + ".part")
    print(f"Downloading: {target.name}")
    with requests.get(url, stream=True, timeout=60) as response:
        response.raise_for_status()
        with part.open("wb") as f:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    f.write(chunk)
    part.replace(target)


def download_model_files(model_name, model_dir):
    endpoint = os.environ.get("HF_ENDPOINT", "https://hf-mirror.com").rstrip("/")
    repo = MODEL_REPOS.get(model_name, model_name)
    local_name = repo.split("/")[-1]
    local_dir = model_dir / local_name

    for filename in MODEL_FILES:
        url = f"{endpoint}/{repo}/resolve/main/{filename}"
        download_file(url, local_dir / filename)

    return local_dir


def main():
    os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

    root = Path(__file__).resolve().parents[1]
    model_name = os.environ.get("FAST_KARAOK_WHISPER_MODEL", "small")
    model_dir = Path(os.environ.get("FAST_KARAOK_MODEL_DIR", root / "models"))
    model_dir.mkdir(parents=True, exist_ok=True)

    print(f"Downloading faster-whisper model: {model_name}")
    print(f"Model cache: {model_dir}")
    local_dir = download_model_files(model_name, model_dir)

    print(f"Loading model from: {local_dir}")
    WhisperModel(
        str(local_dir),
        device="cpu",
        compute_type="int8_float32",
    )
    print("Model ready")


if __name__ == "__main__":
    main()
