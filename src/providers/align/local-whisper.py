#!/usr/bin/env python3
"""
Bộ căn chỉnh phụ đề từng từ (Word-level Timestamps) Tiếng Việt chạy Offline trên CPU Intel.
Ưu tiên dùng `faster-whisper` (CTranslate2 INT8 nhanh gấp 4 lần trên CPU i5-10500),
tự động fallback về `openai-whisper` nếu người dùng đã cài sẵn.

Cài đặt tùy chọn khi cần chạy offline không mạng:
  pip install faster-whisper
"""
import argparse
import json
import sys
from pathlib import Path


def run_faster_whisper(audio_path: Path, model_name: str, language: str):
    from faster_whisper import WhisperModel  # type: ignore
    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(str(audio_path), language=language, word_timestamps=True, vad_filter=True)
    words = []
    for seg in segments:
        for w in (seg.words or []):
            text = (w.word or "").strip()
            if text and w.end > w.start:
                words.append({
                    "word": text,
                    "start": round(float(w.start), 3),
                    "end": round(float(w.end), 3)
                })
    return words, "faster-whisper-int8"


def run_openai_whisper(audio_path: Path, model_name: str, language: str):
    import whisper  # type: ignore
    model = whisper.load_model(model_name, device="cpu")
    result = model.transcribe(str(audio_path), language=language, word_timestamps=True, fp16=False, verbose=False)
    words = []
    for seg in result.get("segments", []):
        for w in seg.get("words", []):
            text = str(w.get("word", "")).strip()
            if text and w["end"] > w["start"]:
                words.append({
                    "word": text,
                    "start": round(float(w["start"]), 3),
                    "end": round(float(w["end"]), 3)
                })
    return words, "openai-whisper-cpu"


def main():
    parser = argparse.ArgumentParser(description="Căn chỉnh phụ đề Tiếng Việt từng từ offline")
    parser.add_argument("audio", type=Path, help="Đường dẫn file âm thanh")
    parser.add_argument("--output", type=Path, required=True, help="Đường dẫn file words.json đầu ra")
    parser.add_argument("--model", default="base", help="Tên model Whisper (tiny, base, small)")
    parser.add_argument("--language", default="vi", help="Mã ngôn ngữ (mặc định: vi)")
    args = parser.parse_args()

    if not args.audio.is_file():
        print(json.dumps({"error": f"Không tìm thấy file âm thanh: {args.audio}"}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)

    words = None
    engine = None
    try:
        words, engine = run_faster_whisper(args.audio, args.model, args.language)
    except ImportError:
        try:
            words, engine = run_openai_whisper(args.audio, args.model, args.language)
        except ImportError:
            print(
                json.dumps({
                    "error": "Chưa cài thư viện Whisper offline. Hãy chạy: pip install faster-whisper (hoặc dùng Edge-TTS / Groq Whisper API không tốn CPU)."
                }, ensure_ascii=False),
                file=sys.stderr
            )
            sys.exit(1)

    if not words:
        print(json.dumps({"error": "Không trích xuất được từ nào từ âm thanh."}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    payload = {"provider": engine, "model": args.model, "language": args.language, "words": words}
    args.output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(args.output.resolve()), "words": len(words), "engine": engine}, ensure_ascii=False))


if __name__ == "__main__":
    main()
